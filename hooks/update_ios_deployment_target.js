const fs = require('fs');
const path = require('path');
const xcode = require('xcode');

module.exports = function (context) {
    if (!context.opts.cordova.platforms.includes('ios')) {
        return;
    }

    const root = context.opts.projectRoot;
    const { ConfigParser } = context.requireCordovaModule('cordova-common');
    const config = new ConfigParser(path.join(root, 'config.xml'));
    const deploymentTarget = config.getPreference('deployment-target', 'ios');
    if (!deploymentTarget || !/^\d+\.\d+(?:\.\d+)?$/.test(deploymentTarget)) {
        throw new Error('A valid iOS deployment-target preference is required');
    }

    const platformRoot = path.join(root, 'platforms', 'ios');
    if (fs.existsSync(path.join(platformRoot, 'packages', 'cordova-ios', 'Package.swift'))) {
        return;
    }
    const projectPath = path.join(platformRoot, 'CordovaLib', 'CordovaLib.xcodeproj', 'project.pbxproj');
    const project = xcode.project(projectPath);
    project.parseSync();

    const configurations = project.pbxXCBuildConfigurationSection();
    let found = false;
    let changed = false;
    for (const [key, configuration] of Object.entries(configurations)) {
        if (key.endsWith('_comment') || !configuration.buildSettings ||
            !Object.hasOwn(configuration.buildSettings, 'IPHONEOS_DEPLOYMENT_TARGET')) {
            continue;
        }
        found = true;
        if (configuration.buildSettings.IPHONEOS_DEPLOYMENT_TARGET !== deploymentTarget) {
            configuration.buildSettings.IPHONEOS_DEPLOYMENT_TARGET = deploymentTarget;
            changed = true;
        }
    }
    if (!found) {
        throw new Error(`No deployment target found in ${projectPath}`);
    }
    if (changed) {
        fs.writeFileSync(projectPath, project.writeSync());
        console.log(`Set CordovaLib iOS deployment target to ${deploymentTarget}`);
    }
};
