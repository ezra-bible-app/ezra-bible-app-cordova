// Remove Dropbox distributions not used by its CommonJS Node entry point.
const fs = require('fs');
const path = require('path');

const unusedDirectories = ['dist', 'es', 'lib', 'src', 'types'];

function pruneDropbox(nodeModules) {
    const root = path.join(nodeModules, 'dropbox');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (manifest.version !== '10.34.0' || manifest.main !== 'cjs/index.js') {
        throw new Error(`Unsupported Dropbox package ${manifest.version} (${manifest.main}); review Android asset pruning`);
    }
    if (!fs.statSync(path.join(root, manifest.main), { throwIfNoEntry: false })?.isFile()) {
        throw new Error('Dropbox CommonJS entry point is missing');
    }
    for (const directory of unusedDirectories) {
        fs.rmSync(path.join(root, directory), { recursive: true, force: true });
    }
}

if (require.main === module) {
    try {
        if (process.argv.length !== 3) throw new Error('Expected the node_modules directory');
        pruneDropbox(process.argv[2]);
        console.log('Pruned unused Dropbox Android distributions (CommonJS and license retained).');
    } catch (error) {
        console.error('Android Node asset pruning failed:', error.message);
        process.exitCode = 1;
    }
}

module.exports = { pruneDropbox };
