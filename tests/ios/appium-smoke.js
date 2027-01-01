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

const { spawn } = require('child_process');
const { remote } = require('webdriverio');
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { switchToWebview } = require('../shared/appium-context');
const { checkChapter, checkAnnotations } = require('../shared/appium-assertions');
const { dataDirectory } = require('../../scripts/ios/prepare-smoke');

const ROOT = path.resolve(__dirname, '../..');
const BUNDLE_ID = 'net.ezrabibleapp.cordova';

async function waitForServer(port, timeoutMs = 120000, appium, logFile) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (appium.exitCode !== null) {
            let tail = '';
            try { tail = fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-40).join('\n'); } catch (_) {}
            throw new Error(`Appium server exited before readiness (code ${appium.exitCode})\n${tail}`);
        }
        try {
            const response = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(2000) });
            if (response.ok) return;
        } catch (_) {}
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    let tail = '';
    try { tail = fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-40).join('\n'); } catch (_) {}
    throw new Error(`Appium server did not become ready\n${tail}`);
}

async function findExisting(driver, selector, timeoutMs = 60000) {
    await driver.waitUntil(async () => {
        const element = await driver.$(selector);
        return await element.isExisting();
    }, { timeout: timeoutMs, timeoutMsg: `Timed out waiting for ${selector}` });
    return await driver.$(selector);
}

async function waitForVerse(driver, verse, timeoutMs = 120000) {
    return await findExisting(driver, `.verse-box[abs-verse-nr="${verse}"]`, timeoutMs);
}

async function waitForPrivacySettings(directory, timeoutMs = 30000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const settings = JSON.parse(fs.readFileSync(path.join(directory, 'config.json'), 'utf8'));
            if (settings.firstStartDone === true && settings.sendCrashReports === false) return;
        } catch (_) {}
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error('Privacy confirmation or disabled crash reporting was not persisted');
}

function verifyKjvFiles(directory) {
    const sword = path.join(directory, '.sword');
    for (const relativePath of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
        const file = path.join(sword, relativePath);
        if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size === 0) {
            throw new Error(`Missing or empty KJV module file: ${relativePath}`);
        }
    }
}

async function run(argv) {
    const { values } = parseArgs({ args: argv, options: {
        udid: { type: 'string' }, app: { type: 'string' }, port: { type: 'string', default: '4723' }
    } });
    if (!values.udid) throw new Error('--udid is required');
    if (!values.app) throw new Error('--app is required');

    const port = Number(values.port);
    fs.mkdirSync(path.join(ROOT, 'smoke-test-output'), { recursive: true });
    const appiumHome = process.env.EZRA_APPIUM_HOME ? path.resolve(process.env.EZRA_APPIUM_HOME) : ROOT;
    for (const required of [
        'node_modules/appium/build/lib/main.js',
        'node_modules/appium-xcuitest-driver/package.json',
        'node_modules/yaml/dist/doc/directives.js'
    ]) {
        if (!fs.existsSync(path.join(appiumHome, required))) {
            throw new Error(`Incomplete Appium installation: missing ${required}`);
        }
    }
    const log = fs.openSync(path.join(ROOT, 'smoke-test-output/appium.log'), 'a');
    const appium = spawn(process.execPath, [path.join(appiumHome, 'node_modules/appium/build/lib/main.js'),
        'server', '--address', '127.0.0.1', '--port', String(port), '--base-path', '/'],
        { cwd: appiumHome, env: { ...process.env, APPIUM_HOME: appiumHome }, stdio: ['ignore', log, log] });

    let driver;
    try {
        await waitForServer(port, 120000, appium, path.join(ROOT, 'smoke-test-output/appium.log'));
        driver = await remote({
            protocol: 'http', hostname: '127.0.0.1', port, path: '/', logLevel: 'error',
            connectionRetryTimeout: 360000, connectionRetryCount: 0,
            capabilities: {
                platformName: 'iOS',
                'appium:automationName': 'XCUITest',
                'appium:udid': values.udid,
                'appium:app': path.resolve(values.app),
                'appium:bundleId': BUNDLE_ID,
                'appium:noReset': true,
                'appium:fullReset': false,
                'appium:showXcodeLog': true,
                'appium:wdaLaunchTimeout': 240000,
                'appium:wdaStartupRetries': 1,
                'appium:newCommandTimeout': 3600,
                'appium:autoDismissAlerts': false,
                'appium:autoAcceptAlerts': false,
                'appium:webviewConnectTimeout': 240000,
                'appium:webviewConnectRetries': 12,
                'appium:enableWebInspector': true,
                'appium:includeSafariInWebviews': false
            }
        });

        await switchToWebview(driver);
        await findExisting(driver, '.privacy-options-dialog', 300000);
        console.log('EZRA_SMOKE_PASS startup');

        const crashReports = await findExisting(driver, '#sendCrashReportsPrivacyOption input[type="checkbox"]', 30000);
        if (await crashReports.isSelected()) throw new Error('Crash reporting is enabled in the privacy dialog');
        const privacyButton = await findExisting(driver, '.privacy-options-dialog .ui-dialog-buttonpane button', 30000);
        await privacyButton.click();
        const data = dataDirectory(values.udid);
        await waitForPrivacySettings(data);
        console.log('EZRA_SMOKE_PASS privacy-confirmed');

        await driver.executeScript('mobile: terminateApp', [{ bundleId: BUNDLE_ID }]);
        await driver.executeScript('mobile: activateApp', [{ bundleId: BUNDLE_ID }]);
        await switchToWebview(driver);
        await waitForVerse(driver, 1, 120000);

        const privacyAfterRelaunch = await driver.$('.privacy-options-dialog');
        if (await privacyAfterRelaunch.isExisting()) {
            throw new Error('Privacy options reappeared after confirmation');
        }
        await waitForPrivacySettings(data);
        console.log('EZRA_SMOKE_PASS privacy-relaunch');

        verifyKjvFiles(data);
        console.log('EZRA_SMOKE_PASS kjv-present');
        await checkChapter(driver);
        console.log('EZRA_SMOKE_PASS john-1');

        await checkAnnotations(driver);
        console.log('EZRA_SMOKE_PASS annotations-visible');

        await driver.executeScript('mobile: terminateApp', [{ bundleId: BUNDLE_ID }]);
        await driver.executeScript('mobile: activateApp', [{ bundleId: BUNDLE_ID }]);
        await switchToWebview(driver);
        await waitForVerse(driver, 1, 120000);

        await checkAnnotations(driver);
        console.log('EZRA_SMOKE_PASS annotations-relaunch');
    } finally {
        if (driver) await driver.deleteSession().catch(() => {});
        appium.kill('SIGTERM');
    }
}

if (require.main === module) {
    run(process.argv.slice(2)).catch(error => {
        console.error(error.stack || error.message);
        process.exitCode = 1;
    });
}

module.exports = { waitForServer, switchToWebview, findExisting, waitForVerse, waitForPrivacySettings, verifyKjvFiles };
