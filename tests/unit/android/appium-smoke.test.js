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

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { findEmulator, checkForCrashes, switchToRelaunchedWebview, prepareSeededChapter, verifyVisibleAndRelaunch, verifySeededPrivacy } = require('../../android/appium-smoke');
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

test('Android Appium discards Chromedriver sessions when leaving WebView context', () => {
    const runner = fs.readFileSync(path.resolve(__dirname, '../../android/appium-smoke.js'), 'utf8');
    assert.match(runner, /'appium:recreateChromeDriverSessions':\s*true/);
});

test('seeded Android closes the module assistant or proceeds when the chapter is visible', async () => {
    let closed = 0;
    let assistantVisible = true;
    const driver = {
        waitUntil: async callback => assert.equal(await callback(), true),
        $: async selector => {
            assert.equal(selector, '.module-assistant-dialog .ui-dialog-titlebar-close');
            return { isExisting: async () => true, isDisplayed: async () => assistantVisible,
                click: async () => { closed++; assistantVisible = false; } };
        },
        $$: async () => [{ getText: async () => contract.chapterFixture.verseText }]
    };
    await prepareSeededChapter(driver);
    await prepareSeededChapter(driver);
    assert.equal(closed, 1);
});

test('seeded Android preparation does not pass when neither assistant nor chapter is visible', async () => {
    const driver = {
        waitUntil: async callback => { if (!await callback()) throw new Error('timed out'); },
        $: async () => ({ isExisting: async () => false }),
        $$: async () => [{ getText: async () => '' }]
    };
    await assert.rejects(prepareSeededChapter(driver), /timed out/);
});

test('assistant preparation failure does not emit a chapter marker', async () => {
    const markers = [];
    const driver = { getContexts: async () => ['NATIVE_APP', 'WEBVIEW_test'], switchContext: async () => {} };
    await assert.rejects(verifyVisibleAndRelaunch(driver, undefined, marker => markers.push(marker),
        async () => { throw new Error('assistant close failed'); }), /assistant close failed/);
    assert.deepEqual(markers, []);
});

test('Android retries only the empty alert seen while attaching after relaunch', async () => {
    const emptyAlert = new Error('WebDriverError: unexpected alert open: {Alert text : }');
    let attempts = 0;
    let pauses = 0;
    const driver = { pause: async () => { pauses++; } };
    const context = await switchToRelaunchedWebview(driver, async () => {
        if (++attempts < 3) throw emptyAlert;
        return 'WEBVIEW_test';
    });
    assert.equal(context, 'WEBVIEW_test');
    assert.equal(attempts, 3);
    assert.equal(pauses, 2);

    attempts = 0;
    await assert.rejects(switchToRelaunchedWebview(driver, async () => {
        attempts++;
        throw emptyAlert;
    }), error => error === emptyAlert);
    assert.equal(attempts, 5);

    for (const error of [new Error('unexpected alert open: {Alert text : warning}'), new Error('connection failed')]) {
        attempts = 0;
        await assert.rejects(switchToRelaunchedWebview(driver, async () => { attempts++; throw error; }), result => result === error);
        assert.equal(attempts, 1);
    }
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
    await verifyVisibleAndRelaunch(driver, checks, marker => calls.push(marker), async () => calls.push('prepare'));
    assert.deepEqual(calls, ['WEBVIEW_net.ezrabibleapp.cordova', 'prepare', 'chapter', 'EZRA_SMOKE_PASS john-1',
        'annotations', 'EZRA_SMOKE_PASS annotations-visible', 'NATIVE_APP', 'mobile: terminateApp',
        'mobile: activateApp', 'WEBVIEW_net.ezrabibleapp.cordova', 'prepare', 'chapter', 'annotations',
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
    assert.match(workflow, /default: preseeded/);
    assert.match(workflow, /inputs\.smoke_mode \|\| 'preseeded'/);
    assert.match(workflow, /appium-uiautomator2-driver@5\.0\.7/);
});

test('Android CI retries only the observed netmask tarball 404', context => {
    const os = require('node:os');
    const { spawnSync } = require('node:child_process');
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-npm-retry-test-'));
    context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const bin = path.join(directory, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh
if [ "$1" = "install" ]; then exit 0; fi
echo install >> "$TEST_CALLS"
count=$(wc -l < "$TEST_CALLS")
if [ "$count" -eq 1 ]; then
  echo "$TEST_FAILURE" >&2
  exit 1
fi
exit "$TEST_RETRY_EXIT"
`, { mode: 0o755 });
    const root = path.resolve(__dirname, '../../..');
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/android-smoke-test.yml'), 'utf8');
    const match = workflow.match(/      - name: Install Cordova and app dependencies\n        run: \|\n((?:          .*\n|\n)+)/);
    assert.ok(match, 'Dependency installation step not found');
    const script = match[1].replace(/^          /gm, '');
    const calls = path.join(directory, 'calls');
    const run = (failure, retryExit = '0') => {
        fs.writeFileSync(calls, '');
        const result = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: {
            ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: directory,
            TEST_CALLS: calls, TEST_FAILURE: failure, TEST_RETRY_EXIT: retryExit
        } });
        return { result, calls: fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).length };
    };
    const missingTarball = 'npm error 404 Not Found - GET https://registry.npmjs.org/netmask/-/netmask-2.1.4.tgz - Not found';
    const recovered = run(missingTarball);
    assert.equal(recovered.result.status, 0, recovered.result.stderr);
    assert.equal(recovered.calls, 2);
    const unrelated = run('npm error E404 another package');
    assert.notEqual(unrelated.result.status, 0);
    assert.equal(unrelated.calls, 1);
    const retryFailed = run(missingTarball, '1');
    assert.notEqual(retryFailed.result.status, 0);
    assert.equal(retryFailed.calls, 2);
});