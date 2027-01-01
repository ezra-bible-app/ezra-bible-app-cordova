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

const fs = require('fs');
const path = require('path');
const xcode = require('xcode');

const APP_NAME = 'App';
const TEST_NAME = 'EzraSmokeUITests';
const FIXTURE_NAME = 'EzraSmokeScenarios.json';
const SOURCE_NAMES = [TEST_NAME, 'EzraTestSupport', 'EzraScreenshotUITests'].map(name => `${name}.swift`);
const TEST_BUNDLE_ID = 'net.ezrabibleapp.cordova.uitests';
const UI_TEST_PRODUCT_TYPE = 'com.apple.product-type.bundle.ui-testing';
const SCREENSHOT_ORIENTATION_MARKER = '// Ezra screenshot orientation';

function configureScreenshotOrientation(platformRoot) {
  const viewControllerPath = path.join(platformRoot, 'App', 'ViewController.swift');
  if (!fs.existsSync(viewControllerPath)) {
    throw new Error(`Generated iOS ViewController not found: ${viewControllerPath}`);
  }

  let source = fs.readFileSync(viewControllerPath, 'utf8');
  if (source.includes(SCREENSHOT_ORIENTATION_MARKER)) return;

  const emptyController = 'class ViewController: MainViewController {\n}';
  if (!source.includes(emptyController)) {
    throw new Error(`Could not find the Cordova ViewController template in ${viewControllerPath}`);
  }

  source = source.replace('import Cordova\n', 'import Cordova\nimport UIKit\n');
  source = source.replace(emptyController, `class ViewController: MainViewController {
  ${SCREENSHOT_ORIENTATION_MARKER}
  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard #available(iOS 16.0, *),
        let windowScene = view.window?.windowScene,
        let orientationArgument = ProcessInfo.processInfo.arguments.first(where: {
          $0.hasPrefix("--ezra-screenshot-orientation=")
        }) else { return }

    let orientation = orientationArgument.split(separator: "=").last
    let mask: UIInterfaceOrientationMask = orientation == "landscape" ? .landscape : .portrait
    windowScene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { error in
      NSLog("Could not apply screenshot orientation: %@", error.localizedDescription)
    }
  }
}`);
  fs.writeFileSync(viewControllerPath, source);
}

function removeTargetDependency(project, sourceTarget, dependencyTargetId) {
    const dependencySection = project.hash.project.objects.PBXTargetDependency;
    const proxySection = project.hash.project.objects.PBXContainerItemProxy;
    sourceTarget.dependencies = (sourceTarget.dependencies || []).filter(reference => {
        const dependency = dependencySection[reference.value];
        if (!dependency || dependency.target !== dependencyTargetId) return true;

        const proxyId = dependency.targetProxy;
        delete dependencySection[reference.value];
        delete dependencySection[`${reference.value}_comment`];
        delete proxySection[proxyId];
        delete proxySection[`${proxyId}_comment`];
        return false;
    });
}

function buildableReference(targetId, targetName, productName) {
    return `<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="${targetId}" BuildableName="${productName}" BlueprintName="${targetName}" ReferencedContainer="container:${APP_NAME}.xcodeproj"/>`;
}

function findNativeTarget(project, expectedName) {
    const targets = project.pbxNativeTargetSection();
    for (const [id, target] of Object.entries(targets)) {
        if (id.endsWith('_comment')) continue;
        const name = target.name.replace(/^"|"$/g, '');
        if (name === expectedName) return { id, name, target };
    }
    return null;
}

function findApplicationTarget(project) {
    const targets = project.pbxNativeTargetSection();
    for (const [id, target] of Object.entries(targets)) {
        if (!id.endsWith('_comment') &&
            target.productType === '"com.apple.product-type.application"') {
            return { id, name: target.name.replace(/^"|"$/g, ''), target };
        }
    }
    return null;
}

function schemeXml(appId, appName, testId) {
    const appReference = buildableReference(appId, appName, `${APP_NAME}.app`);
    const testReference = buildableReference(testId, TEST_NAME, `${TEST_NAME}.xctest`);
    return `<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion="1600" version="1.7">
  <BuildAction parallelizeBuildables="NO" buildImplicitDependencies="YES">
    <BuildActionEntries>
      <BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">
        ${appReference}
      </BuildActionEntry>
      <BuildActionEntry buildForTesting="YES" buildForRunning="NO" buildForProfiling="NO" buildForArchiving="NO" buildForAnalyzing="NO">
        ${testReference}
      </BuildActionEntry>
    </BuildActionEntries>
  </BuildAction>
  <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES">
    <Testables>
      <TestableReference skipped="NO" parallelizable="NO">
        ${testReference}
      </TestableReference>
    </Testables>
    <MacroExpansion>${appReference}</MacroExpansion>
  </TestAction>
  <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="YES" debugDocumentVersioning="YES" debugServiceExtension="internal" allowLocationSimulation="YES">
    <BuildableProductRunnable runnableDebuggingMode="0">${appReference}</BuildableProductRunnable>
  </LaunchAction>
  <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES">
    <BuildableProductRunnable runnableDebuggingMode="0">${appReference}</BuildableProductRunnable>
  </ProfileAction>
  <AnalyzeAction buildConfiguration="Debug"/>
  <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>
</Scheme>
`;
}

module.exports = function(context) {
    if (!context.opts.cordova.platforms.includes('ios')) return;

    const root = context.opts.projectRoot;
    const platformRoot = path.join(root, 'platforms', 'ios');
    const projectPath = path.join(platformRoot, `${APP_NAME}.xcodeproj`, 'project.pbxproj');
    if (!fs.existsSync(projectPath)) {
        throw new Error(`Generated iOS Xcode project not found: ${projectPath}`);
    }
    const trackedSources = SOURCE_NAMES.map(name => path.join(root, 'tests', 'ios', name));
    for (const source of trackedSources) {
      if (!fs.existsSync(source)) {
        throw new Error(`Tracked iOS UI test source not found: ${source}`);
      }
    }
    const trackedFixture = path.join(root, 'tests', 'scenarios.json');
    if (!fs.existsSync(trackedFixture)) {
      throw new Error(`Shared smoke fixture not found: ${trackedFixture}`);
    }
    configureScreenshotOrientation(platformRoot);

    const { ConfigParser } = context.requireCordovaModule('cordova-common');
    const config = new ConfigParser(path.join(root, 'config.xml'));
    const deploymentTarget = config.getPreference('deployment-target', 'ios');
    if (!deploymentTarget || !/^\d+\.\d+(?:\.\d+)?$/.test(deploymentTarget)) {
        throw new Error('A valid iOS deployment-target preference is required');
    }

    const project = xcode.project(projectPath);
    project.parseSync();
    const appTarget = findApplicationTarget(project);
    if (!appTarget) throw new Error(`Application target not found in ${projectPath}`);
    const appId = appTarget.id;
    const objects = project.hash.project.objects;
    objects.PBXContainerItemProxy ||= {};
    objects.PBXTargetDependency ||= {};

    let testTarget = findNativeTarget(project, TEST_NAME);
    let testId = testTarget ? testTarget.id : null;
    for (const source of trackedSources) {
        fs.copyFileSync(source, path.join(platformRoot, path.basename(source)));
    }
    fs.copyFileSync(trackedFixture, path.join(platformRoot, FIXTURE_NAME));

    if (!testId) {
        testTarget = project.addTarget(TEST_NAME, 'unit_test_bundle', TEST_NAME, TEST_BUNDLE_ID);
        testId = testTarget.uuid;
        const nativeTestTarget = project.pbxNativeTargetSection()[testId];
        nativeTestTarget.productType = `"${UI_TEST_PRODUCT_TYPE}"`;

        project.addTargetAttribute('TestTargetID', appId, testTarget);

        project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', testId);
        project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', testId);
        project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', testId);
    }

    for (const name of SOURCE_NAMES) {
        if (!project.hasFile(name)) {
            project.addSourceFile(name, { target: testId }, project.getFirstProject().firstProject.mainGroup);
        }
    }

      if (!project.hasFile(FIXTURE_NAME)) {
        project.addResourceFile(FIXTURE_NAME, { target: testId }, project.getFirstProject().firstProject.mainGroup);
      }

    const nativeTestTarget = project.pbxNativeTargetSection()[testId];
    removeTargetDependency(project, project.pbxNativeTargetSection()[appId], testId);
    if (!(nativeTestTarget.dependencies || []).some(reference =>
      objects.PBXTargetDependency[reference.value]?.target === appId)) {
      project.addTargetDependency(testId, [appId]);
    }
    const configList = project.pbxXCConfigurationList()[nativeTestTarget.buildConfigurationList];
    for (const reference of configList.buildConfigurations) {
        const buildConfiguration = project.pbxXCBuildConfigurationSection()[reference.value];
        const settings = buildConfiguration.buildSettings;
        delete settings.INFOPLIST_FILE;
        settings.GENERATE_INFOPLIST_FILE = 'YES';
        settings.INFOPLIST_KEY_CFBundlePackageType = 'BNDL';
        settings.IPHONEOS_DEPLOYMENT_TARGET = deploymentTarget;
        settings.PRODUCT_BUNDLE_IDENTIFIER = `"${TEST_BUNDLE_ID}"`;
        settings.SWIFT_VERSION = '5.0';
        settings.SUPPORTED_PLATFORMS = '"iphoneos iphonesimulator"';
        settings.TARGETED_DEVICE_FAMILY = '"1,2"';
        settings.TEST_TARGET_NAME = appTarget.name;
    }

    fs.writeFileSync(projectPath, project.writeSync());

    const schemeDirectory = path.join(platformRoot, `${APP_NAME}.xcodeproj`,
        'xcshareddata', 'xcschemes');
    fs.mkdirSync(schemeDirectory, { recursive: true });
    fs.writeFileSync(path.join(schemeDirectory, `${TEST_NAME}.xcscheme`),
      schemeXml(appId, appTarget.name, testId));
};