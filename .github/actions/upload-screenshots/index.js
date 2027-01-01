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

const fs = require('node:fs');
const path = require('node:path');

function findScreenshots(directory) {
    if (!fs.existsSync(directory)) return [];
    const files = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...findScreenshots(file));
        else if (entry.isFile() && entry.name.endsWith('.png')) files.push(file);
    }
    return files.sort();
}

async function uploadScreenshots(directory, client) {
    const files = findScreenshots(directory);
    const names = new Set();
    for (const file of files) {
        const name = path.basename(file);
        if (names.has(name)) throw new Error(`Duplicate screenshot artifact name: ${name}`);
        names.add(name);
    }

    const failures = [];
    for (const file of files) {
        const name = path.basename(file);
        try {
            await client.uploadArtifact(name, [file], path.dirname(file), { skipArchive: true });
        } catch (error) {
            failures.push(`${name}: ${error.message}`);
        }
    }
    if (failures.length) throw new Error(`Screenshot uploads failed:\n${failures.join('\n')}`);
    console.log(`Uploaded ${files.length} screenshot artifacts`);
}

if (require.main === module) {
    (async () => {
        const directory = process.env.INPUT_PATH;
        if (!directory) throw new Error('Screenshot path is required');
        const { DefaultArtifactClient } = await import('@actions/artifact');
        await uploadScreenshots(path.resolve(directory), new DefaultArtifactClient());
    })().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}

module.exports = { findScreenshots, uploadScreenshots };