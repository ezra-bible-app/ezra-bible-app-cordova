#!/usr/bin/env node
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { parseOptions } = require('./screenshot');
const { screenshotSetForPlatform, resolveScreenshot } = require('../shared/screenshot');

const ROOT = path.resolve(__dirname, '../..');
const OUTPUT = path.join(ROOT, 'screenshots');

function formatTimestamp(date) {
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

function planRuns(set, { fresh = false, outputDirectory = OUTPUT, timestamp = formatTimestamp(new Date()) } = {}) {
    set = screenshotSetForPlatform(set, 'android');
    for (const key of ['devices', 'languages', 'themes', 'screenshots']) {
        if (!Array.isArray(set[key]) || !set[key].length) throw new Error(`"${key}" must be a non-empty list`);
    }
    const runDirectory = path.join(outputDirectory, timestamp);
    const runs = [];
    for (const device of set.devices) {
        for (const { locale, translation, translationLanguage, repository = 'CrossWire' } of set.languages) {
            for (const theme of set.themes) {
                for (const screenshot of set.screenshots) {
                    const shot = resolveScreenshot(screenshot, device);
                    if (!/^[\w.-]+$/.test(shot.name || '')) throw new Error(`Invalid screenshot name "${shot.name}"`);
                    const deviceName = device.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
                    const output = path.join(runDirectory, `${deviceName}-${locale}-${translation}-${theme}-${shot.name}.png`);
                    const args = ['--device', device, '--locale', locale, '--translation', translation,
                        '--translation-language', translationLanguage, '--repository', repository, '--theme', theme,
                        '--passage', shot.passage, '--tags', shot.tags || '', '--assign', shot.assign || '',
                        '--output', output];
                    if (shot.orientation) args.push('--orientation', shot.orientation);
                    if (shot.topVerse) args.push('--scroll-to', shot.topVerse);
                    if (shot.selectedVerse) args.push('--selected-verse', shot.selectedVerse);
                    if (shot.redLetters === true) args.push('--red-letters');
                    else if (shot.redLetters === false) args.push('--no-red-letters');
                    if (shot.tagPanel) args.push('--tag-panel');
                    if (fresh) args.push('--reset');
                    runs.push({ args, output });
                }
            }
        }
    }
    return runs;
}

function main(argv) {
    const { values } = parseArgs({
        args: argv,
        options: {
            set: { type: 'string', default: path.join(__dirname, '..', 'screenshots.json') },
            fresh: { type: 'boolean', default: false },
            help: { type: 'boolean', default: false }
        }
    });
    if (values.help) {
        console.log('Usage: npm run screenshot:android-set -- [--set <file.json>] [--fresh]');
        return;
    }
    const timestamp = formatTimestamp(new Date());
    const set = JSON.parse(fs.readFileSync(values.set, 'utf8'));
    const runs = planRuns(set, { ...values, outputDirectory: OUTPUT, timestamp });
    const runDirectory = path.join(OUTPUT, timestamp);
    const locales = JSON.parse(fs.readFileSync(path.join(ROOT, 'ezra-bible-app', 'locales', 'locales.json'))).available;
    for (const { args } of runs) parseOptions(args, locales);

    const failed = [];
    for (const [index, { args, output }] of runs.entries()) {
        const name = path.relative(runDirectory, output);
        console.log(`\n[${index + 1}/${runs.length}] ${name}`);
        const child = spawnSync(process.execPath, [path.join(__dirname, 'screenshot.js'), ...args], { stdio: 'inherit' });
        if (child.status !== 0) failed.push(name);
    }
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
