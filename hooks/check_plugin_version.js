const fs = require('fs');
const path = require('path');

module.exports = function checkPluginVersion(pluginRoot, expected) {
    const manifest = path.join(pluginRoot, 'package.json');
    const version = JSON.parse(fs.readFileSync(manifest, 'utf8')).version;
    if (version !== expected) {
        throw new Error(`Unsupported plugin version in ${manifest}: expected ${expected}, found ${version}`);
    }
};
