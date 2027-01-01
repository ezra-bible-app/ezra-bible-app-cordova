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
const test = require('node:test');
const { findScreenshots, uploadScreenshots } = require('../../../.github/actions/upload-screenshots');

test('both screenshot jobs use the individual screenshot artifact action', () => {
    const workflow = fs.readFileSync(path.join(__dirname, '../../../.github/workflows/screenshots.yml'), 'utf8');
    for (const [platform, label] of [['android', 'Android'], ['ios', 'iOS']]) {
        const job = workflow.split(`  ${platform}:\n`)[1]?.split(/^  \w+:\n/m)[0];
        assert.ok(job, `${platform} screenshot job is missing`);
        const upload = job.match(new RegExp(`      - name: Upload ${label} screenshot set\\n((?:        .*\\n|\\n)+)`));
        assert.ok(upload, `${platform} screenshot upload step is missing`);
        assert.match(upload[1], /if: .*always\(\).*steps\.screenshot_artifacts\.outcome == 'success'/);
        assert.match(upload[1], /uses: \.\/\.github\/actions\/upload-screenshots/);
        assert.match(job, /npm install --prefix \.github\/actions\/upload-screenshots/);
    }
});

test('uploads every screenshot separately without archiving', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-artifacts-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const nested = path.join(directory, 'run');
    fs.mkdirSync(nested);
    for (const name of ['phone.png', 'tablet.png', 'capture.log']) fs.writeFileSync(path.join(nested, name), name);
    const uploads = [];
    await uploadScreenshots(directory, { uploadArtifact: async (...args) => uploads.push(args) });
    assert.deepEqual(uploads, ['phone.png', 'tablet.png'].map(name =>
        [name, [path.join(nested, name)], nested, { skipArchive: true }]));
    assert.deepEqual(findScreenshots(path.join(directory, 'missing')), []);
});

test('rejects duplicate artifact names before uploading', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-artifacts-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    for (const run of ['first', 'second']) {
        fs.mkdirSync(path.join(directory, run));
        fs.writeFileSync(path.join(directory, run, 'same.png'), run);
    }
    let uploads = 0;
    await assert.rejects(uploadScreenshots(directory, { uploadArtifact: async () => { uploads++; } }), /Duplicate screenshot artifact name/);
    assert.equal(uploads, 0);
});

test('attempts remaining uploads after an error and reports the failure', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-artifacts-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    for (const name of ['first.png', 'second.png']) fs.writeFileSync(path.join(directory, name), name);
    const attempted = [];
    await assert.rejects(uploadScreenshots(directory, { uploadArtifact: async name => {
        attempted.push(name);
        if (name === 'first.png') throw new Error('upload failed');
    } }), /first\.png: upload failed/);
    assert.deepEqual(attempted, ['first.png', 'second.png']);
});