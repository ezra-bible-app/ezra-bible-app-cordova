const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const fixKeyboardHeader = require('../../../hooks/fix_ios_keyboard_header');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordova-ios-keyboard-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const platformRoot = path.join(root, 'platforms', 'ios');
    fs.mkdirSync(path.join(platformRoot, 'cordova'), { recursive: true });
    fs.writeFileSync(path.join(platformRoot, 'cordova', 'Api.js'),
        `module.exports = class { constructor() { this.locations = { xcodeCordovaProj: ${JSON.stringify(path.join(platformRoot, 'Test App'))} }; } };`);
    fs.mkdirSync(path.join(platformRoot, 'Test App.xcodeproj'));
    const sourcePath = path.join(platformRoot, 'Test App', 'Plugins', '@moodlehq', 'cordova-plugin-ionic-keyboard', 'CDVIonicKeyboard.m');
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    const original = '#import <Cordova/CDVSettingsDictionary.h>\nint untouched;\n';
    fs.writeFileSync(sourcePath, original);
    return {
        sourcePath,
        original,
        context: { opts: { projectRoot: root, cordova: { platforms: ['ios'] } } }
    };
}

test('adds the Cordova 7 header fallback without changing other code and is idempotent', (t) => {
    const { sourcePath, original, context } = fixture(t);
    fixKeyboardHeader(context);
    const source = fs.readFileSync(sourcePath, 'utf8');
    assert.equal(source, original.replace(
        '#import <Cordova/CDVSettingsDictionary.h>',
        '#if __has_include(<Cordova/CDVSettingsDictionary.h>)\n#import <Cordova/CDVSettingsDictionary.h>\n#else\n#import <Cordova/NSDictionary+CordovaPreferences.h>\n#endif'
    ));
    fixKeyboardHeader(context);
    assert.equal(fs.readFileSync(sourcePath, 'utf8'), source);
});

test('reports unexpected plugin source instead of silently skipping the fix', (t) => {
    const { sourcePath, context } = fixture(t);
    fs.writeFileSync(sourcePath, 'unexpected source');
    assert.throws(() => fixKeyboardHeader(context), /Unexpected keyboard plugin settings header/);
    assert.equal(fs.readFileSync(sourcePath, 'utf8'), 'unexpected source');
});

test('does nothing when iOS is not being prepared', () => {
    fixKeyboardHeader({ opts: { cordova: { platforms: ['android'] } } });
});
