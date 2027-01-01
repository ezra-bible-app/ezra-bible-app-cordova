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
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

test('screenshot sets run only in the manual screenshot workflow', () => {
    const workflows = path.join(__dirname, '../../../.github/workflows');
    const screenshotWorkflow = fs.readFileSync(path.join(workflows, 'screenshots.yml'), 'utf8');
    assert.match(screenshotWorkflow, /on:\n  workflow_dispatch:\n/);
    assert.doesNotMatch(screenshotWorkflow, /^  (push|pull_request|schedule):/m);
    assert.match(screenshotWorkflow, /adb install [^\n]+\.apk\n\s+npm run screenshot:android-set/);
    assert.match(screenshotWorkflow, /npm run screenshot:ios-set/);
    for (const file of ['android-smoke-test.yml', 'ios-smoke-test.yml']) {
        assert.doesNotMatch(fs.readFileSync(path.join(workflows, file), 'utf8'), /npm run screenshot:(android|ios)-set/);
    }
});

test('workflow cleans up only the current run screenshot Simulators', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-ci-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const bin = path.join(directory, 'bin');
    fs.mkdirSync(bin);
    const runId = 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA';
    const localId = 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB';
    const otherId = 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC';
    const derivedData = path.join(directory, 'smoke-test-output/screenshots/derived-data');
    for (const id of [runId, localId, otherId]) fs.mkdirSync(path.join(derivedData, id), { recursive: true });
    for (const name of ['set-ci-42-1-abcd', 'set-ci-43-1-abcd', 'set-local-abcd']) {
        fs.mkdirSync(path.join(derivedData, name), { recursive: true });
    }
    fs.writeFileSync(path.join(bin, 'xcrun'), `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
if (args[1] === 'list') {
    console.log(JSON.stringify({ devices: { runtime: [
        { name: 'Ezra CI screenshots ci-42-1 iPhone', udid: '${runId}', state: 'Booted' },
        { name: 'Ezra screenshots iPhone', udid: '${localId}', state: 'Booted' },
        { name: 'Ezra CI screenshots ci-43-1 iPhone', udid: '${otherId}', state: 'Booted' }
    ] } }));
} else {
    fs.appendFileSync(process.env.TEST_COMMANDS, args.join(' ') + '\\n');
}
`, { mode: 0o755 });
    const workflow = fs.readFileSync(path.join(__dirname, '../../../.github/workflows/screenshots.yml'), 'utf8');
    const match = workflow.match(/      - name: Remove screenshot simulators\n        if: always\(\)\n        run: \|\n((?:          .*\n|\n)+)/);
    assert.ok(match, 'Screenshot cleanup workflow step was not found');
    const script = match[1].replace(/^          /gm, '');
    const commandLog = path.join(directory, 'commands');
    const result = spawnSync('bash', ['-e', '-c', script], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_WORKSPACE: directory,
            EZRA_SCREENSHOT_NAMESPACE: 'ci-42-1', TEST_COMMANDS: commandLog },
        encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readFileSync(commandLog, 'utf8').trim().split('\n'), [
        `simctl shutdown ${runId}`, `simctl delete ${runId}`
    ]);
    assert.equal(fs.existsSync(path.join(derivedData, runId)), false);
    assert.equal(fs.existsSync(path.join(derivedData, localId)), true);
    assert.equal(fs.existsSync(path.join(derivedData, otherId)), true);
    assert.equal(fs.existsSync(path.join(derivedData, 'set-ci-42-1-abcd')), false);
    assert.equal(fs.existsSync(path.join(derivedData, 'set-ci-43-1-abcd')), true);
    assert.equal(fs.existsSync(path.join(derivedData, 'set-local-abcd')), true);
});