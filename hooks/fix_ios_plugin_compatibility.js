const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const replaceOnce = require('./replace_once');
const checkPluginVersion = require('./check_plugin_version');

module.exports = function (context) {
    if (!context.opts.cordova.platforms.includes('ios')) return;
    const root = context.opts.projectRoot;
    const platformRoot = path.join(root, 'platforms', 'ios');
    if (!fs.existsSync(path.join(platformRoot, 'packages', 'cordova-ios', 'Package.swift'))) return;
    const nodeMobileHook = path.join(root, 'plugins', '@tobias-klein', 'nodejs-mobile-cordova',
        'install', 'hooks', 'ios', 'after-plugin-install.js');
    if (fs.existsSync(nodeMobileHook)) {
        replaceOnce(nodeMobileHook,
            'export GYP_DEFINES="OS=ios"',
            'export GYP_DEFINES="OS=ios iossim=false"');
    }
    const pluginRoot = path.join(root, 'plugins', 'cordova-plugin-deeplinks');
    if (!fs.existsSync(pluginRoot)) return;
    checkPluginVersion(pluginRoot, '1.1.1');
    replaceOnce(path.join(pluginRoot, 'package.json'),
        '"plist": ">=1.2.0"',
        '"plist": "3.1.0"');
    const plistManifest = path.join(pluginRoot, 'node_modules', 'plist', 'package.json');
    if (fs.existsSync(path.join(pluginRoot, '.npmInstalled'))) {
        const installedVersion = fs.existsSync(plistManifest)
            ? JSON.parse(fs.readFileSync(plistManifest, 'utf8')).version
            : null;
        if (installedVersion !== '3.1.0') {
            execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
                ['install', '--omit=dev', '--no-save'], { cwd: pluginRoot, stdio: 'inherit' });
        }
    }
    const preferences = path.join(pluginRoot, 'hooks', 'lib', 'ios', 'xcodePreferences.js');
    const entitlements = path.join(pluginRoot, 'hooks', 'lib', 'ios', 'projectEntitlements.js');
    const beforePrepare = path.join(pluginRoot, 'hooks', 'iosBeforePrepareHook.js');

    replaceOnce(preferences,
        "require('shelljs').rm('-rf', frameworks_file);",
        "fs.rmSync(frameworks_file, { force: true });");
    replaceOnce(preferences,
        "return path.join(projectName, 'Resources', fileName);",
        "return path.join('App', 'Resources', fileName);");
    replaceOnce(entitlements,
        "path.join(getProjectRoot(), 'platforms', 'ios', getProjectName(), 'Resources', getProjectName() + '.entitlements')",
        "path.join(getProjectRoot(), 'platforms', 'ios', 'App', 'Resources', getProjectName() + '.entitlements')");
    replaceOnce(beforePrepare,
        'module.exports = function(ctx) {\n  run(ctx);',
        "module.exports = function(ctx) {\n  if (fs.existsSync(path.join(ctx.opts.projectRoot, 'platforms', 'ios', 'packages', 'cordova-ios', 'Package.swift'))) return;\n  run(ctx);");
};
