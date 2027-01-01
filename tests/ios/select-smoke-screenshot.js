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

const fs = require('fs');
const path = require('path');

const preferredTests = ['testFirstLaunchReachesPrivacyOptions', 'testCordovaWebViewLaunches'];

function selectScreenshot(manifest, directory, testNames = preferredTests) {
  if (!Array.isArray(manifest)) throw new Error('Invalid attachment manifest');
  for (const testName of testNames) {
    const matches = manifest.filter(test =>
      typeof test.testIdentifier === 'string' &&
      new RegExp(`(?:^|/)${testName}\\(\\)$`).test(test.testIdentifier));
    for (const test of matches.reverse()) {
      if (!Array.isArray(test.attachments)) continue;
      for (const attachment of [...test.attachments].reverse()) {
        const name = attachment.suggestedHumanReadableName;
        const exported = attachment.exportedFileName;
        if (typeof name !== 'string' || !/^Ezra app screen(?:_\d+_[0-9a-f-]+)?\.png$/i.test(name) ||
            typeof exported !== 'string' || path.basename(exported) !== exported || !/\.png$/i.test(exported)) continue;
        const source = path.join(directory, exported);
        if (fs.existsSync(source) && fs.statSync(source).isFile()) return source;
      }
    }
  }
  throw new Error('No Ezra app screen attachment found for the iOS smoke tests');
}

if (require.main === module) {
  try {
    const [directory, destination] = process.argv.slice(2);
    if (!directory || !destination) throw new Error('Usage: node tests/ios/select-smoke-screenshot.js <attachments-directory> <destination>');
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
    const source = selectScreenshot(manifest, directory);
    fs.copyFileSync(source, destination);
    console.log(`Using XCTest screenshot: ${path.basename(source)}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { selectScreenshot };