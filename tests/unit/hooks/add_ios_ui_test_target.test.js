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

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const xcode = require('xcode');
const addIosUiTestTarget = require('../../../hooks/add_ios_ui_test_target');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordova-ios-ui-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const platformRoot = path.join(root, 'platforms', 'ios');
    const projectDirectory = path.join(platformRoot, 'App.xcodeproj');
    fs.mkdirSync(projectDirectory, { recursive: true });
    const templateRoot = path.join(path.dirname(require.resolve('cordova-ios/package.json')),
        'templates', 'project');
    const templateProject = ['__PROJECT_NAME__.xcodeproj', 'App.xcodeproj']
        .map(name => path.join(templateRoot, name, 'project.pbxproj'))
        .find(fs.existsSync);
    assert.ok(templateProject, `Cordova iOS project template not found in ${templateRoot}`);
    const projectPath = path.join(projectDirectory, 'project.pbxproj');
    fs.writeFileSync(projectPath,
        fs.readFileSync(templateProject, 'utf8').replaceAll('__PROJECT_NAME__', 'App'));
    const appDirectory = path.join(platformRoot, 'App');
    fs.mkdirSync(appDirectory, { recursive: true });
    fs.copyFileSync(path.join(templateRoot, 'App', 'ViewController.swift'),
        path.join(appDirectory, 'ViewController.swift'));
    const testSourceDirectory = path.join(root, 'tests', 'ios');
    fs.mkdirSync(testSourceDirectory, { recursive: true });
    for (const name of ['EzraSmokeUITests.swift', 'EzraTestSupport.swift', 'EzraScreenshotUITests.swift']) {
        fs.copyFileSync(path.resolve(__dirname, '../../ios', name), path.join(testSourceDirectory, name));
    }
    fs.copyFileSync(path.resolve(__dirname, '../../scenarios.json'),
        path.join(root, 'tests', 'scenarios.json'));
    fs.writeFileSync(path.join(root, 'config.xml'), `<?xml version="1.0"?>
<widget xmlns="http://www.w3.org/ns/widgets">
  <platform name="ios"><preference name="deployment-target" value="15.0" /></platform>
</widget>`);

    return {
        root,
        projectPath,
        context: {
            opts: { projectRoot: root, cordova: { platforms: ['ios'] } },
            requireCordovaModule: require
        }
    };
}

function parsedProject(projectPath) {
    const project = xcode.project(projectPath);
    project.parseSync();
    return project;
}

test('creates an idempotent UI-test target, app dependency and shared scheme', (t) => {
    const { root, projectPath, context } = fixture(t);
    addIosUiTestTarget(context);

    const project = parsedProject(projectPath);
    const testId = Object.entries(project.pbxNativeTargetSection())
        .find(([id, target]) => !id.endsWith('_comment') &&
            target.name.replace(/^"|"$/g, '') === 'EzraSmokeUITests')[0];
    const appId = Object.entries(project.pbxNativeTargetSection())
        .find(([id, target]) => !id.endsWith('_comment') &&
            target.productType === '"com.apple.product-type.application"')[0];
    const appTarget = project.pbxNativeTargetSection()[appId];
    const testTarget = project.pbxNativeTargetSection()[testId];
    assert.equal(testTarget.productType, '"com.apple.product-type.bundle.ui-testing"');
    assert.ok(!appTarget.dependencies.some(dependency =>
        project.hash.project.objects.PBXTargetDependency[dependency.value]?.target === testId));
    assert.ok(testTarget.dependencies.some(dependency =>
        project.hash.project.objects.PBXTargetDependency[dependency.value].target === appId));
    const projectAttributes = project.getFirstProject().firstProject.attributes.TargetAttributes;
    assert.equal(projectAttributes[testId].TestTargetID, appId);
    const testConfigurationList = project.pbxXCConfigurationList()[testTarget.buildConfigurationList];
    const testConfigurations = testConfigurationList.buildConfigurations.map(configuration =>
        project.pbxXCBuildConfigurationSection()[configuration.value].buildSettings);
    assert.ok(testConfigurations.length > 0);
    for (const settings of testConfigurations) {
        assert.equal(settings.PRODUCT_BUNDLE_IDENTIFIER, '"net.ezrabibleapp.cordova.uitests"');
        assert.equal(settings.GENERATE_INFOPLIST_FILE, 'YES');
        assert.equal(settings.IPHONEOS_DEPLOYMENT_TARGET, '15.0');
        assert.equal(settings.TEST_TARGET_NAME, 'App');
    }
    assert.equal(fs.readFileSync(path.join(root, 'platforms', 'ios', 'App.xcodeproj',
        'xcshareddata', 'xcschemes', 'EzraSmokeUITests.xcscheme'), 'utf8').includes(testId), true);
    assert.equal(fs.existsSync(path.join(root, 'platforms', 'ios',
        'EzraSmokeUITests.swift')), true);
    const sourcePhase = testTarget.buildPhases
        .map(phase => project.hash.project.objects.PBXSourcesBuildPhase[phase.value])
        .find(Boolean);
    assert.ok(sourcePhase);
    const buildFiles = project.hash.project.objects.PBXBuildFile;
    const fileReferences = project.hash.project.objects.PBXFileReference;
    const resourcePhase = testTarget.buildPhases
        .map(phase => project.hash.project.objects.PBXResourcesBuildPhase[phase.value])
        .find(Boolean);
    assert.ok(resourcePhase);
    const fixtureReference = resourcePhase.files.map(source => fileReferences[buildFiles[source.value].fileRef])
        .find(reference => reference.path.replace(/^"|"$/g, '') === 'EzraSmokeScenarios.json');
    assert.ok(fixtureReference, 'Shared fixture must be included in the UI-test resources');
    for (const source of sourcePhase.files) {
        const buildFile = buildFiles[source.value];
        const fileReference = fileReferences[buildFile.fileRef];
        const relativeSourcePath = fileReference.path.replace(/^"|"$/g, '');
        const sourcePath = path.resolve(root, 'platforms', 'ios', relativeSourcePath);
        assert.equal(fs.existsSync(sourcePath), true, `Missing test source ${sourcePath}`);
    }

    const firstProject = fs.readFileSync(projectPath, 'utf8');
    const trackedSource = path.join(root, 'tests', 'ios', 'EzraSmokeUITests.swift');
    const generatedSource = path.join(root, 'platforms', 'ios', 'EzraSmokeUITests.swift');
    const trackedFixture = path.join(root, 'tests', 'scenarios.json');
    const generatedFixture = path.join(root, 'platforms', 'ios', 'EzraSmokeScenarios.json');
    fs.appendFileSync(trackedSource, '\n// refreshed by prepare');
    fs.appendFileSync(trackedFixture, '\n');
    addIosUiTestTarget(context);
    assert.equal(fs.readFileSync(projectPath, 'utf8'), firstProject);
    assert.equal(fs.readFileSync(generatedSource, 'utf8'), fs.readFileSync(trackedSource, 'utf8'));
    assert.equal(fs.readFileSync(generatedFixture, 'utf8'), fs.readFileSync(trackedFixture, 'utf8'));
    const viewController = fs.readFileSync(path.join(root, 'platforms', 'ios', 'App', 'ViewController.swift'), 'utf8');
    assert.doesNotMatch(viewController, /setNeedsUpdateOfSupportedInterfaceOrientations\(\)/);
    assert.match(viewController, /requestGeometryUpdate\(\.iOS\(interfaceOrientations: mask\)\)/);
    assert.match(viewController, /--ezra-screenshot-orientation=/);
});

test('fails before changing the project when the shared fixture is missing', (t) => {
    const { root, projectPath, context } = fixture(t);
    fs.rmSync(path.join(root, 'tests', 'scenarios.json'));
    const originalProject = fs.readFileSync(projectPath, 'utf8');
    assert.throws(() => addIosUiTestTarget(context), /Shared smoke fixture not found/);
    assert.equal(fs.readFileSync(projectPath, 'utf8'), originalProject);
});

test('adds the shared fixture to an existing UI-test target', (t) => {
    const { projectPath, context } = fixture(t);
    addIosUiTestTarget(context);
    const oldProject = parsedProject(projectPath);
    const testId = Object.entries(oldProject.pbxNativeTargetSection())
        .find(([id, target]) => !id.endsWith('_comment') &&
            target.name.replace(/^"|"$/g, '') === 'EzraSmokeUITests')[0];
    oldProject.removeResourceFile('EzraSmokeScenarios.json', { target: testId }, oldProject.getFirstProject().firstProject.mainGroup);
    fs.writeFileSync(projectPath, oldProject.writeSync());

    addIosUiTestTarget(context);
    const project = parsedProject(projectPath);
    const target = project.pbxNativeTargetSection()[testId];
    const resourcePhase = target.buildPhases
        .map(phase => project.hash.project.objects.PBXResourcesBuildPhase[phase.value])
        .find(Boolean);
    const buildFiles = project.hash.project.objects.PBXBuildFile;
    const fileReferences = project.hash.project.objects.PBXFileReference;
    assert.ok(resourcePhase.files.some(source =>
        fileReferences[buildFiles[source.value].fileRef].path.replace(/^"|"$/g, '') === 'EzraSmokeScenarios.json'));
});

test('repairs a missing app dependency on an existing UI-test target', (t) => {
    const { projectPath, context } = fixture(t);
    addIosUiTestTarget(context);
    const oldProject = parsedProject(projectPath);
    const targets = oldProject.pbxNativeTargetSection();
    const testId = Object.entries(targets).find(([id, target]) => !id.endsWith('_comment') &&
        target.name.replace(/^"|"$/g, '') === 'EzraSmokeUITests')[0];
    const appId = Object.entries(targets).find(([id, target]) => !id.endsWith('_comment') &&
        target.productType === '"com.apple.product-type.application"')[0];
    targets[testId].dependencies = [];
    delete oldProject.hash.project.objects.PBXContainerItemProxy;
    delete oldProject.hash.project.objects.PBXTargetDependency;
    fs.writeFileSync(projectPath, oldProject.writeSync());

    addIosUiTestTarget(context);
    const project = parsedProject(projectPath);
    const dependencies = project.hash.project.objects.PBXTargetDependency;
    assert.ok(project.pbxNativeTargetSection()[testId].dependencies.some(reference =>
        dependencies[reference.value]?.target === appId));
});

test('fails before changing the project when the tracked Swift source is missing', (t) => {
    const { root, projectPath, context } = fixture(t);
    const trackedSource = path.join(root, 'tests', 'ios', 'EzraSmokeUITests.swift');
    fs.rmSync(trackedSource);
    const originalProject = fs.readFileSync(projectPath, 'utf8');

    assert.throws(() => addIosUiTestTarget(context), /Tracked iOS UI test source not found/);
    assert.equal(fs.readFileSync(projectPath, 'utf8'), originalProject);
    assert.equal(fs.existsSync(path.join(root, 'platforms', 'ios', 'EzraSmokeUITests.swift')), false);
});

test('tracked iOS UI tests avoid full static-text enumeration and fixed sleeps', () => {
    const root = path.resolve(__dirname, '../../..');
    for (const name of ['EzraSmokeUITests.swift', 'EzraScreenshotUITests.swift']) {
        const source = fs.readFileSync(path.join(root, 'tests', 'ios', name), 'utf8');
        assert.equal(source.includes('webView.staticTexts.allElementsBoundByIndex'), false,
            `${name} must not enumerate the whole WebView static-text tree`);
        assert.equal(/Thread\.sleep\s*\(/.test(source), false,
            `${name} must wait on UI state instead of fixed sleeps`);
        assert.equal(/\blet\s+relaunchWebView\b/.test(source), false,
            `${name} should not redeclare relaunch WebView variables`);
    }
});

test('does nothing when iOS is not being prepared', () => {
    assert.doesNotThrow(() => addIosUiTestTarget({ opts: { cordova: { platforms: ['android'] } } }));
});