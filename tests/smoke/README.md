# Cordova smoke contract

`scenarios.json` defines shared scenario IDs, expected outcomes, the chapter and
annotation fixtures, and each platform's current implementation status. The
Android runner uses both fixtures. The iOS test loads the shared annotation
fixture and exercises first-tag creation and assignment to John 1:1 and 1:2; full
annotation coverage is pending.
A `required`
scenario must emit `EZRA_SMOKE_PASS <id>` after its assertions pass. A
`pending` scenario is not yet implemented and must not emit a pass marker.

Android and iOS CI run the contract verifier against their test logs after the
underlying runner succeeds. Missing, duplicate, unexpected or unknown markers
fail the job; pending scenarios are reported, not counted as passes. To fail on
pending scenarios as well, run:

```sh
node scripts/smoke-contract.js android smoke-test-output/android-smoke.log --strict-parity
node scripts/smoke-contract.js ios smoke-test-output/ios-smoke.log --strict-parity
```

Use a disposable emulator or Simulator: these tests change privacy settings and
app data. The platform runners inspect the app differently:

- Android connects to the debuggable WebView with Chrome DevTools Protocol. The
	smoke test evaluates app state and DOM selectors, and uses backend IPC for
	tag and note persistence checks. It does not currently query or save the
	Android native accessibility hierarchy.
- iOS uses XCTest element queries against the WebView's accessibility mapping.
	The workflow retains a screenshot and accessibility hierarchy in the Xcode
	result bundle.

For a manual Android accessibility inspection, use UI Automator on the
disposable emulator running the app, for example:

```sh
mkdir -p smoke-test-output
adb shell uiautomator dump /sdcard/window.xml
adb pull /sdcard/window.xml smoke-test-output/android-window.xml
```

The dump reflects the Android accessibility hierarchy, not the WebView DOM;
HTML elements may be absent or grouped differently depending on their
accessibility semantics. The Android smoke runner uses UI Automator only to
identify a launcher ANR dialog, not to inspect app controls. Identical scenario
outcomes therefore do not imply identical execution paths. iOS annotations and
annotations after relaunch are still pending.

Run the host-side checks with `node --test scripts/tests/smoke-contract.test.js
scripts/tests/android-smoke-test.test.js hooks/__tests__/add_ios_ui_test_target.test.js`.
They do not replace device or Simulator runs.