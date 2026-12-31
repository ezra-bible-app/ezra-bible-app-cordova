#!/usr/bin/env node
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    parseOptions: parseSharedOptions, parseReference, parseRenderedChapter,
    parseBookTitle, getPngDimensions, readJson
} = require('../shared/screenshot');
const { dismissLauncherAnr } = require('../../tests/android/smoke-test');

const ROOT = path.resolve(__dirname, '../..');
const PACKAGE = 'net.ezrabibleapp.cordova';
const APK = path.join(ROOT, 'platforms/android/app/build/outputs/apk/debug/app-debug.apk');

const USAGE = `Usage: npm run screenshot:android -- --passage John.3 [options]
  --tags "Love,Salvation"
  --assign "Love:John.3.16;Salvation:John.3.16,John.3.17"
  --device "Pixel 9"
  --orientation portrait|landscape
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
            for (const { reject } of this.pending.values()) reject(new Error('DevTools connection closed'));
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
        return waitFor(description, () => this.evaluate(expression), timeoutMs);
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
    await webView.send('Runtime.enable');
    return webView;
}

async function startApp() {
    adb(['shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`], { timeout: 120000 });
    const webView = await connect();
    await webView.waitFor('startup to complete',
        'Boolean(window.isStartupCompleted && window.isStartupCompleted())', 300000);
    return webView;
}

async function confirmPrivacyOptions(webView) {
    await webView.waitFor('privacy options',
        `Boolean(document.querySelector('.privacy-options-dialog .ui-dialog-buttonpane button'))`);
    await webView.evaluate(`(async () => {
        await ipcSettings.set('sendCrashReports', false);
        document.querySelector('.privacy-options-dialog .ui-dialog-buttonpane button').click();
    })()`);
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
        await ipcSettings.set('bookLoadingMode', 'open-chapters-all-books');
        await ipcSettings.set('bibleTranslation', ${JSON.stringify(options.translation)});
        await ipcNsi.refreshLocalModuleSnapshot();
    })()`);
}

async function renderChapter(webView, options) {
    const { book, chapter } = options.passage;
    await webView.evaluate(`app_controller.text_controller.loadBook(
        ${JSON.stringify(book)}, ${JSON.stringify(book)}, ${JSON.stringify(book)}, true, ${chapter})`, 60000);
    await webView.waitFor(`${book} ${chapter} to be displayed`, `(() => {
        const boxes = document.querySelectorAll('.verse-box[verse-bible-book-short="${book}"]');
        return boxes.length > 0 && Array.from(boxes).some(box => box.getClientRects().length > 0);
    })()`, 300000);
}

async function seedAnnotations(webView, options) {
    await webView.evaluate(`(async () => {
        const tags = ${JSON.stringify(options.tags)};
        const assignments = ${JSON.stringify(options.assignments)};
        const created = new Map();
        for (let index = 0; index < tags.length; index++) {
            const result = await ipcDb.createNewTag(tags[index]);
            if (!result?.success || !result.dbObject?.id) throw new Error('Could not create tag ' + tags[index]);
            created.set(tags[index], result.dbObject.id);
        }
        const verses = new Map();
        for (const assignment of assignments) {
            if (!verses.has(assignment.verse)) {
                verses.set(assignment.verse, {
                    _bibleBookShortTitle: ${JSON.stringify(options.passage.book)},
                    _bibleBookId: ${JSON.stringify(options.passage.book.toLowerCase())},
                    _absoluteVerseNr: assignment.verse,
                    _chapter: ${options.passage.chapter},
                    _verseNr: assignment.verse,
                    _isBookNoteVerse: false
                });
            }
            const tagged = await ipcDb._ipcRenderer.call('db_updateTagsOnVerses',
                created.get(assignment.tag), [verses.get(assignment.verse)], 'ENGLISH', 'add');
            if (!tagged?.success) throw new Error('Could not assign tag ' + assignment.tag);
        }
    })()`, 120000);
}

async function applyScreenshotLayout(webView, options) {
    await seedAnnotations(webView, options);
    await renderChapter(webView, options);
    await webView.evaluate(`(async () => {
        await ipcSettings.set('showTags', true);
        const option = document.getElementById('showTagsOption');
        if (option?.setOptionChecked) await option.setOptionChecked();
        app_controller.optionsMenu?.showOrHideVerseTagsBasedOnOption();
        ${options.scrollTo ? `{
            const box = document.querySelector('.verse-box[abs-verse-nr="${options.scrollTo}"]');
            box?.scrollIntoView({block: 'start'});
        }` : ''}
        ${options.selectedVerse ? `{
            const box = document.querySelector('.verse-box[abs-verse-nr="${options.selectedVerse}"]');
            box?.querySelector('.verse-text-container')?.classList.add('ui-selected', 'ui-selectee');
        }` : ''}
        ${options.tagPanel ? `
            const panel = document.querySelector('.tag-panel, #tag-panel');
            if (panel) panel.style.display = 'block';
        ` : ''}
    })()`, 60000);
}

function captureScreenshot(output) {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, adb(['exec-out', 'screencap', '-p'], { encoding: 'buffer' }));
    const dimensions = getPngDimensions(fs.readFileSync(output));
    return dimensions;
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
        adb(['uninstall', PACKAGE]);
        adb(['logcat', '-b', 'all', '-c']);
        adb(['install', apk], { timeout: 300000 });
        let webView = await startApp();
        await confirmPrivacyOptions(webView);
        await sleep(3000);
        await installModule(webView, options);
        await preparePage(webView, options);
        await renderChapter(webView, options);
        await applyScreenshotLayout(webView, options);
        await sleep(3000);
        webView.checkExceptions();
        await dismissLauncherAnr(adb, () => {});
        const { width, height } = captureScreenshot(options.output);
        const landscape = width > height;
        if (landscape !== (options.orientation === 'landscape')) {
            throw new Error(`Requested ${options.orientation} screenshot, but capture was ${landscape ? 'landscape' : 'portrait'} (${width}x${height})`);
        }
        console.log(`Screenshot written to ${options.output}`);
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
    findEmulator, captureScreenshot
};
