# Ezra Bible App Cordova

Ezra Bible App Cordova is the [Cordova](https://cordova.apache.org) app of
**Ezra Bible App**. It supports Android and iOS:

- Android requires Android 7 or newer and *System WebView* 55 or newer. The
  configured Android target SDK is API 36.
- iOS requires iOS 15 or newer. Builds run on macOS with Xcode and require the
  Cordova iOS 8.2.x platform.

This repository contains the Cordova configuration and reuses the source code
of the [Ezra Bible App repository](https://github.com/ezra-bible-app/ezra-bible-app),
which is embedded as a Git submodule. Like the desktop app, the Cordova app uses
[node-sword-interface](https://github.com/ezra-bible-app/node-sword-interface) for
the [SWORD library](http://www.crosswire.org/sword).

[nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile), a Node.js
runtime for Android and iOS, allows the Electron and Cordova apps to reuse the
same backend source code. The runtime is integrated by
[nodejs-mobile-cordova](https://github.com/tobias-klein/nodejs-mobile-cordova).

## Installing build requirements

Cordova 13.x is required for both platforms. The build script and the
`ezra-bible-app` submodule also require a supported Node.js and npm version;
the iOS workflow uses the Node version in `ezra-bible-app/.nvmrc`.

Clone this repository with submodules and install the submodule dependencies
before a clean or full build:

```sh
git submodule update --init --recursive
npm --prefix ezra-bible-app install
```

### Android on Linux

Follow the [Cordova Android requirements](https://cordova.apache.org/docs/en/12.x/guide/platforms/android/index.html#installing-the-requirements):

1. Install JDK 17 or newer.
2. Install Android Studio.
3. From SDK Manager, install Android SDK API 36, Android SDK Command-line Tools
   (latest), and Android NDK 27.2.12479018.
4. Install Gradle 8.12.

For example:

```sh
export JAVA_HOME=/usr/local/jdk-17.0.13
export ANDROID_HOME=/opt/Android/SDK
export ANDROID_NDK_HOME=/opt/Android/SDK/ndk/27.2.12479018
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$PATH:/usr/local/gradle/gradle-8.12/bin:/usr/local/android-studio/bin:$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
```

Restart the shell or source the updated configuration. `command -v apkanalyzer`
must resolve to `$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer`, not the
legacy `tools/bin/apkanalyzer`. The build and deploy scripts prefer the modern
tools; direct Cordova commands such as `cordova run` also rely on your shell
`PATH`.

Cordova may report `ANDROID_SDK_ROOT=undefined (DEPRECATED)` when
`ANDROID_HOME` is configured correctly. This is informational; do not set
`ANDROID_SDK_ROOT` only to suppress it.

Follow the [Cordova emulator setup](https://cordova.apache.org/docs/en/12.x/guide/platforms/android/index.html#setting-up-an-emulator)
to create an Android emulator.

### iOS on macOS

iOS builds require a Mac with:

- Xcode and its command-line tools, including `xcodebuild` and `simctl`;
- CocoaPods for plugins that use CocoaPods; and
- access to an appropriate development team or signing identity for a device
  build.

Simulator builds can use the project-wide development team configured by the
build script. The iOS deployment target is 15.0, as configured in `config.xml`.
Install Cordova separately with `npm install -g cordova@13.0.0` if it is not
already available.

## Performing a build

The build script prepares the shared frontend and Node.js sources and then
builds the requested platform:

```sh
./build.sh -p android              # debug build
./build.sh -p android -m release   # release APK
./build.sh -p ios                  # debug Simulator build
./build.sh -p ios -m release       # release build
```

For a clean setup or platform regeneration, use:

```sh
./build.sh -c -p android
./build.sh -c -p ios
```

The clean iOS command creates the Cordova iOS platform and exits after
`cordova prepare ios` so that the generated project can be inspected or
modified. Run `./build.sh -p ios` without `-c` for the build. The clean Android
command creates and builds the Android platform.

For iOS, run `cordova prepare ios` after regenerating the iOS platform and
before opening or building directly in Xcode. The configured deployment target
is applied to the generated app and plugin packages. Preparation also generates
the `EzraSmokeUITests` target and shared scheme.

The deeplinks plugin regenerates `ul_web_hooks/ios` during preparation, so
preserve and review local changes in that directory first.

Android and iOS builds, debug and release alike, minify the JavaScript bundles
in the prepared platform assets (`hooks/minify_bundles.js`). The files in
`www/dist` remain unminified.

Function and class names are kept, so stack traces remain readable. Their line
and column numbers refer to the minified code.

- **Debug builds** embed source maps. Chrome DevTools (`chrome://inspect`) and
  Safari Web Inspector can show the original files and lines.
- **Release builds** contain no source maps. Maps are written to
  `sourcemaps/<platform>/` for decoding traces. Keep them with each release;
  the next release build overwrites them.

## Deploying the app

### Android

Connect an authorized Android device with USB and confirm it with
`adb devices -l`. Deploy through Cordova:

```sh
cordova run android
```

After a successful full Android build, a frontend-only debug iteration can reuse
an existing prepared Android project:

```sh
./build.sh -p android --fast
./build.sh -p android --fast --deploy
./build.sh -p android --fast --deploy --serial DEVICE_SERIAL
```

`--fast` rebuilds and minifies the Browserify bundles, updates the root
`index.html` and related Android assets, and runs incremental Gradle
`:app:assembleDebug`. `--deploy` installs
`platforms/android/app/build/outputs/apk/debug/app-debug.apk` with
`adb install -r`, retaining app data. It does not launch the app.

This shortcut only updates the bundle and root HTML. It skips Cordova prepare,
hooks, template compilation, dependencies, plugins and native project
regeneration. Use a full build after any of those inputs, Android configuration,
native code or plugin change. `--fast` is debug-only and cannot be combined
with `--clean` or release mode.

To inspect Android Node extraction on an update or first launch:

```sh
adb logcat -v threadtime -s NODEJS-CORDOVA:D
```

### iOS

Build the prepared project with Xcode or use an available iOS Simulator from the
command line:

```sh
./build.sh -p ios
xcrun simctl list devices available
cordova emulate ios
```

Alternatively, open `platforms/ios/App.xcworkspace` when it exists, or
`platforms/ios/App.xcodeproj`, select a Simulator or a signed device, and run
it from Xcode. Use `cordova run ios --device --debug` or `cordova run ios
--emulator --debug` only after the platform is prepared and signing requirements
are available. For a physical device, select a valid development team and
provisioning profile in Xcode.

On macOS, Safari Web Inspector can inspect the running WebView. Enable Safari's
Develop menu and select the Ezra app target for the active Simulator or device.

### Android Node asset extraction measurements

On an update or first launch, timestamps on “Copying node project assets using
the files list”, “Copying assets using file list” and “Node assets copied” in
`adb logcat` separate project-copy and native-asset-copy work. An ordinary cold
launch without an APK update or plugin reset does not repeat this copy.

For startup measurements, follow the method in
[the Cordova bundle-size startup impact document](../ezra-bible-app/doc/performance/cordova-bundle-size-startup-impact.md).
Enable `ezra.startupProfiling` in `localStorage` or force it on in the copied
`assets/www/lib/startup_profile.js` for release builds. Measure cold starts,
discard warm-up launches after installation, and alternate variant order.

## Smoke testing

For generating iOS and Android screenshots, see the
[screenshot workflow guide](tests/SCREENSHOTS.md).

The shared smoke contract is defined in
[`tests/scenarios.json`](tests/scenarios.json). Both platform
workflows build a disposable app, run platform-specific assertions and verify
resulting markers with `tests/smoke-contract.js`. Pending scenarios are
reported but do not count as passes; use `--strict-parity` to fail if any
pending scenario is present.

```sh
node tests/smoke-contract.js android smoke-test-output/android-smoke.log --strict-parity
node tests/smoke-contract.js ios smoke-test-output/ios-smoke.log --strict-parity
```

Smoke tests change privacy settings and app data. Use an emulator or Simulator
that can be discarded, not the user's primary device.

### Android smoke test

The [Android smoke test workflow](.github/workflows/android-smoke-test.yml) runs
on pull requests and pushes to `master` and `development`, and can be started
manually. It builds a debug APK and runs it on an x86_64 emulator (API 34). By
default it checks privacy, a preseeded KJV chapter and annotations after relaunch.
The optional integration mode installs KJV and writes tags and notes in the app.

To run the integration mode locally with Node.js 22 or newer:

```sh
EZRA_ANDROID_X86_64=1 ./build.sh -p android
set -o pipefail
mkdir -p smoke-test-output
node tests/android/smoke-test.js 2>&1 | tee smoke-test-output/android-smoke.log
npm run smoke:android:appium 2>&1 | tee -a smoke-test-output/android-smoke.log
node tests/smoke-contract.js android smoke-test-output/android-smoke.log
```

The local test removes the app installation from the emulator, including its
data. If several emulators are running, select one with `ANDROID_SERIAL`. Output
is written to `smoke-test-output/`. The backend setup uses Chrome DevTools
Protocol and IPC; Appium UiAutomator2 checks the WebView before and after
relaunch. Set `EZRA_APPIUM_HOME` as described in [tests/README.md](tests/README.md).

For a faster preseeded smoke test, start with a fresh disposable emulator and run:

```sh
set -o pipefail
mkdir -p smoke-test-output
npm run smoke:android:preseed
npm run smoke:android:appium -- --seeded 2>&1 | tee smoke-test-output/android-smoke.log
node tests/smoke-contract.js android smoke-test-output/android-smoke.log
```

This mode seeds the module, annotations and cached chapter; it does not exercise
module installation or annotation creation. It is the default Android CI mode;
the manually dispatched workflow also offers `integration`.

### iOS smoke test

The [iOS smoke test workflow](.github/workflows/ios-smoke-test.yml) runs on
pull requests and pushes to `master` and `development`, and can be started
manually. It uses macOS, prepares and builds the Cordova iOS app, creates a
disposable iPhone Simulator, seeds the fixture and runs Appium with XCUITest.
It checks privacy settings, seeded module files, cached chapter text and visible
annotations before and after relaunch. It does not test module installation or
annotation creation.

After preparing and building, choose a disposable Simulator and run:

```sh
./build.sh -c -p ios
./build.sh -p ios
xcrun simctl list devices available
set -o pipefail
mkdir -p smoke-test-output
node scripts/ios/prepare-smoke.js --udid "$IOS_UDID" --app "$IOS_APP"
npm run smoke:ios:appium -- --udid "$IOS_UDID" --app "$IOS_APP" 2>&1 | tee smoke-test-output/ios-smoke.log
node tests/smoke-contract.js ios smoke-test-output/ios-smoke.log
```

Set `IOS_UDID` to the booted Simulator and `IOS_APP` to the built app bundle.
The screenshot workflow remains separate and uses the generated XCTest scheme.

Run the platform-independent host checks for the test contract and hook fixtures
with:

```sh
node --test tests/unit/*/*.test.js
```

These checks do not replace Android or iOS device and Simulator runs.
