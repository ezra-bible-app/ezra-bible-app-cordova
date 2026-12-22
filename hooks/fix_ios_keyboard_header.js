const fs = require('fs');
const path = require('path');

const originalImport = '#import <Cordova/CDVSettingsDictionary.h>';
const compatibleImport = [
    '#if __has_include(<Cordova/CDVSettingsDictionary.h>)',
    originalImport,
    '#else',
    '#import <Cordova/NSDictionary+CordovaPreferences.h>',
    '#endif'
].join('\n');

module.exports = function (context) {
    if (!context.opts.cordova.platforms.includes('ios')) {
        return;
    }

    const platformRoot = path.join(context.opts.projectRoot, 'platforms', 'ios');
    const PlatformApi = require(path.join(platformRoot, 'cordova', 'Api'));
    const platform = new PlatformApi('ios', platformRoot);
    const sourcePath = path.join(
        platform.locations.xcodeCordovaProj,
        'Plugins', '@moodlehq', 'cordova-plugin-ionic-keyboard', 'CDVIonicKeyboard.m'
    );
    const source = fs.readFileSync(sourcePath, 'utf8');
    if (source.includes(compatibleImport)) {
        return;
    }
    if (source.split(originalImport).length !== 2) {
        throw new Error(`Unexpected keyboard plugin settings header in ${sourcePath}`);
    }
    fs.writeFileSync(sourcePath, source.replace(originalImport, compatibleImport));
    console.log('Updated iOS keyboard plugin settings header compatibility');
};
