const assert = require('node:assert/strict');
const test = require('node:test');
const { buildSmokeSeedSql } = require('../../../scripts/ios/prepare-smoke');

test('buildSmokeSeedSql creates the iOS smoke tags, assignments and notes', () => {
    const sql = buildSmokeSeedSql(new Date('2027-01-01T00:00:00Z'));
    assert.match(sql, /INSERT INTO Tags \(id, title, bibleBookId/);
    assert.match(sql, /Smoke test: Word/);
    assert.match(sql, /Smoke test: Life/);
    assert.match(sql, /Smoke test: Light/);
    assert.match(sql, /Smoke test note on John 1:1/);
    assert.match(sql, /Smoke test note on John 1:3/);
    assert.doesNotMatch(sql, /26046|26047|26048/);
    assert.match(sql, /VALUES \(1, 43, 1, 1, 1, 1\)/);
    assert.match(sql, /VALUES \(2, 43, 1, 2, 2, 2\)/);
    assert.match(sql, /VALUES \(3, 43, 1, 3, 3, 3\)/);
});

test('iOS workflow caches and preseeds KJV smoke state', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const workflow = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/ios-smoke-test.yml'), 'utf8');
    assert.match(workflow, /Cache iOS smoke KJV module/);
    assert.match(workflow, /Preseed iOS smoke fixture/);
    assert.match(workflow, /prepare-smoke\.js/);
    assert.match(workflow, /ezra-smoke-kjv/);
});

test('buildSmokeChapterHtml includes fixture tags and notes', () => {
    const { buildSmokeChapterHtml } = require('../../../scripts/ios/prepare-smoke');
    const html = buildSmokeChapterHtml();
    assert.match(html, /Smoke test: Word/);
    assert.match(html, /Smoke test: Life/);
    assert.match(html, /Smoke test: Light/);
    assert.match(html, /Smoke test note on John 1:1/);
    assert.match(html, /Smoke test note on John 1:3/);
});

test('buildSmokeSeedSql clears stale annotation data', () => {
    const sql = buildSmokeSeedSql();
    for (const table of ['VerseTags', 'TagGroupMembers', 'Notes', 'VerseReferences', 'Tags']) {
        assert.match(sql, new RegExp(`DELETE FROM ${table};`));
    }
});

test('buildSmokeChapterHtml contains deterministic John 1 chapter text', () => {
    const { buildSmokeChapterHtml } = require('../../../scripts/ios/prepare-smoke');
    const html = buildSmokeChapterHtml();
    assert.match(html, /In the beginning was the Word/);
    assert.match(html, /abs-verse-nr="51"/);
    assert.equal((html.match(/class="verse-box/g) || []).length, 51);
});
