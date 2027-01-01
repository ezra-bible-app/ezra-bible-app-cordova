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
const { selectScreenshot } = require('../../ios/select-smoke-screenshot');

test('selects the requested screenshot instead of unrelated attachments', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const name of ['launch.png', 'first.png', 'other.png']) fs.writeFileSync(path.join(directory, name), name);
  const manifest = [
    { testIdentifier: 'EzraScreenshotUITests/testRenderPassage()', attachments: [
      { suggestedHumanReadableName: 'Ezra app screen_0_AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA.png', exportedFileName: 'launch.png' }
    ] },
    { testIdentifier: 'EzraScreenshotUITests/testCapture()', attachments: [
      { suggestedHumanReadableName: 'Failure screenshot.png', exportedFileName: 'other.png' },
      { suggestedHumanReadableName: 'Ezra app screen_0_BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB.png', exportedFileName: 'first.png' }
    ] }
  ];
  assert.equal(selectScreenshot(manifest, directory, ['testCapture', 'testRenderPassage']), path.join(directory, 'first.png'));
  fs.unlinkSync(path.join(directory, 'first.png'));
  assert.equal(selectScreenshot(manifest, directory, ['testCapture', 'testRenderPassage']), path.join(directory, 'launch.png'));
  fs.unlinkSync(path.join(directory, 'launch.png'));
  assert.throws(() => selectScreenshot(manifest, directory, ['testCapture', 'testRenderPassage']), /No Ezra app screen/);
});

test('rejects malformed or unsafe attachment paths', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => selectScreenshot({}, directory), /Invalid attachment manifest/);
  assert.throws(() => selectScreenshot([{ testIdentifier: 'EzraScreenshotUITests/testCapture()', attachments: [
    { suggestedHumanReadableName: 'Ezra app screen.png', exportedFileName: '../outside.png' }
  ] }], directory, ['testCapture']), /No Ezra app screen/);
});

test('Appium smoke workflow captures the current Simulator screen', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-workflow-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.mkdirSync(path.join(directory, 'bin'));
  fs.writeFileSync(path.join(directory, 'bin/xcrun'), `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
if (args[0] === 'simctl') {
  fs.writeFileSync(args[args.length - 1], 'simulator screenshot');
} else process.exit(1);
`, { mode: 0o755 });
  const workflow = fs.readFileSync(path.join(__dirname, '../../../.github/workflows/ios-smoke-test.yml'), 'utf8');
  const match = workflow.match(/      - name: Export test screenshot\n        if: always\(\)\n        run: \|\n((?:          .*\n|\n)+)/);
  assert.ok(match, 'Screenshot export workflow step was not found');
  const script = match[1].replace(/^          /gm, '');
  const environment = { ...process.env, PATH: `${path.join(directory, 'bin')}:${process.env.PATH}`,
    RUNNER_TEMP: directory, GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '1', IOS_UDID: 'test-simulator' };
  const destination = path.join(directory, 'smoke-test-output/screenshot.png');
  const result = spawnSync('bash', ['-e', '-c', script], { cwd: directory, env: environment, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(destination, 'utf8'), 'simulator screenshot');
});