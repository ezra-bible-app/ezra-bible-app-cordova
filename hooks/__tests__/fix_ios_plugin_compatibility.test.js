const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const fixPluginHooks = require('../fix_ios_plugin_compatibility');
const fixGeneratedPlugins = require('../fix_ios_generated_plugins');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordova-ios-plugins-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const platform = path.join(root, 'platforms', 'ios');
    const app = path.join(platform, 'App');
    const project = path.join(platform, 'App.xcodeproj', 'project.pbxproj');
    const nodePlugin = path.join(app, 'Plugins', '@red-mobile', 'nodejs-mobile-cordova');
    const deepPlugin = path.join(app, 'Plugins', 'cordova-plugin-deeplinks');
    const pluginHooks = path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'hooks');
    const nodePluginRoot = path.join(root, 'plugins', '@red-mobile', 'nodejs-mobile-cordova');
    fs.mkdirSync(path.join(platform, 'packages', 'cordova-ios'), { recursive: true });
    fs.writeFileSync(path.join(platform, 'packages', 'cordova-ios', 'Package.swift'), '');
    fs.mkdirSync(path.join(platform, 'cordova'), { recursive: true });
    fs.writeFileSync(path.join(platform, 'cordova', 'Api.js'),
        `module.exports = class { constructor() { this.locations = ${JSON.stringify({ xcodeCordovaProj: app, pbxproj: project })}; } };`);
    fs.mkdirSync(path.dirname(project), { recursive: true });
    fs.writeFileSync(project, '$(SRCROOT)/$(PRODUCT_NAME)/Plugins/@red-mobile/nodejs-mobile-cordova/include/node/');
    fs.mkdirSync(nodePlugin, { recursive: true });
    fs.mkdirSync(deepPlugin, { recursive: true });
    fs.mkdirSync(path.join(pluginHooks, 'lib', 'ios'), { recursive: true });
    fs.mkdirSync(nodePluginRoot, { recursive: true });
    fs.writeFileSync(path.join(nodePluginRoot, 'package.json'), '{"version":"3.4.1"}');
    const dependencies = path.join(__dirname, '..', '..', 'node_modules');
    fs.copyFileSync(path.join(dependencies, 'cordova-plugin-deeplinks', 'package.json'),
        path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'package.json'));
    for (const file of ['NodeJSRunner.hh', 'NodeJSRunner.mm']) {
        fs.copyFileSync(path.join(dependencies, '@red-mobile', 'nodejs-mobile-cordova', 'src', 'ios', file), path.join(nodePlugin, file));
    }
    fs.copyFileSync(path.join(dependencies, 'cordova-plugin-deeplinks', 'src', 'ios', 'CULPlugin.m'), path.join(deepPlugin, 'CULPlugin.m'));
    for (const file of ['iosBeforePrepareHook.js', 'lib/ios/xcodePreferences.js', 'lib/ios/projectEntitlements.js']) {
        fs.copyFileSync(path.join(dependencies, 'cordova-plugin-deeplinks', 'hooks', file), path.join(pluginHooks, file));
    }
    return { root, project, nodePlugin, deepPlugin, pluginHooks, context: { opts: { projectRoot: root, cordova: { platforms: ['ios'] } } } };
}

test('patches deeplinks build hooks for Cordova 8 and is idempotent', (t) => {
    const { root, pluginHooks, context } = fixture(t);
    fixPluginHooks(context);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'plugins', 'cordova-plugin-deeplinks', 'package.json'))).dependencies.plist, '3.1.0');
    const preferences = fs.readFileSync(path.join(pluginHooks, 'lib/ios/xcodePreferences.js'), 'utf8');
    const entitlements = fs.readFileSync(path.join(pluginHooks, 'lib/ios/projectEntitlements.js'), 'utf8');
    assert.match(preferences, /path\.join\('App', 'Resources', fileName\)/);
    assert.match(preferences, /fs\.rmSync\(frameworks_file/);
    assert.match(entitlements, /'ios', 'App', 'Resources'/);
    fixPluginHooks(context);
    assert.equal(fs.readFileSync(path.join(pluginHooks, 'lib/ios/xcodePreferences.js'), 'utf8'), preferences);
});

test('patches generated NodeMobile and scene link sources and is idempotent', (t) => {
    const { project, nodePlugin, deepPlugin, context } = fixture(t);
    fixGeneratedPlugins(context);
    assert.match(fs.readFileSync(project, 'utf8'), /\$\(SRCROOT\)\/App\/Plugins/);
    assert.match(fs.readFileSync(path.join(nodePlugin, 'NodeJSRunner.hh'), 'utf8'), /#import <Foundation\/Foundation\.h>/);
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
