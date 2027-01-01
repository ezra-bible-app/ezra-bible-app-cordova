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
const path = require('node:path');
const test = require('node:test');
const { ConfigParser } = require('cordova-common');

test('Android CI bootstrap and Cordova wrapper use the same Gradle version', () => {
    const root = path.resolve(__dirname, '../../..');
    const config = new ConfigParser(path.join(root, 'config.xml'));
    const version = config.getPreference('GradleVersion', 'android');
    assert.equal(version, '8.14.9');
    for (const name of ['android-smoke-test.yml', 'screenshots.yml']) {
        const workflow = fs.readFileSync(path.join(root, '.github/workflows', name), 'utf8');
        assert.ok(workflow.includes(`gradle-version: "${version}"`), `${name} must use Gradle ${version}`);
    }
});