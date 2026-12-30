#!/usr/bin/env node
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { parseOptions } = require('./screenshot');

const ROOT = path.resolve(__dirname, '../..');
const OUTPUT = path.join(ROOT, 'smoke-test-output', 'release-screenshots');

/** Expands the set into one screenshot.js argument list per image. */
function planRuns(set, { fresh = false, outputDirectory = OUTPUT } = {}) {
    for (const key of ['devices', 'languages', 'themes', 'screenshots']) {
        if (!Array.isArray(set[key]) || !set[key].length) throw new Error(`"${key}" must be a non-empty list`);
    }
    const runs = [];
    const built = new Set();
    for (const device of set.devices) {
        for (const { locale, translation, translationLanguage, repository = 'CrossWire' } of set.languages) {
            for (const theme of set.themes) {
                for (const shot of set.screenshots) {
                    if (!/^[\w.-]+$/.test(shot.name || '')) throw new Error(`Invalid screenshot name "${shot.name}"`);
                    const output = path.join(outputDirectory, device.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, ''),
                        `${locale}-${translation}-${theme}-${shot.name}.png`);
                    const args = ['--device', device, '--locale', locale, '--translation', translation,
                        '--translation-language', translationLanguage, '--repository', repository, '--theme', theme,
                        '--passage', shot.passage, '--tags', shot.tags || '', '--assign', shot.assign || '',
                        '--output', output];
                    if (shot.tagPanel) args.push('--tag-panel');
                    // Each Simulator has its own build, shared by all its screenshots.
                    const simulator = `${device}/${translation}`;
                    if (built.has(simulator)) args.push('--skip-build');
                    else if (fresh) args.push('--reset');
                    built.add(simulator);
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
            set: { type: 'string', default: path.join(__dirname, 'screenshots.json') },
            fresh: { type: 'boolean', default: false }
        }
    });
    const runs = planRuns(JSON.parse(fs.readFileSync(values.set, 'utf8')), values);
    const locales = JSON.parse(fs.readFileSync(path.join(ROOT, 'ezra-bible-app', 'locales', 'locales.json'))).available;
    // Reject typos before spending time on Simulators.
    for (const { args } of runs) parseOptions(args, locales);

    fs.rmSync(OUTPUT, { recursive: true, force: true });
    const failed = [];
    const broken = new Set();
    runs.forEach(({ args, output }, index) => {
        const name = path.relative(OUTPUT, output);
        console.log(`\n[${index + 1}/${runs.length}] ${name}`);
        const simulator = `${args[1]}/${args[5]}`;
        // Without the build from a Simulator's first run, later --skip-build runs would fail or be stale.
        if (broken.has(simulator) ||
            spawnSync(process.execPath, [path.join(__dirname, 'screenshot.js'), ...args], { stdio: 'inherit' }).status !== 0) {
            if (!args.includes('--skip-build')) broken.add(simulator);
            failed.push(name);
        }
    });
    console.log(`\n${runs.length - failed.length} of ${runs.length} screenshots written to ${OUTPUT}`);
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

module.exports = { planRuns };
