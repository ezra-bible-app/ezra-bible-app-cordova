#!/usr/bin/env node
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

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { parseOptions, screenshotSimulatorPrefix, scenePlan } = require('./screenshot');
const { screenshotSetForPlatform, resolveScreenshot, includesScreenshot, validateScreenshotRuns } = require('../shared/screenshot');

const ROOT = path.resolve(__dirname, '../..');
const OUTPUT = path.join(ROOT, 'screenshots');
let sharedDerivedData;

function shutdownScreenshotSetSimulators() {
    const result = spawnSync('xcrun', ['simctl', 'list', '-j', 'devices'], { encoding: 'utf8' });
    if (result.status !== 0 || !result.stdout) return;
    const data = JSON.parse(result.stdout);
    for (const devices of Object.values(data.devices || {})) {
        for (const device of devices) {
            if (device.name?.startsWith(screenshotSimulatorPrefix()) && device.state === 'Booted') {
                spawnSync('xcrun', ['simctl', 'shutdown', device.udid], { stdio: 'ignore' });
            }
        }
    }
}

function handleScreenshotSetInterrupt(signal) {
    console.log('\nCtrl+C interrupted the screenshot set; shutting down running Ezra screenshot Simulators ...');
    shutdownScreenshotSetSimulators();
    if (sharedDerivedData) fs.rmSync(sharedDerivedData, { recursive: true, force: true });
    process.exit(signal === 'SIGTERM' ? 143 : 130);
}

process.once('SIGINT', () => handleScreenshotSetInterrupt('SIGINT'));
process.once('SIGTERM', () => handleScreenshotSetInterrupt('SIGTERM'));

function formatTimestamp(date) {
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

/** Expands the set into one screenshot.js argument list per image. */
function planRuns(set, { fresh = false, outputDirectory = OUTPUT, timestamp = formatTimestamp(new Date()) } = {}) {
    set = screenshotSetForPlatform(set, 'ios');
    const runDirectory = path.join(outputDirectory, timestamp);
    for (const key of ['devices', 'languages', 'themes', 'screenshots']) {
        if (!Array.isArray(set[key]) || !set[key].length) throw new Error(`"${key}" must be a non-empty list`);
    }
    const runs = [];
    const built = new Set();
    for (const device of set.devices) {
        for (const { locale, translation, translationLanguage, repository = 'CrossWire' } of set.languages) {
            for (const theme of set.themes) {
                for (const screenshot of set.screenshots) {
                    const shot = resolveScreenshot(screenshot, device);
                    if (!includesScreenshot(shot, 'ios', device, theme)) continue;
                    if (!/^[\w.-]+$/.test(shot.name || '')) throw new Error(`Invalid screenshot name "${shot.name}"`);
                    const deviceName = device.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
                    const output = path.join(runDirectory,
                        `${deviceName}-${locale}-${translation}-${theme}-${shot.name}.png`);
                    const args = ['--device', device, '--locale', locale, '--translation', translation,
                        '--translation-language', translationLanguage, '--repository', repository, '--theme', theme,
                        '--passage', shot.passage, '--tags', shot.tags || '', '--assign', shot.assign || '',
                        '--output', output];
                    if (shot.orientation) args.push('--orientation', shot.orientation);
                    if (shot.topVerse) args.push('--scroll-to', shot.topVerse);
                    if (shot.selectedVerse) args.push('--selected-verse', shot.selectedVerse);
                    if (shot.notes !== undefined) args.push('--notes', JSON.stringify(shot.notes));
                    if (shot.scene) args.push('--scene', shot.scene);
                    if (shot.listTag !== undefined) args.push('--list-tag', shot.listTag);
                    if (shot.searchTerm !== undefined) args.push('--search-term', shot.searchTerm);
                    if (shot.redLetters === true) args.push('--red-letters');
                    else if (shot.redLetters === false) args.push('--no-red-letters');
                    if (shot.tagPanel) args.push('--tag-panel');
                    const simulator = `${device}/${translation}`;
                    if (runs.length) args.push('--skip-build');
                    if (!built.has(simulator) && fresh) args.push('--reset');
                    built.add(simulator);
                    runs.push({ args, output });
                }
            }
        }
    }
    return validateScreenshotRuns(runs, 'ios');
}

function main(argv) {
    const { values } = parseArgs({
        args: argv,
        options: {
            set: { type: 'string', default: path.join(__dirname, '..', 'screenshots.json') },
            'output-directory': { type: 'string', default: OUTPUT },
            fresh: { type: 'boolean', default: false }
        }
    });
    const timestamp = formatTimestamp(new Date());
    const outputDirectory = path.resolve(values['output-directory']);
    const runs = planRuns(JSON.parse(fs.readFileSync(values.set, 'utf8')), { ...values, outputDirectory, timestamp });
    const runDirectory = path.join(outputDirectory, timestamp);
    const locales = JSON.parse(fs.readFileSync(path.join(ROOT, 'ezra-bible-app', 'locales', 'locales.json'))).available;
    // Reject typos before spending time on Simulators.
    for (const { args } of runs) scenePlan(parseOptions(args, locales), args);

    const failed = [];
    const broken = new Set();
    let interruptedSignal;
    let buildReady = false;
    const derivedDataRoot = path.join(ROOT, 'smoke-test-output', 'screenshots', 'derived-data');
    screenshotSimulatorPrefix();
    const namespace = process.env.EZRA_SCREENSHOT_NAMESPACE || 'local';
    fs.mkdirSync(derivedDataRoot, { recursive: true });
    sharedDerivedData = fs.mkdtempSync(path.join(derivedDataRoot, `set-${namespace}-`));
    try {
        for (const [index, { args, output }] of runs.entries()) {
            const name = path.relative(runDirectory, output);
            console.log(`\n[${index + 1}/${runs.length}] ${name}`);
            const simulator = `${args[1]}/${args[5]}`;
            if (broken.has(simulator)) {
                failed.push(name);
                continue;
            }
            const runArgs = buildReady ? args : args.filter(arg => arg !== '--skip-build');
            const child = spawnSync(process.execPath, [path.join(__dirname, 'screenshot.js'), ...runArgs], {
                stdio: 'inherit', env: { ...process.env, EZRA_SCREENSHOT_DERIVED_DATA: sharedDerivedData }
            });
            if (child.signal) {
                interruptedSignal = child.signal;
                shutdownScreenshotSetSimulators();
                break;
            }
            if (child.status !== 0) {
                if (!buildReady) broken.add(simulator);
                failed.push(name);
            } else {
                buildReady = true;
            }
        }
    } finally {
        fs.rmSync(sharedDerivedData, { recursive: true, force: true });
        sharedDerivedData = undefined;
    }
    if (interruptedSignal) process.exit(interruptedSignal === 'SIGTERM' ? 143 : 130);
    console.log(`\n${runs.length - failed.length} of ${runs.length} screenshots written to ${runDirectory}`);
    if (failed.length) {
        console.error(`Failed:\n  ${failed.join('\n  ')}`);
        process.exitCode = 1;
    }
}

if (require.main === module) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { formatTimestamp, planRuns };
