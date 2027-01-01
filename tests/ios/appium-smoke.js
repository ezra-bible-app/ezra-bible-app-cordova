const { spawn } = require('child_process');
const { remote } = require('webdriverio');
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');

const ROOT = path.resolve(__dirname, '../..');
const BUNDLE_ID = 'net.ezrabibleapp.cordova';

async function waitForServer(port, timeoutMs = 120000, appium, logFile) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (appium.exitCode !== null) {
            let tail = '';
            try { tail = fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-40).join('\n'); } catch (_) {}
            throw new Error(`Appium server exited before readiness (code ${appium.exitCode})\n${tail}`);
        }
        try {
            const response = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(2000) });
            if (response.ok) return;
        } catch (_) {}
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    let tail = '';
    try { tail = fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-40).join('\n'); } catch (_) {}
    throw new Error(`Appium server did not become ready\n${tail}`);
}

async function switchToWebview(driver, timeoutMs = 120000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        const contexts = await driver.getContexts();
        const webview = contexts.find(context => typeof context === 'string' && context.toLowerCase().startsWith('webview'));
        if (webview) {
            await driver.switchContext(webview);
            return webview;
        }
        await driver.pause(500);
    }
    throw new Error(`No WebView context found: ${JSON.stringify(await driver.getContexts())}`);
}

async function findExisting(driver, selector, timeoutMs = 60000) {
    await driver.waitUntil(async () => {
        const element = await driver.$(selector);
        return await element.isExisting();
    }, { timeout: timeoutMs, timeoutMsg: `Timed out waiting for ${selector}` });
    return await driver.$(selector);
}

async function waitForVerse(driver, verse, timeoutMs = 120000) {
    return await findExisting(driver, `.verse-box[abs-verse-nr="${verse}"]`, timeoutMs);
}

async function run(argv) {
    const { values } = parseArgs({ args: argv, options: {
        udid: { type: 'string' }, app: { type: 'string' }, port: { type: 'string', default: '4723' }
    } });
    if (!values.udid) throw new Error('--udid is required');
    if (!values.app) throw new Error('--app is required');

    const port = Number(values.port);
    fs.mkdirSync(path.join(ROOT, 'smoke-test-output'), { recursive: true });
    const appiumHome = process.env.EZRA_APPIUM_HOME ? path.resolve(process.env.EZRA_APPIUM_HOME) : ROOT;
    for (const required of [
        'node_modules/appium/build/lib/main.js',
        'node_modules/appium-xcuitest-driver/package.json',
        'node_modules/yaml/dist/doc/directives.js'
    ]) {
        if (!fs.existsSync(path.join(appiumHome, required))) {
            throw new Error(`Incomplete Appium installation: missing ${required}`);
        }
    }
    const log = fs.openSync(path.join(ROOT, 'smoke-test-output/appium.log'), 'a');
    const appium = spawn(process.execPath, [path.join(appiumHome, 'node_modules/appium/build/lib/main.js'),
        'server', '--address', '127.0.0.1', '--port', String(port), '--base-path', '/'],
        { cwd: appiumHome, env: { ...process.env, APPIUM_HOME: appiumHome }, stdio: ['ignore', log, log] });

    let driver;
    try {
        await waitForServer(port, 120000, appium, path.join(ROOT, 'smoke-test-output/appium.log'));
        driver = await remote({
            protocol: 'http', hostname: '127.0.0.1', port, path: '/', logLevel: 'error',
            connectionRetryTimeout: 360000, connectionRetryCount: 0,
            capabilities: {
                platformName: 'iOS',
                'appium:automationName': 'XCUITest',
                'appium:udid': values.udid,
                'appium:app': path.resolve(values.app),
                'appium:bundleId': BUNDLE_ID,
                'appium:noReset': true,
                'appium:fullReset': false,
                'appium:showXcodeLog': true,
                'appium:wdaLaunchTimeout': 240000,
                'appium:wdaStartupRetries': 1,
                'appium:newCommandTimeout': 3600,
                'appium:autoDismissAlerts': false,
                'appium:autoAcceptAlerts': false,
                'appium:webviewConnectTimeout': 240000,
                'appium:webviewConnectRetries': 12,
                'appium:enableWebInspector': true,
                'appium:includeSafariInWebviews': false
            }
        });

        await switchToWebview(driver);
        await findExisting(driver, '.privacy-options-dialog', 300000);
        console.log('EZRA_SMOKE_PASS startup');

        const privacyButton = await findExisting(driver, '.privacy-options-dialog .ui-dialog-buttonpane button', 30000);
        await privacyButton.click();
        console.log('EZRA_SMOKE_PASS privacy-confirmed');

        await driver.executeScript('mobile: terminateApp', [{ bundleId: BUNDLE_ID }]);
        await driver.executeScript('mobile: activateApp', [{ bundleId: BUNDLE_ID }]);
        await switchToWebview(driver);
        await waitForVerse(driver, 1, 120000);

        const privacyAfterRelaunch = await driver.$('.privacy-options-dialog');
        if (await privacyAfterRelaunch.isExisting()) {
            throw new Error('Privacy options reappeared after confirmation');
        }
        console.log('EZRA_SMOKE_PASS privacy-relaunch');

        const verseOneText = await findExisting(driver, '.verse-box[abs-verse-nr="1"] .first-bible-text', 120000);
        const text = await verseOneText.getText();
        if (!text.includes('In the beginning was the Word')) {
            throw new Error(`Unexpected John 1:1 text: ${text}`);
        }
        console.log('EZRA_SMOKE_PASS kjv-installed');
        console.log('EZRA_SMOKE_PASS john-1');

        for (const [verse, tagTitles] of [[1, ['Smoke test: Word']], [2, ['Smoke test: Word', 'Smoke test: Life']], [3, ['Smoke test: Life', 'Smoke test: Light']]]) {
            await waitForVerse(driver, verse, 120000);
            for (const tagTitle of tagTitles) {
                await findExisting(driver, `.verse-box[abs-verse-nr="${verse}"] .tag-box .tag`, 60000);
                const tags = await driver.$$(`.verse-box[abs-verse-nr="${verse}"] .tag-box .tag`);
                const titles = [];
                for (const tag of tags) titles.push(await tag.getText());
                if (!titles.includes(tagTitle)) {
                    throw new Error(`Missing tag ${tagTitle} on John 1:${verse}; found ${JSON.stringify(titles)}`);
                }
            }
        }

        for (const [verse, noteText] of [[1, 'Smoke test note on John 1:1'], [3, 'Smoke test note on John 1:3']]) {
            await findExisting(driver, `.verse-box[abs-verse-nr="${verse}"] .verse-notes-text`, 60000);
            const note = await driver.$(`.verse-box[abs-verse-nr="${verse}"] .verse-notes-text`);
            const noteValue = await note.getText();
            if (!noteValue.includes(noteText)) {
                throw new Error(`Missing note ${noteText} on John 1:${verse}`);
            }
        }
        console.log('EZRA_SMOKE_PASS annotations-visible');

        await driver.executeScript('mobile: terminateApp', [{ bundleId: BUNDLE_ID }]);
        await driver.executeScript('mobile: activateApp', [{ bundleId: BUNDLE_ID }]);
        await switchToWebview(driver);
        await waitForVerse(driver, 1, 120000);

        for (const [verse, tagTitles] of [[1, ['Smoke test: Word']], [2, ['Smoke test: Word', 'Smoke test: Life']], [3, ['Smoke test: Life', 'Smoke test: Light']]]) {
            for (const tagTitle of tagTitles) {
                const tags = await driver.$$(`.verse-box[abs-verse-nr="${verse}"] .tag-box .tag`);
                const titles = [];
                for (const tag of tags) titles.push(await tag.getText());
                if (!titles.includes(tagTitle)) {
                    throw new Error(`Missing persisted tag ${tagTitle} on John 1:${verse}; found ${JSON.stringify(titles)}`);
                }
            }
        }
        console.log('EZRA_SMOKE_PASS annotations-relaunch');
    } finally {
        if (driver) await driver.deleteSession().catch(() => {});
        appium.kill('SIGTERM');
    }
}

if (require.main === module) {
    run(process.argv.slice(2)).catch(error => {
        console.error(error.stack || error.message);
        process.exitCode = 1;
    });
}

module.exports = { waitForServer, switchToWebview, findExisting, waitForVerse };
