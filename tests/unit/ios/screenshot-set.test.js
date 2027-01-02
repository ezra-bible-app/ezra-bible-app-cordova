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

const assert = require('node:assert/strict');
const test = require('node:test');
const { formatTimestamp, planRuns } = require('../../../scripts/ios/screenshot-set');
const { parseOptions, renderCacheKey, scenePlan } = require('../../../scripts/ios/screenshot');
const { planRuns: planAndroidRuns } = require('../../../scripts/android/screenshot-set');
const { parseOptions: parseAndroidOptions } = require('../../../scripts/android/screenshot');
const { screenshotSetForPlatform } = require('../../../scripts/shared/screenshot');
const sharedSet = require('../../../scripts/screenshots.json');
const set = screenshotSetForPlatform(sharedSet, 'ios');

test('the tracked screenshot set is valid', () => {
    const runs = planRuns(sharedSet, { fresh: true, outputDirectory: '/tmp/screenshots', timestamp: '2026-12-31_12-34-56' });
    assert.equal(runs.length, set.languages.length * (set.devices.length * set.themes.length + 5));
    for (const { args } of runs) scenePlan(parseOptions(args, ['en']), args);
    assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    assert.equal(runs.filter(run => run.args.includes('--reset')).length, set.devices.length);
    assert.equal(runs.filter(run => !run.args.includes('--skip-build')).length, 1);
    const passages = runs.filter(run => run.output.endsWith('-john-3.png') ||
        run.output.endsWith('-john-3-tablet-portrait.png'));
    for (const run of passages) {
        const options = parseOptions(run.args, ['en']);
        const tablet = options.device.startsWith('iPad') && !run.output.endsWith('-tablet-portrait.png');
        assert.equal(options.orientation, tablet ? 'landscape' : 'portrait');
        assert.deepEqual(options.tags, tablet ? ['Love', 'Salvation', 'Light vs. Darkness'] : ['Love', 'Salvation']);
        assert.deepEqual(options.assignments.filter(assignment => assignment.tag === 'Light vs. Darkness'),
            tablet ? [19, 20, 21].map(verse => ({ tag: 'Light vs. Darkness', verse })) : []);
    }
    assert.ok(passages.every(run => run.args.includes('--scroll-to') && run.args.includes(set.screenshots[0].topVerse)));
    assert.ok(passages.every(run => run.args.includes('--selected-verse') && run.args.includes(set.screenshots[0].selectedVerse)));
    assert.ok(runs.every(run => run.args.includes('--no-red-letters')));
    assert.ok(runs.every(run => run.output.includes('iPhone-') || run.output.includes('iPad-')));
    assert.ok(runs.every(run => run.output.includes('/2026-12-31_12-34-56/')));
    assert.equal(formatTimestamp(new Date(2026, 11, 31, 12, 34, 56)), '2026-12-31_12-34-56');
});

test('the tracked light and dark screenshots share one render per device', () => {
    const runs = planRuns(sharedSet).filter(run => run.output.endsWith('-john-3.png'))
        .map(run => parseOptions(run.args, ['en']));
    for (const device of set.devices) {
        const variants = runs.filter(options => options.device === device);
        assert.equal(variants.length, 2);
        assert.equal(renderCacheKey(variants[0]), renderCacheKey(variants[1]));
    }
    assert.equal(new Set(runs.map(renderCacheKey)).size, set.devices.length);
});

test('a screenshot entry can override its inferred orientation', () => {
    const portraitSet = {
        ...set,
        devices: ['iPad Pro 13-inch (M5)'],
        themes: ['light'],
        screenshots: [{ ...set.screenshots[0], orientation: 'portrait' }]
    };
    const [run] = planRuns(portraitSet, { outputDirectory: '/tmp/screenshots', timestamp: 'test' });
    assert.deepEqual(run.args.slice(run.args.indexOf('--orientation'), run.args.indexOf('--orientation') + 2),
        ['--orientation', 'portrait']);
    assert.equal(parseOptions(run.args, ['en']).orientation, 'portrait');
});

test('both platforms apply device-specific settings and append tags and assignments', () => {
    const customSet = {
        ...set,
        devices: ['Phone', 'Tablet'],
        themes: ['light'],
        screenshots: [{ ...set.screenshots[0], deviceOverrides: {
            Tablet: {
                orientation: 'landscape',
                additionalTags: 'Light vs. Darkness',
                additionalAssign: 'Light vs. Darkness:John.3.19,John.3.20,John.3.21'
            }
        } }]
    };
    for (const [plan, parse] of [[planRuns, parseOptions], [planAndroidRuns, parseAndroidOptions]]) {
        const [phone, tablet] = plan(customSet, { outputDirectory: '/tmp/screenshots', timestamp: 'test' })
            .map(run => parse(run.args, ['en']));
        assert.deepEqual(phone.tags, ['Love', 'Salvation']);
        assert.deepEqual(tablet.tags, ['Love', 'Salvation', 'Light vs. Darkness']);
        assert.deepEqual(tablet.assignments.filter(assignment => assignment.tag === 'Light vs. Darkness'),
            [19, 20, 21].map(verse => ({ tag: 'Light vs. Darkness', verse })));
        assert.equal(tablet.orientation, 'landscape');
        assert.equal(phone.assignments.length, 3);
    }
});

test('both platforms select their own devices from a shared set', () => {
    const shared = { ...set, screenshots: [set.screenshots[0]], devices: { android: ['Pixel Tablet'], ios: ['iPad Pro 13-inch (M5)'] } };
    const ios = planRuns(shared).map(run => parseOptions(run.args, ['en']));
    const android = planAndroidRuns(shared).map(run => parseAndroidOptions(run.args, ['en']));
    assert.equal(ios.length, set.themes.length * set.languages.length);
    assert.equal(android.length, ios.length);
    assert.ok(ios.every(options => options.device === 'iPad Pro 13-inch (M5)'));
    assert.ok(android.every(options => options.device === 'Pixel Tablet'));
    assert.throws(() => planRuns({ ...shared, devices: { android: ['Pixel Tablet'] } }), /devices/);
});

test('the tracked portrait tablet variant is planned on both platforms', () => {
    for (const [plan, parse, device] of [
        [planRuns, parseOptions, 'iPad Pro 13-inch (M5)'],
        [planAndroidRuns, parseAndroidOptions, 'Pixel Tablet']
    ]) {
        const runs = plan(sharedSet).filter(run => run.output.endsWith('-john-3-tablet-portrait.png'));
        assert.equal(runs.length, 1);
        const options = parse(runs[0].args, ['en']);
        assert.equal(options.device, device);
        assert.equal(options.orientation, 'portrait');
        assert.equal(options.theme, 'light');
        assert.equal(options.tagPanel, true);
    }
});

test('the tracked gallery scenes are planned on both platforms', () => {
    for (const [plan, parse] of [[planRuns, parseOptions], [planAndroidRuns, parseAndroidOptions]]) {
        const options = plan(sharedSet).map(run => parse(run.args, ['en']));
        const notes = options.filter(option => option.notes.length);
        assert.equal(notes.length, 1);
        assert.equal(notes[0].theme, 'dark');
        assert.equal(notes[0].tagPanel, false);
        for (const scene of ['tagged-verses', 'search-chart', 'installation-assistant']) {
            assert.equal(options.filter(option => option.scene === scene).length, 1, scene);
        }
    }
});

test('device overrides can replace common fields without changing the source entry', () => {
    const shot = {
        ...set.screenshots[0],
        deviceOverrides: { Tablet: { tags: 'Hope', assign: 'Hope:John.3.18', tagPanel: false } }
    };
    const customSet = { ...set, devices: ['Phone', 'Tablet'], themes: ['light'], screenshots: [shot] };
    for (const [plan, parse] of [[planRuns, parseOptions], [planAndroidRuns, parseAndroidOptions]]) {
        const [phone, tablet] = plan(customSet).map(run => parse(run.args, ['en']));
        assert.deepEqual(phone.tags, ['Love', 'Salvation']);
        assert.equal(phone.tagPanel, true);
        assert.deepEqual(tablet.tags, ['Hope']);
        assert.deepEqual(tablet.assignments, [{ tag: 'Hope', verse: 18 }]);
        assert.equal(tablet.tagPanel, false);
    }
    assert.equal(shot.tags, 'Love,Salvation');
});

test('both platforms target screenshot entries by platform, device and theme', () => {
    const targeted = {
        ...set,
        devices: { ios: ['iPhone 17', 'iPad Pro'], android: ['Pixel 9', 'Pixel Tablet'] },
        screenshots: [
            { name: 'all', passage: 'John.3' },
            { name: 'ios-dark', passage: 'John.3', platforms: ['ios'], themes: ['dark'], devices: ['iPad Pro'] },
            { name: 'android-light', passage: 'John.3', platforms: ['android'], themes: ['light'], devices: ['Pixel Tablet'] }
        ]
    };
    for (const [plan, parse, platform, specialDevice] of [
        [planRuns, parseOptions, 'ios', 'iPad Pro'],
        [planAndroidRuns, parseAndroidOptions, 'android', 'Pixel Tablet']
    ]) {
        const runs = plan(targeted);
        assert.equal(runs.length, 5);
        const special = runs.find(run => run.output.includes(`${platform}-`));
        const options = parse(special.args, ['en']);
        assert.equal(options.device, specialDevice);
        assert.equal(options.theme, platform === 'ios' ? 'dark' : 'light');
        assert.equal(new Set(runs.map(run => run.output)).size, runs.length);
    }
});

test('both platforms pass and validate structured notes', () => {
    const notes = [{ reference: 'John.3.16', text: "God's love" }];
    const customSet = { ...set, devices: ['Phone'], themes: ['dark'],
        screenshots: [{ name: 'notes', passage: 'John.3', notes }] };
    for (const [plan, parse] of [[planRuns, parseOptions], [planAndroidRuns, parseAndroidOptions]]) {
        const [run] = plan(customSet);
        const options = parse(run.args, ['en']);
        assert.deepEqual(options.notes, [{ verse: 16, text: "God's love" }]);
        assert.equal(options.scrollTo, 16);
        assert.throws(() => parse(plan({ ...customSet, screenshots: [{ ...customSet.screenshots[0],
            notes: [{ reference: 'John.4.1', text: 'Wrong chapter' }] }] })[0].args, ['en']), /not part/);
    }
});

test('both platforms pass and validate gallery scene options', () => {
    const screenshots = [
        { name: 'list', passage: 'John.3', scene: 'tagged-verses', tags: 'Love',
            assign: 'Love:John.3.16', listTag: 'Love' },
        { name: 'chart', passage: 'John.3', scene: 'search-chart', searchTerm: 'love' },
        { name: 'assistant', passage: 'John.3', scene: 'installation-assistant' }
    ];
    const customSet = { ...set, devices: ['Phone'], themes: ['light'], screenshots };
    for (const [plan, parse] of [[planRuns, parseOptions], [planAndroidRuns, parseAndroidOptions]]) {
        const options = plan(customSet).map(run => parse(run.args, ['en']));
        assert.deepEqual(options.map(option => option.scene), ['tagged-verses', 'search-chart', 'installation-assistant']);
        assert.equal(options[0].listTag, 'Love');
        assert.equal(options[1].searchTerm, 'love');
        for (const invalid of [
            ['--scene', 'unknown'], ['--scene', 'tagged-verses'], ['--scene', 'search-chart'],
            ['--list-tag', 'Love'], ['--search-term', 'love'],
            ['--scene', 'search-chart', '--search-term', 'love', '--tag-panel'],
            ['--scene', 'search-chart', '--search-term', 'love', '--tags', 'Love'],
            ['--scene', 'installation-assistant', '--scroll-to', 'John.3.16']
        ]) assert.throws(() => parse(['--passage', 'John.3', ...invalid], ['en']));
    }
});

test('both platforms reject invalid screenshot targeting', () => {
    for (const plan of [planRuns, planAndroidRuns]) {
        for (const invalid of [{ platforms: ['desktop'] }, { devices: [] }, { themes: ['sepia'] }, { devices: 'Phone' }]) {
            assert.throws(() => plan({ ...set, screenshots: [{ name: 'invalid', passage: 'John.3', ...invalid }] }), /invalid/);
        }
    }
});

test('both platforms reject empty plans and duplicate output names', () => {
    for (const plan of [planRuns, planAndroidRuns]) {
        assert.throws(() => plan({ ...set, screenshots: [{ name: 'missing', passage: 'John.3', devices: ['Missing'] }] }),
            /No screenshots match/);
        const duplicate = { name: 'same', passage: 'John.3' };
        assert.throws(() => plan({ ...set, screenshots: [duplicate, duplicate] }), /Duplicate screenshot output/);
    }
});

test('rejects unsafe names and empty lists', () => {
    assert.throws(() => planRuns({ ...set, screenshots: [{ name: '../x', passage: 'John.3' }] }), /Invalid screenshot name/);
    assert.throws(() => planRuns({ ...set, devices: [] }), /devices/);
});
