const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { parseArgs } = require('node:util');
const { switchToWebview } = require('../shared/appium-context');
const { checkChapter, checkAnnotations } = require('../shared/appium-assertions');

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

async function verifyVisibleAndRelaunch(driver, checks = { checkChapter, checkAnnotations }, emit = console.log) {
    await switchToWebview(driver);
    await checks.checkChapter(driver);
    emit('EZRA_SMOKE_PASS john-1');
    await checks.checkAnnotations(driver);
    emit('EZRA_SMOKE_PASS annotations-visible');
    await driver.switchContext('NATIVE_APP');
    await driver.executeScript('mobile: terminateApp', [{ appId: PACKAGE }]);
    await driver.executeScript('mobile: activateApp', [{ appId: PACKAGE }]);
    await switchToWebview(driver);
    await checks.checkChapter(driver);
    await checks.checkAnnotations(driver);
    emit('EZRA_SMOKE_PASS annotations-relaunch');
}

async function main(argv) {
    const { values } = parseArgs({ args: argv, options: {
        port: { type: 'string', default: '4723' }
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
                'appium:newCommandTimeout': 3600,
                'appium:ensureWebviewsHavePages': true,
                'appium:showChromedriverLog': true
            }
        });
        await verifyVisibleAndRelaunch(driver);
        checkForCrashes(serial);
        console.log('Android Appium chapter and annotations passed before and after relaunch.');
    } finally {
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

module.exports = { findEmulator, checkForCrashes, verifyVisibleAndRelaunch };