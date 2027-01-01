const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { findEmulator, verifyVisibleAndRelaunch } = require('../../android/appium-smoke');

test('Android Appium accepts only a running emulator', () => {
    const devices = 'List of devices attached\nemulator-5554\tdevice\nphone123\tdevice\n';
    assert.equal(findEmulator(devices), 'emulator-5554');
    assert.throws(() => findEmulator(devices, 'phone123'), /Not a running emulator/);
    assert.throws(() => findEmulator(devices + 'emulator-5556\tdevice\n'), /exactly one/);
});

test('Android Appium checks the fixture on both sides of a relaunch', async () => {
    const calls = [];
    const driver = {
        getContexts: async () => ['NATIVE_APP', 'WEBVIEW_net.ezrabibleapp.cordova'],
        switchContext: async context => calls.push(context),
        executeScript: async command => calls.push(command)
    };
    await verifyVisibleAndRelaunch(driver, async () => calls.push('check'));
    assert.deepEqual(calls, ['WEBVIEW_net.ezrabibleapp.cordova', 'check', 'NATIVE_APP',
        'mobile: terminateApp', 'mobile: activateApp', 'WEBVIEW_net.ezrabibleapp.cordova', 'check']);
});

test('Android CI runs the existing contract before the additional Appium check', () => {
    const root = path.resolve(__dirname, '../../..');
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/android-smoke-test.yml'), 'utf8');
    const existing = workflow.indexOf('node tests/android/smoke-test.js');
    const contract = workflow.indexOf('node tests/smoke-contract.js android');
    const appium = workflow.indexOf('npm run smoke:android:appium');
    assert.ok(existing >= 0 && existing < contract && contract < appium);
    assert.match(workflow, /appium-uiautomator2-driver@5\.0\.7/);
});