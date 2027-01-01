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
const os = require('node:os');
const { switchToWebview, findExisting, waitForVerse, waitForPrivacySettings, verifyKjvFiles } = require('../../ios/appium-smoke');

test('iOS smoke checks persisted privacy settings and module data', async context => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-ios-smoke-unit-'));
    context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(path.join(directory, 'config.json'), JSON.stringify({ firstStartDone: true, sendCrashReports: false }));
    await waitForPrivacySettings(directory, 1000);
    fs.writeFileSync(path.join(directory, 'config.json'), JSON.stringify({ firstStartDone: true, sendCrashReports: true }));
    await assert.rejects(waitForPrivacySettings(directory, 1), /not persisted/);
    assert.throws(() => verifyKjvFiles(directory), /Missing or empty/);
    for (const relativePath of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
        const file = path.join(directory, '.sword', relativePath);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, 'fixture');
    }
    verifyKjvFiles(directory);
});

test('Appium smoke runner selects a WebView context', async () => {
    let context;
    const driver = {
        getContexts: async () => ['NATIVE_APP', 'WEBVIEW_123'],
        switchContext: async value => { context = value; }
    };
    assert.equal(await switchToWebview(driver), 'WEBVIEW_123');
    assert.equal(context, 'WEBVIEW_123');
});

test('Appium smoke runner uses element existence waits', async () => {
    let checks = 0;
    const element = { isExisting: async () => ++checks > 1 };
    const driver = {
        $: async () => element,
        pause: async () => {},
        waitUntil: async callback => {
            for (let i = 0; i < 3; i++) {
                if (await callback()) return;
            }
            throw new Error('mock wait failure');
        }
    };
    assert.equal(await findExisting(driver, '.privacy-options-dialog', 100), element);
});

test('Appium smoke runner waits for verse boxes', async () => {
    const element = { isExisting: async () => true };
    const driver = {
        $: async () => element,
        waitUntil: async callback => {
            for (let i = 0; i < 3; i++) {
                if (await callback()) return;
            }
            throw new Error('mock wait failure');
        }
    };
    assert.equal(await waitForVerse(driver, 1, 100), element);
});

test('iOS workflow uses lockless install and verifies Appium packages', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const root = path.resolve(__dirname, '../../..');
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/ios-smoke-test.yml'), 'utf8');
    assert.match(workflow, /npm install --ignore-scripts --no-package-lock/);
    assert.match(workflow, /yaml\/dist\/doc\/directives\.js/);
    assert.match(workflow, /ezra-appium/);
    assert.match(workflow, /EZRA_APPIUM_HOME/);
    assert.match(workflow, /export APPIUM_HOME="\$PWD"/);
    assert.match(workflow, /npx appium driver list --installed/);
    assert.match(workflow, /PrivateHeaders\/XCTest\/_XCTestSuiteImplementation\.h/);
    assert.match(workflow, /appium-xcuitest-driver\/package\.json/);
});

test('Appium server uses the dedicated home for driver discovery', () => {
    const root = path.resolve(__dirname, '../../..');
    const runner = fs.readFileSync(path.join(root, 'tests/ios/appium-smoke.js'), 'utf8');
    assert.match(runner, /cwd:\s*appiumHome/);
    assert.match(runner, /APPIUM_HOME:\s*appiumHome/);
});

test('iOS workflow and package configure Appium smoke runner', () => {
    const root = path.resolve(__dirname, '../../..');
    const workflow = fs.readFileSync(path.join(root, '.github/workflows/ios-smoke-test.yml'), 'utf8');
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.match(workflow, /Run iOS Appium smoke test/);
    assert.match(workflow, /smoke:ios:appium/);
    assert.equal(packageJson.scripts['smoke:ios:appium'], 'node tests/ios/appium-smoke.js');
});
