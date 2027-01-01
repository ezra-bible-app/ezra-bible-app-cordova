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

const fs = require('fs');
const path = require('path');

const originalInit = `  private void asyncInit() {
    if (wasAPKUpdated() || isReset()) {
      try {
        initSemaphore.acquire();
        new Thread(new Runnable() {
          @Override
          public void run() {
            emptyTrash();
            try {
              copyNodeJSAssets();
              initCompleted = true;
            } catch (IOException e) {
              ioe = e;
              Log.e(LOGTAG, "Node assets copy failed: " + e.toString());
              e.printStackTrace();
            }
            initSemaphore.release();
            emptyTrash();
          }
        }).start();
      } catch (InterruptedException ie) {
        initSemaphore.release();
        ie.printStackTrace();
      }
    } else {
      initCompleted = true;
    }
  }`;

// Activity recreation can initialize the plugin again while the first copy is still running.
const fixedInit = `  private void asyncInit() {
    synchronized (NodeJS.class) {
      if (initStarted) return;
      initStarted = true;
      if (wasAPKUpdated() || isReset()) {
        initSemaphore.acquireUninterruptibly();
        new Thread(new Runnable() {
          @Override
          public void run() {
            try {
              emptyTrash();
              copyNodeJSAssets();
              emptyTrash();
            } catch (IOException e) {
              ioe = e;
              Log.e(LOGTAG, "Node assets copy failed: " + e.toString());
              e.printStackTrace();
            } finally {
              initSemaphore.release();
            }
          }
        }).start();
      }
    }
  }`;

const originalWait = `  private void waitForInit() {
    if (!initCompleted) {
      try {
        initSemaphore.acquire();
        initSemaphore.release();
      } catch (InterruptedException ie) {
        initSemaphore.release();
        ie.printStackTrace();
      }
    }
  }`;

const fixedWait = `  private void waitForInit() {
    initSemaphore.acquireUninterruptibly();
    initSemaphore.release();
  }`;

module.exports = function (context) {
    if (!context.opts.cordova.platforms.includes('android')) return;
    const file = path.join(context.opts.projectRoot, 'platforms', 'android', 'app', 'src', 'main',
        'java', 'com', 'janeasystems', 'cdvnodejsmobile', 'NodeJS.java');
    if (!fs.existsSync(file)) return;
    const source = fs.readFileSync(file, 'utf8');
    let updated = source;
    for (let [original, replacement] of [
        ['private static boolean initCompleted = false;', 'private static boolean initStarted = false;'],
        [originalInit, fixedInit],
        [originalWait, fixedWait]
    ]) {
        if (source.includes('\r\n')) {
            original = original.replaceAll('\n', '\r\n');
            replacement = replacement.replaceAll('\n', '\r\n');
        }
        if (updated.includes(replacement)) continue;
        if (updated.split(original).length !== 2) throw new Error(`Unexpected plugin source in ${file}`);
        updated = updated.replace(original, replacement);
    }
    if (updated !== source) fs.writeFileSync(file, updated);
};

module.exports.fixture = { originalInit, originalWait };
