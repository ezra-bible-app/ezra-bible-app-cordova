const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const extractNodeMobile = require('../extract_ios_nodemobile');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cordova-nodemobile-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const directory = path.join(root, 'plugins', '@red-mobile', 'nodejs-mobile-cordova', 'libs', 'ios', 'nodemobile');
    const source = path.join(root, 'source');
    fs.mkdirSync(path.join(source, 'NodeMobile.xcframework'), { recursive: true });
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(source, 'NodeMobile.xcframework', 'Info.plist'), 'framework');
    const tar = path.join(source, 'NodeMobile.xcframework.tar');
    execFileSync('tar', ['-cf', tar, '-C', source, 'NodeMobile.xcframework']);
    const archive = path.join(directory, 'NodeMobile.xcframework.tar.zip');
    execFileSync('zip', ['-q', '-j', archive, tar]);
    return {
        directory,
        archive,
        context: {
            opts: {
                projectRoot: root,
                plugin: { id: '@red-mobile/nodejs-mobile-cordova', platform: 'ios' }
            }
        }
    };
}

test('extracts the iOS NodeMobile archive once', (t) => {
    const { directory, archive, context } = fixture(t);
    extractNodeMobile(context);
    assert.equal(fs.readFileSync(path.join(directory, 'NodeMobile.xcframework', 'Info.plist'), 'utf8'), 'framework');
    assert.equal(fs.existsSync(archive), false);
    extractNodeMobile(context);
});

test('does not overwrite an existing framework', (t) => {
    const { directory, archive, context } = fixture(t);
    fs.mkdirSync(path.join(directory, 'NodeMobile.xcframework'));
    assert.throws(() => extractNodeMobile(context), /already exists/);
    assert.equal(fs.existsSync(archive), true);
});

test('leaves other plugin installations alone', () => {
    extractNodeMobile({ opts: { plugin: { id: '@red-mobile/nodejs-mobile-cordova', platform: 'android' } } });
    extractNodeMobile({ opts: { plugin: { id: 'another-plugin', platform: 'ios' } } });
});

test('leaves gzip archives to the plugin installer', (t) => {
    const { archive, context } = fixture(t);
    fs.writeFileSync(archive, Buffer.from([0x1f, 0x8b, 0x08, 0x00]));
    extractNodeMobile(context);
    assert.equal(fs.existsSync(archive), true);
});

test('reports an invalid archive without deleting it', (t) => {
    const { archive, context } = fixture(t);
    fs.writeFileSync(archive, 'not an archive');
    assert.throws(() => extractNodeMobile(context), /Unsupported NodeMobile archive format/);
    assert.equal(fs.readFileSync(archive, 'utf8'), 'not an archive');
});
