// deploy_app_sources.js
// ----------------------
// Cordova hook script used to prepare the web and Node.js project sources
// for the Android and iOS builds of the Ezra Bible App.
//
// This script is executed by Cordova during the build/deploy process. It
// copies selected resources from the `ezra-bible-app` subproject into the
// Cordova `www` directory and its `www/nodejs-project` subfolder.
//
// Responsibilities:
// - Copy frontend assets (HTML, CSS, JS, images, templates, libs, dist, etc.)
//   into `www/` so they are packaged into the app.
// - Copy backend/Node.js related files (shared libraries,
//   backend code, database, locales, etc.) into `www/nodejs-project/`.

const fs = require('fs/promises');
const path = require('path');

// The `copy` helper below uses `fs.cp` with `{ recursive: true }` to mirror
// directory structures from `ezra-bible-app/<source>` to `<targetRoot>/<source>`
// under the Cordova project root.
async function copy(root, source, targetRoot) {
    const sourcePath = path.join(root, 'ezra-bible-app', source);
    const targetPath = path.join(root, targetRoot, source);

    await fs.cp(sourcePath, targetPath, {
        recursive: true,
        filter: (entry) => source !== 'app/lib' || path.basename(entry) !== '__tests__'
    });
    console.log("Copied " + sourcePath + " to " + targetPath + " successfully");
}

module.exports = async function (context) {
    const wwwSources = [
      'app/frontend/platform_init.js',
      'app/templates',
      'node_modules/@fortawesome/fontawesome-free/css/fontawesome.min.css',
      'node_modules/@fortawesome/fontawesome-free/css/solid.min.css',
      'node_modules/@fortawesome/fontawesome-free/webfonts/fa-solid-900.woff2',
      'node_modules/chart.js/dist/Chart.min.css',
      'node_modules/codemirror/lib/codemirror.css',
      'node_modules/codemirror/theme/mbo.css',
      'node_modules/izitoast/dist/css/iziToast.min.css',
      'node_modules/izitoast/dist/js/iziToast.js',
      'css',
      'dist',
      'images',
      'lib',
      'index.html',
      'feature_flags.js'
    ];

    const nodejsProjectSources = [
      'app/lib',
      'app/backend',
      'cordova_main.js',
      'ezra.sqlite',
      'locales'
    ];

    for (const source of wwwSources) {
      await copy(context.opts.projectRoot, source, 'www');
    };

    for (const source of nodejsProjectSources) {
      await copy(context.opts.projectRoot, source, 'www/nodejs-project');
    }
}