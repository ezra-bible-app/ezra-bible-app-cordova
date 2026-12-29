# Ezra Bible App Cordova

Ezra Bible App Cordova is the [Cordova](https://cordova.apache.org) app of **Ezra Bible App**. The currently supported target is Android (at least Android version 7 in combination with at least *System Webview* version 55).

This repository contains the Cordova configuration and re-uses the source code of the [main Ezra Bible App repository](https://github.com/ezra-project/ezra-project), which is embedded into this repository as a Git submodule. Furthermore, like the Electron app, the Cordova app also uses [node-sword-interface](https://github.com/ezra-project/node-sword-interface) as its interface to the [SWORD library](http://www.crosswire.org/sword).

[nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile), a Node.js runtime for Android and iOS is used to enable a complete re-use of source code between the Electron and the Cordova app of Ezra Bible App.
The specific Cordova plugin that integrates this runtime is called [nodejs-mobile-cordova](https://github.com/okhiroyuki/nodejs-mobile-cordova).

## Installing build requirements

The Build requires Cordova 13.x. This is based on a [requirement of nodejs-mobile-cordova](https://github.com/okhiroyuki/nodejs-mobile-cordova?tab=readme-ov-file#requirements). The following guideline assumes that you are working on Linux.

### 1) Install Cordova Requirements

Follow the steps described here:
https://cordova.apache.org/docs/en/12.x/guide/platforms/android/index.html#installing-the-requirements

a) Install JDK 17 (at least)

b) Install the Android Studio.

### 2) Install packages from SDK manager

a) Open the SDK Manager from the Android Studio start dialog.

b) Install the SDK packages for the API level we currently target (Android API level 36 / Android 16).

c) Install the Android ndk version 27.2.12479018

d) Install **Android SDK Command-line Tools (latest)** under SDK Tools. The legacy SDK Tools `tools/bin` version of `apkanalyzer` is incompatible with JDK 17.

### 3) Install Gradle

Install Gradle (version 8.12) by following the [instructions here](https://gradle.org/install/#manually).

### 4) Configure environment variables

Put the following export statements into your `~/.bashrc` (for your own user) or globally into `/etc/profile`.

You will need to adjust the paths based on the specific packages we are using.

    export JAVA_HOME=/usr/local/jdk-17.0.13
    export ANDROID_HOME=/opt/Android/SDK
    export ANDROID_NDK_HOME=/opt/Android/SDK/ndk/27.2.12479018
    export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$PATH:/usr/local/gradle/gradle-8.12/bin:/usr/local/android-studio/bin:$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"

Restart your shell or source the updated configuration, then check `command -v apkanalyzer`. It should resolve to `$ANDROID_HOME/cmdline-tools/latest/bin/apkanalyzer`, not the legacy `$ANDROID_HOME/tools/bin/apkanalyzer`. The project build and deploy scripts prioritize the modern tools for Android; direct Cordova commands such as `cordova run` rely on your shell's PATH.

Cordova may print `ANDROID_SDK_ROOT=undefined (DEPRECATED)` even when `ANDROID_HOME` is correctly configured. This is informational; do not set `ANDROID_SDK_ROOT` just to suppress it.

### 5) Configure an emulator if needed

Follow the [instructions in the Cordova install guide](https://cordova.apache.org/docs/en/12.x/guide/platforms/android/index.html#setting-up-an-emulator) to configure an emulator.

## 6) Performing the build

 1) Make sure this repository is cloned including submodules (ezra-bible-app is included that way)

 2) Run the script `build.sh`

Android builds retain the Node runtime entry points and licenses while removing
unused Dropbox 10.34.0 distributions after `clean-modules` when using
`build.sh`. If Dropbox is upgraded, the build stops until the pruning list is
reviewed for the new package. Direct Cordova builds and the fast frontend-only
path do not perform this pruning; use the full `build.sh -p android` first.
The Android Gradle build also omits native `obj.target` intermediates from the
packaged assets; the binaries used at runtime remain in place. These
Android-specific changes are not applied by the full iOS build. Because both
platforms share `www/nodejs-project`, run the full iOS build to reinstall its
dependencies after an Android build instead of reusing that pruned tree.

For iOS, run `cordova prepare ios` before building directly in Xcode, including
after regenerating the iOS platform. The configured deployment target is applied
to the generated app and plugin packages; for older Cordova iOS versions an
`after_prepare` hook also updates the generated CordovaLib project.
Another hook adapts the pinned Moodle keyboard plugin's settings header for
Cordova iOS 7 while retaining its keyboard-resizing fixes.
Cordova iOS 8 preparation applies version-checked compatibility fixes for
deeplinks 1.1.1, including scene-based universal links and its `plist` dependency.
It also adjusts the status bar plugin's portrait iPhone bottom inset so normal
and fullscreen modes retain consistent spacing.
The deeplinks plugin regenerates `ul_web_hooks/ios` during preparation, so
preserve any local changes there first.

Android and iOS builds, debug and release alike, minify the JavaScript bundles
in the prepared platform assets (`hooks/minify_bundles.js`), including Android
fast builds. The files in `www/dist` stay unminified.

Function and class names are kept, so plain-text stack traces, for example in
logcat, stay readable. Their line and column numbers refer to the minified code.

- **Debug builds** embed source maps in the bundles, so Chrome DevTools
  (`chrome://inspect`) and Safari Web Inspector show the original files and lines.
- **Release builds** contain no source maps. They are written to
  `sourcemaps/<platform>/` for decoding traces. Keep them with each release, as
  the next release build overwrites them.

## 7) Deploying the app to a device

Connect the Android device with a USB cable and make sure it is listed when invoking `adb devices`.

To deploy the app, run the following Cordova command:

`cordova run`

### Fast Android debug build and deployment

After a successful full Android build, a frontend-only iteration can reuse the
existing prepared Android project, installed dependencies and native build:

```sh
./build.sh -p android --fast
./build.sh -p android --fast --deploy
./build.sh -p android --fast --deploy --serial DEVICE_SERIAL
```

`--fast` rebuilds and minifies the Browserify bundles, copies them and the main app's root
`index.html` into the existing Cordova and Android assets, and runs incremental
Gradle `:app:assembleDebug`. The resulting APK is
`platforms/android/app/build/outputs/apk/debug/app-debug.apk`. `--deploy`
installs it with `adb install -r`, retaining app data; it does not launch the
app. With multiple attached devices, use `--serial` with a serial from
`adb devices`. USB debugging and an authorized device are required.

This shortcut **only updates the bundle and root HTML**. It skips Cordova
prepare, hooks, template compilation, other web assets, dependency installation,
plugin setup and native project regeneration. Run the normal full build if any
of those inputs, Android configuration, dependencies, plugins, or native code
have changed, or if the prepared project is missing. `--fast` is Android
debug-only and cannot be combined with `--clean` or release mode. Deploying
over an incompatible or differently signed installation will fail; the script
does not uninstall the existing app or clear its data.

To inspect Android Node extraction on an update or first launch, capture
`adb logcat -v threadtime -s NODEJS-CORDOVA:D`. The timestamps on “Copying
node project assets using the files list”, “Copying assets using file list”
and “Node assets copied” separate the project and native-asset portions of the
copy. Other work before the first message is not included. An ordinary cold
launch without an APK update or plugin reset does not repeat this copy.

On a moto g41 (Android 12, arm64), one debug update launch before and one after
pruning gave project-copy durations of 3,431 and 3,355 ms and native-copy
durations of 974 and 555 ms, respectively. The APK's Node dependency assets
were 3,771,854 uncompressed bytes smaller (23 files), and three arm64 native
intermediate binaries totaling 18,976,000 bytes were omitted. The plugin
already excludes `.gz` files such as SQLite's source archive from the APK;
the archive is still needed for native compilation. These single samples are
not a reliable performance comparison, and the log intervals do not include
all extraction-related work. An upgrade was smoke-tested on arm64 with SWORD
and SQLite reads. An isolated fresh installation and upgrades using both
arm64 and 32-bit ARM were smoke-tested on the same device, without clearing the
existing app's data; these tests checked startup and SWORD/SQLite reads. A
synthetic pending database migration was also applied successfully in the
isolated Android installation. Desktop migration and Dropbox tests passed, with
Dropbox requests mocked. An actual older user database, live Dropbox
synchronization and iOS were not tested.

## 8) Smoke test

The [Android smoke test workflow](.github/workflows/android-smoke-test.yml) runs
on pull requests and pushes to `master` and `development`, and can be started
manually. It builds the debug APK and runs it on an x86_64 emulator (API 34):
the app must start, download the KJV from CrossWire, display John 1, save several
verse tags and notes, and verify they appear after reloading the book. A
CrossWire outage therefore fails the test. The debug APK, the logcat and a
screenshot are uploaded as workflow artifacts. The screenshot (`screenshot.png`)
is not zipped. If a Pixel Launcher "not responding" dialog obscures it, the
test dismisses that specific dialog and keeps the original screenshot with the
logs as `screenshot-before-dismissal.png`. The APK is kept for 14 days.

To run the test locally (Node.js 22 or newer), build with x86_64 support, start
a single x86_64 emulator and run the script:

```sh
EZRA_ANDROID_X86_64=1 ./build.sh -p android
node scripts/android-smoke-test.js
```

The test only runs against emulators. It **uninstalls any existing installation
of the app** on the emulator, including its data. The results are written to
`smoke-test-output/`. If several emulators are running, select one with
`ANDROID_SERIAL`.
