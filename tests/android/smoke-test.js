// Android smoke test: installs the debug APK on an emulator, waits for the app to
// start, installs the KJV from CrossWire, displays John 1 and saves tags and notes.
// The app's WebView is driven through the Chrome DevTools protocol (Node >= 22).
//
// Usage: node tests/android/smoke-test.js [path/to/app-debug.apk]
// WARNING: an existing installation of the app on the emulator gets removed.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { chapterFixture, annotationsFixture } = require('../scenarios.json');

const PACKAGE = 'net.ezrabibleapp.cordova';
const root = path.resolve(__dirname, '../..');
const apk = path.resolve(process.argv[2] ||
  path.join(root, 'platforms/android/app/build/outputs/apk/debug/app-debug.apk'));
const outputDir = path.join(root, 'smoke-test-output');

let serial;
let forwardedPort;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function adb(args, options = {}) {
  return execFileSync('adb', serial ? ['-s', serial, ...args] : args,
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
}

function findEmulator() {
  const emulators = adb(['devices']).split('\n')
    .map(line => line.split('\t'))
    .filter(([id, state]) => id.startsWith('emulator-') && state === 'device')
    .map(([id]) => id);
  const requested = process.env.ANDROID_SERIAL;

  if (requested) {
    if (!emulators.includes(requested)) throw new Error(`ANDROID_SERIAL ${requested} is not a running emulator`);
    return requested;
  }
  if (emulators.length !== 1) {
    throw new Error(`Expected exactly one running emulator, found ${emulators.length}. Set ANDROID_SERIAL.`);
  }
  return emulators[0];
}

async function waitFor(description, check, timeoutMs) {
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
  throw new Error(`Timed out waiting for ${description}` + (lastError ? `: ${lastError.message}` : ''));
}

function fatal(message) {
  return Object.assign(new Error(message), { fatal: true });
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
      const details = params.exceptionDetails;
      this.exceptions.push(details.exception?.description || details.text);
    } else if (method === 'Runtime.consoleAPICalled') {
      const text = params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
      console.log(`  [webview ${params.type}] ${text}`);
    } else if (this.pending.has(id)) {
      const { resolve, reject } = this.pending.get(id);
      this.pending.delete(id);
      if (error) reject(new Error(error.message));
      else resolve(result);
    }
  }

  send(method, params = {}, timeoutMs = 30000) {
    if (this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('DevTools connection closed'));
    }

    return new Promise((resolve, reject) => {
      const id = ++this.lastId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); }
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, timeoutMs) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true }, timeoutMs);

    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    }
    return result.value;
  }

  waitFor(description, expression, timeoutMs = 60000) {
    return waitFor(description, () => {
      this.checkExceptions();
      return this.evaluate(expression);
    }, timeoutMs);
  }

  checkExceptions() {
    if (this.exceptions.length > 0) {
      throw fatal(`Uncaught exception in the WebView:\n${this.exceptions.join('\n')}`);
    }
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

async function startAppOnce() {
  adb(['shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`], { timeout: 120000 });
  const webView = await connect();

  // The first launch extracts the Node.js assets, which takes a while
  await webView.waitFor('startup to complete',
    'Boolean(window.isStartupCompleted && window.isStartupCompleted())', 300000);

  const dbResult = await webView.evaluate('window.cordovaBackendReady', 60000);
  if (!(dbResult >= 0)) throw new Error(`Database initialization failed with result ${dbResult}`);

  return webView;
}

function wasKilledByFontProvider(log, marker) {
  const markerIndex = log.lastIndexOf(marker);
  if (markerIndex < 0) return false;
  const attemptLog = log.slice(markerIndex + marker.length);
  return /ActivityManager:\s+Killing \d+:net\.ezrabibleapp\.cordova\/\S+ \([^)]*\): depends on provider com\.google\.android\.gms\/\.fonts\.provider\.FontsProvider in dying proc com\.google\.android\.gms\.persistent\b/.test(attemptLog);
}

async function startAppWithFontProviderRetry(start, markAttempt, readLog) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const marker = markAttempt(attempt);
    try {
      return await start();
    } catch (error) {
      if (attempt === 2) throw error;
      let log;
      try {
        log = readLog();
      } catch (logError) {
        throw new Error(`${error.message}; could not inspect Android log for provider failure: ${logError.message}`, { cause: error });
      }
      if (!wasKilledByFontProvider(log, marker)) throw error;
      console.warn('Android killed the app when the Google font provider died; retrying startup once.');
    }
  }
}

let startupAttempt = 0;
async function startApp() {
  return startAppWithFontProviderRetry(startAppOnce, () => {
    const marker = `ezra-smoke-start-${process.pid}-${++startupAttempt}`;
    adb(['shell', 'log', '-t', 'EzraSmoke', marker]);
    return marker;
  }, () => adb(['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash'], { timeout: 60000 }));
}

async function confirmPrivacyOptions(webView) {
  const okButton = '.privacy-options-dialog .ui-dialog-buttonpane button';

  await webView.waitFor('the privacy options dialog', `Boolean(document.querySelector('${okButton}'))`);
  await webView.evaluate(`(async () => {
    await ipcSettings.set('sendCrashReports', false);
    document.querySelector('${okButton}').click();
  })()`);
  await webView.waitFor('the privacy options to be saved', `ipcSettings.get('firstStartDone', false)`);
}

async function checkPrivacyAfterRelaunch(webView) {
  await webView.waitFor('the module assistant after relaunch', `(() => {
    const assistant = document.querySelector('#module-settings-assistant');
    return Boolean(assistant && assistant.getClientRects().length > 0);
  })()`, 120000);
  const state = await webView.evaluate(`(async () => ({
    confirmed: await ipcSettings.get('firstStartDone', false),
    crashReports: await ipcSettings.get('sendCrashReports', true),
    privacyVisible: Array.from(document.querySelectorAll('.privacy-options-dialog'))
      .some(dialog => dialog.getClientRects().length > 0)
  }))()`);
  if (state?.confirmed !== true || state.crashReports !== false || state.privacyVisible !== false) {
    throw new Error(`Privacy settings did not persist after relaunch: ${JSON.stringify(state)}`);
  }
}

async function installKjv(webView) {
  const attempts = 3;

  for (let attempt = 1; ; attempt++) {
    try {
      const updateResult = await webView.evaluate('ipcNsi.updateRepositoryConfig()', 150000);
      if (updateResult?.[chapterFixture.repository] !== true) {
        throw new Error(`Repository update failed: ${JSON.stringify(updateResult)}`);
      }

      const installResult = await webView.evaluate(`ipcNsi.installModule(${JSON.stringify(chapterFixture.repository)}, ${JSON.stringify(chapterFixture.module)})`, 320000);
      if (installResult !== 0) throw new Error(`Module installation returned ${installResult}`);
      break;
    } catch (error) {
      if (attempt === attempts) throw error;
      console.log(`Installing KJV failed (attempt ${attempt}/${attempts}): ${error.message}`);
      await sleep(30000);
    }
  }

  await webView.evaluate(`(async () => {
    await ipcSettings.set('bibleTranslation', ${JSON.stringify(chapterFixture.module)});
    // The same updates the app performs after installing a translation itself
    await ipcNsi.refreshLocalModuleSnapshot();
    app_controller.tab_controller.setBibleTranslationId(${JSON.stringify(chapterFixture.module)});
    await app_controller.tab_controller.refreshBibleTranslations();

    // Close the module assistant, which opens on first start
    document.querySelectorAll('.ui-dialog-titlebar-close').forEach(button => {
      if (button.getClientRects().length > 0) button.click();
    });
  })()`, 60000);
}

async function checkChapter(webView) {
  const { book, chapter, verseText } = chapterFixture;
  await webView.evaluate(`app_controller.text_controller.loadBook(${JSON.stringify(book)}, ${JSON.stringify(book)}, ${JSON.stringify(book)}, true, ${JSON.stringify(chapter)})`, 60000);

  await webView.waitFor('John 1 to be displayed', `
    Array.from(document.querySelectorAll('.verse-text.first-bible-text')).some(verse =>
      verse.getClientRects().length > 0 &&
      verse.innerText.replace(/\\s+/g, ' ').includes(${JSON.stringify(verseText)}))`);
}

async function checkTagsAndNotes(webView) {
  await webView.evaluate(`(async () => {
    const tagAssignments = ${JSON.stringify(annotationsFixture.tags)};
    const notes = ${JSON.stringify(annotationsFixture.notes)};
    const verseNumbers = [...new Set(tagAssignments.flatMap(tag => tag.verses).concat(notes.map(note => note.verse)))];
    const verses = new Map(verseNumbers.map(verseNr => [verseNr, {
      _bibleBookShortTitle: 'John',
      _bibleBookId: 'john',
      _absoluteVerseNr: verseNr,
      _chapter: 1,
      _verseNr: verseNr,
      _isBookNoteVerse: false
    }]));

    for (const tag of tagAssignments) {
      const created = await ipcDb.createNewTag(tag.title);
      if (!created?.success || !created.dbObject?.id) {
        throw new Error('Could not create tag ' + tag.title + ': ' + JSON.stringify(created));
      }
      tag.id = created.dbObject.id;
      // Use the database IPC directly: the tag panel has not been refreshed.
      const assigned = await ipcDb._ipcRenderer.call('db_updateTagsOnVerses', tag.id,
        tag.verses.map(verseNr => verses.get(verseNr)), 'ENGLISH', 'add');
      if (!assigned?.success) {
        throw new Error('Could not assign tag ' + tag.title + ': ' + JSON.stringify(assigned));
      }
    }

    for (const note of notes) {
      const saved = await ipcDb.persistNote(note.text, verses.get(note.verse), 'ENGLISH');
      if (!saved?.success) {
        throw new Error('Could not save note ' + note.text + ': ' + JSON.stringify(saved));
      }
    }

    const book = await ipcDb.getBibleBook('John');
    if (!book?.id) throw new Error('Could not find John in the database');
    const savedTags = await ipcDb.getBookVerseTags(book.id, 'eng');
    const savedNotes = await ipcDb.getVerseNotesByBook(book.id, 'eng');
    for (const tag of tagAssignments) {
      for (const verseNr of tag.verses) {
        const key = 'eng-john-' + verseNr;
        if (!savedTags?.[key]?.some(saved => saved.tagId === tag.id && saved.tagTitle === tag.title)) {
          throw new Error('Missing tag ' + tag.title + ' on John 1:' + verseNr);
        }
      }
    }
    for (const note of notes) {
      const key = 'eng-john-' + note.verse;
      if (savedNotes?.[key]?.text !== note.text) {
        throw new Error('Missing note on John 1:' + note.verse);
      }
    }
  })()`, 120000);
}

async function showTagsAndNotes(webView) {
  await webView.evaluate(`(async () => {
    const notesOption = document.getElementById('showNotesOption');
    const tagsOption = document.getElementById('showTagsOption');
    await ipcSettings.set('showNotes', true);
    await ipcSettings.set('showTags', true);
    await notesOption.setOptionChecked();
    await tagsOption.setOptionChecked();
    app_controller.optionsMenu.showOrHideVerseNotesBasedOnOption();
    app_controller.optionsMenu.showOrHideVerseTagsBasedOnOption();
    const loaded = await app_controller.text_controller.loadBook('John', 'John', 'John', true, 1);
    if (!loaded) throw new Error('Could not reload John 1');
  })()`, 120000);

  await webView.waitFor('tags and notes to be displayed on John 1', `(() => {
    const fixture = ${JSON.stringify(annotationsFixture)};
    const verseNumbers = [...new Set(fixture.tags.flatMap(tag => tag.verses).concat(fixture.notes.map(note => note.verse)))];
    const expected = verseNumbers.map(verse => ({
      verse,
      tags: fixture.tags.filter(tag => tag.verses.includes(verse)).map(tag => tag.title),
      note: fixture.notes.find(note => note.verse === verse)?.text
    }));
    return expected.every(({ verse, tags, note }) =>
      Array.from(document.querySelectorAll('.verse-box[verse-bible-book-short="John"][abs-verse-nr="' + verse + '"]'))
        .some(box => {
          const visibleTags = Array.from(box.querySelectorAll('.tag-box .tag'))
            .filter(tag => tag.getClientRects().length > 0)
            .map(tag => tag.innerText.trim());
          const noteText = box.querySelector('.verse-notes .verse-notes-text');
          return tags.every(tag => visibleTags.includes(tag)) &&
            (!note || (noteText && noteText.getClientRects().length > 0 && noteText.innerText.includes(note)));
        }));
  })()`);
}

async function checkAnnotationsAfterRelaunch(webView) {
  await checkChapter(webView);
  await showTagsAndNotes(webView);
}

function checkForCrashes() {
  const crashes = adb(['logcat', '-b', 'crash', '-d']);
  if (crashes.includes(PACKAGE)) throw new Error(`The app crashed:\n${crashes}`);
}

function launcherAnrFocused(adbCall) {
  const windows = adbCall(['shell', 'dumpsys', 'window'], { timeout: 30000 });
  return /^.*mCurrentFocus=.*Application Not Responding: com\.google\.android\.apps\.nexuslauncher(?:\s|})/m.test(windows);
}

async function dismissLauncherAnr(adbCall, beforeDismiss) {
  if (!launcherAnrFocused(adbCall)) return false;

  const dumpPath = `/data/local/tmp/ezra-smoke-window-${process.pid}.xml`;
  let xml;
  try {
    adbCall(['shell', 'uiautomator', 'dump', dumpPath], { timeout: 30000 });
    xml = adbCall(['shell', 'cat', dumpPath], { timeout: 30000 });
  } finally {
    adbCall(['shell', 'rm', '-f', dumpPath], { timeout: 30000 });
  }

  const buttons = (xml.match(/<node\b[^>]*>/g) || [])
    .filter(node => /\bresource-id="android:id\/aerr_close"/.test(node));
  if (buttons.length !== 1) throw new Error('Could not identify the launcher ANR close button');
  const bounds = buttons[0].match(/\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!bounds) throw new Error('Could not determine launcher ANR close button bounds');
  const [, left, top, right, bottom] = bounds.map(Number);
  if (right <= left || bottom <= top) throw new Error('Invalid launcher ANR close button bounds');
  if (!launcherAnrFocused(adbCall)) throw new Error('Launcher ANR lost focus before dismissal');

  beforeDismiss();
  console.log('Dismissing the Pixel Launcher ANR dialog before taking the screenshot.');
  adbCall(['shell', 'input', 'tap', String(Math.floor((left + right) / 2)),
    String(Math.floor((top + bottom) / 2))], { timeout: 30000 });
  await waitFor('the launcher ANR dialog to close', () => !launcherAnrFocused(adbCall), 10000);
  return true;
}

async function saveDiagnostics() {
  fs.mkdirSync(outputDir, { recursive: true });
  const save = (file, args, options) => {
    try {
      fs.writeFileSync(path.join(outputDir, file), adb(args, { timeout: 60000, ...options }));
      return true;
    } catch (error) {
      console.error(`Could not save ${file}: ${error.message}`);
      return false;
    }
  };

  save('logcat.txt', ['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash']);
  const screenshotSaved = save('screenshot.png', ['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
  if (!screenshotSaved) return;
  try {
    const dismissed = await dismissLauncherAnr(adb, () => {
      fs.copyFileSync(path.join(outputDir, 'screenshot.png'), path.join(outputDir, 'screenshot-before-dismissal.png'));
    });
    if (dismissed) save('screenshot.png', ['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
  } catch (error) {
    console.error(`Could not dismiss launcher ANR for the screenshot: ${error.message}`);
  }
}

async function step(description, action) {
  console.log(`\n== ${description}`);
  return action();
}

async function main() {
  if (!fs.existsSync(apk)) throw new Error(`APK not found: ${apk}`);
  serial = findEmulator();

  try {
    await step('Installing the app', () => {
      if (adb(['shell', 'pm', 'list', 'packages', PACKAGE]).split(/\s+/).includes(`package:${PACKAGE}`)) {
        adb(['uninstall', PACKAGE]);
      }
      adb(['logcat', '-b', 'all', '-c']);
      adb(['install', apk], { timeout: 300000 });
    });

    let webView = await step('Starting the app', startApp);
    console.log('EZRA_SMOKE_PASS startup');
    await step('Confirming the privacy options', () => confirmPrivacyOptions(webView));
    console.log('EZRA_SMOKE_PASS privacy-confirmed');
    await step('Checking privacy after relaunch', async () => {
      webView.socket.close();
      adb(['shell', 'am', 'force-stop', PACKAGE]);
      webView = await startApp();
      await checkPrivacyAfterRelaunch(webView);
    });
    console.log('EZRA_SMOKE_PASS privacy-relaunch');
    await step('Installing the KJV from CrossWire', () => installKjv(webView));
    console.log('EZRA_SMOKE_PASS kjv-installed');

    await step('Opening John 1', () => checkChapter(webView));
    console.log('EZRA_SMOKE_PASS john-1');
    await step('Creating and checking tags and notes', () => checkTagsAndNotes(webView));
    await step('Displaying tags and notes', () => showTagsAndNotes(webView));
    console.log('EZRA_SMOKE_PASS annotations-visible');

    webView.checkExceptions();
    await step('Checking annotations after relaunch', async () => {
      webView.socket.close();
      adb(['shell', 'am', 'force-stop', PACKAGE]);
      webView = await startApp();
      await checkAnnotationsAfterRelaunch(webView);
    });
    console.log('EZRA_SMOKE_PASS annotations-relaunch');

    webView.checkExceptions();
    checkForCrashes();
    console.log('\nSmoke test passed.');
  } finally {
    await saveDiagnostics();
    if (forwardedPort) adb(['forward', '--remove', `tcp:${forwardedPort}`]);
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), error => {
    console.error(`\nSmoke test failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  checkTagsAndNotes, showTagsAndNotes, dismissLauncherAnr, checkPrivacyAfterRelaunch,
  checkChapter, checkAnnotationsAfterRelaunch, wasKilledByFontProvider, startAppWithFontProviderRetry
};
