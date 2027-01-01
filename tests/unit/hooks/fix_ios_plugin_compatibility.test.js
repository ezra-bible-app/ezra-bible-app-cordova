const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const fixPluginHooks = require('../../../hooks/fix_ios_plugin_compatibility');
const fixGeneratedPlugins = require('../../../hooks/fix_ios_generated_plugins');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordova-ios-plugins-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const platform = path.join(root, 'platforms', 'ios');
    const app = path.join(platform, 'App');
    const nodePlugin = path.join(app, 'Plugins', '@tobias-klein', 'nodejs-mobile-cordova');
    const deepPlugin = path.join(app, 'Plugins', 'cordova-plugin-deeplinks');
    const statusBarPlugin = path.join(app, 'Plugins', 'cordova-plugin-statusbar');
    const nodePluginHooks = path.join(root, 'plugins', '@tobias-klein', 'nodejs-mobile-cordova',
        'install', 'hooks', 'ios');
    const pluginHooks = path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'hooks');
    fs.mkdirSync(path.join(platform, 'packages', 'cordova-ios'), { recursive: true });
    fs.writeFileSync(path.join(platform, 'packages', 'cordova-ios', 'Package.swift'), '');
    fs.mkdirSync(path.join(platform, 'cordova'), { recursive: true });
    fs.writeFileSync(path.join(platform, 'cordova', 'Api.js'),
        `module.exports = class { constructor() { this.locations = ${JSON.stringify({ xcodeCordovaProj: app })}; } };`);
    fs.mkdirSync(nodePlugin, { recursive: true });
    fs.mkdirSync(deepPlugin, { recursive: true });
    fs.mkdirSync(statusBarPlugin, { recursive: true });
    fs.mkdirSync(nodePluginHooks, { recursive: true });
    fs.writeFileSync(path.join(nodePluginHooks, 'after-plugin-install.js'),
        'export GYP_DEFINES="OS=ios"\nexport npm_config_nodedir="$TEMP_BUILD_DIR/headers"\n');
    fs.mkdirSync(path.join(pluginHooks, 'lib', 'ios'), { recursive: true });
    const dependencies = path.join(__dirname, '..', '..', '..', 'node_modules');
    fs.copyFileSync(path.join(dependencies, 'cordova-plugin-deeplinks', 'package.json'),
        path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'package.json'));
    fs.writeFileSync(path.join(nodePlugin, 'NodeJSRunner.hh'), 'upstream source');
    fs.copyFileSync(path.join(dependencies, 'cordova-plugin-deeplinks', 'src', 'ios', 'CULPlugin.m'), path.join(deepPlugin, 'CULPlugin.m'));
    fs.mkdirSync(path.join(root, 'plugins', 'cordova-plugin-statusbar'), { recursive: true });
    fs.copyFileSync(path.join(dependencies, 'cordova-plugin-statusbar', 'package.json'),
        path.join(root, 'plugins', 'cordova-plugin-statusbar', 'package.json'));
    fs.copyFileSync(path.join(dependencies, 'cordova-plugin-statusbar', 'src', 'ios', 'CDVStatusBar.m'),
        path.join(statusBarPlugin, 'CDVStatusBar.m'));
    for (const file of ['iosBeforePrepareHook.js', 'lib/ios/xcodePreferences.js', 'lib/ios/projectEntitlements.js']) {
        fs.copyFileSync(path.join(dependencies, 'cordova-plugin-deeplinks', 'hooks', file), path.join(pluginHooks, file));
    }
    return {
        root,
        nodePlugin,
        nodePluginHooks,
        deepPlugin,
        statusBarPlugin,
        pluginHooks,
        context: { opts: { projectRoot: root, cordova: { platforms: ['ios'] } } },
    };
}

test('patches iOS plugin hooks and is idempotent', (t) => {
    const { root, nodePluginHooks, pluginHooks, context } = fixture(t);
    fixPluginHooks(context);
    const nodeMobileHook = fs.readFileSync(path.join(nodePluginHooks, 'after-plugin-install.js'), 'utf8');
    assert.match(nodeMobileHook, /GYP_DEFINES="OS=ios iossim=false"/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'package.json'))).dependencies.plist, '3.1.0');
    const preferences = fs.readFileSync(path.join(pluginHooks, 'lib/ios/xcodePreferences.js'), 'utf8');
    const entitlements = fs.readFileSync(path.join(pluginHooks, 'lib/ios/projectEntitlements.js'), 'utf8');
    assert.match(preferences, /path\.join\('App', 'Resources', fileName\)/);
    assert.match(preferences, /fs\.rmSync\(frameworks_file/);
    assert.match(entitlements, /'ios', 'App', 'Resources'/);
    fixPluginHooks(context);
    assert.equal(fs.readFileSync(path.join(nodePluginHooks, 'after-plugin-install.js'), 'utf8'), nodeMobileHook);
    assert.equal(fs.readFileSync(path.join(pluginHooks, 'lib/ios/xcodePreferences.js'), 'utf8'), preferences);
});

test('patches generated status bar source idempotently and rejects incompatible sources', (t) => {
    const { statusBarPlugin, context } = fixture(t);
    const statusBarFile = path.join(statusBarPlugin, 'CDVStatusBar.m');
    fixGeneratedPlugins(context);
    const statusBar = fs.readFileSync(statusBarFile, 'utf8');
    assert.match(statusBar, /additionalInsets\.bottom = portraitPhone \? -bottomInset : 0/);
    fixGeneratedPlugins(context);
    assert.equal(fs.readFileSync(statusBarFile, 'utf8'), statusBar);
    fs.writeFileSync(statusBarFile, 'unexpected source');
    assert.throws(() => fixGeneratedPlugins(context), /Unexpected plugin source/);
});

test('patches generated scene link sources without modifying NodeMobile', (t) => {
    const { nodePlugin, deepPlugin, context } = fixture(t);
    fixGeneratedPlugins(context);
    assert.equal(fs.readFileSync(path.join(nodePlugin, 'NodeJSRunner.hh'), 'utf8'), 'upstream source');
    const deepLinks = fs.readFileSync(path.join(deepPlugin, 'CULPlugin.m'), 'utf8');
    assert.match(deepLinks, /CDVPluginContinueUserActivityNotification/);
    assert.match(deepLinks, /\[self handleUserActivity:activity\]/);
    fixGeneratedPlugins(context);
    assert.equal(fs.readFileSync(path.join(deepPlugin, 'CULPlugin.m'), 'utf8'), deepLinks);
});

test('reports unexpected plugin source instead of silently patching it', (t) => {
    const { pluginHooks, context } = fixture(t);
    fs.writeFileSync(path.join(pluginHooks, 'lib/ios/xcodePreferences.js'), 'unexpected source');
    assert.throws(() => fixPluginHooks(context), /Unexpected plugin source/);
});

test('rejects unsupported plugin versions', (t) => {
    const { root, context } = fixture(t);
    fs.writeFileSync(path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'package.json'), '{"version":"2.0.0"}');
    assert.throws(() => fixPluginHooks(context), /Unsupported plugin version/);
});

test('does not alter non-iOS platforms', () => {
    const context = { opts: { cordova: { platforms: ['android'] } } };
    fixPluginHooks(context);
    fixGeneratedPlugins(context);
});
