# Cordova development and testing

The sources and test guidance applies to all platforms. The iOS sections apply
on macOS.

## Progress reporting

- For long-running builds, tests and CI runs, report progress often without
  waiting to be asked. State what is running and the expected duration if there
  is a basis for it, then check about once per minute and report the current
  stage, any failures and what comes next.
- When the log is quiet, check which processes are using the CPU (e.g. with
  `ps --sort=-pcpu`) to tell what the run is doing.
- Run such commands in the background and write their output to a log file, so
  that progress can be checked while they run.

## Sources and builds

- The shared app is the `ezra-bible-app` Git submodule. Edit its sources, not
  generated files under `www/` or `platforms/ios/`. Check both repositories'
  working trees and preserve existing changes.
- The root `npm test` is a placeholder. Run frontend tests from the submodule,
  for example `npm --prefix ezra-bible-app test -- --runInBand <test-path>`.
  jsdom tests do not cover platform-specific layout or defaults, so also verify
  UI changes on a device or Simulator (for example, Cordova tabs default to
  showing search results in a popup).
- For Cordova iOS frontend JavaScript changes, regenerate the bundle with
  `npm --prefix ezra-bible-app run bundle`. CSS changes do not need bundling.
  Cordova's `before_prepare` hook copies the shared frontend and backend
  sources into `www/`; `cordova prepare ios` then updates the iOS project and
  runs the configured compatibility hooks.
- Before preparing, inspect and preserve local changes to `ul_web_hooks/`:
  the deeplinks plugin regenerates files there. Avoid `build.sh` for a narrow
  debug iteration without first reviewing its cleanup, dependency changes and
  network operations.
- If an already-prepared iOS project and compatible native artifacts exist,
  an incremental frontend-only Simulator check can copy the newly bundled
  `ezra-bible-app/dist/{ezra_init,codemirror,strongs,chart,fuse,dropbox}.js` to
  `platforms/ios/www/dist/`,
  run `node hooks/minify_bundles.js ios` to minify them as a prepare would,
  and copy changed CSS to its corresponding `platforms/ios/www/css/` path. Verify
  the copies match. These generated copies are only for the local check;
  run a safe Cordova prepare when regenerating the project or distributing.
- Build the prepared workspace using an available Simulator destination, e.g.:

  ```sh
  xcodebuild -quiet -workspace platforms/ios/App.xcworkspace -scheme App \
    -configuration Debug \
    -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.3' \
    NODEJS_MOBILE_BUILD_NATIVE_MODULES=0 build
  ```

  Substitute an installed device and runtime (`xcrun simctl list devices
  available`). Setting `NODEJS_MOBILE_BUILD_NATIVE_MODULES=0` skips native
  module build/signing phases: use it only for frontend-only iterations when
  compatible native artifacts already exist. Do not use it to validate native
  changes or as a substitute for missing artifacts.
- In Xcode, use **Product > Perform Action > Run Without Building** to launch
  the built app. Existing Xcode warnings about the entitlements resource and
  script phases without outputs were observed during Simulator builds; check
  the build result and investigate new or relevant warnings independently.

## Simulator debugging

- Use Xcode's console for native and startup logs. For the WebView, enable
  Safari's Develop menu and select the running Simulator's Ezra Bible App
  `localhost — index.html` target. Verify the target before using Web Inspector
  to inspect DOM, computed styles, console errors and viewport dimensions.
- For misplaced Simulator clicks, compare the visual viewport, element
  bounding rectangles and actual event targets before blaming native overlay
  views. The app has an iOS-Simulator-only `viewport-fit=cover` workaround and
  safe-area-aware dialog rules; preserve physical-device behavior when changing
  them. Check status-bar/plugin logs as well as native view hierarchy.
- For dialog layout, inspect the outer dialog, title bar, content and button
  pane together. Mobile CSS can force viewport-relative content heights;
  validate visible controls and scrolling in portrait and landscape in the
  Simulator, and on a physical device when available. jsdom tests do not
  establish real layout geometry.
- Do not confirm a privacy prompt or change its options on the user's behalf.
  Observe visibility and scrolling without submitting it. Simulator startup
  can take time; wait for initialization before concluding that a prompt or
  error is absent.

## Android device testing

### Device and tooling

- An authorized physical Android phone may be available via `adb`; check
  `adb devices -l` before relying on it. Do not record device identifiers,
  private app data, account information, or other sensitive details in the
  repository.
- The screen must be unlocked for UI tests and measurements. Ask the user to
  unlock it. For long runs use `adb shell svc power stayon usb`, and restore it
  with `adb shell svc power stayon false` afterwards.
- A debug build exposes its WebView through Chrome DevTools
  (`webview_devtools_remote_<pid>` via `adb forward`); use `adb logcat` for
  native and Node.js logs, and `adb exec-out screencap -p` for screenshots.
  The PID changes on every launch, so set up the forwarding again after a
  restart. Confirm the target and installed package before testing, and remove
  any forwarding created for the session.

### Protecting the installed app

- The installed app holds the user's real data and may sync it with Dropbox
  when launched or paused. Never clear its data or uninstall it, and do not run
  state-changing tests in it.
- Deploying the current sources with `./build.sh -p android --fast --deploy`,
  when that is wanted, keeps the app data. `--fast` needs a previous full build
  and only updates the JavaScript bundles and `index.html`. Avoid a full
  `build.sh` run without reviewing its destructive cleanup, dependency
  modifications, and network operations.
- For experiments, measurements, older revisions or release builds, install
  under a temporary application ID instead.

### Temporary test app

- Create `platforms/android/build-extras.gradle` (not the existing file in
  `app/`) with `android { defaultConfig { applicationIdSuffix ".perf" } }`.
- Build with `./gradlew :app:assembleDebug` or `:app:assembleRelease` in
  `platforms/android`. Sign release APKs for testing with the debug keystore
  using `apksigner`, so that debug and release builds can replace each other
  with `adb install -r -d` without losing the test data.
- To compare variants, replace only the files in
  `platforms/android/app/src/main/assets/www/` before each Gradle build. Build
  older revisions in a temporary `git worktree` of the submodule.
- A new test app has no Bible modules. Install the debug build first, then copy
  only the public SWORD modules, never the configuration, database or tokens:

  ```sh
  adb shell "run-as net.ezrabibleapp.cordova tar c files/ezra/sword |
    run-as net.ezrabibleapp.cordova.perf tar x"
  ```

- If the test app was launched before the modules were copied, it has cached an
  empty module list: remove `ezra.localModuleSnapshot` from `localStorage` and
  restart. Then open a chapter, so that each launch restores the same content.
- Release builds are not debuggable: neither `run-as` nor DevTools work, and
  `console.log` output does not reach `logcat`. Prepare data with the debug
  build first.
- The first launch shows a privacy options dialog. Disable error reporting
  before confirming it, so that the test app does not send reports.
- Verify with a screenshot that the app shows the expected content before
  relying on test results.
- `./gradlew` does not run the Cordova hooks, so the bundles are not minified.
  Run `hooks/minify_bundles.js` when the app should match a normal build.

### Startup measurements

- Follow the method in
  [the bundle size startup measurements](../ezra-bible-app/doc/performance/cordova-bundle-size-startup-impact.md).
  The profiler is enabled by setting `ezra.startupProfiling` to `1` in
  `localStorage`; for release builds, force it on in the copied
  `assets/www/lib/startup_profile.js` and temporarily log its lines from
  `onConsoleMessage` in `SystemWebChromeClient.java`.
- Measure cold starts (`adb shell am force-stop`), discard warm-up launches
  after each installation (Node assets are extracted on the first one),
  alternate the variant order and report medians with ranges. Run long
  measurements in the background and write each result to a file.
- Report progress between runs without waiting to be asked: state the estimated
  duration when starting, then after each round report the completed runs,
  failures, interim medians and the remaining time. Split the measurement into
  several rounds to make this possible.
- Cold starts vary by about ±150 ms, which hides gains of a few tens of
  milliseconds (e.g. removing 400 KB of minified data). Estimate the expected
  effect first, e.g. by timing the affected code in the WebView through
  DevTools, and ask whether a long measurement is worthwhile.
- To see which code runs during startup, use `Profiler.startPreciseCoverage`
  and `Page.reload` through DevTools with an unminified bundle.
  `Debugger.enable` drops the connection due to the large inline source maps.
  About half of the internal code in `ezra_init.js` runs at startup; the rest
  is spread across modules which are loaded anyway, so splitting files is not
  an easy gain.

### Cleanup

- Uninstall only the temporary test app, delete the temporary
  `build-extras.gradle`, worktrees and APKs, restore edited files under
  `platforms/android`, and rebuild with `./build.sh -p android --fast`.
- Remove test settings such as the profiling flag, `adb` forwardings and the
  stay-awake setting. Check `git status` in both repositories.
