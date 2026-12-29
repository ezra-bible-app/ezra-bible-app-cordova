# macOS: Cordova iOS development

Apply this guidance when building or debugging the Cordova iOS app on macOS.

## Sources and builds

- The shared app is the `ezra-bible-app` Git submodule. Edit its sources, not
  generated files under `www/` or `platforms/ios/`. Check both repositories'
  working trees and preserve existing changes.
- The root `npm test` is a placeholder. Run frontend tests from the submodule,
  for example `npm --prefix ezra-bible-app test -- --runInBand <test-path>`.
- For Cordova frontend JavaScript changes, regenerate the bundle with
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

## Android device debugging

- An authorized physical Android phone may be available via `adb`; check
  `adb devices -l` before relying on it. Do not record device identifiers,
  private app data, account information, or other sensitive details in the
  repository.
- A debuggable Cordova build can expose its WebView through Chrome DevTools
  (`webview_devtools_remote_<pid>` via `adb forward`); use `adb logcat` for
  native and Node.js logs. Confirm the target and installed package before
  testing, and remove any forwarding created for the session afterward.
- Preserve the user's app data and installed APK during experiments. Before
  replacing an APK or running state-changing tests, ensure a verified backup
  and restoration plan; do not clear data or uninstall the app. Restore and
  verify the original APK and app state after temporary experiments.
- For frontend-only experiments, prefer a matched debug APK with only the
  required bundled assets changed over a full rebuild. Check signing-key
  compatibility before installation, and retain no experimental build changes
  unless requested. Avoid `build.sh` without reviewing its destructive cleanup,
  dependency modifications, and network operations.
