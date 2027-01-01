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

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { buildSmokeSeedSql, buildSmokeChapterHtml } = require('../ios/prepare-smoke');
const { findEmulator } = require('../../tests/android/appium-smoke');

const ROOT = path.resolve(__dirname, '../..');
const PACKAGE = 'net.ezrabibleapp.cordova';
const KJV_URL = 'https://www.crosswire.org/ftpmirror/pub/sword/packages/rawzip/KJV.zip';

function templateEntry(entries) {
    const matches = entries.split(/\r?\n/).filter(entry => /(?:^|\/)nodejs-project\/ezra\.sqlite$/.test(entry));
    if (matches.length !== 1) throw new Error(`Expected one database template in APK, found ${matches.length}`);
    return matches[0];
}

function fixtureConfig() {
    const sharedPackage = JSON.parse(fs.readFileSync(path.join(ROOT, 'ezra-bible-app/package.json'), 'utf8'));
    return {
        firstStartDone: false, sendCrashReports: false, checkNewReleases: false,
        useSystemTheme: false, appLocale: 'en', bibleTranslation: 'KJV',
        showTags: true, showNotes: true, showNoteIndicators: true,
        bookLoadingMode: 'open-chapters-all-books',
        lastUsedVersion: sharedPackage.version,
        lastCloudSyncResult: ''
    };
}

function fixtureCache() {
    return {
        cacheLocale: 'en',
        tabConfiguration: [{
            textType: 'book', book: 'John', chapter: 1, bookTitle: 'John',
            referenceBookTitle: 'John', bibleTranslationId: 'KJV',
            secondBibleTranslationId: null, location: null, cachedText: buildSmokeChapterHtml()
        }],
        selectedTabIndex: 0
    };
}

function prepare(argv, execute = execFileSync) {
    const { values } = parseArgs({ args: argv, options: {
        apk: { type: 'string', default: path.join(ROOT, 'platforms/android/app/build/outputs/apk/debug/app-debug.apk') },
        'module-cache': { type: 'string', default: path.join(ROOT, 'smoke-test-output/android-smoke-kjv') }
    } });
    const apk = path.resolve(values.apk);
    if (!fs.statSync(apk).isFile()) throw new Error(`APK not found: ${apk}`);
    const serial = findEmulator(execute('adb', ['devices'], { encoding: 'utf8' }), process.env.ANDROID_SERIAL);
    const adb = (args, options = {}) => execute('adb', ['-s', serial, ...args], options);
    const packages = adb(['shell', 'pm', 'list', 'packages', PACKAGE], { encoding: 'utf8' });
    if (packages.split(/\s+/).includes(`package:${PACKAGE}`)) {
        throw new Error(`App already installed on ${serial}; use a fresh disposable emulator`);
    }
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-android-smoke-'));
    try {
        const directory = path.join(temp, 'ezra');
        fs.mkdirSync(directory);
        const entries = execute('unzip', ['-Z1', apk], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        const database = execute('unzip', ['-p', apk, templateEntry(entries)], { maxBuffer: 128 * 1024 * 1024 });
        if (!database.length) throw new Error('Empty database template in APK');
        const databaseFile = path.join(directory, 'ezra.sqlite');
        fs.writeFileSync(databaseFile, database);
        execute('sqlite3', ['-bail', databaseFile], { input: buildSmokeSeedSql() });
        const archive = path.join(path.resolve(values['module-cache']), 'KJV.zip');
        if (!fs.existsSync(archive)) {
            fs.mkdirSync(path.dirname(archive), { recursive: true });
            const download = path.join(temp, 'KJV.zip');
            execute('curl', ['-fL', '--retry', '3', '-o', download, KJV_URL], { stdio: 'inherit' });
            fs.copyFileSync(download, archive);
        }
        const sword = path.join(directory, '.sword');
        fs.mkdirSync(sword);
        execute('unzip', ['-q', archive, '-d', sword]);
        for (const relativePath of ['mods.d/kjv.conf', 'modules/texts/ztext/kjv/nt.bzz']) {
            if (!fs.statSync(path.join(sword, relativePath)).size) throw new Error(`Empty KJV module file: ${relativePath}`);
        }
        fs.writeFileSync(path.join(directory, 'config.json'), JSON.stringify(fixtureConfig()));
        fs.writeFileSync(path.join(directory, 'html-cache.json'), JSON.stringify(fixtureCache()));
        const tar = execute('tar', ['-C', temp, '-cf', '-', 'ezra'], { maxBuffer: 256 * 1024 * 1024 });
        adb(['install', apk], { stdio: 'inherit', timeout: 300000 });
        adb(['shell', 'run-as', PACKAGE, 'mkdir', '-p', 'files']);
        adb(['exec-in', 'run-as', PACKAGE, 'tar', '-xf', '-', '-C', 'files'], { input: tar, timeout: 120000 });
        console.log(`Seeded Android smoke fixture on ${serial}`);
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
}

if (require.main === module) {
    try { prepare(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { prepare, templateEntry, fixtureConfig, fixtureCache };