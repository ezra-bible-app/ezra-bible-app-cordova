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

## iOS screenshots

After `./build.sh -p ios`, generate a Simulator screenshot with:

```sh
npm run screenshot:ios -- --passage John.3 --tags "Love,Salvation" \
  --assign "Love:John.3.16;Salvation:John.3.16"
```

See `npm run screenshot:ios -- --help` for device, language, translation, theme
and layout options. The script uses its own Simulators (`Ezra screenshots ...`),
replaces their tags and notes on each run and installs the translation from
CrossWire on first use. Logs are written into the timestamped screenshot folder.

`npm run screenshot:ios-set` generates every combination listed in
`scripts/screenshots.json` into `screenshots/`. Use `--output-directory`
to choose a different output location. A set builds the XCTest target once and
reuses that build across its Simulators. Within a set, compatible screenshots
reuse a rendered chapter across themes; changes to the device, passage, locale,
translation, orientation, annotations or selection trigger a fresh render.
Each image has a corresponding `-logs`
directory containing its XCTest logs and result bundles; CI uploads the logs,
but not the result bundles. Run the **Create screenshots** GitHub Actions
workflow manually to generate both iOS and Android sets. It uploads each image
as an individual, unarchived artifact and iOS screenshot logs separately, using
run-specific Simulators that it removes afterward. Screenshot sets do not run
automatically as part of the smoke tests.
The runner needs the configured device types and compatible iOS runtimes, and
network access to install the configured translation.

The shared set has separate `devices.android` and `devices.ios` lists; languages,
themes and screenshot entries apply to both platforms. A custom `--set` file can
also use a flat `devices` list for a single platform.

Each screenshot entry can specify `deviceOverrides` keyed by the exact device
name. Override fields replace the common screenshot fields; `additionalTags`
and `additionalAssign` append to `tags` and `assign` instead. Use the same
comma-separated tags and semicolon-separated assignments as the common fields.
The iPad and Android tablet configurations use this to add `Light vs. Darkness`
to John 3:19-21 without changing the phone screenshots.

Entries can also restrict the set matrix using `platforms` (`ios` or `android`),
`devices` (exact device names) and `themes` (`light` or `dark`) arrays. Omitted
fields match all values. For example, `"themes": ["dark"]` generates only dark
variants for that entry; `"platforms": ["ios"]` excludes it from Android.
Each platform's set must produce at least one image, and duplicate output names
are rejected before any device is started.

### iOS test performance

The iOS smoke and screenshot workflows avoid repeated work where the assertions
remain as strong as before:

- The screenshot set builds the XCTest target once and installs it on its
  devices, rather than rebuilding for every image.
- Compatible light/dark variants reuse one rendered chapter within a set. The
  cache key covers device, runtime, orientation, locale, translation, module
  language, repository, passage, red-letter setting, tags, assignments, scroll
  position, selected verse and tag-panel state. Theme and output path do not
  invalidate it. Each image still runs the capture, tag, selection and orientation
  assertions. A missing or malformed cache entry falls back to a fresh render.
- XCTest waits for element and application state instead of sleeping for fixed
  delays before rendering or capture. Teardown screenshots and accessibility
  hierarchies are retained for failing screenshot tests.
- Screenshot assertions cache fixed WebView frames and batch static-text
  snapshots per verse to reduce repeated WebKit accessibility lookups.
- Module-selection loops stop early once their controls become hittable instead
  of continuing through the full swipe budget.
- iOS smoke CI preseeds the KJV `.sword` module, SQLite tags/notes, chapter HTML
  cache and display options before Appium starts. It checks the first-run privacy
  prompt and persisted settings, module files, cached chapter, visible annotations
  and relaunch persistence. Backend Jest tests remain responsible for persistence
  details and database-level assertions.

`--skip-build` is available for a single screenshot invocation and reuses the
app/XCTest products from the configured DerivedData directory; use it only after
changing neither frontend, native dependencies nor tracked XCTest sources.
A screenshot set already supplies one temporary shared DerivedData directory
and cache to every run in that set.

Measurements are evidence, not guarantees: a representative iPhone run reduced
`testRenderPassage` from 24.9–52.9 s in earlier recorded runs to about 13–17 s
after removing fixed sleeps, and `testCapture` from 41.8–50.2 s to about 34 s
in one run. These runs used different Simulator states and do not establish a
controlled regression. Earlier XCTest smoke timings ranged from 817 s to 895 s;
those numbers do not measure the current Appium smoke test. App relaunches between screenshot test methods remain
useful because they isolate rendered cache, SQLite, theme and selection state;
reusing app state has not been treated as safe enough to replace that isolation.

## Android screenshots

After building the Android debug APK, start exactly one disposable emulator and generate a screenshot with:

```sh
npm run screenshot:android -- --passage John.3 --tags "Love,Salvation" \
  --assign "Love:John.3.16;Salvation:John.3.16"
```

Set `ANDROID_SERIAL` when more than one emulator is running. The runner reuses
the screenshot argument parsing and seeding conventions from iOS, installs the
selected module, prepares the chapter, and captures the emulator with `adb
screencap`. Phones default to portrait and tablets to landscape;
`--orientation` overrides the default. The runner temporarily changes emulator
rotation and restores its previous settings afterward.

`npm run screenshot:android-set` generates every combination listed in
`scripts/screenshots.json` into `screenshots/`. CI uses one Pixel 6
emulator: device names are labels, not different emulator models. For `Pixel
Tablet`, the runner temporarily sets the display to 1600x2560 at 280 dpi,
producing a 2560x1600 landscape capture with a tablet-sized layout. It restores
any previous size and density overrides afterward. Other device labels use the
running emulator's existing display metrics. CI uploads each screenshot as an
individual, unarchived artifact.

The Android set disables red-letter highlighting, matching the iOS set.
Individual captures accept `--red-letters` or `--no-red-letters`; visible
highlighting also depends on the translation providing Jesus-word markup.