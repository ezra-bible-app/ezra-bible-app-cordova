<!-- This file is part of Ezra Bible App.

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
  If not, see <http://www.gnu.org/licenses/>. -->

# Cordova smoke contract

`scenarios.json` defines shared scenario IDs, expected outcomes, the chapter and
annotation fixtures, and each platform's current implementation status. The
Android and iOS runners use both fixtures. Both platforms default to preseeded
KJV files, database annotations and cached chapter HTML; the visible text check
does not prove that the app loaded the module itself. Optional Android integration
mode installs KJV and creates annotations through backend IPC. Both platforms
check visible annotations after a relaunch.
A `required`
scenario must emit `EZRA_SMOKE_PASS <id>` after its assertions pass. A
`pending` scenario is not yet implemented and must not emit a pass marker.

Android and iOS CI run the contract verifier against their test logs after the
underlying runner succeeds. Missing, duplicate, unexpected or unknown markers
fail the job; pending scenarios are reported, not counted as passes. To fail on
pending scenarios as well, run:

```sh
node tests/smoke-contract.js android smoke-test-output/android-smoke.log --strict-parity
node tests/smoke-contract.js ios smoke-test-output/ios-smoke.log --strict-parity
```

Use a disposable emulator or Simulator: these tests change privacy settings and
app data. The platform runners inspect the app differently:

- Android uses Appium UiAutomator2 to check the chapter, tags and notes before
  and after relaunch. Integration mode additionally uses Chrome DevTools Protocol
  and backend IPC for setup, privacy and persistence checks. The test uses a
  disposable emulator and downloads a compatible Chromedriver when needed.
- iOS uses Appium XCUITest WebView element queries and checks persisted privacy
  settings and seeded KJV module files. The screenshot workflow remains XCTest.

For a manual Android accessibility inspection, use UI Automator on the
disposable emulator running the app, for example:

```sh
mkdir -p smoke-test-output
adb shell uiautomator dump /sdcard/window.xml
adb pull /sdcard/window.xml smoke-test-output/android-window.xml
```

The dump reflects the Android accessibility hierarchy, not the WebView DOM;
HTML elements may be absent or grouped differently depending on their
accessibility semantics. The CDP setup runner uses UI Automator only to identify
a launcher ANR dialog; the Appium runner uses UiAutomator2 to reach the WebView.
Identical scenario outcomes therefore do not imply identical execution paths.

On startup, the Android integration runner retries once if logcat confirms Android killed
the app because the Google Play Services font provider died. The Appium runner
does the same for each relaunch, repeating the subsequent UI assertions. Other
failures are not retried, and pass markers are emitted only after assertions succeed.
When attaching to a relaunched WebView, Appium retries Cordova's empty `gap_init`
startup prompt up to four times. Chromedriver may report it either with an empty
`Alert text` field or as bare `unexpected alert open`; non-empty alerts still fail.

For local Android integration verification, set `EZRA_APPIUM_HOME` to an isolated npm
package containing Appium 3.1.2, UiAutomator2 5.0.7 and WebdriverIO 9.24.0.
Run the backend setup and Appium pass in sequence, appending their output to the
same log before running the contract verifier. Set `ANDROID_SERIAL` when multiple
emulators are running. The Appium pass retains the fixture data and requires
network access if it needs to download a compatible Chromedriver.

The Android workflow's default `preseeded` mode runs `smoke:android:preseed`
followed by `smoke:android:appium -- --seeded`. It refuses to modify an emulator
where the app is already installed. Unlike integration mode, this
mode does not test the Android module installer or annotation writes and uses a
seeded HTML cache. Its first-run privacy checks still use the UI and verify the
stored settings. The `kjv-present` marker denotes seeded files being present,
not an installation performed by the app.
Android seeds and checks modules under `files/ezra/sword`, the native Android
SWORD directory, rather than the `.sword` directory used on iOS.

Run the host-side checks with `node --test tests/unit/*/*.test.js`.
They do not replace device or Simulator runs.

For screenshot generation, configuration, CI artifacts and device safety, see
the [screenshot workflow guide](SCREENSHOTS.md).

iOS smoke CI preseeds the KJV `.sword` module, SQLite tags and notes, chapter
HTML cache and display options before Appium starts. Backend Jest tests remain
responsible for persistence details and database-level assertions.