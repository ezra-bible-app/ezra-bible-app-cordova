const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const xcode = require('xcode');
const updateDeploymentTarget = require('../../../hooks/update_ios_deployment_target');

function fixture(t, target) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordova-ios-target-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const projectPath = path.join(root, 'platforms', 'ios', 'CordovaLib', 'CordovaLib.xcodeproj', 'project.pbxproj');
    fs.mkdirSync(path.dirname(projectPath), { recursive: true });
    fs.writeFileSync(projectPath, fs.readFileSync(
        path.join(path.dirname(require.resolve('cordova-ios/package.json')), 'CordovaLib', 'CordovaLib.xcodeproj', 'project.pbxproj'),
        'utf8'
    ).replaceAll('IPHONEOS_DEPLOYMENT_TARGET = 13.0;', 'IPHONEOS_DEPLOYMENT_TARGET = 11.0;'));
    fs.writeFileSync(path.join(root, 'config.xml'), `<?xml version="1.0"?>
<widget xmlns="http://www.w3.org/ns/widgets">
    <platform name="ios"><preference name="deployment-target" value="${target}" /></platform>
</widget>`);
    return {
        projectPath,
        context: {
            opts: { projectRoot: root, cordova: { platforms: ['ios'] } },
            requireCordovaModule: require
        }
    };
}

function targets(projectPath) {
    const project = xcode.project(projectPath);
    project.parseSync();
    return Object.entries(project.pbxXCBuildConfigurationSection())
        .filter(([key, config]) => !key.endsWith('_comment') && config.buildSettings.IPHONEOS_DEPLOYMENT_TARGET)
        .map(([, config]) => config.buildSettings.IPHONEOS_DEPLOYMENT_TARGET);
}

test('updates each legacy CordovaLib configuration and is idempotent', (t) => {
    const { projectPath, context } = fixture(t, '15.0');
    const originalTargets = targets(projectPath);
    assert.ok(originalTargets.length > 0);
    assert.ok(originalTargets.every(target => target === '11.0'));
    updateDeploymentTarget(context);
    const updatedTargets = targets(projectPath);
    assert.equal(updatedTargets.length, originalTargets.length);
    assert.ok(updatedTargets.every(target => target === '15.0'));
    const updated = fs.readFileSync(projectPath, 'utf8');
    updateDeploymentTarget(context);
    assert.equal(fs.readFileSync(projectPath, 'utf8'), updated);
});

test('leaves the Cordova 8 Swift package unchanged', (t) => {
    const { projectPath, context } = fixture(t, '15.0');
    const packagePath = path.join(context.opts.projectRoot, 'platforms', 'ios', 'packages', 'cordova-ios', 'Package.swift');
    fs.mkdirSync(path.dirname(packagePath), { recursive: true });
    fs.writeFileSync(packagePath, 'Swift package');
    const original = fs.readFileSync(projectPath, 'utf8');
    updateDeploymentTarget(context);
    assert.equal(fs.readFileSync(projectPath, 'utf8'), original);
});

test('uses the configured target and rejects invalid values without changing the project', (t) => {
    const valid = fixture(t, '16.1');
    updateDeploymentTarget(valid.context);
    assert.ok(targets(valid.projectPath).every(target => target === '16.1'));

    const invalid = fixture(t, 'invalid');
    const original = fs.readFileSync(invalid.projectPath, 'utf8');
    assert.throws(() => updateDeploymentTarget(invalid.context), /valid iOS deployment-target/);
    assert.equal(fs.readFileSync(invalid.projectPath, 'utf8'), original);
});

test('does nothing when iOS is not being prepared', () => {
    updateDeploymentTarget({ opts: { cordova: { platforms: ['android'] } } });
});

test('fails if the generated project has no deployment target settings', (t) => {
    const { projectPath, context } = fixture(t, '15.0');
    const project = fs.readFileSync(projectPath, 'utf8')
        .replaceAll('IPHONEOS_DEPLOYMENT_TARGET', 'OTHER_DEPLOYMENT_TARGET');
    fs.writeFileSync(projectPath, project);
    assert.throws(() => updateDeploymentTarget(context), /No deployment target found/);
    assert.equal(fs.readFileSync(projectPath, 'utf8'), project);
});
