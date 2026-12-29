// Android smoke test: installs the debug APK on an emulator, waits for the app to
// start, installs the KJV from CrossWire and checks that John 1 is displayed.
// The app's WebView is driven through the Chrome DevTools protocol (Node >= 22).
//
// Usage: node scripts/android-smoke-test.js [path/to/app-debug.apk]
// WARNING: an existing installation of the app on the emulator gets removed.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PACKAGE = 'net.ezrabibleapp.cordova';
const root = path.resolve(__dirname, '..');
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

async function startApp() {
  adb(['shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`], { timeout: 120000 });
  const webView = await connect();

  // The first launch extracts the Node.js assets, which takes a while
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
    // The same updates the app performs after installing a translation itself
    await ipcNsi.refreshLocalModuleSnapshot();
    app_controller.tab_controller.setBibleTranslationId('KJV');
    await app_controller.tab_controller.refreshBibleTranslations();

    // Close the module assistant, which opens on first start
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

function checkForCrashes() {
  const crashes = adb(['logcat', '-b', 'crash', '-d']);
  if (crashes.includes(PACKAGE)) throw new Error(`The app crashed:\n${crashes}`);
}

function saveDiagnostics() {
  fs.mkdirSync(outputDir, { recursive: true });
  const save = (file, args, options) => {
    try {
      fs.writeFileSync(path.join(outputDir, file), adb(args, { timeout: 60000, ...options }));
    } catch (error) {
      console.error(`Could not save ${file}: ${error.message}`);
    }
  };

  save('logcat.txt', ['logcat', '-d', '-v', 'threadtime', '-b', 'main,system,crash']);
  save('screenshot.png', ['exec-out', 'screencap', '-p'], { encoding: 'buffer' });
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

    const webView = await step('Starting the app', startApp);
    await step('Confirming the privacy options', () => confirmPrivacyOptions(webView));
    await step('Installing the KJV from CrossWire', () => installKjv(webView));

    await step('Opening John 1', () => checkChapter(webView));

    webView.checkExceptions();
    checkForCrashes();
    console.log('\nSmoke test passed.');
  } finally {
    saveDiagnostics();
    if (forwardedPort) adb(['forward', '--remove', `tcp:${forwardedPort}`]);
  }
}

main().then(() => process.exit(0), error => {
  console.error(`\nSmoke test failed: ${error.message}`);
  process.exit(1);
});
