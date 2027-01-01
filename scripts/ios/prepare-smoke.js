#!/usr/bin/env node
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

const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');

const ROOT = path.resolve(__dirname, '../..');
const BUNDLE_ID = 'net.ezrabibleapp.cordova';
const KJV_URL = 'https://www.crosswire.org/ftpmirror/pub/sword/packages/rawzip/KJV.zip';

function simctl(...args) {
    return execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' }).trim();
}

function readJson(file, fallback) {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
}

function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, '\t'));
}

function sqlString(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

function buildSmokeSeedSql(date = new Date()) {
    const now = sqlString(date.toISOString().replace('T', ' ').replace('Z', ' +00:00'));
    const johnId = 43;
    // Ezra renders KJV John 1 with chapter-relative English verse IDs.
    // These are verse numbers 1–3, not global absolute Bible verse numbers.
    const verses = [
        { verse: 1, absolute: 1, tags: ['Smoke test: Word'], note: 'Smoke test note on John 1:1' },
        { verse: 2, absolute: 2, tags: ['Smoke test: Word', 'Smoke test: Life'], note: null },
        { verse: 3, absolute: 3, tags: ['Smoke test: Life', 'Smoke test: Light'], note: 'Smoke test note on John 1:3' }
    ];
    const tags = ['Smoke test: Word', 'Smoke test: Life', 'Smoke test: Light'];
    const sql = ['BEGIN;',
        'DELETE FROM VerseTags;', 'DELETE FROM TagGroupMembers;', 'DELETE FROM Notes;', 'DELETE FROM VerseReferences;', 'DELETE FROM Tags;'];
    tags.forEach((tag, index) => sql.push(
        `INSERT INTO Tags (id, title, bibleBookId, createdAt, updatedAt) VALUES (${index + 1}, ${sqlString(tag)}, ${johnId}, ${now}, ${now});`));
    verses.forEach((entry, index) => {
        const referenceId = index + 1;
        sql.push(`INSERT INTO VerseReferences (id, bibleBookId, chapter, verseNr, absoluteVerseNrEng, absoluteVerseNrHeb) VALUES (${referenceId}, ${johnId}, 1, ${entry.verse}, ${entry.absolute}, ${entry.absolute});`);
        entry.tags.forEach(tag => {
            const tagId = tags.indexOf(tag) + 1;
            sql.push(`INSERT INTO VerseTags (verseReferenceId, tagId, createdAt, updatedAt) VALUES (${referenceId}, ${tagId}, ${now}, ${now});`);
        });
        if (entry.note) {
            sql.push(`INSERT INTO Notes (verseReferenceId, text, noteFileId, createdAt, updatedAt) VALUES (${referenceId}, ${sqlString(entry.note)}, NULL, ${now}, ${now});`);
        }
    });
    sql.push('COMMIT;');
    return sql.join('\n');
}

function dataDirectory(udid) {
    return path.join(simctl('get_app_container', udid, BUNDLE_ID, 'data'), 'Documents', 'ezra');
}

function findAppBundle(requested) {
    if (requested && fs.existsSync(requested)) return path.resolve(requested);
    if (process.env.IOS_APP && fs.existsSync(process.env.IOS_APP)) return path.resolve(process.env.IOS_APP);
    const candidates = [
        path.join(ROOT, 'platforms/ios/build/Debug-iphonesimulator'),
        path.join(ROOT, 'platforms/ios/build')
    ];
    for (const candidate of candidates) {
        if (!fs.existsSync(candidate)) continue;
        const found = execFileSync('find', [candidate, '-type', 'd', '-name', '*.app'], { encoding: 'utf8' })
            .trim().split('\n').filter(Boolean).find(file => fs.existsSync(path.join(file, 'Info.plist')));
        if (found) return path.resolve(found);
    }
    throw new Error('No iOS app bundle found');
}

function ensureDatabase(udid, appBundle) {
    const directory = dataDirectory(udid);
    const database = path.join(directory, 'ezra.sqlite');
    fs.mkdirSync(directory, { recursive: true });
    for (const suffix of ['-journal', '-wal', '-shm']) fs.rmSync(database + suffix, { force: true });
    fs.copyFileSync(path.join(appBundle, 'www/nodejs-project/ezra.sqlite'), database);
}

function ensureKjvModule(udid, cacheDirectory) {
    const cacheSword = path.join(cacheDirectory, '.sword');
    if (!fs.existsSync(path.join(cacheSword, 'mods.d/kjv.conf'))) {
        fs.mkdirSync(cacheSword, { recursive: true });
        const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-kjv-'));
        const archive = path.join(tempDirectory, 'KJV.zip');
        execFileSync('curl', ['-fL', '--retry', '3', '-o', archive, KJV_URL], { stdio: 'inherit' });
        execFileSync('unzip', ['-q', archive, '-d', cacheSword], { stdio: 'inherit' });
        fs.rmSync(tempDirectory, { recursive: true, force: true });
    }
    if (!fs.existsSync(path.join(cacheSword, 'mods.d/kjv.conf'))) {
        throw new Error('KJV SWORD module cache is missing mods.d/kjv.conf');
    }
    const sword = path.join(dataDirectory(udid), '.sword');
    fs.rmSync(sword, { recursive: true, force: true });
    fs.cpSync(cacheSword, sword, { recursive: true });
}

function buildSmokeChapterHtml() {
    const verseText = {
        1: 'In the beginning was the Word, and the Word was with God, and the Word was God.',
        2: 'The same was in the beginning with God.',
        3: 'All things were made by him; and without him was not any thing made that was made.'
    };
    const verseTags = {
        1: ['Smoke test: Word'],
        2: ['Smoke test: Word', 'Smoke test: Life'],
        3: ['Smoke test: Life', 'Smoke test: Light']
    };
    const verseNotes = {
        1: 'Smoke test note on John 1:1',
        3: 'Smoke test note on John 1:3'
    };
    let html = '';
    for (let verse = 1; verse <= 51; verse++) {
        const text = verseText[verse] || `Verse ${verse}`;
        const tags = (verseTags[verse] || []).map(title => `<div class="tag"><span>${title}</span></div>`).join('');
        const note = verseNotes[verse] ? `<div class="verse-notes"><div class="verse-notes-text">${verseNotes[verse]}</div></div>` : '';
        html += `<div class="verse-box verse-nr-${verse}" abs-verse-nr="${verse}" verse-bible-book-short="John"><a class="nav" name="verse-list-tabs-1 John 1:${verse}"></a><div class="verse-reference"><div class="verse-reference-content">1:${verse}</div></div><div class="verse-content"><div class="verse-text-and-tags"><div class="tag-box">${tags}</div><div class="verse-text-container"><div class="verse-text first-bible-text">${text}</div></div>${note}</div></div></div>`;
    }
    return html;
}

function main(argv) {
    const { values } = parseArgs({ args: argv, options: {
        udid: { type: 'string' }, app: { type: 'string' },
        'module-cache': { type: 'string', default: path.join(ROOT, 'smoke-test-output/ios-smoke-kjv') }
    } });
    if (!values.udid) throw new Error('--udid is required');
    const appBundle = findAppBundle(values.app);
    simctl('install', values.udid, appBundle);
    ensureDatabase(values.udid, appBundle);
    ensureKjvModule(values.udid, values['module-cache']);
    const sqlite = sql => execFileSync('sqlite3', ['-bail', path.join(dataDirectory(values.udid), 'ezra.sqlite')],
        { input: sql, encoding: 'utf8' }).trim();
    sqlite(buildSmokeSeedSql());

    writeJson(path.join(dataDirectory(values.udid), 'html-cache.json'), {
        tabConfiguration: [{
            textType: 'book',
            book: 'John',
            chapter: 1,
            bookTitle: 'John',
            referenceBookTitle: 'John',
            bibleTranslationId: 'KJV',
            secondBibleTranslationId: null,
            location: null,
            cachedText: buildSmokeChapterHtml()
        }],
        selectedTabIndex: 0
    });

    const configFile = path.join(dataDirectory(values.udid), 'config.json');
    writeJson(configFile, {
        ...readJson(configFile, {}),
        firstStartDone: false,
        sendCrashReports: false,
        checkNewReleases: false,
        useSystemTheme: false,
        appLocale: 'en',
        bibleTranslation: 'KJV',
        showTags: true,
        showNotes: true,
        showNoteIndicators: true,
        bookLoadingMode: 'open-chapters-all-books'
    });
    console.log(`Seeded iOS smoke fixture on ${values.udid}`);
}

if (require.main === module) {
    try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { buildSmokeSeedSql, buildSmokeChapterHtml, ensureDatabase, ensureKjvModule, dataDirectory, findAppBundle, readJson, writeJson };
