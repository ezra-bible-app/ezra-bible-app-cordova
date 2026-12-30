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
app data. Android currently creates and reads tags and notes through backend IPC
and verifies their visible rendering; iOS uses XCTest accessibility. Identical
outcomes do not imply identical execution paths. iOS annotations and annotations
after relaunch are still pending.

Run the host-side checks with `node --test scripts/tests/smoke-contract.test.js
scripts/tests/android-smoke-test.test.js hooks/__tests__/add_ios_ui_test_target.test.js`.
They do not replace device or Simulator runs.