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

function launcherAnrFocused(adbCall) {
  const windows = adbCall(['shell', 'dumpsys', 'window'], { timeout: 30000 });
  return /^.*mCurrentFocus=.*Application Not Responding: com\.google\.android\.apps\.nexuslauncher(?:\s|})/m.test(windows);
}

async function dismissLauncherAnr(adbCall, beforeDismiss) {
  if (!launcherAnrFocused(adbCall)) return false;
  const dumpPath = `/data/local/tmp/ezra-smoke-window-${process.pid}.xml`;
  let xml;
  try {
    adbCall(['shell', 'uiautomator', 'dump', dumpPath], { timeout: 30000 });
    xml = adbCall(['shell', 'cat', dumpPath], { timeout: 30000 });
  } finally {
    adbCall(['shell', 'rm', '-f', dumpPath], { timeout: 30000 });
  }
  const buttons = (xml.match(/<node\b[^>]*>/g) || [])
    .filter(node => /\bresource-id="android:id\/aerr_close"/.test(node));
  if (buttons.length !== 1) throw new Error('Could not identify the launcher ANR close button');
  const bounds = buttons[0].match(/\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!bounds) throw new Error('Could not determine launcher ANR close button bounds');
  const [, left, top, right, bottom] = bounds.map(Number);
  if (right <= left || bottom <= top) throw new Error('Invalid launcher ANR close button bounds');
  if (!launcherAnrFocused(adbCall)) throw new Error('Launcher ANR lost focus before dismissal');
  beforeDismiss();
  console.log('Dismissing the Pixel Launcher ANR dialog before taking the screenshot.');
  adbCall(['shell', 'input', 'tap', String(Math.floor((left + right) / 2)),
    String(Math.floor((top + bottom) / 2))], { timeout: 30000 });
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (!launcherAnrFocused(adbCall)) return true;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error('Timed out waiting for the launcher ANR dialog to close');
}

module.exports = { dismissLauncherAnr };