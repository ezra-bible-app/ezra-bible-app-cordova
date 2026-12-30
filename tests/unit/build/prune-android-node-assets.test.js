const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pruneDropbox } = require('../../../scripts/prune-android-node-assets.js');

function fixture(t, manifest) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-prune-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const dropbox = path.join(root, 'dropbox');
    fs.mkdirSync(path.join(dropbox, 'cjs'), { recursive: true });
    fs.writeFileSync(path.join(dropbox, 'package.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(dropbox, 'cjs', 'index.js'), '');
    fs.writeFileSync(path.join(dropbox, 'LICENSE'), 'license');
    for (const directory of ['dist', 'es', 'lib', 'src', 'types']) {
        fs.mkdirSync(path.join(dropbox, directory));
        fs.writeFileSync(path.join(dropbox, directory, 'file'), 'unused');
    }
    return { root, dropbox };
}

test('removes only unused Dropbox distributions and is repeatable', t => {
    const { root, dropbox } = fixture(t, { version: '10.34.0', main: 'cjs/index.js' });
    pruneDropbox(root);
    pruneDropbox(root);
    for (const directory of ['dist', 'es', 'lib', 'src', 'types']) {
        assert.equal(fs.existsSync(path.join(dropbox, directory)), false);
    }
    for (const file of ['cjs/index.js', 'package.json', 'LICENSE']) {
        assert.equal(fs.existsSync(path.join(dropbox, file)), true);
    }
});

test('rejects unknown Dropbox versions and entry points before deleting files', t => {
    for (const manifest of [
        { version: '11.0.0', main: 'cjs/index.js' },
        { version: '10.34.0', main: 'index.js' }
    ]) {
        const { root, dropbox } = fixture(t, manifest);
        assert.throws(() => pruneDropbox(root), /Unsupported Dropbox/);
        assert.equal(fs.existsSync(path.join(dropbox, 'dist', 'file')), true);
    }
});

test('rejects a missing CommonJS entry before deleting files', t => {
    const { root, dropbox } = fixture(t, { version: '10.34.0', main: 'cjs/index.js' });
    fs.unlinkSync(path.join(dropbox, 'cjs', 'index.js'));
    assert.throws(() => pruneDropbox(root), /entry point is missing/);
    assert.equal(fs.existsSync(path.join(dropbox, 'dist', 'file')), true);
});
