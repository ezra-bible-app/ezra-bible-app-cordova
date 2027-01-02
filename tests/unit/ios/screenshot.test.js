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
const {
    parseOptions, parseRenderedChapter, parseBookTitle, buildSeedSql, addSelectedVerseClasses,
    hasSelectedVerseClass, getPngDimensions, screenshotSimulatorPrefix, screenshotLogDirectory, renderCacheKey,
    cachedRender, scenePlan
} = require('../../../scripts/ios/screenshot');

const locales = ['en', 'de'];
const args = ['--passage', 'John.3', '--tags', 'Love,Salvation',
    '--assign', 'Love:John.3.16;Salvation:John.3.16,John.3.17'];

test('keeps logs for each screenshot separate', () => {
    assert.equal(screenshotLogDirectory('/tmp/screens/phone-light.png'), '/tmp/screens/phone-light-logs');
    assert.notEqual(screenshotLogDirectory('/tmp/screens/phone-light.png'),
        screenshotLogDirectory('/tmp/screens/phone-dark.png'));
});

test('shares rendered chapters only across compatible screenshot variants', () => {
    const options = parseOptions(args, locales);
    assert.equal(renderCacheKey(options), renderCacheKey({ ...options, theme: 'dark', output: '/tmp/other.png' }));
    for (const change of [
        { device: 'iPad Pro 13-inch (M5)' }, { runtime: '26.2' }, { orientation: 'landscape' },
        { locale: 'de' }, { translation: 'NASB' }, { translationLanguage: 'German' },
        { repository: 'other' }, { passage: { book: 'John', chapter: 4 } }, { redLetters: false },
        { tags: ['Other'] }, { assignments: [] }, { notes: [{ verse: 16, text: 'Note' }] },
        { scrollTo: 17 }, { selectedVerse: 16 }, { tagPanel: true },
        { scene: 'tagged-verses' }, { listTag: 'Love' }, { searchTerm: 'love' }
    ]) {
        assert.notEqual(renderCacheKey(options), renderCacheKey({ ...options, ...change }));
    }
});

test('rejects missing or invalid rendered chapter cache entries', () => {
    const options = parseOptions(args, locales);
    const html = '<div abs-verse-nr="91"><a name="verse-list-tabs-1-1 John 3:16"></a>' +
        '<div class="verse-reference-content">3:16</div></div>';
    const cache = { tabConfiguration: [{ cachedText: html }] };
    const entries = { [renderCacheKey(options)]: cache };
    assert.equal(cachedRender(entries, { ...options, theme: 'dark' }), cache);
    assert.equal(cachedRender(entries, { ...options, locale: 'de' }), null);
    assert.equal(cachedRender({ [renderCacheKey(options)]: { tabConfiguration: [{ cachedText: '' }] } }, options), null);
    assert.equal(cachedRender({}, options), null);
});

test('routes each scene to its own XCTest and isolates the installation assistant', () => {
    const passage = parseOptions(['--passage', 'John.3'], locales);
    assert.deepEqual(scenePlan(passage), { isolated: false, test: 'testCapture' });
    const tagged = parseOptions([...args, '--scene', 'tagged-verses', '--list-tag', 'Love'], locales);
    assert.deepEqual(scenePlan(tagged), { isolated: false, test: 'testTaggedVerses' });
    const search = parseOptions(['--passage', 'John.3', '--scene', 'search-chart', '--search-term', 'love'], locales);
    assert.deepEqual(scenePlan(search), { isolated: false, test: 'testSearchChart' });
    const assistant = parseOptions(['--passage', 'John.3', '--scene', 'installation-assistant'], locales);
    assert.deepEqual(scenePlan(assistant), { isolated: true, test: 'testInstallationAssistant' });
});

test('rejects scene options whose requested assertions cannot be checked', () => {
    const tagged = parseOptions([...args, '--scene', 'tagged-verses', '--list-tag', 'Love'], locales);
    for (const change of [{ locale: 'de' }, { selectedVerse: 16 }, { tagPanel: true }]) {
        assert.throws(() => scenePlan({ ...tagged, ...change }), /cannot verify|requires --locale/);
    }
    assert.throws(() => scenePlan(tagged, ['--scroll-to=John.3.16']), /cannot verify/);
    const passage = parseOptions(args, locales);
    for (const scene of ['installation-assistant', 'search-chart']) {
        assert.throws(() => scenePlan({ ...passage, scene }), /cannot verify passage/);
    }
});

test('isolates CI Simulator names without changing local names', () => {
    assert.equal(screenshotSimulatorPrefix(''), 'Ezra screenshots ');
    assert.equal(screenshotSimulatorPrefix('ci-123-1'), 'Ezra CI screenshots ci-123-1 ');
    assert.throws(() => screenshotSimulatorPrefix('../other'), /Invalid screenshot Simulator namespace/);
});

test('parses passage, tags and assignments', () => {
    const options = parseOptions(args, locales);
    assert.deepEqual(options.tags, ['Love', 'Salvation']);
    assert.deepEqual(options.assignments, [
        { tag: 'Love', verse: 16 }, { tag: 'Salvation', verse: 16 }, { tag: 'Salvation', verse: 17 }
    ]);
    assert.equal(options.scrollTo, 16);
    assert.equal(options.redLetters, true);
    assert.equal(parseOptions([...args, '--no-red-letters'], locales).redLetters, false);
    assert.equal(options.orientation, 'portrait');
    assert.equal(parseOptions([...args, '--device', 'iPad Pro 13-inch (M5)'], locales).orientation, 'landscape');
    assert.equal(parseOptions([...args, '--device', 'iPad Pro 13-inch (M5)', '--orientation', 'portrait'], locales).orientation, 'portrait');
});

test('rejects invalid options', () => {
    const invalid = [
        [],
        ['--passage', 'John'],
        ['--passage', 'John.3', '--assign', 'Love:John.4.1'],
        ['--passage', 'John.3', '--tags', 'Love', '--assign', 'Hope:John.3.1'],
        ['--passage', 'John.3', '--locale', 'xx'],
        ['--passage', 'John.3', '--translation', 'KJV; rm'],
        ['--passage', 'John.3', '--theme', 'blue'],
        ['--passage', 'John.3', '--orientation', 'diagonal']
    ];
    for (const argv of invalid) assert.throws(() => parseOptions(argv, locales), Error, argv.join(' '));
});

test('reads verses and book titles from the app cache', () => {
    const html = '<div class="verse-box" abs-verse-nr="91" verse-bible-book-short="John">' +
        '<a class="nav" name="verse-list-tabs-1-1 John 3:16"></a>' +
        '<div class="verse-reference-content">3,16</div></div>';
    assert.deepEqual(parseRenderedChapter(html, 'John', 3), [{ verse: 16, absolute: 91, label: '3,16', anchor: 'verse-list-tabs-1-1 John 3:16' }]);
    assert.deepEqual(parseBookTitle('<a href="John" book-name="John">Johannes</a>', 'John'),
        { title: 'Johannes', reference: 'John' });
});

test('adds selection classes to cached verse HTML', () => {
    const html = '<div class="verse-box verse-nr-91"><div class="verse-text-container"></div></div>';
    assert.match(addSelectedVerseClasses(html, 91), /class="verse-text-container ui-selected ui-selectee"/);

    const selectableHtml = '<div class="verse-box verse-nr-91"><div class="verse-text-container ui-selectee"></div></div>';
    assert.match(addSelectedVerseClasses(selectableHtml, 91), /class="verse-text-container ui-selectee ui-selected"/);
});

test('detects selection only in the requested cached verse', () => {
    const html = '<div class="verse-box verse-nr-91"><div class="verse-text-container ui-selected"></div></div>' +
        '<div class="verse-box verse-nr-92"><div class="verse-text-container"></div></div>';
    assert.equal(hasSelectedVerseClass(html, 91), true);
    assert.equal(hasSelectedVerseClass(html, 92), false);
});

test('reads the captured PNG orientation from its dimensions', () => {
    const png = Buffer.alloc(24);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.writeUInt32BE(2752, 16);
    png.writeUInt32BE(2064, 20);
    assert.deepEqual(getPngDimensions(png), { width: 2752, height: 2064 });
    assert.throws(() => getPngDimensions(Buffer.alloc(24)), /not a valid PNG/);
});

test('escapes tag titles and shares one reference per verse', () => {
    const passage = { book: 'John', chapter: 3 };
    const sql = buildSeedSql(passage, ["God's love", 'Salvation'],
        [{ tag: "God's love", verse: 16 }, { tag: 'Salvation', verse: 16 }],
        [{ verse: 16, absolute: 91 }]);
    assert.match(sql, /'God''s love'/);
    assert.equal(sql.match(/INSERT INTO VerseReferences/g).length, 1);
    assert.throws(() => buildSeedSql(passage, ['Love'], [{ tag: 'Love', verse: 99 }], []), /does not exist/);
});

test('shared seeder creates note-only references and reuses tagged references', () => {
    const { buildSeedSql: buildSharedSeedSql } = require('../../../scripts/shared/screenshot');
    const passage = { book: 'John', chapter: 3 };
    const sql = buildSharedSeedSql(passage, ['Love'], [{ tag: 'Love', verse: 16 }],
        [{ verse: 16, absolute: 91 }, { verse: 17, absolute: 92 }], new Date('2027-01-02T00:00:00Z'),
        [{ verse: 16, text: "God's love" }, { verse: 17, text: 'A second note' }]);
    assert.equal(sql.match(/INSERT INTO VerseReferences/g).length, 2);
    assert.match(sql, /VALUES \(1, 'God''s love', NULL,/);
    assert.match(sql, /VALUES \(2, 'A second note', NULL,/);
    assert.throws(() => buildSharedSeedSql(passage, [], [], [], new Date(),
        [{ verse: 99, text: 'Missing' }]), /does not exist/);
});

test('validates structured notes for the selected chapter', () => {
    const { parseNotes } = require('../../../scripts/shared/screenshot');
    const passage = { book: 'John', chapter: 3 };
    assert.deepEqual(parseNotes([{ reference: 'John.3.16', text: "God's love" }], passage),
        [{ verse: 16, text: "God's love" }]);
    for (const invalid of [null, {}, [{ reference: 'John.4.1', text: 'Wrong chapter' }],
        [{ reference: 'John.3.16', text: ' ' }],
        [{ reference: 'John.3.16', text: 'One' }, { reference: 'John.3.16', text: 'Two' }]]) {
        assert.throws(() => parseNotes(invalid, passage));
    }
});
