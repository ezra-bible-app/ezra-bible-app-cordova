const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { findEmulator, checkForCrashes, verifyVisibleAndRelaunch, verifySeededPrivacy } = require('../../android/appium-smoke');
const { verifyResults } = require('../../smoke-contract');
const contract = require('../../scenarios.json');

test('Android Appium accepts only a running emulator', () => {
    const devices = 'List of devices attached\nemulator-5554\tdevice\nphone123\tdevice\n';
    assert.equal(findEmulator(devices), 'emulator-5554');
    assert.throws(() => findEmulator(devices, 'phone123'), /Not a running emulator/);
    assert.throws(() => findEmulator(devices + 'emulator-5556\tdevice\n'), /exactly one/);
});

test('Android Appium checks crash logs after relaunch', () => {
    let argumentsSeen;
    checkForCrashes('emulator-5554', (command, args) => { argumentsSeen = [command, ...args]; return 'other package'; });
    assert.deepEqual(argumentsSeen, ['adb', '-s', 'emulator-5554', 'logcat', '-b', 'crash', '-d']);
    assert.throws(() => checkForCrashes('emulator-5554', () => 'net.ezrabibleapp.cordova crash'), /app crashed/);
});

test('seeded privacy flow checks settings before and after relaunch', async () => {
    const markers = [];
    let confirmed = false;
    const driver = {
        getContexts: async () => ['NATIVE_APP', 'WEBVIEW_test'],
        switchContext: async () => {},
        executeScript: async () => {},
        waitUntil: async callback => assert.equal(await callback(), true),
        $: async selector => ({
            isExisting: async () => selector !== '.privacy-options-dialog' || !confirmed,
            isSelected: async () => false,
            click: async () => { confirmed = true; }
        })
    };
    const readSettings = async () => ({ firstStartDone: confirmed, sendCrashReports: false });
    await verifySeededPrivacy(driver, readSettings, marker => markers.push(marker));
    assert.deepEqual(markers, ['EZRA_SMOKE_PASS startup', 'EZRA_SMOKE_PASS privacy-confirmed', 'EZRA_SMOKE_PASS privacy-relaunch']);
    confirmed = false;
    driver.$ = async () => ({ isExisting: async () => true, isSelected: async () => true });
    await assert.rejects(verifySeededPrivacy(driver, readSettings, () => {}), /Crash reporting is enabled/);
});

test('Android Appium checks the fixture on both sides of a relaunch', async () => {
    const calls = [];
    const driver = {
        getContexts: async () => ['NATIVE_APP', 'WEBVIEW_net.ezrabibleapp.cordova'],
        switchContext: async context => calls.push(context),
        executeScript: async command => calls.push(command)
    };
    const checks = { checkChapter: async () => calls.push('chapter'), checkAnnotations: async () => calls.push('annotations') };
    await verifyVisibleAndRelaunch(driver, checks, marker => calls.push(marker));
    assert.deepEqual(calls, ['WEBVIEW_net.ezrabibleapp.cordova', 'chapter', 'EZRA_SMOKE_PASS john-1',
        'annotations', 'EZRA_SMOKE_PASS annotations-visible', 'NATIVE_APP', 'mobile: terminateApp',
        'mobile: activateApp', 'WEBVIEW_net.ezrabibleapp.cordova', 'chapter', 'annotations',
        'EZRA_SMOKE_PASS annotations-relaunch']);
});

test('Appium failure cannot satisfy the Android smoke contract', async () => {
    const markers = ['startup', 'privacy-confirmed', 'privacy-relaunch', 'kjv-present']
        .map(id => `EZRA_SMOKE_PASS ${id}`);
    let annotationChecks = 0;
    const driver = {
        getContexts: async () => ['NATIVE_APP', 'WEBVIEW_test'],
        switchContext: async () => {},
        executeScript: async () => {}
    };
    const checks = {
        checkChapter: async () => {},
        checkAnnotations: async () => {
            if (++annotationChecks === 2) throw new Error('missing persisted note');
        }
    };
    await assert.rejects(verifyVisibleAndRelaunch(driver, checks, marker => markers.push(marker)), /missing persisted note/);
    assert.throws(() => verifyResults(contract, 'android', markers.join('\n')), /annotations-relaunch/);
    checks.checkAnnotations = async () => {};
    const successful = markers.slice(0, 4);
    await verifyVisibleAndRelaunch(driver, checks, marker => successful.push(marker));
    assert.equal(verifyResults(contract, 'android', successful.join('\n')).passed.length, 7);
});

test('Android CI supports integration and preseeded modes before verifying the contract', () => {
    const root = path.resolve(__dirname, '../../..');
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/android-smoke-test.yml'), 'utf8');
    const existing = workflow.indexOf('node tests/android/smoke-test.js');
    const contract = workflow.indexOf('node tests/smoke-contract.js android');
    const appium = workflow.indexOf('npm run smoke:android:appium', existing);
    assert.ok(existing >= 0 && existing < appium && appium < contract);
    assert.match(workflow, /smoke:android:preseed/);
    assert.match(workflow, /smoke:android:appium -- --seeded/);
    assert.match(workflow, /default: integration/);
    assert.match(workflow, /appium-uiautomator2-driver@5\.0\.7/);
});