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

// iOS smoke test: installs the debug app on a Simulator, waits for the app to
// start, installs the KJV from CrossWire, and checks tags and notes.
//
// Usage: node tests/ios/smoke-test.js [path/to/*.app] [simulator-udid]

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PACKAGE = 'net.ezrabibleapp.cordova';
const root = path.resolve(__dirname, '../..');
const outputDir = path.join(root, 'smoke-test-output');

let udid;
let proxy;
let proxyLog;
let webkitProxyUrl;
let launchedAppId;

function findAppBundle(requested) {
  if (requested) {
    const resolved = path.resolve(requested);
    return fs.existsSync(resolved) && fs.existsSync(path.join(resolved, 'Info.plist'))
      ? resolved
      : null;
  }

  const candidates = [process.env.IOS_APP].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved) && fs.existsSync(path.join(resolved, 'Info.plist'))) {
      return resolved;
    }
  }

  const preferredDir = path.join(root, 'platforms/ios/build/Debug-iphonesimulator');
  const buildDir = path.join(root, 'platforms/ios/build');

  function walk(directory) {
    if (!fs.existsSync(directory)) return [];
    const found = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.endsWith('.app')) {
          if (fs.existsSync(path.join(entryPath, 'Info.plist'))) found.push(entryPath);
        } else {
          found.push(...walk(entryPath));
        }
      }
    }
    return found;
  }

  const preferred = walk(preferredDir);
  if (preferred.length > 0) return preferred[0];

  const fromBuild = walk(buildDir);
  return fromBuild.length > 0 ? fromBuild[0] : null;
}

const app = findAppBundle(process.argv[2]);

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function simctl(args, options = {}) {
  return execFileSync('xcrun', ['simctl', ...args],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
}

function findSimulator() {
  const requested = process.argv[3] || process.env.IOS_UDID;
  if (requested) {
    const devices = JSON.parse(simctl(['list', 'devices', '-j']));
    const found = Object.values(devices.devices).flat()
      .find(device => device.udid === requested);
    if (!found || found.state !== 'Booted') {
      throw new Error(`IOS_UDID ${requested} is not a booted Simulator`);
    }
    return requested;
  }

  const devices = JSON.parse(simctl(['list', 'devices', '-j']));
  const booted = Object.values(devices.devices).flat()
    .filter(device => device.state === 'Booted');
  if (booted.length !== 1) {
    throw new Error(`Expected exactly one booted Simulator, found ${booted.length}. Set IOS_UDID.`);
  }
  return booted[0].udid;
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

  onMessage(message) {
    const { id, method, params, result, error } = message;
    if (method === 'Runtime.exceptionThrown') {
      const details = params.exceptionDetails;
      this.exceptions.push(details.exception?.description || details.text);
    } else if (method === 'Runtime.consoleAPICalled') {
      const text = params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
      console.log(`  [webview ${params.type}] ${text}`);
    } else if (this.pending.has(id)) {
      const { resolve, reject, trace } = this.pending.get(id);
      this.pending.delete(id);
      if (trace) console.log(`[INSPECTOR RECV] ${JSON.stringify(message)}`);
      if (error) {
        const protocolError = Object.assign(
          new Error(`Inspector protocol error ${error.code ?? ''}: ${error.message}`),
          { fatal: true, code: error.code, response: message });
        reject(protocolError);
      }
      else resolve(result);
    }
  }

  send(method, params = {}, timeoutMs = 30000, trace = false) {
    if (this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('DevTools connection closed'));
    }

    return new Promise((resolve, reject) => {
      const id = ++this.lastId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);

      const request = { id, method, params };
      this.pending.set(id, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
        trace
      });
      if (trace) console.log(`[INSPECTOR SEND] ${JSON.stringify(request)}`);
      this.socket.send(JSON.stringify(request));
    });
  }

  async evaluate(expression, timeoutMs) {
    const response = await this.send('Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
    return this.readEvaluationResult(response);
  }

  readEvaluationResult(response) {
    const exceptionDetails = response.exceptionDetails;
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    }
    if (response.wasThrown) {
      throw new Error(response.result?.description || 'JavaScript evaluation threw an exception');
    }

    if (Object.hasOwn(response, 'result')) {
      if (Object.hasOwn(response.result, 'value')) return response.result.value;
      if (Object.hasOwn(response.result, 'result')) return response.result.result.value;
    }
    throw new Error(`Unexpected Runtime.evaluate response: ${JSON.stringify(response)}`);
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
  const proxyUrl = process.env.IOS_WEBKIT_PROXY_URL || webkitProxyUrl || 'http://127.0.0.1:9222';
  let observedTargets = [];
  let appTarget;

  let url;
  try {
    url = await waitFor(`the ${PACKAGE} WebView DevTools target`, async () => {
      const response = await fetch(`${proxyUrl}/json`, { signal: AbortSignal.timeout(5000) });
      observedTargets = await response.json();
      appTarget = observedTargets.find(target =>
        target.appId === launchedAppId && target.webSocketDebuggerUrl);
      return appTarget?.webSocketDebuggerUrl;
    }, 60000);
  } catch (error) {
    error.message += `\nExpected WebView appId: ${launchedAppId}\nInspectable targets: ${JSON.stringify(observedTargets.map(({ appId, title, url }) => ({ appId, title, url })))}`;
    throw error;
  }
  console.log(`Connected inspector target: ${appTarget.appId} - ${appTarget.title}`);

  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not connect to DevTools')), { once: true });
  });

  const webView = new WebView(socket);
  const probeResponse = await webView.send('Runtime.evaluate',
    { expression: '1 + 1', returnByValue: true }, 5000, true);
  const probeValue = webView.readEvaluationResult(probeResponse);
  if (probeValue !== 2) throw new Error(`Inspector Runtime.evaluate probe returned ${JSON.stringify(probeValue)}, expected 2`);
  console.log(`Inspector Runtime.evaluate probe passed: ${probeValue}`);
  return webView;
}

function findSimulatorWebInspectorSocket() {
  const sockets = execFileSync('find', ['/private/tmp', '-type', 's',
    '-name', 'com.apple.webinspectord_sim.socket'], { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean);
  if (sockets.length === 0) {
    throw new Error('Could not find the Simulator Web Inspector socket under /private/tmp');
  }
  const newestSocket = sockets
    .map(socket => ({ socket, modifiedAt: fs.statSync(socket).mtimeMs }))
    .sort((left, right) => right.modifiedAt - left.modifiedAt)[0].socket;
  if (sockets.length > 1) {
    console.log(`Found ${sockets.length} Simulator Web Inspector sockets; selecting newest: ${newestSocket}`);
  }
  return `unix:${newestSocket}`;
}

async function startProxy() {
  if (process.env.IOS_WEBKIT_PROXY_URL) return;
  fs.mkdirSync(outputDir, { recursive: true });
  proxyLog = fs.openSync(path.join(outputDir, 'webkit-debug-proxy.log'), 'a');
  const simulatorSocket = findSimulatorWebInspectorSocket();
  console.log(`Using Simulator Web Inspector socket: ${simulatorSocket}`);
  proxy = spawn('ios_webkit_debug_proxy',
    ['-s', simulatorSocket, '-d'],
    { stdio: ['ignore', proxyLog, proxyLog] });
  let spawnError;
  proxy.once('error', error => {
    spawnError = error;
    fs.appendFileSync(path.join(outputDir, 'webkit-debug-proxy.log'), `${error.stack}\n`);
  });
  try {
    await waitFor('the WebKit debug proxy', async () => {
      if (spawnError) throw fatal(`Could not start ios_webkit_debug_proxy: ${spawnError.message}`);
      if (proxy.exitCode !== null) {
        throw fatal(`ios_webkit_debug_proxy exited with code ${proxy.exitCode}`);
      }

      try {
        const response = await fetch('http://127.0.0.1:9221/json',
          { signal: AbortSignal.timeout(5000) });
        if (!response.ok) return false;
        const devices = await response.json();
        const simulator = devices.find(device => device.deviceId === 'SIMULATOR');
        if (!simulator?.url) return false;

        const endpoint = simulator.url.startsWith('http')
          ? simulator.url
          : `http://${simulator.url}`;
        const pagesResponse = await fetch(`${endpoint}/json`,
          { signal: AbortSignal.timeout(5000) });
        if (!pagesResponse.ok) return false;
        webkitProxyUrl = endpoint;
        return true;
      } catch (_) {
        return false;
      }
    }, 30000);
  } catch (error) {
    const log = fs.readFileSync(path.join(outputDir, 'webkit-debug-proxy.log'), 'utf8');
    if (log) error.message += `\nWebKit debug proxy log:\n${log}`;
    throw error;
  }
}

async function startApp() {
  const webView = await connect();

  await webView.waitFor('startup to complete',
    'Boolean(window.isStartupCompleted && window.isStartupCompleted())', 300000);

  const dbResult = await webView.evaluate('window.cordovaBackendReady', 60000);
  if (!(dbResult >= 0)) throw new Error(`Database initialization failed with result ${dbResult}`);

  return webView;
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

async function installKjv(webView) {
  const attempts = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      const updateResult = await webView.evaluate('ipcNsi.updateRepositoryConfig()', 150000);
      if (updateResult?.CrossWire !== true) {
        throw new Error(`Repository update failed: ${JSON.stringify(updateResult)}`);
      }
      const installResult = await webView.evaluate(`ipcNsi.installModule('CrossWire', 'KJV')`, 320000);
      if (installResult !== 0) throw new Error(`Module installation returned ${installResult}`);
      break;
    } catch (error) {
      if (attempt === attempts) throw error;
      console.log(`Installing KJV failed (attempt ${attempt}/${attempts}): ${error.message}`);
      await sleep(30000);
    }
  }

  await webView.evaluate(`(async () => {
    await ipcSettings.set('bibleTranslation', 'KJV');
    await ipcNsi.refreshLocalModuleSnapshot();
    app_controller.tab_controller.setBibleTranslationId('KJV');
    await app_controller.tab_controller.refreshBibleTranslations();
    document.querySelectorAll('.ui-dialog-titlebar-close').forEach(button => {
      if (button.getClientRects().length > 0) button.click();
    });
  })()`, 60000);
}

async function checkChapter(webView) {
  await webView.evaluate(`app_controller.text_controller.loadBook('John', 'John', 'John', true, 1)`, 60000);
  await webView.waitFor('John 1 to be displayed', `
    Array.from(document.querySelectorAll('.verse-text.first-bible-text')).some(verse =>
      verse.getClientRects().length > 0 &&
      verse.innerText.replace(/\\s+/g, ' ').includes('In the beginning was the Word'))`);
}

async function checkTagsAndNotes(webView) {
  await webView.evaluate(`(async () => {
    const verses = [1, 2, 3].map(verseNr => ({
      _bibleBookShortTitle: 'John',
      _bibleBookId: 'john',
      _absoluteVerseNr: verseNr,
      _chapter: 1,
      _verseNr: verseNr,
      _isBookNoteVerse: false
    }));
    const tagAssignments = [
      { title: 'Smoke test: Word', verses: [0, 1] },
      { title: 'Smoke test: Life', verses: [1, 2] },
      { title: 'Smoke test: Light', verses: [2] }
    ];
    const notes = [
      { verse: 0, text: 'Smoke test note on John 1:1' },
      { verse: 2, text: 'Smoke test note on John 1:3' }
    ];

    for (const tag of tagAssignments) {
      const created = await ipcDb.createNewTag(tag.title);
      if (!created?.success || !created.dbObject?.id) {
        throw new Error('Could not create tag ' + tag.title + ': ' + JSON.stringify(created));
      }
      tag.id = created.dbObject.id;
      const assigned = await ipcDb._ipcRenderer.call('db_updateTagsOnVerses', tag.id,
        tag.verses.map(index => verses[index]), 'ENGLISH', 'add');
      if (!assigned?.success) {
        throw new Error('Could not assign tag ' + tag.title + ': ' + JSON.stringify(assigned));
      }
    }

    for (const note of notes) {
      const saved = await ipcDb.persistNote(note.text, verses[note.verse], 'ENGLISH');
      if (!saved?.success) throw new Error('Could not save note ' + note.text + ': ' + JSON.stringify(saved));
    }

    const book = await ipcDb.getBibleBook('John');
    if (!book?.id) throw new Error('Could not find John in the database');
    const savedTags = await ipcDb.getBookVerseTags(book.id, 'eng');
    const savedNotes = await ipcDb.getVerseNotesByBook(book.id, 'eng');
    for (const tag of tagAssignments) {
      for (const index of tag.verses) {
        const key = 'eng-john-' + (index + 1);
        if (!savedTags?.[key]?.some(saved => saved.tagId === tag.id && saved.tagTitle === tag.title)) {
          throw new Error('Missing tag ' + tag.title + ' on John 1:' + (index + 1));
        }
      }
    }
    for (const note of notes) {
      const key = 'eng-john-' + (note.verse + 1);
      if (savedNotes?.[key]?.text !== note.text) {
        throw new Error('Missing note on John 1:' + (note.verse + 1));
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
    const expected = [
      { verse: 1, tags: ['Smoke test: Word'], note: 'Smoke test note on John 1:1' },
      { verse: 2, tags: ['Smoke test: Word', 'Smoke test: Life'] },
      { verse: 3, tags: ['Smoke test: Life', 'Smoke test: Light'], note: 'Smoke test note on John 1:3' }
    ];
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

function saveDiagnostics() {
  fs.mkdirSync(outputDir, { recursive: true });
  try {
    simctl(['io', udid, 'screenshot', path.join(outputDir, 'screenshot.png')],
      { timeout: 60000 });
  } catch (error) {
    console.error(`Could not save screenshot.png: ${error.message}`);
  }
  try {
    fs.writeFileSync(path.join(outputDir, 'simulator-log.txt'),
      simctl(['spawn', udid, 'log', 'show', '--last', '5m',
        '--style', 'compact', '--predicate', `process == "App"`],
      { timeout: 60000 }));
  } catch (error) {
    console.error(`Could not save simulator-log.txt: ${error.message}`);
  }
}

async function step(description, action) {
  console.log(`\n== ${description}`);
  return action();
}

async function main() {
  if (!app || !fs.existsSync(app)) throw new Error(`App not found${app ? `: ${app}` : ' in platforms/ios/build'}`);

  udid = findSimulator();

  try {
    await step('Installing the app', () => {
      simctl(['uninstall', udid, PACKAGE]);
      simctl(['install', udid, app], { timeout: 300000 });
    });
    const launchOutput = await step('Launching the app', () =>
      simctl(['launch', udid, PACKAGE], { timeout: 120000 }));
    const launchedPid = launchOutput.match(new RegExp(`${PACKAGE}:\\s*(\\d+)`))?.[1];
    if (!launchedPid) throw new Error(`Could not read app PID from simctl launch output: ${launchOutput.trim()}`);
    launchedAppId = `PID:${launchedPid}`;
    console.log(`Launched app inspector ID: ${launchedAppId}`);
    await startProxy();
    const webView = await step('Connecting to the app', startApp);
    await step('Confirming the privacy options', () => confirmPrivacyOptions(webView));
    await step('Installing the KJV from CrossWire', () => installKjv(webView));
    await step('Opening John 1', () => checkChapter(webView));
    await step('Creating and checking tags and notes', () => checkTagsAndNotes(webView));
    await step('Displaying tags and notes', () => showTagsAndNotes(webView));
    webView.checkExceptions();
    console.log('\nSmoke test passed.');
  } finally {
    saveDiagnostics();
    if (proxy) proxy.kill();
    if (proxyLog) fs.closeSync(proxyLog);
  }
}

if (require.main === module) {
  main().then(() => process.exit(0), error => {
    console.error(`\nSmoke test failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { checkTagsAndNotes, showTagsAndNotes, findSimulator, findAppBundle };
