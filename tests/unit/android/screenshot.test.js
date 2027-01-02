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
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {
    parseOptions, parseRenderedChapter, getPngDimensions, findEmulator, captureScreenshot, withEmulatorDisplay,
    preparePage, renderChapter, seedAnnotations, applyScreenshotLayout, enableNotes, waitForNotes, openTaggedVerses, openSearchChart,
    openInstallationAssistant, prepareScene, WebView, withWebView
} = require('../../../scripts/android/screenshot');
const { planRuns } = require('../../../scripts/android/screenshot-set');
const { screenshotSetForPlatform } = require('../../../scripts/shared/screenshot');
const sharedSet = require('../../../scripts/screenshots.json');
const set = screenshotSetForPlatform(sharedSet, 'android');

const locales = ['en', 'de'];
const args = ['--passage', 'John.3', '--tags', 'Love,Salvation',
    '--assign', 'Love:John.3.16;Salvation:John.3.16,John.3.17'];

test('parses Android screenshot options and shared assignments', () => {
    const options = parseOptions(args, locales);
    assert.deepEqual(options.tags, ['Love', 'Salvation']);
    assert.deepEqual(options.assignments, [
        { tag: 'Love', verse: 16 }, { tag: 'Salvation', verse: 16 }, { tag: 'Salvation', verse: 17 }
    ]);
    assert.equal(options.scrollTo, 16);
    assert.equal(options.orientation, 'portrait');
    assert.equal(parseOptions([...args, '--no-red-letters'], locales).redLetters, false);
});

test('rejects invalid Android screenshot options', () => {
    for (const invalid of [
        [],
        ['--passage', 'John'],
        ['--passage', 'John.3', '--locale', 'xx'],
        ['--passage', 'John.3', '--theme', 'blue'],
        ['--passage', 'John.3', '--orientation', 'diagonal']
    ]) assert.throws(() => parseOptions(invalid, locales), Error);
});

test('defaults tablets to landscape while honoring explicit orientations', () => {
    assert.equal(parseOptions([...args, '--device', 'Pixel Tablet'], locales).orientation, 'landscape');
    assert.equal(parseOptions([...args, '--device', 'Pixel Tablet', '--orientation', 'portrait'], locales).orientation, 'portrait');
    assert.equal(parseOptions([...args, '--device', 'Pixel 9', '--orientation', 'landscape'], locales).orientation, 'landscape');
});

function png(width, height) {
    const image = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(image);
    image.writeUInt32BE(width, 16);
    image.writeUInt32BE(height, 20);
    return image;
}

function fakeDisplay({ size = null, density = null, rotation = '2', autoRotation = '1' } = {}) {
    const calls = [];
    const state = { size, density, user_rotation: rotation, accelerometer_rotation: autoRotation };
    const adb = args => {
        calls.push(args);
        const command = args.join(' ');
        if (command === 'shell wm size') return `Physical size: 1080x2400\n${state.size ? `Override size: ${state.size}\n` : ''}`;
        if (command === 'shell wm density') return `Physical density: 420\n${state.density ? `Override density: ${state.density}\n` : ''}`;
        if (args.slice(0, 4).join(' ') === 'shell settings get system') return state[args[4]] ?? 'null';
        if (args.slice(0, 4).join(' ') === 'shell settings put system') { state[args[4]] = args[5]; return ''; }
        if (args.slice(0, 4).join(' ') === 'shell settings delete system') { state[args[4]] = null; return ''; }
        if (args.slice(0, 3).join(' ') === 'shell wm size') { state.size = args[3] === 'reset' ? null : args[3]; return ''; }
        if (args.slice(0, 3).join(' ') === 'shell wm density') { state.density = args[3] === 'reset' ? null : args[3]; return ''; }
        if (command === 'exec-out screencap -p') {
            const [width, height] = (state.size || '1080x2400').split('x').map(Number);
            return state.user_rotation === '1' ? png(height, width) : png(width, height);
        }
        throw new Error(`Unexpected adb command: ${command}`);
    };
    return { adb, state, calls };
}

test('uses tablet display metrics and restores existing overrides after capture', async () => {
    const display = fakeDisplay({ size: '900x1600', density: '360', rotation: null, autoRotation: '1' });
    const options = parseOptions([...args, '--device', 'Pixel Tablet'], locales);
    await withEmulatorDisplay(display.adb, options, async waitForDisplay => {
        assert.deepEqual(display.state, { size: '1600x2560', density: '280', user_rotation: '1', accelerometer_rotation: '0' });
        await waitForDisplay();
    }, async (description, check) => assert.equal(check(), true, description));
    assert.deepEqual(display.state, { size: '900x1600', density: '360', user_rotation: null, accelerometer_rotation: '1' });
});

test('honors portrait orientation for the tablet display', async () => {
    const display = fakeDisplay();
    await withEmulatorDisplay(display.adb, { device: 'Pixel Tablet', orientation: 'portrait' },
        async (waitForDisplay, dimensions) => {
            assert.equal(display.state.user_rotation, '0');
            assert.deepEqual(dimensions, { width: 1600, height: 2560 });
            await waitForDisplay();
        }, async (description, check) => assert.equal(check(), true, description));
});

test('forces the rotation when the display ignores the setting', async () => {
    const display = fakeDisplay();
    let locked = false;
    const commands = [];
    const adb = command => {
        const text = command.join(' ');
        if (text.startsWith('shell wm fixed-to-user-rotation') || text.startsWith('shell wm user-rotation')) {
            commands.push(text);
            locked ||= text === 'shell wm user-rotation lock 1';
            return '';
        }
        if (text === 'exec-out screencap -p' && !locked) return png(1600, 2560);
        return display.adb(command);
    };
    const wait = async (description, check) => {
        assert.throws(check, /display is 1600x2560/);
        assert.equal(check(), true);
    };
    await withEmulatorDisplay(adb, { device: 'Pixel Tablet', orientation: 'landscape' },
        waitForDisplay => waitForDisplay(), wait);
    assert.deepEqual(commands, [
        'shell wm fixed-to-user-rotation enabled',
        'shell wm user-rotation lock 1',
        'shell wm fixed-to-user-rotation default'
    ]);
    assert.equal(display.state.user_rotation, '2');
});

test('restores display settings after setup or capture fails', async () => {
    for (const failSetup of [true, false]) {
        const display = fakeDisplay();
        const adb = command => {
            if (failSetup && command.join(' ') === 'shell wm density 280') throw new Error('setup failed');
            return display.adb(command);
        };
        await assert.rejects(withEmulatorDisplay(adb, { device: 'Pixel Tablet', orientation: 'landscape' },
            async () => { throw new Error('capture failed'); }), failSetup ? /setup failed/ : /capture failed/);
        assert.deepEqual(display.state, { size: null, density: null, user_rotation: '2', accelerometer_rotation: '1' });
    }
});

test('attempts every restoration and reports both capture and restoration errors', async () => {
    const display = fakeDisplay();
    const adb = command => {
        if (command.join(' ') === 'shell wm size reset') throw new Error('restore size failed');
        return display.adb(command);
    };
    await assert.rejects(withEmulatorDisplay(adb, { device: 'Pixel Tablet', orientation: 'landscape' },
        async () => { throw new Error('capture failed'); }), /capture failed; restore size failed/);
    assert.equal(display.state.density, null);
    assert.equal(display.state.user_rotation, '2');
    assert.equal(display.state.accelerometer_rotation, '1');
});

test('rotates phones only when requested and waits for the foreground display', async () => {
    const display = fakeDisplay();
    await withEmulatorDisplay(display.adb, { device: 'Pixel 9', orientation: 'landscape' }, async waitForDisplay => {
        assert.equal(display.state.user_rotation, '1');
        await waitForDisplay();
    }, async (description, check) => assert.equal(check(), true, description));
    assert.equal(display.state.user_rotation, '2');
    assert.equal(display.calls.some(call => call.slice(0, 3).join(' ') === 'shell wm size' && call.length === 4), false);
});

test('rejects wrong screenshot orientation without overwriting the output', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-screenshot-test-'));
    t.after(() => fs.rmSync(directory, { recursive: true }));
    const output = path.join(directory, 'image.png');
    fs.writeFileSync(output, 'existing');
    const dimensions = { width: 2560, height: 1600 };
    assert.throws(() => captureScreenshot(output, 'landscape', dimensions, () => png(1080, 2400)), /1080x2400/);
    assert.throws(() => captureScreenshot(output, 'landscape', dimensions, () => png(2400, 1080)), /Expected 2560x1600/);
    assert.equal(fs.readFileSync(output, 'utf8'), 'existing');
    assert.deepEqual(captureScreenshot(output, 'landscape', dimensions, () => png(2560, 1600)), dimensions);
});

test('reads rendered verses for Android chapter seeding', () => {
    const html = '<div class="verse-box" abs-verse-nr="91" verse-bible-book-short="John">' +
        '<a class="nav" name="verse-list-tabs-1-1 John 3:16"></a>' +
        '<div class="verse-reference-content">3,16</div></div>';
    assert.deepEqual(parseRenderedChapter(html, 'John', 3),
        [{ verse: 16, absolute: 91, label: '3,16', anchor: 'verse-list-tabs-1-1 John 3:16' }]);
});

test('reads screenshot PNG dimensions', () => {
    const png = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.writeUInt32BE(1080, 16);
    png.writeUInt32BE(1920, 20);
    assert.deepEqual(getPngDimensions(png), { width: 1080, height: 1920 });
});

test('selects exactly one running emulator', () => {
    const adb = args => args[0] === 'devices'
        ? 'List of devices attached\nemulator-5554\tdevice\nemulator-5556\tdevice\n'
        : '';
    assert.throws(() => findEmulator(adb, {}), /exactly one running emulator/);
    assert.equal(findEmulator(adb, { ANDROID_SERIAL: 'emulator-5556' }), 'emulator-5556');
});

test('plans Android screenshot sets', () => {
    const runs = planRuns(sharedSet, { outputDirectory: '/tmp/screenshots', timestamp: 'test' });
    assert.equal(runs.length, set.languages.length * (set.devices.length * set.themes.length + 5));
    assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    for (const { args, output } of runs) {
        if (!output.endsWith('-john-3.png') && !output.endsWith('-john-3-tablet-portrait.png')) continue;
        const options = parseOptions(args, locales);
        const tablet = options.device === 'Pixel Tablet' && !output.endsWith('-tablet-portrait.png');
        assert.equal(options.orientation, tablet ? 'landscape' : 'portrait');
        assert.deepEqual(options.tags, tablet ? ['Love', 'Salvation', 'Light vs. Darkness'] : ['Love', 'Salvation']);
        assert.deepEqual(options.assignments.filter(assignment => assignment.tag === 'Light vs. Darkness'),
            tablet ? [19, 20, 21].map(verse => ({ tag: 'Light vs. Darkness', verse })) : []);
    }
    assert.throws(() => planRuns({ ...set, screenshots: [{ name: '../x', passage: 'John.3' }] }), /Invalid screenshot name/);
});

test('activates the installed translation and closes the first-run assistant', async () => {
    const calls = [];
    const settings = new Map();
    const redLetterOption = { isChecked: false, loadOptionFromSettings: async function () {
        this.isChecked = settings.get('redLetters');
    } };
    let darkMode = false;
    const nightModeOption = { isChecked: false, loadOptionFromSettings: async function () {
        this.isChecked = settings.get('useNightMode');
    } };
    const context = {
        ipcSettings: { set: async (key, value) => { settings.set(key, value); calls.push(['set', key, value]); } },
        ipcNsi: { refreshLocalModuleSnapshot: async () => calls.push(['snapshot']) },
        app_controller: { tab_controller: {
            setBibleTranslationId: id => calls.push(['translation', id]),
            refreshBibleTranslations: async () => calls.push(['menus'])
        } },
        theme_controller: { useNightModeBasedOnOption: async () => { darkMode = nightModeOption.isChecked; } },
        document: {
            body: { classList: { contains: () => darkMode } },
            getElementById: id => ({ redLetterOption, useNightModeOption: nightModeOption })[id],
            querySelectorAll: () => [
            { getClientRects: () => [1], click: () => calls.push(['close']) },
            { getClientRects: () => [], click: () => assert.fail('hidden dialog') }
        ] }
    };
    const evaluate = expression => vm.runInNewContext(expression, context);
    await preparePage({ evaluate }, parseOptions([...args, '--theme', 'dark'], locales));
    assert.equal(darkMode, true);
    await preparePage({ evaluate }, parseOptions(args, locales));
    assert.equal(darkMode, false);
    context.theme_controller.useNightModeBasedOnOption = async () => {};
    await assert.rejects(preparePage({ evaluate }, parseOptions([...args, '--theme', 'dark'], locales)),
        /dark theme was not applied/);
    context.theme_controller.useNightModeBasedOnOption = async () => {};
    calls.length = 0;
    await preparePage({ evaluate: expression => vm.runInNewContext(expression, context) }, parseOptions(args, locales));
    assert.equal(redLetterOption.isChecked, true);
    await preparePage({ evaluate: expression => vm.runInNewContext(expression, context) },
        parseOptions([...args, '--no-red-letters'], locales));
    assert.equal(redLetterOption.isChecked, false);
    assert.ok(calls.findIndex(call => call[0] === 'snapshot') < calls.findIndex(call => call[0] === 'translation'));
    assert.deepEqual(calls.filter(call => ['translation', 'menus', 'close'].includes(call[0])).slice(0, 3),
        [['translation', 'KJV'], ['menus'], ['close']]);
});

test('requires the requested chapter and translation in the active tab', async () => {
    let chapter = 3;
    let translation = 'NASB';
    let anchorName = 'verse-list-tabs-1-1 John 3:1';
    const box = {
        getAttribute: name => name === 'verse-bible-book-short' ? 'John' : null,
        getClientRects: () => [1],
        querySelectorAll: () => [{ getAttribute: () => anchorName }]
    };
    const context = {
        document: { getElementById: () => ({ querySelectorAll: () => [box] }) },
        app_controller: {
            tab_controller: { getTab: () => ({
                elementId: 'tab', getBibleTranslationId: () => translation,
                getBook: () => 'John', getChapter: () => chapter
            }) },
            text_controller: { loadBook: async () => true }
        }
    };
    const webView = {
        evaluate: expression => vm.runInNewContext(expression, context),
        waitFor: async (description, expression) => {
            assert.equal(vm.runInNewContext(expression, context), false);
            translation = 'KJV';
            chapter = 2;
            assert.equal(vm.runInNewContext(expression, context), false);
            chapter = 3;
            anchorName = 'verse-list-tabs-1-1 John 2:1';
            assert.equal(vm.runInNewContext(expression, context), false);
            anchorName = 'verse-list-tabs-1-1 John 3:1';
            assert.equal(vm.runInNewContext(expression, context), true);
        }
    };
    await renderChapter(webView, parseOptions(args, locales));
    context.app_controller.text_controller.loadBook = async () => false;
    await assert.rejects(renderChapter(webView, parseOptions(args, locales)), /Could not load John 3/);
});

test('assigns tags using rendered absolute verse numbers and versification', async () => {
    const calls = [];
    const boxes = [16, 17].map((verse, index) => ({
        querySelectorAll: () => [{ getAttribute: () => `verse-list-tabs-1-1 John 3:${verse}` }],
        getAttribute: name => name === 'abs-verse-nr' ? String(66 + index) : 'heb-john-66'
    }));
    const context = {
        document: { getElementById: () => ({ querySelectorAll: () => boxes }) },
        app_controller: { tab_controller: { getTab: () => ({ elementId: 'tab' }) } },
        ipcDb: {
            createNewTag: async title => ({ success: true, dbObject: { id: title === 'Love' ? 1 : 2 } }),
            _ipcRenderer: { call: async (channel, id, verses, versification) => {
                calls.push({ channel, id, absolute: verses[0]._absoluteVerseNr, versification });
                return { success: true };
            } }
        }
    };
    const tagIds = await seedAnnotations({ evaluate: expression => vm.runInNewContext(expression, context) }, parseOptions(args, locales));
    assert.deepEqual({ ...tagIds }, { Love: 1, Salvation: 2 });
    assert.deepEqual(calls, [
        { channel: 'db_updateTagsOnVerses', id: 1, absolute: 66, versification: 'HEBREW' },
        { channel: 'db_updateTagsOnVerses', id: 2, absolute: 66, versification: 'HEBREW' },
        { channel: 'db_updateTagsOnVerses', id: 2, absolute: 67, versification: 'HEBREW' }
    ]);
    boxes.pop();
    await assert.rejects(seedAnnotations({ evaluate: expression => vm.runInNewContext(expression, context) },
        parseOptions(args, locales)), /Verse not found: John 3:17/);
});

test('seeds notes on tagged and untagged verses using rendered identities', async () => {
    const calls = [];
    const boxes = [16, 17].map((verse, index) => ({
        querySelectorAll: () => [{ getAttribute: () => `verse-list-tabs-1-1 John 3:${verse}` }],
        getAttribute: name => name === 'abs-verse-nr' ? String(66 + index) : 'heb-john-66'
    }));
    const context = {
        document: { getElementById: () => ({ querySelectorAll: () => boxes }) },
        app_controller: { tab_controller: { getTab: () => ({ elementId: 'tab' }) } },
        ipcDb: {
            createNewTag: async () => ({ success: true, dbObject: { id: 1 } }),
            _ipcRenderer: { call: async () => ({ success: true }) },
            persistNote: async (text, verse, versification) => {
                calls.push({ text, absolute: verse._absoluteVerseNr, versification });
                return { success: true };
            }
        }
    };
    const options = parseOptions(['--passage', 'John.3', '--tags', 'Love', '--assign', 'Love:John.3.16',
        '--notes', JSON.stringify([{ reference: 'John.3.16', text: 'First' },
            { reference: 'John.3.17', text: 'Second' }])], locales);
    const webView = { evaluate: expression => vm.runInNewContext(expression, context) };
    await seedAnnotations(webView, options);
    assert.deepEqual(calls, [{ text: 'First', absolute: 66, versification: 'HEBREW' },
        { text: 'Second', absolute: 67, versification: 'HEBREW' }]);
    context.ipcDb.persistNote = async () => ({ success: false });
    await assert.rejects(seedAnnotations(webView, options), /Could not save note/);
});

test('requires note text to be visible within the captured viewport', async () => {
    const options = parseOptions(['--passage', 'John.3', '--notes',
        JSON.stringify([{ reference: 'John.3.16', text: 'A note' }])], locales);
    const state = { verse: 16, text: 'A note', visible: true, offscreen: false };
    const note = {
        get textContent() { return state.text; },
        getClientRects: () => state.visible ? [1] : [],
        getBoundingClientRect: () => state.offscreen ? { top: 490, bottom: 510, left: 0, right: 100 } :
            { top: 10, bottom: 50, left: 0, right: 100 }
    };
    const box = {
        querySelectorAll: () => [{ getAttribute: () => `verse-list-tabs-1-1 John 3:${state.verse}` }],
        querySelector: () => note
    };
    const context = {
        innerHeight: 500, innerWidth: 500,
        app_controller: { tab_controller: { getTab: () => ({ elementId: 'tab' }) } },
        document: { getElementById: () => ({ querySelectorAll: () => [box] }) }
    };
    const webView = { waitFor: async (description, expression) => {
        const check = () => vm.runInNewContext(expression, context);
        for (const [key, value] of [['verse', 17], ['text', 'Other'], ['visible', false], ['offscreen', true]]) {
            const original = state[key];
            state[key] = value;
            assert.equal(check(), false, key);
            state[key] = original;
        }
        assert.equal(check(), true);
    } };
    await waitForNotes(webView, options);
});

test('enables notes and hides empty note boxes', async () => {
    const calls = [];
    const options = Object.fromEntries(['showNotesOption', 'hideEmptyNotesOption'].map(id =>
        [id, { setOptionChecked: async () => calls.push(id) }]));
    const context = {
        document: { getElementById: id => options[id] },
        ipcSettings: { set: async (key, value) => calls.push([key, value]) },
        app_controller: { optionsMenu: {
            showOrHideVerseNotesBasedOnOption: () => calls.push('show'),
            hideEmptyNotesBasedOnOption: () => calls.push('hideEmpty')
        } }
    };
    const webView = { evaluate: expression => vm.runInNewContext(expression, context) };
    await enableNotes(webView);
    assert.deepEqual(calls, [['showNotes', true], ['hideEmptyNotes', true],
        'showNotesOption', 'hideEmptyNotesOption', 'show', 'hideEmpty']);
    delete options.hideEmptyNotesOption;
    await assert.rejects(enableNotes(webView), /Notes display options not found/);
});

test('reports WebView errors immediately instead of timing out', async () => {
    const socket = { addEventListener() {} };
    const view = new WebView(socket);
    view.evaluate = async () => { throw new Error('DevTools connection closed'); };
    await assert.rejects(view.waitFor('chapter', 'true', 300000), /DevTools connection closed/);
    view.exceptions.push('startup exception');
    await assert.rejects(view.waitFor('chapter', 'true', 300000), /startup exception/);
});

test('closes the DevTools connection on capture failure', async () => {
    let closed = false;
    const view = { socket: { close: () => { closed = true; } } };
    await assert.rejects(withWebView(async () => view, async () => {
        throw new Error('capture failed');
    }), /capture failed/);
    assert.equal(closed, true);
});

test('a successful capture closes its WebSocket and lets the runner exit', async t => {
    const server = http.createServer();
    server.on('upgrade', (request, socket) => {
        const accept = createHash('sha1')
            .update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
            .digest('base64');
        socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n' +
            `Connection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        socket.on('data', data => {
            if ((data[0] & 0x0f) === 8) socket.end(Buffer.from([0x88, 0x00]));
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const modulePath = path.resolve(__dirname, '../../../scripts/android/screenshot.js');
    const script = `
        const { withWebView } = require(${JSON.stringify(modulePath)});
        const socket = new WebSocket('ws://127.0.0.1:${server.address().port}');
        socket.addEventListener('open', async () => {
            await withWebView(async () => ({ socket }), async () => console.log('captured'));
        });
    `;
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const result = await new Promise(resolve => {
        const timer = setTimeout(() => {
            child.kill();
            resolve({ timedOut: true });
        }, 5000);
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            resolve({ code, signal });
        });
    });
    assert.equal(result.timedOut, undefined, 'runner did not exit after capture');
    assert.equal(result.code, 0, stderr);
    assert.match(stdout, /captured/);
});

test('positions chapter-relative verses and checks tags and the tag panel', async () => {
    const calls = [];
    const names = { 15: [], 16: ['Love', 'Salvation'], 17: ['Salvation'] };
    const boxes = Object.entries(names).map(([verse, tags]) => ({
        getAttribute: name => ({
            'verse-bible-book-short': 'John', 'abs-verse-nr': String(Number(verse) + 50),
            'verse-reference-id': `eng-john-${Number(verse) + 50}`
        })[name],
        getClientRects: () => [1],
        scrollIntoView: () => calls.push(['scroll', Number(verse)]),
        querySelector: () => ({ classList: { add: (...classes) => calls.push(['select', Number(verse), ...classes]) } }),
        querySelectorAll: selector => selector === 'a.nav[name]'
            ? [{ getAttribute: () => `verse-list-tabs-1-1 John 3:${verse}` }]
            : tags.map(innerText => ({ innerText, getClientRects: () => [1] }))
    }));
    let active = false;
    let listedTags = [];
    const panel = {
        classList: { contains: () => active },
        click: () => {
            active = !active;
            // Like the app, only reload the tags when the panel is reopened
            listedTags = active && panel.closed ? ['Love', 'Salvation'] : [];
            panel.closed ||= !active;
        }
    };
    const tab = {
        elementId: 'tab', getBibleTranslationId: () => 'KJV',
        getBook: () => 'John', getChapter: () => 3
    };
    const redLetterOption = { isChecked: true };
    let redLettersApplied = false;
    const verseList = { classList: { contains: () => redLettersApplied } };
    const context = {
        setTimeout: resolve => resolve(),
        document: {
            querySelectorAll: () => listedTags.map(textContent => ({ textContent })),
            getElementById: id => ({
                tab: { querySelectorAll: () => boxes, querySelector: () => verseList },
                'tag-panel-button': panel,
                redLetterOption,
                showTagsOption: { setOptionChecked: async () => {} }
            })[id]
        },
        app_controller: {
            tab_controller: { getTab: () => tab },
            text_controller: { loadBook: async () => true },
            optionsMenu: {
                showOrHideVerseTagsBasedOnOption() {},
                renderRedLettersBasedOnOption: () => { redLettersApplied = redLetterOption.isChecked; }
            }
        },
        ipcSettings: { set: async () => {} },
        ipcDb: {
            createNewTag: async () => ({ success: true, dbObject: { id: 1 } }),
            _ipcRenderer: { call: async () => ({ success: true }) }
        }
    };
    const checks = [];
    const webView = {
        evaluate: expression => vm.runInNewContext(expression, context),
        waitFor: async (description, expression) => {
            checks.push(description);
            assert.equal(vm.runInNewContext(expression, context), true, description);
            if (description === 'assigned tags to be displayed') {
                names[17].length = 0;
                assert.equal(vm.runInNewContext(expression, context), false);
            }
        }
    };
    const options = parseOptions([...args, '--scroll-to', 'John.3.15', '--selected-verse', 'John.3.16', '--tag-panel'], locales);
    await applyScreenshotLayout(webView, options);
    assert.deepEqual(calls, [
        ['scroll', 15], ['select', 16, 'ui-selected', 'ui-selectee']
    ]);
    assert.ok(checks.includes('assigned tags to be displayed'));
    assert.ok(checks.includes('tag panel to open'));
    assert.ok(checks.includes('tags to be listed in the tag panel'));
    redLetterOption.isChecked = false;
    redLettersApplied = true;
    names[17].push('Salvation');
    await applyScreenshotLayout(webView, parseOptions([...args, '--no-red-letters'], locales));
    assert.equal(redLettersApplied, false);
    assert.equal(active, false);
    assert.ok(checks.includes('tag panel to close'));
    redLetterOption.isChecked = true;
    await assert.rejects(applyScreenshotLayout(webView, parseOptions([...args, '--no-red-letters'], locales)),
        /Red letters option was not applied/);
    redLetterOption.isChecked = false;
    redLettersApplied = true;
    context.app_controller.optionsMenu.renderRedLettersBasedOnOption = () => {};
    await assert.rejects(applyScreenshotLayout(webView, parseOptions([...args, '--no-red-letters'], locales)),
        /Red letters option was not applied/);
});

test('dispatches each scene and stops before installation for the assistant', async () => {
    const calls = [];
    const tagIds = { Love: 42 };
    const actions = Object.fromEntries(['installModule', 'preparePage', 'renderChapter', 'applyScreenshotLayout',
        'openTaggedVerses', 'openSearchChart', 'openInstallationAssistant'].map(name => [name, async (...params) => {
        calls.push([name, ...params]);
        if (name === 'applyScreenshotLayout') return tagIds;
    }]));
    const view = {};
    for (const [scene, extra] of [['passage', []], ['tagged-verses', ['--list-tag', 'Love']],
        ['search-chart', ['--search-term', 'love']], ['installation-assistant', []]]) {
        calls.length = 0;
        const sceneArgs = scene === 'passage' || scene === 'tagged-verses' ? args : ['--passage', 'John.3'];
        const options = parseOptions([...sceneArgs, '--scene', scene, ...extra], locales);
        await prepareScene(view, options, actions);
        const names = calls.map(call => call[0]);
        const baseline = ['installModule', 'preparePage', 'renderChapter', 'applyScreenshotLayout'];
        assert.deepEqual(names, scene === 'installation-assistant' ? ['openInstallationAssistant'] :
            [...baseline, ...(scene === 'tagged-verses' ? ['openTaggedVerses'] :
                scene === 'search-chart' ? ['openSearchChart'] : [])]);
        if (scene === 'tagged-verses') assert.equal(calls.at(-1)[3], tagIds);
    }
    calls.length = 0;
    await assert.rejects(prepareScene(view, { scene: 'unknown' }, actions), /Unknown screenshot scene/);
    assert.equal(calls.length, 0);
    actions.renderChapter = async () => { throw new Error('render failed'); };
    await assert.rejects(prepareScene(view, { scene: 'tagged-verses' }, actions), /render failed/);
    assert.equal(calls.some(call => call[0] === 'openTaggedVerses'), false);
});

test('opens the seeded tag and checks the selected tab and every expected verse', async () => {
    const options = parseOptions([...args, '--scene', 'tagged-verses', '--list-tag', 'Salvation'], locales);
    const state = { type: 'book', id: '', translation: 'KJV', missing: 0, hidden: 0, blank: 0, offscreen: 0 };
    const tab = { elementId: 'tab', getTextType: () => state.type, getTagIdList: () => state.id,
        getBibleTranslationId: () => state.translation };
    const boxes = [16, 17].map(verse => ({
        getClientRects: () => state.hidden === verse ? [] : [1],
        getBoundingClientRect: () => state.offscreen === verse ? { top: 490, bottom: 510, left: 0, right: 100 } :
            { top: 10, bottom: 50, left: 0, right: 100 },
        querySelector: selector => selector === '.verse-text.first-bible-text'
            ? { textContent: state.blank === verse ? '' : 'Verse text' } : { textContent: '' },
        querySelectorAll: () => [{ getAttribute: () => `verse-list-tabs-1-1 John 3:${verse}` }]
    }));
    const calls = [];
    const context = {
        innerHeight: 500, innerWidth: 500,
        document: { getElementById: () => ({ querySelectorAll: () => boxes.filter((box, index) => state.missing !== index + 16) }) },
        app_controller: { tab_controller: { getTab: () => tab }, openTaggedVerses: async (id, title) => {
            calls.push([id, title]); state.id = id; state.type = 'tagged_verses';
        } }
    };
    const webView = { evaluate: expression => vm.runInNewContext(expression, context),
        waitFor: async (description, expression) => {
            const check = () => vm.runInNewContext(expression, context);
            for (const [key, value] of [['type', 'book'], ['id', '99'], ['translation', 'OTHER'],
                ['missing', 17], ['hidden', 16], ['blank', 17], ['offscreen', 16]]) {
                const original = state[key]; state[key] = value;
                assert.equal(check(), false, key); state[key] = original;
            }
            assert.equal(check(), true);
        } };
    await openTaggedVerses(webView, options, { Salvation: 73 });
    assert.deepEqual(calls, [['73', 'Salvation']]);
    await assert.rejects(openTaggedVerses(webView, options, {}), /Seeded tag not found/);
    await assert.rejects(openTaggedVerses(webView, { ...options, assignments: [] }, { Salvation: 73 }), /No assigned verses/);
});

test('runs a whole-Bible search and requires a completed, visible nonblank chart', async () => {
    const options = parseOptions(['--passage', 'John.3', '--scene', 'search-chart', '--search-term', 'love'], locales);
    const controls = Object.fromEntries(['search-scope', 'search-type', 'search-results-display-mode',
        'search-is-case-sensitive', 'search-word-boundaries', 'search-extended-verse-boundaries'].map(id => [id, {}]));
    const state = { type: 'search_results', translation: 'KJV', term: 'love', scope: 'BIBLE', mode: 'current-tab',
        busy: false, cancelled: false, results: [{ bibleBookShortTitle: 'John' }, { bibleBookShortTitle: 'Gen' }],
        visible: true, ready: true, offscreen: false, pixels: [0, 0, 0, 255] };
    const canvas = { width: 1, height: 1, getClientRects: () => state.visible ? [1] : [],
        getAttribute: name => state.ready ? (name === 'role' ? 'img' : 'Verse statistics chart: 2') : null,
        getBoundingClientRect: () => state.offscreen ? { top: 1000, bottom: 1010, left: 0, right: 10 } :
            { top: 0, bottom: 10, left: 0, right: 10 },
        getContext: () => ({ getImageData: () => ({ data: state.pixels }) }) };
    const tab = { elementId: 'tab', getTextType: () => state.type, getBibleTranslationId: () => state.translation,
        getSearchTerm: () => state.term, getSearchOptions: () => ({ searchScope: state.scope }),
        getSearchResultsDisplayMode: () => state.mode, getSearchResults: () => state.results };
    const calls = [];
    const search = { get isSearchInProgress() { return state.busy; }, get currentSearchCancelled() { return state.cancelled; },
        startSearch: (...params) => { calls.push(params); },
        getBibleBookStatsFromSearchResults: results => Object.fromEntries(results.map(result => [result.bibleBookShortTitle, 1])) };
    const context = { innerHeight: 500, innerWidth: 500,
        document: { getElementById: id => id === 'tab' ? { querySelector: () => canvas } : controls[id] },
        app_controller: { tab_controller: { getTab: () => tab }, module_search_controller: search } };
    const webView = { evaluate: expression => vm.runInNewContext(expression, context),
        waitFor: async (description, expression) => {
            const check = () => vm.runInNewContext(expression, context);
            for (const [key, value] of [['type', 'book'], ['translation', 'OTHER'], ['term', 'other'],
                ['scope', 'CURRENT_BOOK'], ['mode', 'popup'], ['busy', true], ['cancelled', true],
                ['results', [{ bibleBookShortTitle: 'John' }]], ['visible', false], ['ready', false], ['offscreen', true],
                ['pixels', [0, 0, 0, 0]]]) {
                const original = state[key]; state[key] = value;
                assert.equal(check(), false, key); state[key] = original;
            }
            assert.equal(check(), true);
        } };
    await openSearchChart(webView, options);
    assert.deepEqual(calls, [[null, undefined, 'love']]);
    assert.equal(controls['search-scope'].value, 'BIBLE');
    assert.equal(controls['search-type'].value, 'phrase');
    assert.equal(controls['search-results-display-mode'].value, 'current-tab');
    assert.equal(controls['search-is-case-sensitive'].checked, false);
    delete controls['search-scope'];
    await assert.rejects(openSearchChart(webView, options), /Search controls not found/);
});

test('requires a loaded, visible and enabled language checkbox in the first-run assistant', async () => {
    const state = { buttonVisible: true, buttonDisabled: false, stepVisible: true, loading: false,
        inputDisabled: false, inputVisible: true, offscreen: false, itemVisible: true, count: '59', clicked: false,
        dark: false };
    const button = { getClientRects: () => state.buttonVisible ? [1] : [], get disabled() { return state.buttonDisabled; },
        classList: { contains: () => state.buttonDisabled }, click: () => { state.clicked = true; } };
    const input = { get disabled() { return state.inputDisabled; }, getClientRects: () => state.inputVisible ? [1] : [],
        getBoundingClientRect: () => state.offscreen ? { top: 1000, bottom: 1010, left: 0, right: 10 } :
            { top: 0, bottom: 10, left: 0, right: 10 } };
    const item = { getClientRects: () => state.itemVisible ? [1] : [], getAttribute: () => state.count,
        shadowRoot: { querySelector: () => input } };
    const step = { getClientRects: () => state.stepVisible ? [1] : [],
        querySelector: () => ({ disabled: state.loading }), querySelectorAll: () => [item] };
    const settings = new Map();
    const locale = { selectEl: { value: 'en' }, handleChange: async () => {
        context.i18n.language = locale.selectEl.value;
        settings.set('appLocale', locale.selectEl.value);
    } };
    const context = { innerHeight: 500, innerWidth: 500, i18n: { language: 'en' },
        ipcSettings: { set: async (key, value) => settings.set(key, value), get: async (key, fallback) => settings.get(key) ?? fallback },
        theme_controller: { useNightModeBasedOnOption: async () => { state.dark = settings.get('useNightMode'); } },
        document: { getElementById: id => id === 'useNightModeOption' ? { loadOptionFromSettings: async () => {} } :
            id === 'localeSwitchOption' ? locale : button,
            body: { classList: { contains: () => state.dark } }, querySelector: () => state.clicked ? step : null } };
    const webView = { evaluate: expression => vm.runInNewContext(expression, context),
        waitFor: async (description, expression) => {
            const check = async () => Boolean(await vm.runInNewContext(expression, context));
            if (description === 'assistant locale') return assert.equal(await check(), true);
            const cases = state.clicked ? [['stepVisible', false], ['loading', true], ['inputDisabled', true],
                ['inputVisible', false], ['offscreen', true], ['itemVisible', false], ['count', '0']] :
                [['buttonVisible', false], ['buttonDisabled', true]];
            for (const [key, value] of cases) {
                const original = state[key]; state[key] = value;
                assert.equal(await check(), false, key); state[key] = original;
            }
            assert.equal(await check(), true);
        } };
    await openInstallationAssistant(webView, { locale: 'de', theme: 'dark' });
    assert.equal(state.clicked, true);
    assert.equal(state.dark, true);
    assert.equal(context.i18n.language, 'de');
    assert.equal(settings.get('appLocale'), 'de');
});
