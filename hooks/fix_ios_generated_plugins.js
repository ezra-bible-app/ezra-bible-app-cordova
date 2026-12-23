const fs = require('fs');
const path = require('path');
const replaceOnce = require('./replace_once');
const checkPluginVersion = require('./check_plugin_version');

module.exports = function (context) {
    if (!context.opts.cordova.platforms.includes('ios')) return;
    const platformRoot = path.join(context.opts.projectRoot, 'platforms', 'ios');
    if (!fs.existsSync(path.join(platformRoot, 'packages', 'cordova-ios', 'Package.swift'))) return;
    const PlatformApi = require(path.join(platformRoot, 'cordova', 'Api'));
    const platform = new PlatformApi('ios', platformRoot);
    const plugins = path.join(platform.locations.xcodeCordovaProj, 'Plugins');
    const deepLinks = path.join(plugins, 'cordova-plugin-deeplinks', 'CULPlugin.m');
    if (fs.existsSync(deepLinks)) {
        checkPluginVersion(path.join(context.opts.projectRoot, 'plugins', 'cordova-plugin-deeplinks'), '1.1.1');
        replaceOnce(deepLinks,
            '#import "CULPlugin.h"',
            '#import <Cordova/CDVPluginNotifications.h>\n#import "CULPlugin.h"');
        replaceOnce(deepLinks,
            '- (void)pluginInitialize {\n    [self localInit];',
            '- (void)pluginInitialize {\n    [self localInit];\n    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(onContinueUserActivity:) name:CDVPluginContinueUserActivityNotification object:nil];');
        replaceOnce(deepLinks,
            '- (BOOL)handleUserActivity:(NSUserActivity *)userActivity {',
            '- (void)onContinueUserActivity:(NSNotification *)notification {\n    NSUserActivity *activity = notification.object;\n    if ([activity isKindOfClass:[NSUserActivity class]] &&\n        [activity.activityType isEqualToString:NSUserActivityTypeBrowsingWeb] && activity.webpageURL != nil) {\n        [self handleUserActivity:activity];\n    }\n}\n\n- (BOOL)handleUserActivity:(NSUserActivity *)userActivity {');
    }
};
