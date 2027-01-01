# Cordova smoke contract

`scenarios.json` defines shared scenario IDs, expected outcomes, the chapter and
annotation fixtures, and each platform's current implementation status. The
Android and iOS runners use both fixtures. The iOS test creates each fixture tag,
assigns its verses, saves both notes, and verifies visible annotations before
and after a direct relaunch.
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
outcomes therefore do not imply identical execution paths.

On startup, the Android runner retries once if logcat confirms Android killed
the app because the Google Play Services font provider died. Other failures
are not retried, and the normal startup and persistence assertions still apply.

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
but not the result bundles. The iOS smoke workflow runs the set
after a successful smoke test on pushes and pull requests to `master` and
`development`, and on manual runs. It uploads each image as an individual,
unarchived artifact and screenshot logs separately, using run-specific
Simulators that it removes afterward.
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