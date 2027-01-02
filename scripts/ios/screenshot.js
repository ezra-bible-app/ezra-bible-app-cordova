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

const { execFileSync, spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');
const { selectScreenshot } = require('../../tests/ios/select-smoke-screenshot');
const sharedScreenshot = require('../shared/screenshot');

const ROOT = path.resolve(__dirname, '../..');
const BUNDLE_ID = 'net.ezrabibleapp.cordova';
const SCHEME = 'EzraSmokeUITests';
const TEST_CLASS = `${SCHEME}/EzraScreenshotUITests`;

const USAGE = `Usage: npm run screenshot:ios -- --passage John.3 [options]
  --tags "Love,Salvation"
  --assign "Love:John.3.16;Salvation:John.3.16,John.3.17"
    --notes '[{"reference":"John.3.16","text":"A note"}]'
    --scene passage|tagged-verses|search-chart|installation-assistant
    --list-tag Love               Tag to display in tagged-verses
    --search-term love            Whole-Bible search for search-chart
  --device "iPhone 17"          Simulator device type
    --orientation portrait|landscape  Default: landscape for iPad, portrait otherwise
  --runtime 26.2                iOS version (default: newest below 27)
  --locale en                   App language
  --translation KJV             SWORD module
  --repository CrossWire        SWORD repository of the module
  --translation-language English  Language of the module in the module assistant
  --theme light|dark
  --status-bar clean|default
    --red-letters                Highlight Jesus' words in red (default: on)
    --no-red-letters             Disable red-letter highlighting
  --tag-panel                   Show the tag panel
  --scroll-to John.3.16         Default: first assigned verse
  --selected-verse John.3.16    Select this verse after startup
  --output <file.png>
  --skip-build                  Reuse the previous build
  --reset                       Recreate the Simulator`;

const parseReference = sharedScreenshot.parseReference;

function parseOptions(argv, availableLocales) {
    return sharedScreenshot.parseOptions(argv, availableLocales, 'ios', ROOT);
}

function scenePlan(options, argv = []) {
    const scene = options.scene || 'passage';
    if (scene !== 'passage' && options.locale !== 'en') {
        throw new Error(`${scene} currently requires --locale en for its accessibility controls`);
    }
    if (scene !== 'passage' && (options.selectedVerse || options.tagPanel || argv.includes('--scroll-to') ||
        argv.some(arg => arg.startsWith('--scroll-to=')))) {
        throw new Error(`${scene} cannot verify --selected-verse, --tag-panel or --scroll-to in its final view`);
    }
    if (scene === 'installation-assistant' && (options.tags.length || options.assignments.length || options.notes.length)) {
        throw new Error('installation-assistant cannot verify passage tags, assignments or notes');
    }
    if (scene === 'search-chart' && (options.tags.length || options.assignments.length || options.notes.length)) {
        throw new Error('search-chart cannot verify passage tags, assignments or notes');
    }
    return {
        isolated: scene === 'installation-assistant',
        test: { passage: 'testCapture', 'tagged-verses': 'testTaggedVerses',
            'search-chart': 'testSearchChart', 'installation-assistant': 'testInstallationAssistant' }[scene]
    };
}

function renderCacheKey(options) {
    return JSON.stringify({
        scene: options.scene,
        listTag: options.listTag || null,
        searchTerm: options.searchTerm || null,
        device: options.device,
        runtime: options.runtime || null,
        orientation: options.orientation,
        locale: options.locale,
        translation: options.translation,
        translationLanguage: options.translationLanguage,
        repository: options.repository,
        passage: options.passage,
        redLetters: options.redLetters,
        tags: options.tags,
        assignments: options.assignments,
        notes: options.notes,
        scrollTo: options.scrollTo || null,
        selectedVerse: options.selectedVerse,
        tagPanel: options.tagPanel
    });
}

/** Reads the verse numbering and labels from the chapter HTML cached by the app. */
function parseRenderedChapter(html, book, chapter) {
    const verses = [];
    for (const segment of html.split('abs-verse-nr="').slice(1)) {
        const absolute = /^(\d+)"/.exec(segment);
        const anchor = new RegExp(`name="[^"]* ${book} (\\d+):(\\d+)"`).exec(segment);
        const label = /class="verse-reference-content"[^>]*>([^<]+)</.exec(segment);
        if (!absolute || !anchor || !label || Number(anchor[1]) !== chapter) continue;
        const fullName = /name="([^"]+)"/.exec(segment);
        verses.push({ verse: Number(anchor[2]), absolute: Number(absolute[1]), label: label[1].trim(), anchor: fullName?.[1] || null });
    }
    return verses;
}

function cachedRender(entries, options) {
    const cache = entries?.[renderCacheKey(options)];
    const html = cache?.tabConfiguration?.[0]?.cachedText;
    if (typeof html !== 'string' || !parseRenderedChapter(html, options.passage.book, options.passage.chapter).length) {
        return null;
    }
    return cache;
}

function parseBookTitle(menuHtml, book) {
    for (const [, attributes, title] of (menuHtml || '').matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)) {
        if (/\shref="([^"]*)"/.exec(attributes)?.[1] !== book) continue;
        return { title: title.trim(), reference: /\sbook-name="([^"]*)"/.exec(attributes)?.[1] };
    }
    return null;
}

function sqlString(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

function addSelectedVerseClasses(cachedText, absoluteVerseNumber) {
    if (!cachedText || !absoluteVerseNumber) return cachedText;
    return cachedText.replace(
        new RegExp(`(<div\\b[^>]*\\bverse-nr-${absoluteVerseNumber}\\b[^>]*>[\\s\\S]*?<div\\s+class="verse-text-container)([^"]*)(")`),
        (match, prefix, existingClasses, quote) => {
            const classes = new Set(existingClasses.trim().split(/\s+/).filter(Boolean));
            classes.add('ui-selected');
            classes.add('ui-selectee');
            return `${prefix} ${Array.from(classes).join(' ')}${quote}`;
        }
    );
}

function hasSelectedVerseClass(cachedText, absoluteVerseNumber) {
    if (!cachedText || !absoluteVerseNumber) return false;
    const verseBox = new RegExp(`<div\\b[^>]*\\bverse-nr-${absoluteVerseNumber}\\b[^>]*>`, 's').exec(cachedText);
    if (!verseBox) return false;

    const remainingHtml = cachedText.slice(verseBox.index + verseBox[0].length);
    const nextVerse = /<div\b[^>]*\bverse-nr-\d+\b/.exec(remainingHtml);
    const verseHtml = nextVerse ? remainingHtml.slice(0, nextVerse.index) : remainingHtml;
    return /<div\s+class="verse-text-container[^"]*\bui-selected\b[^"]*"/.test(verseHtml);
}

function getPngDimensions(image) {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (image.length < 24 || !image.subarray(0, 8).equals(signature)) {
        throw new Error('The captured screenshot is not a valid PNG');
    }
    return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

const { buildSeedSql } = sharedScreenshot;

function simctl(...args) {
    return execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' }).trim();
}

function trySimctl(...args) {
    spawnSync('xcrun', ['simctl', ...args], { stdio: 'ignore' });
}

function screenshotSimulatorPrefix(namespace = process.env.EZRA_SCREENSHOT_NAMESPACE) {
    if (namespace && !/^[A-Za-z0-9_-]+$/.test(namespace)) {
        throw new Error('Invalid screenshot Simulator namespace');
    }
    return namespace ? `Ezra CI screenshots ${namespace} ` : 'Ezra screenshots ';
}

const activeScreenshotSimulators = new Set();

function shutdownActiveScreenshotSimulators() {
    for (const udid of activeScreenshotSimulators) {
        trySimctl('shutdown', udid);
    }
    activeScreenshotSimulators.clear();
}

function handleScreenshotInterrupt(signal) {
    console.log(`\nCtrl+C interrupted the screenshot run; shutting down active Simulators ...`);
    shutdownActiveScreenshotSimulators();
    process.exit(signal === 'SIGTERM' ? 143 : 130);
}

process.once('SIGINT', () => handleScreenshotInterrupt('SIGINT'));
process.once('SIGTERM', () => handleScreenshotInterrupt('SIGTERM'));

function readJson(file, fallback) {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
}

function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, '\t'));
}

function screenshotLogDirectory(output) {
    return path.join(path.dirname(output), `${path.parse(output).name}-logs`);
}

function findOrCreateSimulator(options) {
    const { devicetypes, runtimes } = JSON.parse(simctl('list', '-j', 'devicetypes', 'runtimes'));
    const type = devicetypes.find(candidate => candidate.name === options.device);
    if (!type) throw new Error(`Unknown device "${options.device}", see: xcrun simctl list devicetypes`);
    const versionOrder = (a, b) => a.version.localeCompare(b.version, undefined, { numeric: true });
    const supported = runtimes
        .filter(candidate => candidate.isAvailable && candidate.platform === 'iOS' &&
            candidate.supportedDeviceTypes.some(deviceType => deviceType.identifier === type.identifier))
        .sort(versionOrder);
    // XCTest loses the module assistant's accessibility tree on iOS 27.
    const installRuntime = runtimes
        .filter(candidate => candidate.isAvailable && candidate.platform === 'iOS' && parseInt(candidate.version, 10) < 27)
        .sort(versionOrder)
        .pop();
    const runtime = options.runtime ? supported.find(candidate => candidate.version === options.runtime) :
        supported.filter(candidate => parseInt(candidate.version, 10) < 27).pop() || supported[supported.length - 1];
    if (!runtime) throw new Error(`No iOS runtime ${options.runtime || ''} available for ${options.device}`);

    const isolated = options.scene === 'installation-assistant';
    const name = `${screenshotSimulatorPrefix()}${options.device} ${runtime.version} ${options.translation}` +
        (isolated ? ` assistant ${process.pid} ${Date.now()}` : '');
    const devices = JSON.parse(simctl('list', '-j', 'devices', 'available')).devices[runtime.identifier] || [];
    let udid = isolated ? null : devices.find(device => device.name === name)?.udid;
    if (udid && options.reset) {
        trySimctl('shutdown', udid);
        simctl('delete', udid);
        udid = null;
    }
    udid = udid || simctl('create', name, type.identifier, runtime.identifier);
    console.log(`Using Simulator "${name}" (${udid})`);
    try {
        simctl('bootstatus', udid, '-b');
    } catch (error) {
        if (isolated) {
            trySimctl('shutdown', udid);
            trySimctl('delete', udid);
        }
        throw error;
    }
    activeScreenshotSimulators.add(udid);
    // The module assistant is only reliable under XCTest on an iPhone 17 below iOS 27.
    const needsHelper = installRuntime && (parseInt(runtime.version, 10) >= 27 || options.device !== 'iPhone 17');
    return { udid, installRuntime: needsHelper ? installRuntime.version : null };
}

async function xcodebuild(context, action, extraArgs = [], env = {}, logName = action) {
    const workspace = path.join(ROOT, 'platforms', 'ios', 'App.xcworkspace');
    const container = fs.existsSync(workspace) ? ['-workspace', workspace] :
        ['-project', path.join(ROOT, 'platforms', 'ios', 'App.xcodeproj')];
    const log = path.join(context.logDirectory, `${logName}.log`);
    const output = fs.createWriteStream(log, { flags: 'w' });
    const args = [action, ...container, '-scheme', SCHEME, '-configuration', 'Debug',
        '-destination', `platform=iOS Simulator,id=${context.udid}`, '-derivedDataPath', context.derivedData,
        '-parallel-testing-enabled', 'NO', ...extraArgs];
    const started = Date.now();
    let lastProgress = 0;
    process.stdout.write(`  ${logName}: `);

    await new Promise((resolve, reject) => {
        const child = spawn('xcodebuild', args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
        const progress = setInterval(() => {
            const elapsed = Math.round((Date.now() - started) / 1000);
            if (elapsed - lastProgress >= 20) {
                lastProgress = elapsed;
                process.stdout.write(".");
            }
        }, 1000);

        child.stdout.on('data', chunk => output.write(chunk));
        child.stderr.on('data', chunk => output.write(chunk));
        child.on('error', error => {
            clearInterval(progress);
            output.end();
            reject(error);
        });
        child.on('close', code => {
            clearInterval(progress);
            output.end(() => {
                if (code !== 0) reject(new Error(`xcodebuild ${action} failed, see ${log}`));
                else {
                    const elapsed = Math.round((Date.now() - started) / 1000);
                    process.stdout.write(` done (${elapsed}s)\n`);
                    resolve();
                }
            });
        });
    });
}

async function runTest(context, test, parameters) {
    const resultBundle = path.join(context.logDirectory, `${test}.xcresult`);
    fs.rmSync(resultBundle, { recursive: true, force: true });
    console.log(`Running ${test} ...`);
    trySimctl('terminate', context.udid, BUNDLE_ID);
    try {
        await xcodebuild(context, 'test-without-building',
            [`-only-testing:${TEST_CLASS}/${test}`, '-resultBundlePath', resultBundle],
            { TEST_RUNNER_EZRA_SCREENSHOT: JSON.stringify(parameters) }, test);
    } finally {
        trySimctl('terminate', context.udid, BUNDLE_ID);
    }
    return resultBundle;
}

function dataDirectory(udid) {
    return path.join(simctl('get_app_container', udid, BUNDLE_ID, 'data'), 'Documents', 'ezra');
}

function installApp(context) {
    const products = path.join(context.derivedData, 'Build', 'Products', 'Debug-iphonesimulator');
    const app = fs.existsSync(products) &&
        fs.readdirSync(products).find(name => name.endsWith('.app') && !name.endsWith('-Runner.app'));
    if (!app) throw new Error(`No built app found in ${products}, run without --skip-build`);
    // Cordova's build settings leave only a symlink here, which simctl cannot install.
    simctl('install', context.udid, fs.realpathSync(path.join(products, app)));
}

function updateConfig(udid, settings) {
    const file = path.join(dataDirectory(udid), 'config.json');
    const config = { ...readJson(file, {}), ...settings };
    delete config.secondBibleTranslation;
    writeJson(file, config);
}

function writeTab(udid, options, bookTitle, targetAnchor=null, cachedText=null) {
    const { book, chapter } = options.passage;
    writeJson(path.join(dataDirectory(udid), 'html-cache.json'), {
        tabConfiguration: [{
            textType: 'book', book, chapter,
            bookTitle: bookTitle?.title || book,
            referenceBookTitle: bookTitle?.reference || book,
            bibleTranslationId: options.translation,
            secondBibleTranslationId: null,
            location: targetAnchor || null,
            cachedText: cachedText
        }],
        selectedTabIndex: 0
    });
}

function hasBooks(database) {
    const result = spawnSync('sqlite3', ['-readonly', database, "SELECT id FROM BibleBooks WHERE shortTitle = 'Gen';"],
        { encoding: 'utf8' });
    return result.status === 0 && result.stdout.trim() !== '';
}

// The app only copies its template if the file is missing, so an empty or partial one stays broken.
function ensureDatabase(udid) {
    const database = path.join(dataDirectory(udid), 'ezra.sqlite');
    if (fs.existsSync(database) && hasBooks(database)) return;
    const app = simctl('get_app_container', udid, BUNDLE_ID, 'app');
    fs.mkdirSync(path.dirname(database), { recursive: true });
    for (const suffix of ['-journal', '-wal', '-shm']) fs.rmSync(database + suffix, { force: true });
    fs.copyFileSync(path.join(app, 'www', 'nodejs-project', 'ezra.sqlite'), database);
}

async function prepareModule(context, options, parameters, settings) {
    const { udid } = context;
    const marker = () => path.join(dataDirectory(udid), `screenshot-module-${options.translation}`);
    installApp(context);
    ensureDatabase(udid);
    if (fs.existsSync(marker())) return;

    if (context.installRuntime) {
        const helper = findOrCreateSimulator(
            { ...options, device: 'iPhone 17', runtime: context.installRuntime, reset: false });
        await prepareModule({ ...context, ...helper }, options, parameters, settings);
        fs.cpSync(path.join(dataDirectory(helper.udid), '.sword'), path.join(dataDirectory(udid), '.sword'),
            { recursive: true });
    } else {
        console.log(`Installing ${options.translation}, this is only needed once per Simulator ...`);
        updateConfig(udid, { ...settings, appLocale: 'en' });
        await runTest(context, 'testInstallModule', parameters);
    }
    fs.writeFileSync(marker(), '');
}

async function capture(context, options) {
    const { udid } = context;
    const settings = {
        firstStartDone: true,
        sendCrashReports: false,
        checkNewReleases: false,
        useSystemTheme: false
    };
    const parameters = {
        module: options.translation,
        language: options.translationLanguage,
        repository: options.repository,
        chapter: options.passage.chapter,
        verses: [],
        scrollTo: null,
        selectedVerse: null,
        orientation: options.orientation,
        tagPanel: false
    };

    const plan = scenePlan(options);
    if (plan.isolated) {
        installApp(context);
        updateConfig(udid, { ...settings, appLocale: options.locale, useNightMode: options.theme === 'dark' });
        simctl('ui', udid, 'appearance', options.theme);
        await captureScreenshot(context, options, parameters, plan.test);
        return;
    }

    await prepareModule(context, options, parameters, settings);

    updateConfig(udid, {
        ...settings,
        appLocale: options.locale,
        useNightMode: options.theme === 'dark',
        showTags: true,
        showNotes: options.notes.length > 0,
        hideEmptyNotes: options.notes.length > 0,
        redLetters: options.redLetters,
        ezraScreenshotSelectedVerse: options.selectedVerse ? `${options.passage.book}.${options.passage.chapter}.${options.selectedVerse}` : undefined,
        bookLoadingMode: 'open-chapters-all-books',
        bibleTranslation: options.translation
    });
    // The data container can move whenever a test run reinstalls the app.
    const sqlite = sql => execFileSync('sqlite3', ['-bail', path.join(dataDirectory(udid), 'ezra.sqlite')],
        { input: sql, encoding: 'utf8' }).trim();
    const { book, chapter } = options.passage;
    if (!sqlite(`SELECT id FROM BibleBooks WHERE shortTitle = ${sqlString(book)};`)) {
        throw new Error(`Unknown book "${book}"`);
    }
    simctl('ui', udid, 'appearance', options.theme);
    const renderCacheFile = process.env.EZRA_SCREENSHOT_DERIVED_DATA &&
        path.join(context.derivedData, 'ezra-render-cache.json');
    const renderEntries = renderCacheFile ? readJson(renderCacheFile, {}) : {};
    let cache = cachedRender(renderEntries, options);
    if (cache) {
        console.log('Reusing rendered chapter from this screenshot set');
    } else {
        writeTab(udid, options);
        await runTest(context, 'testRenderPassage', parameters);
        cache = readJson(path.join(dataDirectory(udid), 'html-cache.json'), {});
    }
    const verses = parseRenderedChapter(cache.tabConfiguration?.[0]?.cachedText || '', book, chapter);
    if (!verses.length) throw new Error(`The app did not render ${book}.${chapter} in ${options.translation}`);

    sqlite(buildSeedSql(options.passage, options.tags, options.assignments, verses, new Date(), options.notes));
    if (options.notes.length) {
        writeTab(udid, options);
        await runTest(context, 'testRenderPassage', parameters);
        cache = readJson(path.join(dataDirectory(udid), 'html-cache.json'), {});
        if (!parseRenderedChapter(cache.tabConfiguration?.[0]?.cachedText || '', book, chapter).length) {
            throw new Error(`The app did not re-render ${book}.${chapter} after seeding notes`);
        }
    }
    const target = options.scrollTo ? verses.find(candidate => candidate.verse === options.scrollTo) : null;
    let cachedText = cache.tabConfiguration?.[0]?.cachedText || null;
    if (options.selectedVerse && cachedText) {
        // The cached HTML is restored without running Startup; add ui-selected to the exact verse box text container.
        const selectedIndex = verses.findIndex(candidate => candidate.verse === options.selectedVerse);
        if (selectedIndex >= 0) {
            const abs = verses[selectedIndex].absolute;
            cachedText = addSelectedVerseClasses(cachedText, abs);
        }
    }
    writeTab(udid, options, parseBookTitle(cache.bookSelectionMenuCache, book), target?.anchor || null, cachedText);
    updateConfig(udid, {
        ezraScreenshotSelectedVerse: options.selectedVerse
            ? `${options.passage.book}.${options.passage.chapter}.${options.selectedVerse}`
            : undefined
    });

    const rendered = verse => {
        const index = verses.findIndex(candidate => candidate.verse === verse);
        if (index < 0) throw new Error(`Verse ${book}.${chapter}.${verse} does not exist`);
        return { label: verses[index].label, nextLabel: verses[index + 1]?.label };
    };
    parameters.verses = [...new Set(options.assignments.map(({ verse }) => verse))].map(verse => ({
        ...rendered(verse),
        tags: options.assignments.filter(assignment => assignment.verse === verse).map(({ tag }) => tag)
    }));
    parameters.notes = options.notes.map(note => ({ ...rendered(note.verse), text: note.text }));
    parameters.scrollTo = options.scrollTo ? rendered(options.scrollTo).label : null;
    parameters.selectedVerse = options.selectedVerse ? rendered(options.selectedVerse).label : null;
    parameters.selectedAbsolute = options.selectedVerse ? verses.find(verse => verse.verse === options.selectedVerse)?.absolute : null;
    parameters.tagPanel = options.tagPanel;
    parameters.listTag = options.listTag;
    parameters.searchTerm = options.searchTerm;
    parameters.expectedReferences = options.assignments
        .filter(assignment => assignment.tag === options.listTag)
        .map(assignment => rendered(assignment.verse).label);
    parameters.unassignedReference = verses.find(verse => !parameters.expectedReferences.includes(verse.label))?.label;

    if (options.scene === 'tagged-verses') {
        if (!parameters.unassignedReference) {
            throw new Error('Cannot verify the tagged list replaced the chapter: every chapter verse has the selected tag');
        }
        await runTest(context, 'testCapture', parameters);
    }

    await captureScreenshot(context, options, parameters, plan.test);

    if (renderCacheFile) {
        renderEntries[renderCacheKey(options)] = cache;
        writeJson(renderCacheFile, renderEntries);
    }
}

async function captureScreenshot(context, options, parameters, test) {
    const { udid } = context;
    if (options.cleanStatusBar) {
        simctl('status_bar', udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active',
            '--wifiBars', '3', '--cellularMode', 'active', '--cellularBars', '4',
            '--batteryState', 'charged', '--batteryLevel', '100');
    }
    let resultBundle;
    try {
        resultBundle = await runTest(context, test, parameters);
    } finally {
        trySimctl('status_bar', udid, 'clear');
    }

    if (options.selectedVerse) {
        const selectedVerse = parameters.selectedAbsolute;
        const finalCache = readJson(path.join(dataDirectory(udid), 'html-cache.json'), {});
        if (!hasSelectedVerseClass(finalCache.tabConfiguration?.[0]?.cachedText, selectedVerse)) {
            throw new Error(`The app did not preserve the selection for ${options.passage.book}.${options.passage.chapter}.${options.selectedVerse}`);
        }
    }

    const attachments = path.join(context.workDirectory, 'attachments');
    execFileSync('xcrun', ['xcresulttool', 'export', 'attachments', '--path', resultBundle, '--output-path', attachments]);
    const manifest = readJson(path.join(attachments, 'manifest.json'));
    const screenshot = selectScreenshot(manifest, attachments, [test]);
    const { width, height } = getPngDimensions(fs.readFileSync(screenshot));
    const isLandscape = width > height;
    if (isLandscape !== (options.orientation === 'landscape')) {
        const actualOrientation = isLandscape ? 'landscape' : 'portrait';
        throw new Error(`Requested ${options.orientation} screenshot for ${options.device}, but XCTest captured ${actualOrientation} (${width}x${height})`);
    }
    fs.mkdirSync(path.dirname(options.output), { recursive: true });
    fs.copyFileSync(screenshot, options.output);
    console.log(`Screenshot written to ${options.output}`);
}

async function main(argv) {
    const locales = readJson(path.join(ROOT, 'ezra-bible-app', 'locales', 'locales.json')).available;
    const options = parseOptions(argv, locales);
    if (options.help) return console.log(USAGE);
    const plan = scenePlan(options, argv);
    if (!fs.existsSync(path.join(ROOT, 'platforms', 'ios', 'App.xcodeproj'))) {
        throw new Error('No prepared iOS project, run: ./build.sh -p ios');
    }

    const simulator = findOrCreateSimulator(options);
    const context = {
        ...simulator,
        // Not in the temp folder: Xcode's product symlinks break below /private.
        derivedData: process.env.EZRA_SCREENSHOT_DERIVED_DATA ||
            path.join(ROOT, 'smoke-test-output', 'screenshots', 'derived-data', simulator.udid),
        logDirectory: screenshotLogDirectory(options.output),
        workDirectory: fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-'))
    };
    fs.mkdirSync(context.logDirectory, { recursive: true });
    try {
        if (!options.skipBuild) {
            // Refreshes the generated test target from the tracked sources.
            require('../../hooks/add_ios_ui_test_target')({
                opts: { projectRoot: ROOT, cordova: { platforms: ['ios'] } },
                requireCordovaModule: require
            });
            console.log('Building ...');
            await xcodebuild(context, 'build-for-testing');
        }
        await capture(context, options);
    } finally {
        fs.rmSync(context.workDirectory, { recursive: true, force: true });
        if (plan.isolated) {
            trySimctl('shutdown', simulator.udid);
            simctl('delete', simulator.udid);
            activeScreenshotSimulators.delete(simulator.udid);
        }
    }
}

if (require.main === module) {
    try {
        main(process.argv.slice(2)).catch(error => {
            console.error(`${error.message}\n\nRun with --help for the available options.`);
            process.exitCode = 1;
        });
    } catch (error) {
        console.error(`${error.message}\n\nRun with --help for the available options.`);
        process.exitCode = 1;
    }
}

module.exports = {
    parseOptions, parseRenderedChapter, parseBookTitle, buildSeedSql, addSelectedVerseClasses,
    hasSelectedVerseClass, getPngDimensions, screenshotSimulatorPrefix, screenshotLogDirectory, renderCacheKey,
    cachedRender, scenePlan
};
