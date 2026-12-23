const fs = require('fs');
const path = require('path');
const plist = require('plist');

module.exports = function (context) {
    const resourcesPath = path.join(context.opts.projectRoot, 'platforms', 'ios', 'App', 'Resources');
    const entitlementFiles = fs.readdirSync(resourcesPath)
        .filter((file) => file.endsWith('.entitlements'));

    if (entitlementFiles.length !== 1) {
        throw new Error(`Expected one iOS entitlements file in ${resourcesPath}, found ${entitlementFiles.length}`);
    }

    const entitlementsPath = path.join(resourcesPath, entitlementFiles[0]);
    const entitlements = plist.parse(fs.readFileSync(entitlementsPath, 'utf8'));
    entitlements['com.apple.developer.networking.multicast'] = true;
    fs.writeFileSync(entitlementsPath, plist.build(entitlements), 'utf8');
};
