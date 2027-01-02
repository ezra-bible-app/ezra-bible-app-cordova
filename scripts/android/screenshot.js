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

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const {
    parseOptions: parseSharedOptions, parseReference, parseRenderedChapter,
    parseBookTitle, getPngDimensions, readJson
} = require('../shared/screenshot');
const { dismissLauncherAnr } = require('./launcher-anr');

const ROOT = path.resolve(__dirname, '../..');
const PACKAGE = 'net.ezrabibleapp.cordova';
const APK = path.join(ROOT, 'platforms/android/app/build/outputs/apk/debug/app-debug.apk');

const USAGE = `Usage: npm run screenshot:android -- --passage John.3 [options]
  --tags "Love,Salvation"
  --assign "Love:John.3.16;Salvation:John.3.16,John.3.17"
    --notes '[{"reference":"John.3.16","text":"A note"}]'
    --scene passage|tagged-verses|search-chart|installation-assistant
    --list-tag Love
    --search-term love
  --device "Pixel 9"             Pixel Tablet uses tablet-sized display metrics
  --orientation portrait|landscape  Default: landscape for tablets, portrait otherwise
  --locale en
  --translation KJV
  --translation-language English
  --repository CrossWire
  --theme light|dark
  --status-bar clean|default
  --red-letters / --no-red-letters
  --tag-panel
  --scroll-to John.3.16
  --selected-verse John.3.16
  --output <file.png>
  --reset
`;

let serial;
let forwardedPort;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function adb(args, options = {}) {
    return execFileSync('adb', serial ? ['-s', serial, ...args] : args,
        { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
}

function findEmulator(adbCall = adb, env = process.env) {
    const emulators = adbCall(['devices']).split('\n')
        .map(line => line.split('\t'))
        .filter(([id, state]) => id.startsWith('emulator-') && state === 'device')
        .map(([id]) => id);
    const requested = env.ANDROID_SERIAL;
    if (requested) {
        if (!emulators.includes(requested)) throw new Error(`ANDROID_SERIAL ${requested} is not a running emulator`);
        return requested;
    }
    if (emulators.length !== 1) {
        throw new Error(`Expected exactly one running emulator, found ${emulators.length}. Set ANDROID_SERIAL.`);
    }
    return emulators[0];
}

async function waitFor(description, check, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    let lastError;
    while (Date.now() < deadline) {
        try {
            const result = await check();
            if (result) return result;
        } catch (error) {
            if (error.fatal) throw error;
            lastError = error;
        }
        await sleep(1000);
    }
    throw new Error(`Timed out waiting for ${description}${lastError ? `: ${lastError.message}` : ''}`);
}

class WebView {
    constructor(socket) {
        this.socket = socket;
        this.lastId = 0;
        this.pending = new Map();
        this.exceptions = [];
        socket.addEventListener('message', ({ data }) => this.onMessage(JSON.parse(data)));
        socket.addEventListener('close', () => {
            for (const { reject, timer } of this.pending.values()) {
                clearTimeout(timer);
                reject(new Error('DevTools connection closed'));
            }
            this.pending.clear();
        });
    }
    onMessage({ id, method, params, result, error }) {
        if (method === 'Runtime.exceptionThrown') {
            this.exceptions.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
        } else if (this.pending.has(id)) {
            const pending = this.pending.get(id);
            this.pending.delete(id);
            clearTimeout(pending.timer);
            if (error) pending.reject(new Error(error.message));
            else pending.resolve(result);
        }
    }
    send(method, params = {}, timeoutMs = 30000) {
        if (this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('DevTools connection closed'));
        return new Promise((resolve, reject) => {
            const id = ++this.lastId;
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`${method} timed out`));
            }, timeoutMs);
            this.pending.set(id, { resolve, reject, timer });
            this.socket.send(JSON.stringify({ id, method, params }));
        });
    }
    async evaluate(expression, timeoutMs = 60000) {
        const response = await this.send('Runtime.evaluate',
            { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
        if (response.exceptionDetails) {
            throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
        }
        return response.result.value;
    }
    async waitFor(description, expression, timeoutMs = 60000) {
        return waitFor(description, async () => {
            try {
                this.checkExceptions();
                return await this.evaluate(expression);
            } catch (error) {
                error.fatal = true;
                throw error;
            }
        }, timeoutMs);
    }
    checkExceptions() {
        if (this.exceptions.length) throw new Error(`Uncaught exception in the WebView:\n${this.exceptions.join('\n')}`);
    }
}

async function connect() {
    const pid = await waitFor('the app process', () => adb(['shell', 'pidof', PACKAGE]).trim(), 30000);
    if (forwardedPort) adb(['forward', '--remove', `tcp:${forwardedPort}`]);
    forwardedPort = adb(['forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`]).trim();
    const url = await waitFor('the WebView DevTools target', async () => {
        const response = await fetch(`http://127.0.0.1:${forwardedPort}/json`, { signal: AbortSignal.timeout(5000) });
        const targets = await response.json();
        return targets.find(target => target.type === 'page')?.webSocketDebuggerUrl;
    }, 60000);
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve, { once: true });
        socket.addEventListener('error', () => reject(new Error('Could not connect to DevTools')), { once: true });
    });
    const webView = new WebView(socket);
    try {
        await webView.send('Runtime.enable');
    } catch (error) {
        socket.close();
        throw error;
    }
    return webView;
}

async function startApp() {
    adb(['shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`], { timeout: 120000 });
    const webView = await connect();
    try {
        await webView.waitFor('startup to complete',
            'Boolean(window.isStartupCompleted && window.isStartupCompleted())', 300000);
        const dbResult = await webView.evaluate('window.cordovaBackendReady', 60000);
        if (!(dbResult >= 0)) throw new Error(`Database initialization failed with result ${dbResult}`);
    } catch (error) {
        webView.socket.close();
        throw error;
    }
    return webView;
}

async function withWebView(start, action) {
    const webView = await start();
    try {
        return await action(webView);
    } finally {
        webView.socket.close();
    }
}

async function confirmPrivacyOptions(webView) {
    await webView.waitFor('privacy options',
        `Boolean(document.querySelector('.privacy-options-dialog .ui-dialog-buttonpane button'))`);
    await webView.evaluate(`(async () => {
        await ipcSettings.set('sendCrashReports', false);
        document.querySelector('.privacy-options-dialog .ui-dialog-buttonpane button').click();
    })()`);
    await webView.waitFor('privacy options to be saved', `ipcSettings.get('firstStartDone', false)`);
}

async function installModule(webView, options) {
    const result = await webView.evaluate(`(async () => {
        const update = await ipcNsi.updateRepositoryConfig();
        if (update?.[${JSON.stringify(options.repository)}] !== true) {
            return { update };
        }
        const installed = await ipcNsi.installModule(
            ${JSON.stringify(options.repository)}, ${JSON.stringify(options.translation)});
        return { update, installed };
    })()`, 320000);
    if (result?.installed !== 0) throw new Error(`Could not install ${options.translation}: ${JSON.stringify(result)}`);
}

async function preparePage(webView, options) {
    await webView.evaluate(`(async () => {
        await ipcSettings.set('firstStartDone', true);
        await ipcSettings.set('sendCrashReports', false);
        await ipcSettings.set('checkNewReleases', false);
        await ipcSettings.set('useSystemTheme', false);
        await ipcSettings.set('appLocale', ${JSON.stringify(options.locale)});
        await ipcSettings.set('useNightMode', ${options.theme === 'dark'});
        await ipcSettings.set('showTags', true);
        await ipcSettings.set('redLetters', ${options.redLetters});
        const redLetterOption = document.getElementById('redLetterOption');
        if (!redLetterOption?.loadOptionFromSettings) throw new Error('Red letters option not found');
        await redLetterOption.loadOptionFromSettings();
        const nightModeOption = document.getElementById('useNightModeOption');
        if (!nightModeOption?.loadOptionFromSettings) throw new Error('Night mode option not found');
        await nightModeOption.loadOptionFromSettings();
        await theme_controller.useNightModeBasedOnOption();
        if (document.body.classList.contains('darkmode--activated') !== ${options.theme === 'dark'}) {
            throw new Error('The ${options.theme} theme was not applied');
        }
        await ipcSettings.set('bookLoadingMode', 'open-chapters-all-books');
        await ipcSettings.set('bibleTranslation', ${JSON.stringify(options.translation)});
        await ipcNsi.refreshLocalModuleSnapshot();
        app_controller.tab_controller.setBibleTranslationId(${JSON.stringify(options.translation)});
        await app_controller.tab_controller.refreshBibleTranslations();
        document.querySelectorAll('.ui-dialog-titlebar-close').forEach(button => {
            if (button.getClientRects().length > 0) button.click();
        });
    })()`);
}

async function renderChapter(webView, options) {
    const { book, chapter } = options.passage;
    const loaded = await webView.evaluate(`app_controller.text_controller.loadBook(
        ${JSON.stringify(book)}, ${JSON.stringify(book)}, ${JSON.stringify(book)}, true, ${chapter})`, 120000);
    if (!loaded) throw new Error(`Could not load ${book} ${chapter} in ${options.translation}`);
    await webView.waitFor(`${book} ${chapter} to be displayed`, `(() => {
        const tab = app_controller.tab_controller.getTab();
        if (!tab || tab.getBibleTranslationId() !== ${JSON.stringify(options.translation)} ||
            tab.getBook() !== ${JSON.stringify(book)} || tab.getChapter() !== ${chapter}) return false;
        const tabElement = document.getElementById(tab.elementId);
        return Boolean(tabElement && Array.from(tabElement.querySelectorAll('.verse-box')).some(box =>
            box.getAttribute('verse-bible-book-short') === ${JSON.stringify(book)} &&
            box.getClientRects().length > 0 &&
            Array.from(box.querySelectorAll('a.nav[name]')).some(anchor =>
                new RegExp(${JSON.stringify(` ${book} ${chapter}:\\d+$`)}).test(anchor.getAttribute('name')))));
    })()`, 300000);
}

async function seedAnnotations(webView, options) {
    return webView.evaluate(`(async () => {
        const tags = ${JSON.stringify(options.tags)};
        const assignments = ${JSON.stringify(options.assignments)};
        const notes = ${JSON.stringify(options.notes)};
        const created = new Map();
        for (let index = 0; index < tags.length; index++) {
            const result = await ipcDb.createNewTag(tags[index]);
            if (!result?.success || !result.dbObject?.id) throw new Error('Could not create tag ' + tags[index]);
            created.set(tags[index], result.dbObject.id);
        }
        const tabElement = document.getElementById(app_controller.tab_controller.getTab().elementId);
        const boxes = Array.from(tabElement.querySelectorAll('.verse-box'));
        const verses = new Map();
        for (const verseNumber of new Set([...assignments, ...notes].map(entry => entry.verse))) {
            const suffix = ' ' + ${JSON.stringify(options.passage.book)} + ' ' +
                ${options.passage.chapter} + ':' + verseNumber;
            const box = boxes.find(candidate => Array.from(candidate.querySelectorAll('a.nav[name]'))
                .some(anchor => anchor.getAttribute('name').endsWith(suffix)));
            if (!box) throw new Error('Verse not found: ' + suffix.trim());
            const absolute = Number(box.getAttribute('abs-verse-nr'));
            const reference = box.getAttribute('verse-reference-id');
            if (!Number.isInteger(absolute) || absolute <= 0 || !/^(eng|heb)-/.test(reference || '')) {
                throw new Error('Invalid rendered verse identity: ' + suffix.trim());
            }
            verses.set(verseNumber, {
                versification: reference.startsWith('eng-') ? 'ENGLISH' : 'HEBREW',
                object: {
                    _bibleBookShortTitle: ${JSON.stringify(options.passage.book)},
                    _bibleBookId: ${JSON.stringify(options.passage.book.toLowerCase())},
                    _absoluteVerseNr: absolute,
                    _chapter: ${options.passage.chapter},
                    _verseNr: verseNumber,
                    _isBookNoteVerse: false
                }
            });
        }
        for (const assignment of assignments) {
            const verse = verses.get(assignment.verse);
            const tagged = await ipcDb._ipcRenderer.call('db_updateTagsOnVerses',
                created.get(assignment.tag), [verse.object], verse.versification, 'add');
            if (!tagged?.success) throw new Error('Could not assign tag ' + assignment.tag);
        }
        for (const note of notes) {
            const verse = verses.get(note.verse);
            const saved = await ipcDb.persistNote(note.text, verse.object, verse.versification);
            if (!saved?.success) throw new Error('Could not save note for verse ' + note.verse);
        }
        return Object.fromEntries(created);
    })()`, 120000);
}

async function applyScreenshotLayout(webView, options) {
    const tagIds = await seedAnnotations(webView, options);
    if (options.notes.length) await enableNotes(webView);
    await renderChapter(webView, options);
    await webView.evaluate(`(async () => {
        await ipcSettings.set('showTags', true);
        const option = document.getElementById('showTagsOption');
        if (!option?.setOptionChecked) throw new Error('Show tags option not found');
        await option.setOptionChecked();
        app_controller.optionsMenu.showOrHideVerseTagsBasedOnOption();
        const tabElement = document.getElementById(app_controller.tab_controller.getTab().elementId);
        app_controller.optionsMenu.renderRedLettersBasedOnOption();
        const redLetterOption = document.getElementById('redLetterOption');
        const verseList = tabElement?.querySelector('.verse-list');
        if (redLetterOption?.isChecked !== ${options.redLetters} ||
            !verseList || verseList.classList.contains('verse-list-with-red-letters') !== ${options.redLetters}) {
            throw new Error('Red letters option was not applied to the active verse list');
        }
        const findVerse = verse => {
            const suffix = ' ' + ${JSON.stringify(options.passage.book)} + ' ' +
                ${options.passage.chapter} + ':' + verse;
            const box = Array.from(tabElement.querySelectorAll('.verse-box')).find(candidate =>
                Array.from(candidate.querySelectorAll('a.nav[name]'))
                    .some(anchor => anchor.getAttribute('name').endsWith(suffix)));
            if (!box) throw new Error('Verse not found: ' + suffix.trim());
            return box;
        };
        ${options.scrollTo ? `{
            const box = findVerse(${options.scrollTo});
            box.scrollIntoView({block: 'start'});
        }` : ''}
        ${options.selectedVerse ? `{
            const box = findVerse(${options.selectedVerse});
            const text = box.querySelector('.verse-text-container');
            if (!text) throw new Error('Verse text container not found');
            text.classList.add('ui-selected', 'ui-selectee');
        }` : ''}
        ${options.tagPanel ? `
            const button = document.getElementById('tag-panel-button');
            if (!button) throw new Error('Tag panel button not found');
            // The panel caches the tags from before seeding and only reloads them when reopened
            const toggle = async () => {
                button.click();
                await new Promise(resolve => setTimeout(resolve, 1000));
            };
            if (!button.classList.contains('active')) await toggle();
            await toggle();
            await toggle();
        ` : `
            const button = document.getElementById('tag-panel-button');
            if (!button) throw new Error('Tag panel button not found');
            if (button.classList.contains('active')) button.click();
        `}
    })()`, 60000);
    if (options.assignments.length) {
        await webView.waitFor('assigned tags to be displayed', `(() => {
            const tab = app_controller.tab_controller.getTab();
            const tabElement = document.getElementById(tab.elementId);
            if (!tabElement) return false;
            const boxes = Array.from(tabElement.querySelectorAll('.verse-box'));
            return ${JSON.stringify(options.assignments)}.every(({ tag, verse }) => {
                const suffix = ' ' + ${JSON.stringify(options.passage.book)} + ' ' +
                    ${options.passage.chapter} + ':' + verse;
                const box = boxes.find(candidate => Array.from(candidate.querySelectorAll('a.nav[name]'))
                    .some(anchor => anchor.getAttribute('name').endsWith(suffix)));
                return box && Array.from(box.querySelectorAll('.tag-box .tag'))
                    .some(element => element.getClientRects().length > 0 && element.innerText.trim() === tag);
            });
        })()`);
    }
    if (options.notes.length) await waitForNotes(webView, options);
    if (options.tagPanel) {
        await webView.waitFor('tag panel to open',
            `Boolean(document.getElementById('tag-panel-button')?.classList.contains('active'))`);
        await webView.waitFor('tags to be listed in the tag panel', `(() => {
            const listed = Array.from(document.querySelectorAll('#tags-content-global .checkbox-tag .cb-label'))
                .map(label => label.textContent.trim());
            return ${JSON.stringify(options.tags)}.every(tag => listed.includes(tag));
        })()`);
    } else {
        await webView.waitFor('tag panel to close',
            `Boolean(document.getElementById('tag-panel-button') && !document.getElementById('tag-panel-button').classList.contains('active'))`);
    }
    return tagIds;
}

async function enableNotes(webView) {
    await webView.evaluate(`(async () => {
        const showNotes = document.getElementById('showNotesOption');
        const hideEmptyNotes = document.getElementById('hideEmptyNotesOption');
        if (!showNotes?.setOptionChecked || !hideEmptyNotes?.setOptionChecked) {
            throw new Error('Notes display options not found');
        }
        await ipcSettings.set('showNotes', true);
        await ipcSettings.set('hideEmptyNotes', true);
        await showNotes.setOptionChecked();
        await hideEmptyNotes.setOptionChecked();
        app_controller.optionsMenu.showOrHideVerseNotesBasedOnOption();
        app_controller.optionsMenu.hideEmptyNotesBasedOnOption();
    })()`);
}

async function waitForNotes(webView, options) {
    await webView.waitFor('notes to be displayed', `(() => {
        const tab = app_controller.tab_controller.getTab();
        const boxes = Array.from(document.getElementById(tab.elementId)?.querySelectorAll('.verse-box') || []);
        return ${JSON.stringify(options.notes)}.every(({ verse, text }) => {
            const suffix = ' ' + ${JSON.stringify(options.passage.book)} + ' ' +
                ${options.passage.chapter} + ':' + verse;
            const box = boxes.find(candidate => Array.from(candidate.querySelectorAll('a.nav[name]'))
                .some(anchor => anchor.getAttribute('name').endsWith(suffix)));
            const note = box?.querySelector('.verse-notes-text');
            if (!note || !note.getClientRects().length || !note.textContent.includes(text)) return false;
            const bounds = note.getBoundingClientRect();
            return bounds.top >= 0 && bounds.left >= 0 && bounds.bottom <= innerHeight && bounds.right <= innerWidth;
        });
    })()`);
}

async function openTaggedVerses(webView, options, tagIds) {
    const tagId = tagIds?.[options.listTag];
    if (!tagId) throw new Error(`Seeded tag not found: ${options.listTag}`);
    const verses = [...new Set(options.assignments.filter(entry => entry.tag === options.listTag)
        .map(entry => entry.verse))];
    if (!verses.length) throw new Error(`No assigned verses for tag ${options.listTag}`);
    await webView.evaluate(`app_controller.openTaggedVerses(${JSON.stringify(String(tagId))}, ${JSON.stringify(options.listTag)})`, 120000);
    await webView.waitFor('tagged verses to be displayed', `(() => {
        const tab = app_controller.tab_controller.getTab();
        if (!tab || tab.getTextType() !== 'tagged_verses' ||
            String(tab.getTagIdList()) !== ${JSON.stringify(String(tagId))} ||
            tab.getBibleTranslationId() !== ${JSON.stringify(options.translation)}) return false;
        const boxes = Array.from(document.getElementById(tab.elementId)?.querySelectorAll('.verse-box') || []);
        return ${JSON.stringify(verses)}.every(verse => {
            const suffix = ' ' + ${JSON.stringify(options.passage.book)} + ' ' + ${options.passage.chapter} + ':' + verse;
            return boxes.some(box => {
                const bounds = box.getBoundingClientRect();
                return box.getClientRects().length > 0 && bounds.top >= 0 && bounds.left >= 0 &&
                    bounds.bottom <= innerHeight && bounds.right <= innerWidth &&
                    box.querySelector('.verse-text.first-bible-text')?.textContent.trim() &&
                    Array.from(box.querySelectorAll('a.nav[name]')).some(anchor => anchor.getAttribute('name').endsWith(suffix));
            });
        });
    })()`, 300000);
}

async function openSearchChart(webView, options) {
    await webView.evaluate(`(() => {
        const scope = document.getElementById('search-scope');
        const mode = document.getElementById('search-results-display-mode');
        const type = document.getElementById('search-type');
        if (!scope || !mode || !type) throw new Error('Search controls not found');
        scope.value = 'BIBLE';
        mode.value = 'current-tab';
        type.value = 'phrase';
        for (const id of ['search-is-case-sensitive', 'search-word-boundaries', 'search-extended-verse-boundaries']) {
            const checkbox = document.getElementById(id);
            if (!checkbox) throw new Error('Search option not found: ' + id);
            checkbox.checked = false;
        }
        return app_controller.module_search_controller.startSearch(null, undefined, ${JSON.stringify(options.searchTerm)});
    })()`);
    await webView.waitFor('completed whole-Bible search chart', `(() => {
        const tab = app_controller.tab_controller.getTab();
        const search = app_controller.module_search_controller;
        if (!tab || tab.getTextType() !== 'search_results' || search.isSearchInProgress ||
            search.currentSearchCancelled || tab.getSearchTerm() !== ${JSON.stringify(options.searchTerm)} ||
            tab.getBibleTranslationId() !== ${JSON.stringify(options.translation)} ||
            tab.getSearchOptions().searchScope !== 'BIBLE' || tab.getSearchResultsDisplayMode() !== 'current-tab') return false;
        const results = tab.getSearchResults();
        if (!results?.length || Object.keys(search.getBibleBookStatsFromSearchResults(results)).length < 2) return false;
        const canvas = document.getElementById(tab.elementId)?.querySelector('.verse-statistics-chart');
        if (!canvas || !canvas.getClientRects().length || !canvas.width || !canvas.height ||
            canvas.getAttribute('role') !== 'img' || !canvas.getAttribute('aria-label')) return false;
        const bounds = canvas.getBoundingClientRect();
        if (bounds.bottom <= 0 || bounds.right <= 0 || bounds.top >= innerHeight || bounds.left >= innerWidth) return false;
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (let index = 3; index < pixels.length; index += 4) {
            if (pixels[index] !== 0) return true;
        }
        return false;
    })()`, 300000);
}

async function openInstallationAssistant(webView, options) {
    await webView.waitFor('the first-run assistant', `(() => {
        const button = document.getElementById('add-modules-button');
        return Boolean(button && button.getClientRects().length && !button.disabled &&
            !button.classList.contains('ui-state-disabled'));
    })()`, 300000);
    await webView.evaluate(`(async () => {
        await ipcSettings.set('useSystemTheme', false);
        await ipcSettings.set('useNightMode', ${options.theme === 'dark'});
        const option = document.getElementById('useNightModeOption');
        if (!option?.loadOptionFromSettings) throw new Error('Night mode option not found');
        await option.loadOptionFromSettings();
        await theme_controller.useNightModeBasedOnOption();
        if (document.body.classList.contains('darkmode--activated') !== ${options.theme === 'dark'}) {
            throw new Error('The ${options.theme} theme was not applied');
        }
        if (i18n.language !== ${JSON.stringify(options.locale)}) {
            const locale = document.getElementById('localeSwitchOption');
            if (!locale?.selectEl || !locale.handleChange) throw new Error('Locale switch not found');
            locale.selectEl.value = ${JSON.stringify(options.locale)};
            if (locale.selectEl.value !== ${JSON.stringify(options.locale)}) throw new Error('Requested locale not available');
            await locale.handleChange();
        }
    })()`);
    await webView.waitFor('assistant locale', `(async () => i18n.language === ${JSON.stringify(options.locale)} &&
        (await ipcSettings.get('appLocale', ${JSON.stringify(options.locale)})) === ${JSON.stringify(options.locale)})()`);
    await webView.evaluate(`document.getElementById('add-modules-button').click()`);
    await webView.waitFor('a usable assistant language selection', `(() => {
        const step = document.querySelector('#module-settings-assistant-add-p-0 step-languages');
        const configure = step?.querySelector('.configure-preferred-languages');
        if (!step || !step.getClientRects().length || !configure || configure.disabled) return false;
        return Array.from(step.querySelectorAll('.all-languages assistant-checkbox')).some(item => {
            const input = item.shadowRoot?.querySelector('input[type="checkbox"]');
            const bounds = input?.getBoundingClientRect();
            return item.getClientRects().length > 0 && input && !input.disabled &&
                input.getClientRects().length > 0 && bounds.bottom > 0 && bounds.right > 0 &&
                bounds.top < innerHeight && bounds.left < innerWidth && Number(item.getAttribute('count')) > 0;
        });
    })()`, 300000);
}

async function prepareScene(webView, options, actions = {}) {
    const run = {
        installModule, preparePage, renderChapter, applyScreenshotLayout,
        openTaggedVerses, openSearchChart, openInstallationAssistant, ...actions
    };
    if (options.scene === 'installation-assistant') {
        await run.openInstallationAssistant(webView, options);
        return;
    }
    if (!['passage', 'tagged-verses', 'search-chart'].includes(options.scene)) {
        throw new Error(`Unknown screenshot scene: ${options.scene}`);
    }
    await run.installModule(webView, options);
    await run.preparePage(webView, options);
    await run.renderChapter(webView, options);
    const tagIds = await run.applyScreenshotLayout(webView, options);
    if (options.scene === 'tagged-verses') await run.openTaggedVerses(webView, options, tagIds);
    if (options.scene === 'search-chart') await run.openSearchChart(webView, options);
}

function captureScreenshot(output, orientation, expected, adbCall = adb) {
    const image = adbCall(['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
    const { width, height } = getPngDimensions(image);
    if (width === height || (width > height) !== (orientation === 'landscape')) {
        throw new Error(`Requested ${orientation} screenshot, but capture was ${width}x${height}`);
    }
    if (width !== expected.width || height !== expected.height) {
        throw new Error(`Expected ${expected.width}x${expected.height} screenshot, but capture was ${width}x${height}`);
    }
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, image);
    return { width, height };
}

function displayOverrides(adbCall) {
    const size = adbCall(['shell', 'wm', 'size']);
    const density = adbCall(['shell', 'wm', 'density']);
    const physical = /^Physical size:\s*(\d+)x(\d+)\s*$/m.exec(size);
    const sizeOverride = /^Override size:\s*(\d+)x(\d+)\s*$/m.exec(size);
    const physicalDensity = /^Physical density:\s*(\d+)\s*$/m.exec(density);
    const densityOverride = /^Override density:\s*(\d+)\s*$/m.exec(density);
    if (!physical || !physicalDensity) throw new Error('Could not read emulator display metrics');
    return {
        width: Number((sizeOverride || physical)[1]),
        height: Number((sizeOverride || physical)[2]),
        size: sizeOverride ? `${sizeOverride[1]}x${sizeOverride[2]}` : 'reset',
        densityValue: Number((densityOverride || physicalDensity)[1]),
        density: densityOverride ? densityOverride[1] : 'reset'
    };
}

async function withEmulatorDisplay(adbCall, options, action, wait = waitFor) {
    const setting = name => {
        const value = adbCall(['shell', 'settings', 'get', 'system', name]).trim();
        if (!/^(null|\d+)$/.test(value)) throw new Error(`Invalid Android ${name}: ${value}`);
        return value;
    };
    const rotation = setting('user_rotation');
    const autoRotation = setting('accelerometer_rotation');
    const tablet = /^Pixel Tablet$/i.test(options.device);
    const metrics = displayOverrides(adbCall);
    const expected = tablet ? { width: 1600, height: 2560 } : metrics;
    if (expected.width === expected.height) throw new Error('Cannot infer rotation for a square emulator display');
    const restoreSetting = (name, value) => adbCall(['shell', 'settings', value === 'null' ? 'delete' : 'put',
        'system', name, ...(value === 'null' ? [] : [value])]);
    const naturalLandscape = expected.width > expected.height;
    const rotate = naturalLandscape !== (options.orientation === 'landscape');
    const { width, height } = rotate
        ? { width: expected.height, height: expected.width }
        : expected;
    let rotationForced = false;
    const waitForDisplay = () => wait(`emulator display ${width}x${height}`, () => {
        const actual = getPngDimensions(adbCall(['exec-out', 'screencap', '-p'], { encoding: 'buffer' }));
        if (actual.width === width && actual.height === height) return true;
        // The window manager can miss the settings change, e.g. right after the display size changed
        adbCall(['shell', 'wm', 'fixed-to-user-rotation', 'enabled']);
        rotationForced = true;
        adbCall(['shell', 'wm', 'user-rotation', 'lock', rotate ? '1' : '0']);
        throw new Error(`display is ${actual.width}x${actual.height}`);
    }, 30000);

    let actionError;
    try {
        if (tablet) {
            adbCall(['shell', 'wm', 'size', '1600x2560']);
            adbCall(['shell', 'wm', 'density', '280']);
            const applied = displayOverrides(adbCall);
            if (applied.width !== 1600 || applied.height !== 2560 || applied.densityValue !== 280) {
                throw new Error('Could not apply tablet display metrics');
            }
        }
        adbCall(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']);
        adbCall(['shell', 'settings', 'put', 'system', 'user_rotation', rotate ? '1' : '0']);
        return await action(waitForDisplay, { width, height });
    } catch (error) {
        actionError = error;
        throw error;
    } finally {
        const errors = [];
        for (const restore of [
            ...(rotationForced ? [() => adbCall(['shell', 'wm', 'fixed-to-user-rotation', 'default'])] : []),
            ...(tablet ? [
                () => adbCall(['shell', 'wm', 'size', metrics.size]),
                () => adbCall(['shell', 'wm', 'density', metrics.density])
            ] : []),
            () => restoreSetting('user_rotation', rotation),
            () => restoreSetting('accelerometer_rotation', autoRotation)
        ]) {
            try { restore(); } catch (error) { errors.push(error); }
        }
        if (errors.length) {
            const allErrors = actionError ? [actionError, ...errors] : errors;
            throw new AggregateError(allErrors,
                `Could not restore emulator display settings: ${allErrors.map(error => error.message).join('; ')}`);
        }
    }
}

function parseOptions(argv, availableLocales) {
    return parseSharedOptions(argv, availableLocales, 'android', ROOT);
}

async function main(argv) {
    const locales = readJson(path.join(ROOT, 'ezra-bible-app', 'locales', 'locales.json'), { available: ['en'] }).available;
    const options = parseOptions(argv, locales);
    if (options.help) return console.log(USAGE);
    serial = findEmulator();
    const apk = process.argv.find(arg => arg.endsWith('.apk'))
        ? path.resolve(process.argv.find(arg => arg.endsWith('.apk')))
        : process.env.ANDROID_APK ? path.resolve(process.env.ANDROID_APK) : APK;
    if (!fs.existsSync(apk)) throw new Error(`APK not found: ${apk}`);

    try {
        adb(['shell', 'am', 'force-stop', PACKAGE]);
        await withEmulatorDisplay(adb, options, async (waitForDisplay, dimensions) => {
            adb(['uninstall', PACKAGE]);
            adb(['logcat', '-b', 'all', '-c']);
            adb(['install', apk], { timeout: 300000 });
            try {
                await withWebView(startApp, async webView => {
                    await waitForDisplay();
                    await confirmPrivacyOptions(webView);
                    await prepareScene(webView, options);
                    await sleep(3000);
                    webView.checkExceptions();
                    await dismissLauncherAnr(adb, () => {});
                    captureScreenshot(options.output, options.orientation, dimensions);
                    console.log(`Screenshot written to ${options.output}`);
                });
            } finally {
                adb(['shell', 'am', 'force-stop', PACKAGE]);
            }
        });
    } finally {
        if (forwardedPort) adb(['forward', '--remove', `tcp:${forwardedPort}`]);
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
    parseOptions, parseReference, parseRenderedChapter, parseBookTitle, getPngDimensions,
    findEmulator, captureScreenshot, displayOverrides, withEmulatorDisplay, preparePage, renderChapter,
    seedAnnotations, applyScreenshotLayout, enableNotes, waitForNotes, openTaggedVerses, openSearchChart, openInstallationAssistant,
    prepareScene, WebView, withWebView
};
