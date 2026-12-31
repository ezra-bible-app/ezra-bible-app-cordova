const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {
    parseOptions, parseRenderedChapter, getPngDimensions, findEmulator,
    preparePage, renderChapter, seedAnnotations, applyScreenshotLayout, WebView, withWebView
} = require('../../../scripts/android/screenshot');
const { planRuns } = require('../../../scripts/android/screenshot-set');
const set = require('../../../scripts/android/screenshots.json');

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
    const runs = planRuns(set, { outputDirectory: '/tmp/screenshots', timestamp: 'test' });
    assert.equal(runs.length, set.devices.length * set.languages.length * set.themes.length * set.screenshots.length);
    assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    for (const { args } of runs) assert.doesNotThrow(() => parseOptions(args, locales));
    assert.throws(() => planRuns({ ...set, screenshots: [{ name: '../x', passage: 'John.3' }] }), /Invalid screenshot name/);
});

test('activates the installed translation and closes the first-run assistant', async () => {
    const calls = [];
    const context = {
        ipcSettings: { set: async (key, value) => calls.push(['set', key, value]) },
        ipcNsi: { refreshLocalModuleSnapshot: async () => calls.push(['snapshot']) },
        app_controller: { tab_controller: {
            setBibleTranslationId: id => calls.push(['translation', id]),
            refreshBibleTranslations: async () => calls.push(['menus'])
        } },
        document: { querySelectorAll: () => [
            { getClientRects: () => [1], click: () => calls.push(['close']) },
            { getClientRects: () => [], click: () => assert.fail('hidden dialog') }
        ] }
    };
    await preparePage({ evaluate: expression => vm.runInNewContext(expression, context) }, parseOptions(args, locales));
    assert.ok(calls.findIndex(call => call[0] === 'snapshot') < calls.findIndex(call => call[0] === 'translation'));
    assert.deepEqual(calls.filter(call => ['translation', 'menus', 'close'].includes(call[0])),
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
    await seedAnnotations({ evaluate: expression => vm.runInNewContext(expression, context) }, parseOptions(args, locales));
    assert.deepEqual(calls, [
        { channel: 'db_updateTagsOnVerses', id: 1, absolute: 66, versification: 'HEBREW' },
        { channel: 'db_updateTagsOnVerses', id: 2, absolute: 66, versification: 'HEBREW' },
        { channel: 'db_updateTagsOnVerses', id: 2, absolute: 67, versification: 'HEBREW' }
    ]);
    boxes.pop();
    await assert.rejects(seedAnnotations({ evaluate: expression => vm.runInNewContext(expression, context) },
        parseOptions(args, locales)), /Verse not found: John 3:17/);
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
    const panel = {
        classList: { contains: () => active },
        click: () => { active = true; }
    };
    const tab = {
        elementId: 'tab', getBibleTranslationId: () => 'KJV',
        getBook: () => 'John', getChapter: () => 3
    };
    const context = {
        document: { getElementById: id => ({
            tab: { querySelectorAll: () => boxes },
            'tag-panel-button': panel,
            showTagsOption: { setOptionChecked: async () => {} }
        })[id] },
        app_controller: {
            tab_controller: { getTab: () => tab },
            text_controller: { loadBook: async () => true },
            optionsMenu: { showOrHideVerseTagsBasedOnOption() {} }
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
});
