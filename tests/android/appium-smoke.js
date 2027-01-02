/* This file is part of Ezra Bible App.

   Copyright (C) 2019 - 2026 Ezra Bible App Development Team <contact@ezrabibleapp.net>

   Ezra Bible App is free software: you can redistribute it and/or modify
   it under the terms of the GNU General Public License as published by
   the Free Software Foundation, either version 2 of the License, or
   (at your option) any later version.

   Ezra Bible App is distributed in the hope that it will be useful,
   but WITHOUT ANY WARRANTY; without even the implied warranty of
   MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
   GNU General Public License for more details.

   You should have received a copy of the GNU General Public License
   along with Ezra Bible App. See the file LICENSE.
   If not, see <http://www.gnu.org/licenses/>. */

const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { parseArgs } = require('node:util');
const { switchToWebview } = require('../shared/appium-context');
const { findExisting, checkChapter, checkAnnotations } = require('../shared/appium-assertions');
const { chapterFixture } = require('../scenarios.json');
const { startAppWithFontProviderRetry } = require('./font-provider-retry');

const ROOT = path.resolve(__dirname, '../..');
const PACKAGE = 'net.ezrabibleapp.cordova';

function findEmulator(devices, requested) {
    const emulators = devices.split('\n').map(line => line.split(/\s+/))
        .filter(([serial, state]) => serial.startsWith('emulator-') && state === 'device')
        .map(([serial]) => serial);
    if (requested) {
        if (!emulators.includes(requested)) throw new Error(`Not a running emulator: ${requested}`);
        return requested;
    }
    if (emulators.length !== 1) throw new Error('Expected exactly one running emulator; set ANDROID_SERIAL');
    return emulators[0];
}

function checkForCrashes(serial, execute = execFileSync) {
    const crashes = execute('adb', ['-s', serial, 'logcat', '-b', 'crash', '-d'], { encoding: 'utf8' });
    if (crashes.includes(PACKAGE)) throw new Error(`The app crashed:\n${crashes}`);
}

function saveSeededDiagnostics(serial, output) {
    for (const [file, args] of [
        ['logcat.txt', ['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash']],
        ['screenshot.png', ['exec-out', 'screencap', '-p']]
    ]) {
        try {
            const data = execFileSync('adb', ['-s', serial, ...args], { timeout: 60000, maxBuffer: 256 * 1024 * 1024 });
            fs.writeFileSync(path.join(output, file), data);
        } catch (error) {
            console.error(`Could not save ${file}: ${error.message}`);
        }
    }
}

async function waitForServer(port, server, timeoutMs = 120000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (server.exitCode !== null || server.signalCode !== null) throw new Error('Appium server exited before readiness');
        try {
            const response = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(2000) });
            if (response.ok) return;
        } catch (_) {}
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error('Appium server did not become ready');
}

async function switchToRelaunchedWebview(driver, switchWebview = switchToWebview) {
    for (let attempt = 1; attempt <= 5; attempt++) {
        try {
            return await switchWebview(driver);
        } catch (error) {
            const emptyAlert = /unexpected alert open:\s*\{Alert text\s*:\s*\}/i.test(error.message);
            // Chromedriver can omit the empty gap_init prompt's alert-text field.
            const bareAlert = /unexpected alert open\s*(?:\(Session info:[^\r\n]*\))?(?:\s*when running "context" with method "POST")?\s*$/i.test(error.message);
            if (attempt === 5 || !(emptyAlert || bareAlert)) throw error;
            console.warn(`Empty alert while attaching to relaunched WebView; retrying (${attempt}/4)`);
            await driver.pause(1000);
        }
    }
}

async function prepareSeededChapter(driver) {
    const closeSelector = '.module-assistant-dialog .ui-dialog-titlebar-close';
    const verseSelector = '.verse-box[abs-verse-nr="1"] .first-bible-text';
    let disconnected;
    await driver.waitUntil(async () => {
        try {
            const close = await driver.$(closeSelector);
            if (await close.isExisting() && await close.isDisplayed()) {
                await close.click();
                return true;
            }
            for (const verse of await driver.$$(verseSelector)) {
                if ((await verse.getText()).includes(chapterFixture.verseText)) return true;
            }
            return false;
        } catch (error) {
            if (!/disconnected: (?:not connected to DevTools|Unable to receive message from renderer)/i.test(error.message)) throw error;
            disconnected = error;
            return true;
        }
    }, { timeout: 120000, timeoutMsg: 'Neither the module assistant nor John 1:1 became visible' });
    if (disconnected) throw disconnected;
}

async function relaunchAndVerify(driver, verify, retry = action => action()) {
    await retry(async () => {
        await driver.switchContext('NATIVE_APP');
        await driver.executeScript('mobile: terminateApp', [{ appId: PACKAGE }]);
        await driver.executeScript('mobile: activateApp', [{ appId: PACKAGE }]);
        await switchToRelaunchedWebview(driver);
        await verify();
    });
}

async function verifyVisibleAndRelaunch(driver, checks = { checkChapter, checkAnnotations }, emit = console.log, prepareChapter = async () => {}, retry) {
    await switchToWebview(driver);
    await prepareChapter(driver);
    await checks.checkChapter(driver);
    emit('EZRA_SMOKE_PASS john-1');
    await checks.checkAnnotations(driver);
    emit('EZRA_SMOKE_PASS annotations-visible');
    await relaunchAndVerify(driver, async () => {
        await prepareChapter(driver);
        await checks.checkChapter(driver);
        await checks.checkAnnotations(driver);
    }, retry);
    emit('EZRA_SMOKE_PASS annotations-relaunch');
}

async function verifySeededPrivacy(driver, readSettings, emit = console.log, retry) {
    await switchToWebview(driver);
    await findExisting(driver, '.privacy-options-dialog', 300000);
    emit('EZRA_SMOKE_PASS startup');
    const option = await findExisting(driver, '#sendCrashReportsPrivacyOption input[type="checkbox"]', 30000);
    if (await option.isSelected()) throw new Error('Crash reporting is enabled in the privacy dialog');
    const confirm = await findExisting(driver, '.privacy-options-dialog .ui-dialog-buttonpane button', 30000);
    await confirm.click();
    await driver.waitUntil(async () => {
        const settings = await readSettings();
        return settings.firstStartDone === true && settings.sendCrashReports === false;
    }, { timeout: 30000, timeoutMsg: 'Privacy settings were not persisted' });
    emit('EZRA_SMOKE_PASS privacy-confirmed');
    await relaunchAndVerify(driver, async () => {
        await findExisting(driver, '.verse-box[abs-verse-nr="1"]', 120000);
        const privacy = await driver.$('.privacy-options-dialog');
        const settings = await readSettings();
        if (await privacy.isExisting() || settings.firstStartDone !== true || settings.sendCrashReports !== false) {
            throw new Error('Privacy settings did not persist after relaunch');
        }
    }, retry);
    emit('EZRA_SMOKE_PASS privacy-relaunch');
}

async function main(argv) {
    const { values } = parseArgs({ args: argv, options: {
        port: { type: 'string', default: '4723' }, seeded: { type: 'boolean', default: false }
    } });
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Appium port');
    const serial = findEmulator(execFileSync('adb', ['devices'], { encoding: 'utf8' }), process.env.ANDROID_SERIAL);
    const home = path.resolve(process.env.EZRA_APPIUM_HOME || ROOT);
    const fromHome = createRequire(path.join(home, 'package.json'));
    const { remote } = fromHome('webdriverio');
    const mainFile = fromHome.resolve('appium/build/lib/main.js');
    fromHome.resolve('appium-uiautomator2-driver/package.json');
    const output = path.join(ROOT, 'smoke-test-output');
    fs.mkdirSync(output, { recursive: true });
    const log = fs.openSync(path.join(output, 'android-appium.log'), 'w');
    const server = spawn(process.execPath, [mainFile, 'server', '--address', '127.0.0.1', '--port', String(port),
        '--allow-insecure', 'uiautomator2:chromedriver_autodownload'],
    { cwd: home, env: { ...process.env, APPIUM_HOME: home }, stdio: ['ignore', log, log] });
    fs.closeSync(log);
    let driver;
    try {
        await waitForServer(port, server);
        driver = await remote({ hostname: '127.0.0.1', port, path: '/', logLevel: 'error',
            connectionRetryTimeout: 360000, connectionRetryCount: 0,
            capabilities: {
                platformName: 'Android',
                'appium:automationName': 'UiAutomator2',
                'appium:udid': serial,
                'appium:appPackage': PACKAGE,
                'appium:appActivity': '.MainActivity',
                'appium:noReset': true,
                'appium:dontStopAppOnReset': true,
                'appium:recreateChromeDriverSessions': true,
                'appium:newCommandTimeout': 3600,
                'appium:ensureWebviewsHavePages': true,
                'appium:showChromedriverLog': true
            }
        });
        const adb = args => execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60000 });
        let relaunchAttempt = 0;
        const retryRelaunch = action => startAppWithFontProviderRetry(action, () => {
            const marker = `ezra-appium-relaunch-${process.pid}-${++relaunchAttempt}`;
            adb(['shell', 'log', '-t', 'EzraSmoke', marker]);
            return marker;
        }, () => adb(['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash']));
        if (values.seeded) {
            const readSettings = async () => {
                try { return JSON.parse(adb(['exec-out', 'run-as', PACKAGE, 'cat', 'files/ezra/config.json'])); }
                catch (_) { return {}; }
            };
            await verifySeededPrivacy(driver, readSettings, undefined, retryRelaunch);
            for (const file of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
                adb(['shell', 'run-as', PACKAGE, 'test', '-s', `files/ezra/sword/${file}`]);
            }
            console.log('EZRA_SMOKE_PASS kjv-present');
        }
        await verifyVisibleAndRelaunch(driver, undefined, undefined, values.seeded ? prepareSeededChapter : undefined, retryRelaunch);
        checkForCrashes(serial);
        console.log('Android Appium chapter and annotations passed before and after relaunch.');
    } finally {
        if (values.seeded) saveSeededDiagnostics(serial, output);
        if (driver) await driver.deleteSession().catch(() => {});
        server.kill('SIGTERM');
    }
}

if (require.main === module) {
    main(process.argv.slice(2)).catch(error => {
        console.error(error.stack || error.message);
        process.exitCode = 1;
    });
}

module.exports = { findEmulator, checkForCrashes, switchToRelaunchedWebview, prepareSeededChapter, verifyVisibleAndRelaunch, verifySeededPrivacy };