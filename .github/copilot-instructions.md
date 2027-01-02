# Cordova development and testing

The sources and test guidance applies to all platforms. The iOS sections apply
on macOS.

- Keep these instructions up to date when you verify improvements to the setup
  or discover useful development and testing guidance.

## Progress reporting

- For long-running builds and local tests, report progress without waiting
  to be asked. State what is running and the expected duration if there is a
  basis for it, then give a concise update about every 20 seconds with the
  current stage, any failures and what comes next. Avoid narrating every action
  or repeating unchanged details; report significant failures promptly.
- For GitHub Actions runs, do not repeatedly poll or narrate unchanged steps.
  Start a status check only at meaningful completion points, wait for the run's
  final conclusion, and then report the result concisely. If a failure is
  visible and significant, report it promptly without polling for minor stage
  changes. Do not send a separate update for every setup or platform step.
- When the log is quiet, check which processes are using the CPU (e.g. with
  `ps -Ao pid,pcpu,comm | sort -k2 -nr | head` on macOS) to tell what the run
  is doing.
- Run such commands in the background and write their output to a log file, so
  that progress can be checked while they run.

## Sources and builds

- Before local Simulator testing, check that prepared web assets, templates,
  backend sources and native module versions match the current shared-app
  checkout and Cordova backend manifest. Rebuild stale bundles and templates
  and safely prepare changed assets; do not skip native-module build/signing
  phases when the installed native dependencies are stale or unverified.
  Preserve local generated files and `ul_web_hooks/` before regeneration.
- The cross-platform smoke contract is `tests/scenarios.json`; see
  `tests/README.md` for scenario markers, CI verification and pending
  parity. Emit a pass only after the platform's assertions succeed. Use
  `--strict-parity` to expose all pending scenarios; do not treat them as passes.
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
- After reinstalling backend dependencies, generated `node_modules/.bin`
  symlinks can make Cordova prepare fail with `src and dest cannot be the same`.
  The build script removes these directories before preparing; preserve them
  elsewhere first if they contain local state worth keeping.
- If an already-prepared iOS project and compatible native artifacts exist,
  an incremental frontend-only Simulator check can copy the newly bundled
  `ezra-bible-app/dist/{ezra_init,codemirror,strongs,chart,fuse,dropbox}.js` to
  `platforms/ios/www/dist/`,
  run `node hooks/minify_bundles.js ios` to minify them as a prepare would,
  and copy changed CSS to its corresponding `platforms/ios/www/css/` path. Verify
  the copies match. These generated copies are only for the local check;
  run a safe Cordova prepare when regenerating the project or distributing.
- Build the prepared iOS project using an available Simulator destination. Prefer
  the workspace when Cordova generated one; otherwise use the project:

  ```sh
  if [[ -d platforms/ios/App.xcworkspace ]]; then
    xcode_container_args=(-workspace platforms/ios/App.xcworkspace)
  elif [[ -d platforms/ios/App.xcodeproj ]]; then
    xcode_container_args=(-project platforms/ios/App.xcodeproj)
  else
    echo "No generated App.xcworkspace or App.xcodeproj found"
    exit 1
  fi
  xcodebuild -quiet "${xcode_container_args[@]}" -scheme App \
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

### iOS UI and backend tests

- The Appium smoke runner must set `APPIUM_HOME` and its working directory to
  the dedicated Appium package, or Appium can discover a different driver in
  the Cordova workspace. A WDA connection refusal can conceal an Xcode build
  failure; check `smoke-test-output/appium.log` for code 65 and Xcode output.
  An incomplete `appium-webdriveragent` installation was observed without
  `PrivateHeaders/XCTest`, causing the WDA build to fail.
- Select the Xcode container dynamically: prefer
  `platforms/ios/App.xcworkspace` when it exists, otherwise use
  `platforms/ios/App.xcodeproj`. Use the same selection for `xcodebuild -list`,
  build and test. Confirm the shared `EzraSmokeUITests` scheme is listed before
  diagnosing XCTest compile, `TEST_HOST`, signing or launch failures. Tests
  target the simulator by its explicit `IOS_UDID`, disable parallel simulator
  testing and use per-run DerivedData.
- The screenshot XCTest target and shared scheme are generated by
  `hooks/add_ios_ui_test_target.js` during `after_prepare`. Its tracked sources
  are `tests/ios/EzraScreenshotUITests.swift` and `tests/ios/EzraTestSupport.swift`;
  never edit the generated target under `platforms/ios`. The separate iOS smoke
  workflow uses Appium and `tests/scenarios.json`.
- Run the first-run UI flow on a disposable Simulator. It turns off error
  reporting before confirming privacy options. On the tested iOS Simulator,
  WebKit exposes the `Send error reports` HTML checkbox to XCTest as a `Switch`
  with values `1` and `0`, and the English confirmation button is `Ok`. Use the
  attached accessibility hierarchy to verify roles and labels when selectors fail.
- The module language prompt can appear while repository data is still loading;
  wait for a usable language control before advancing. Assistant language,
  repository and module checkboxes use shadow DOM, so inspect a Simulator
  hierarchy after loading before relying on their XCTest roles or labels. A
  successful run exposed CrossWire as a `Switch` labeled `CrossWire (59)`
  (the count may change) and the navigation control as a `Next` menu item.
- In one iOS 27.3 Simulator run, XCTest accessibility snapshots became very
  slow after the full language catalog appeared and the WebView subtree
  disappeared after choosing English. The same flow progressed on iOS 26.2;
  retain the result bundle and try that runtime when diagnosing this symptom.
- iOS 26.5 labels jQuery UI dialogs `..., web dialogue`, 26.2 `..., web dialog`;
  match on the prefix.
- Keep `-derivedDataPath` outside `/tmp` and `$TMPDIR` when installing the built
  app with `simctl`: the app product is a relative symlink into
  `platforms/ios/build`, which breaks below `/private`.
- `scripts/ios/screenshot.js` (`npm run screenshot:ios`) seeds tags into a
  dedicated Simulator; it depends on the app's `config.json`, `html-cache.json`
  and database formats. For iOS 27 it installs the translation on an older
  Simulator and copies `.sword`, as XCTest loses the module assistant there.
  `screenshot:ios-set` shares one XCTest build across devices and writes separate
  logs and result bundles per image; CI uploads the logs, but not the bundles.
  Compatible light/dark variants share the rendered chapter within the set;
  capture assertions and selection checks still run for every image.
  Recent screenshot set timings on iPhone 17/iOS 26.5: build about 55 s,
  `testRenderPassage` about 26 s, and `testCapture` typically 1–2 min.
  `testCapture` skips re-scrolling references already in the visible verse band,
  and limits positioning drags to 30 attempts so adjacent verses cannot cause a
  long scroll loop.
- On an iPad Pro 13-inch (M5) with iOS 26.5, XCTest reported a landscape
  device orientation while the Simulator display and screenshot stayed portrait.
  Selecting Full-Screen Apps in Settings, changing the launch order, and forcing
  a portrait-to-landscape transition did not fix it; UIKit rejected the scene
  geometry request with `UISceneErrorDomain` code `101` because of the windowing
  mode. Retrying after the scene became foreground-active produced the same
  error, while root and child controllers supported all orientations and had no
  presented controller. Safari also stayed portrait on that Simulator, but
  rotated on a fresh Simulator of the same model and runtime. After selecting
  Full-Screen Apps and rebooting the original Simulator without erasing it,
  Safari and Ezra rotated. XCTest's landscape screenshot used portrait-sized
  PNG pixels with EXIF orientation `8`; the screenshot test normalizes the
  rendered image before the runner checks its pixel dimensions. Check the final
  PNG rather than treating the XCTest orientation event as proof of rotation.
- The tag panel can already be open when the screenshot app launches, including
  in iPad landscape. Check for the `complementary` panel before tapping its
  toggle, or the test may close the requested panel instead of opening it.
- On an iPhone 17/iOS 26.2, the screenshot test's icon-only Tags and Search
  toolbar controls were exposed as static texts `\u{f02c}` and `\u{f002}`;
  the search scope select opened a menu with a `Whole Bible` button, not a
  picker wheel. Use the retained XCTest hierarchy when roles differ.
- On the iOS 26.5 landscape iPhone helper, offscreen repository switches were
  absent from XCTest until scrolled into view. Short drags found Lockman
  Foundation without skipping it; after filtering modules, tapping the dialog
  title area dismissed the keyboard and exposed the NASB switch.
- On an iPad Pro/iOS 26.2, a search popup could expose a hittable chart to
  XCTest while the captured screen showed only the dialog title. The screenshot
  runner selects current-tab results and checks chart-colored pixels in the
  captured chart frame; accessibility readiness alone is not sufficient.
- When the prepared iOS backend manifest or native modules are stale, an
  isolated workspace copy can run the full build without overwriting local
  generated files. Verify installed module versions and native build phases
  before using its XCTest products for a frontend-only iteration.
- Running `sqlite3` on a missing `ezra.sqlite` creates an empty file. The app
  then skips copying its template and ends up with only 21 `BibleBooks`.
- WebKit may expose one verse as multiple `StaticText` elements because of
  SWORD markup. In the observed KJV John 1:1, the opening text is split into
  `In`, `the beginning`, `was`, and `the Word`; a single-node sentence query
  timed out even though the full verse was visible in the screenshot.
- In the observed iOS tag panel, `Tag groups` is exposed as a `Button`, not a
  `Link`. The new-tag control contains a `+` button inside the `complementary`
  panel; its `New tag` HTML title was not present as an accessibility label.
  A created tag title was also exposed as a `Button`, not `StaticText`.
- Display options close automatically after a switch change. Reopen the menu
  before checking the switch value, then use its `Back` button to close it;
  tapping the underlying gear while the fullscreen menu is open did not close
  it on iOS 26.2. Mobile note indicators are a separate option from `Show notes`.
- On iOS 26.2, note indicators are buttons named `Click to add a note 1:1`
  (with the verse substituted); the editor is a `TextView`, and `Save` is a
  `Link`. The keyboard can hide the editor or Save link. Bring lower verses
  into the upper reading pane before editing, then tap a visible verse reference
  to dismiss the keyboard before saving. The reading pane may retain its scroll
  position across relaunches; use element geometry and bounded drags rather
  than assuming that a full swipe starts at the top of the chapter.
- Verse tags can put the verse text on a line below its reference. For XCTest
  selection, identify text between the current and next verse references
  rather than requiring it to share the reference's row. Regular taps on the
  verse text selected John 1:2 and 1:3 in the iOS 26.2 Simulator. Tag names
  and their assignment counts are sibling `Button` elements in the tag panel.
- Notes can exist in SQLite while a stale tab HTML cache displays empty note
  boxes after relaunch. Check both the database and cached tab content on a
  disposable Simulator; note saves and deletions must refresh the tab cache.
  App container paths may change after a Simulator reinstall, so resolve the
  current path with `xcrun simctl get_app_container` before inspecting it.
- SQLite note timestamps can use `YYYY-MM-DD HH:mm:ss.SSS +00:00`, which
  JavaScriptCore rejects even though Node accepts it. Normalize this format to
  ISO before formatting dates, and verify database-reloaded notes on iOS.
- Keep the screenshot XCTest/hook/app contract in tracked sources: put test steps in the
  Swift test, PBX target and scheme wiring in the `after_prepare` hook, and any
  app accessibility identifiers or readiness state in the shared app sources
  under `ezra-bible-app`. Bundle/prepare those app changes normally; do not
  patch generated files under `platforms/ios` or `www/`.
- `ios-webkit-debug-proxy` 1.9.3 can discover and connect to the Cordova page,
  but on the current Simulator its `Runtime.evaluate` request returns
  `-32601: 'Runtime' domain was not found`. Do not spend more time adjusting
  proxy sockets, ports or timeouts for this automation path. Use XCTest for
  native/UI readiness and Jest for backend persistence and module behavior.
- Run backend Jest tests from the shared-app submodule, for example
  `npm --prefix ezra-bible-app test -- --runInBand
  app/backend/database/models/__tests__/note_persistence.spec.js`. The root
  `npm test` remains a placeholder. Keep backend persistence assertions out of
  the Simulator UI test unless they require user-visible behavior.
- On Apple Silicon, an existing x86_64 `sqlite3` binary cannot load in arm64
  Node. Use a matching x86_64 Node under Rosetta for backend Jest tests, or
  rebuild the dependency only after preserving the existing local installation.
- A local `node_modules/cordova-ios` template may differ from the engine
  version installed by `./build.sh -c -p ios` (the current project requests
  `cordova-ios` 8.2.x while the local fixture was 7.1.1). Template projects
  can be named `App.xcodeproj` or `__PROJECT_NAME__.xcodeproj`, and may omit
  target-dependency sections entirely. Hook fixture tests
  validate project mutation, not native compilation or `TEST_HOST`/signing
  integration; verify the generated scheme and run the targeted XCTest on the
  Mac runner using the resolved platform version.
- For changes inside `ezra-bible-app`, commit and publish the submodule commit
  first, then update and publish the parent repository's gitlink. A parent
  checkout with `submodules: true` cannot retrieve an unpublished submodule
  commit reliably.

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

- Android CI defaults to a preseeded Appium UiAutomator2 smoke test. Its fixture
  requires a fresh emulator with no installed Ezra app; it does not test module
  installation or annotation writes and uses cached chapter HTML. Manual runs
  can select integration mode for CDP/backend setup and persistence checks.
  Appium requires an isolated `EZRA_APPIUM_HOME` and compatible Chromedriver.
- After an Android relaunch, attaching Chromedriver can catch Cordova's internal
  `gap_init:3` prompt during startup and report an unexpected empty alert. The
  smoke runner retries that specific empty-alert error when reconnecting after a
  relaunch; repeated errors and non-empty alerts still fail the test. It enables
  `recreateChromeDriverSessions` so a failed restart does not leave a cached
  offline Chromedriver that prevents a subsequent attachment attempt.
- In a preseeded Android CI run, the Configure Bible Translations assistant
  covered the restored chapter after privacy confirmation. The smoke runner
  closes that specific assistant before checking chapter text and annotations.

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
