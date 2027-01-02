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

function wasKilledByFontProvider(log, marker) {
  const markerIndex = log.lastIndexOf(marker);
  if (markerIndex < 0) return false;
  const attemptLog = log.slice(markerIndex + marker.length);
  return /ActivityManager:\s+Killing \d+:net\.ezrabibleapp\.cordova\/\S+ \([^)]*\): depends on provider com\.google\.android\.gms\/\.fonts\.provider\.FontsProvider in dying proc com\.google\.android\.gms\.persistent\b/.test(attemptLog);
}

async function startAppWithFontProviderRetry(start, markAttempt, readLog) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const marker = markAttempt(attempt);
    try {
      return await start();
    } catch (error) {
      if (attempt === 2) throw error;
      let log;
      try {
        log = readLog();
      } catch (logError) {
        throw new Error(`${error.message}; could not inspect Android log for provider failure: ${logError.message}`, { cause: error });
      }
      if (!wasKilledByFontProvider(log, marker)) throw error;
      console.warn('Android killed the app when the Google font provider died; retrying startup once.');
    }
  }
}

module.exports = { wasKilledByFontProvider, startAppWithFontProviderRetry };
