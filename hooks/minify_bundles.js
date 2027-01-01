/* This file is part of Ezra Bible App.

   Copyright (C) 2019 - 2026 Ezra Bible App Development Team <contact@ezrabibleapp.net>

   Ezra Bible App is free software: you can redistribute it and/or modify
   it under the terms of the GNU General Public License as published by
   the Free Software Foundation, either version 2 of the License, or
   (at your option) any later version.

   Ezra Bible App is distributed in the hope that it will be useful,
   but WITHOUT ANY WARRANTY; without even the implied warranty of
   MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
   GNU General Public License for more details.

   You should have received a copy of the GNU General Public License
   along with Ezra Bible App. See the file LICENSE.
   If not, see <http://www.gnu.org/licenses/>. */

// Cordova after_prepare hook for Android and iOS (debug and release): minifies the
// JavaScript bundles in the prepared platform assets. The sources in www/ stay unminified.
// Skipped during "cordova platform add", so that a clean build only minifies once.
// Function and class names are kept, so that plain stack traces stay readable.
// Source maps, built from Browserify's inline maps:
// - Debug builds embed them in the bundles, because remote DevTools cannot load files from
//   the app's file:// URLs.
// - Release builds keep them out of the app, in sourcemaps/<platform>/.
// build.sh --fast skips the hooks and runs this file directly.

const fs = require('fs/promises');
const path = require('path');

const ASSETS_DIST = {
  android: 'platforms/android/app/src/main/assets/www/dist',
  ios: 'platforms/ios/www/dist'
};

// First line of a minified bundle, to not minify it again and lose its original source map
const MARKER = '// minified';

async function minifyBundles(projectRoot, platform, release) {
  const { minify } = require(path.join(projectRoot, 'ezra-bible-app/node_modules/terser'));
  const dist = path.join(projectRoot, ASSETS_DIST[platform]);
  const bundles = (await fs.readdir(dist)).filter((file) => file.endsWith('.js'));

  const mapDir = path.join(projectRoot, 'sourcemaps', platform);
  if (release) await fs.mkdir(mapDir, { recursive: true });

  for (const bundle of bundles) {
    const file = path.join(dist, bundle);
    const source = await fs.readFile(file, 'utf8');
    if (source.startsWith(MARKER)) continue;

    const { code, map } = await minify({ [bundle]: source }, {
      compress: true,
      mangle: true,
      keep_fnames: true,
      keep_classnames: true,
      format: { preamble: MARKER },
      sourceMap: { content: 'inline', includeSources: true, url: release ? undefined : 'inline' }
    });
    await fs.writeFile(file, code);
    await fs.rm(`${file}.map`, { force: true });
    if (release) await fs.writeFile(path.join(mapDir, `${bundle}.map`), map);
    console.log(`Minified ${bundle}: ${Buffer.byteLength(source)} -> ${Buffer.byteLength(code)} bytes`);
  }
}

async function minifyPlatforms(projectRoot, platforms, release) {
  for (const platform of platforms) {
    // Cordova may pass a version along, e.g. "ios@8.2.0"
    const name = platform.split('@')[0];
    if (ASSETS_DIST[name]) await minifyBundles(projectRoot, name, release);
  }
}

module.exports = (context) => {
  // "platform add" runs a prepare too, whose output the following build overwrites
  if (/\bplatforms? add\b/.test(context.cmdLine)) return;
  const { projectRoot, platforms, options } = context.opts;
  return minifyPlatforms(projectRoot, platforms, Boolean(options && options.release));
};

if (require.main === module) {
  minifyPlatforms(path.resolve(__dirname, '..'), process.argv.slice(2), false).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
