# Screenshot workflow

The screenshot tools capture the Cordova app on iOS Simulators and Android
emulators. They capture a chapter with tags or notes, a tagged-verse list, a
search-results chart, or the translation installation assistant. The tracked set
in [screenshots.json](../scripts/screenshots.json) includes a representative
variant of each scene for both platforms, plus a portrait-tablet passage.
Screenshot generation is separate from the [smoke tests](README.md).

## Safety and prerequisites

- Use disposable devices and app data. The iOS runner uses Simulators named
  `Ezra screenshots ...` and replaces their tags and notes. `--reset` deletes
  and recreates the selected screenshot Simulator.
- The Android runner selects an emulator, uninstalls `net.ezrabibleapp.cordova`
  and reinstalls it for each image, deleting that app's data. It also clears the
  emulator's logcat buffers. Never use an emulator containing data you need.
- Install the project dependencies and prepare a current platform build. Before
  running `build.sh`, review its cleanup, dependency changes and network use;
  preserve local generated files and `ul_web_hooks/` before regeneration. Use
  the shared app sources rather than editing generated `www/` or platform files.
- iOS requires macOS, Xcode, available device types and compatible Simulator
  runtimes. Android requires the Android SDK, `adb`, a running emulator and a
  debug APK. Both require network access when installing the requested module.

## Single screenshots

Run the commands from the repository root after preparing the corresponding
platform build:

```sh
npm run screenshot:ios -- --passage John.3 --tags "Love,Salvation" \
  --assign "Love:John.3.16;Salvation:John.3.16" --theme dark

npm run screenshot:android -- --passage John.3 --tags "Love,Salvation" \
  --assign "Love:John.3.16;Salvation:John.3.16" --theme dark
```

Use `npm run screenshot:ios -- --help` or
`npm run screenshot:android -- --help` for all single-shot options. The shared
options include the device, orientation, locale, translation and repository,
theme, status bar, red-letter highlighting, tag panel, scroll target, selected
verse and output path. `--passage` takes a book and chapter such as `John.3`;
assignment, scroll and selection references must be in that chapter. Assignments
use semicolons between tags and commas between verses, for example
`Love:John.3.16;Salvation:John.3.16,John.3.17`.

Select a gallery view with `--scene passage`, `--scene tagged-verses`,
`--scene search-chart` or `--scene installation-assistant`. The default is
`passage`. For a passage with notes, pass `--notes` as a JSON array, for example
`--notes '[{"reference":"John.3.16","text":"A note"}]'`. Each reference
must be in the requested chapter, and a verse may have only one fixture note.
`tagged-verses` requires `--list-tag` to name an assigned tag; `search-chart`
requires `--search-term` and searches the whole Bible. Choose a term with results
in at least two books so the app renders a chart. Both runners use the current
tab for chart captures. On iOS the test also checks the captured chart area for
rendered bars before accepting the PNG. The assistant captures the
language-selection step before installation; it needs network access to load
repository data. `--passage` remains required for every scene.

Non-passage scenes reject `--selected-verse`, `--tag-panel` and explicit
`--scroll-to`, which cannot be verified in the final view. The assistant and
chart also reject tags and assignments; notes are only supported in the passage
scene. On iOS, non-passage scenes currently require English because their XCTest
selectors use accessibility labels. The iOS assistant uses a new disposable
Simulator and removes it after capture.

Without `--output`, a single capture is written to
`smoke-test-output/screenshots/<passage>.png`. Phones default to portrait and
tablets to landscape; use `--orientation` to override this. Red-letter
highlighting defaults to on for single captures and requires a translation with
Jesus-word markup. The tracked set explicitly disables it.

### iOS

The runner uses XCTest, installs the chosen translation on first use, seeds
annotation data and captures the Simulator screen. `--runtime` selects an iOS
version; by default the runner prefers the newest compatible runtime below iOS
27. For iOS 27 and non-iPhone-17 devices, it can install the module on an
available older iPhone 17 Simulator and copy its SWORD data, because the module
assistant's accessibility tree is unreliable on iOS 27.

`--skip-build` reuses existing app and XCTest products in the configured
DerivedData directory. Use it only when the frontend, native dependencies and
tracked XCTest sources have not changed. The `-logs` directory beside the PNG
contains XCTest logs and result bundles; failed tests also retain a screenshot
and accessibility hierarchy.

### Android

Start a disposable emulator before running the command. When more than one
emulator is running, set `ANDROID_SERIAL` to select one; physical devices are
not accepted. The default APK is
`platforms/android/app/build/outputs/apk/debug/app-debug.apk`; set `ANDROID_APK`
to use another debug APK. The runner uses the WebView's Chrome DevTools Protocol
for setup and captures with `adb screencap`.

Device names are labels, not separate emulator models. For `Pixel Tablet`, the
runner temporarily sets display metrics to 1600x2560 at 280 dpi, producing a
2560x1600 landscape image by default. Other labels use the running emulator's
existing display metrics. Display size, density and rotation settings are
restored after capture, including on failure.

## Screenshot sets

Generate the tracked matrix with:

```sh
npm run screenshot:ios-set
npm run screenshot:android-set
```

Both commands accept `--set <file.json>` for an alternate configuration. iOS
also accepts `--output-directory <directory>` and `--fresh`, which recreates
each selected screenshot Simulator on its first run. Android reinstalls the app
for each capture regardless of `--fresh`. Set outputs default to timestamped
directories under `screenshots/`; images are named
`<device>-<locale>-<translation>-<theme>-<screenshot-name>.png`.

The set defines `devices.android` and `devices.ios`, `languages`, `themes` and
`screenshots`. A single-platform custom set can use a flat `devices` array.
Each screenshot has a `name` and `passage` and can supply `scene`, `notes`,
`listTag`, `searchTerm`, `tags`, `assign`, `tagPanel`, `topVerse`,
`selectedVerse`, `redLetters` and `orientation`. A
`deviceOverrides` object keyed by exact device name replaces common fields;
`additionalTags` and `additionalAssign` append to the common tags and
assignments. See the tracked set for an example.

Optional per-screenshot `platforms`, `devices` and `themes` arrays restrict the
matrix. Omitted arrays match every value. For example, `"themes": ["dark"]`
generates only dark variants, and `"platforms": ["ios"]` excludes an entry from
Android. Each platform's set must yield at least one image; duplicate output
names and invalid filters are rejected before devices are started.

The iOS set builds the XCTest target once and reuses compatible rendered chapter
caches across themes. The cache key includes device, runtime, orientation,
locale, translation and repository, scene, passage, notes, red-letter setting,
tags, assignments, scroll position, selection and tag-panel state; theme and output
path do not invalidate it. Each image still runs capture and its assertions.
Missing or malformed cache entries trigger a fresh render. App relaunches between
XCTest methods isolate cached content, SQLite, theme and selection state.

XCTest waits for app and element readiness and retains a failure screenshot and
accessibility hierarchy. In representative, uncontrolled iPhone runs,
`testRenderPassage` took about 13-17 seconds and `testCapture` about 34 seconds
after fixed waits were removed. Runtime varies by device and Simulator state;
these figures are not a performance guarantee.

## CI and troubleshooting

Run the **Create screenshots** GitHub Actions workflow manually to generate both
sets. It uploads each PNG as an individual, unarchived artifact and uploads iOS
logs separately, excluding result bundles. The iOS job uses run-specific
Simulators and removes them afterward. Screenshot sets are not part of the smoke
workflow. Android CI uses one Pixel 6 emulator with the display overrides above.

For host-side checks, run the root tests and the shared-app chart test:

```sh
node --test tests/unit/*/*.test.js
npm --prefix ezra-bible-app test -- --runInBand app/frontend/components/__tests__/verse_statistics_chart.spec.js
```

The full host-side suite includes an Android Java test and requires a JDK. These
tests do not replace Simulator or emulator verification. On iOS, inspect
the per-image logs, result bundle and failure accessibility hierarchy when a
capture fails. Verify installed Simulator runtimes and network access if module
installation fails. On Android, verify `ANDROID_SERIAL`, the debug APK and the
emulator's screen and display settings. Screenshot failures should not be treated
as successful captures merely because a PNG exists.