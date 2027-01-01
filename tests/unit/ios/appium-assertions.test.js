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
const { chapterFixture, annotationsFixture } = require('../../scenarios.json');
const { checkChapterAndAnnotations } = require('../../shared/appium-assertions');

function fixtureDriver(missingTag = '') {
    return {
        waitUntil: async callback => assert.equal(await callback(), true),
        $: async selector => ({
            isExisting: async () => true,
            getText: async () => selector.includes('first-bible-text') ? chapterFixture.verseText :
                annotationsFixture.notes.find(note => selector.includes(`"${note.verse}"`))?.text || ''
        }),
        $$: async selector => selector.includes('first-bible-text') ?
            [{ getText: async () => chapterFixture.verseText }] :
            annotationsFixture.tags
                .filter(tag => tag.title !== missingTag && tag.verses.some(verse => selector.includes(`"${verse}"`)))
                .map(tag => ({ getText: async () => tag.title }))
    };
}

test('Appium assertions validate shared chapter, tags and notes', async () => {
    await checkChapterAndAnnotations(fixtureDriver());
});

test('Appium assertions reject a missing tag', async () => {
    await assert.rejects(checkChapterAndAnnotations(fixtureDriver(annotationsFixture.tags[0].title)), /Missing tag/);
});

test('Appium assertions reject a missing note', async () => {
    const driver = fixtureDriver();
    const find = driver.$;
    driver.$ = async selector => {
        const element = await find(selector);
        if (selector.includes('verse-notes-text')) element.getText = async () => '';
        return element;
    };
    await assert.rejects(checkChapterAndAnnotations(driver), /Missing note/);
});

test('Appium assertions reject the wrong chapter text', async () => {
    const driver = fixtureDriver();
    const findAll = driver.$$;
    driver.$$ = async selector => selector.includes('first-bible-text') ?
        [{ getText: async () => 'Wrong text' }] : findAll(selector);
    await assert.rejects(checkChapterAndAnnotations(driver), /Wrong text/);
});

test('Appium chapter assertion waits for a visible matching verse', async () => {
    const driver = fixtureDriver();
    const findAll = driver.$$;
    let attempts = 0;
    driver.waitUntil = async callback => {
        for (let attempt = 0; attempt < 3; attempt++) if (await callback()) return;
        throw new Error('timed out');
    };
    driver.$$ = async selector => {
        if (!selector.includes('first-bible-text')) return findAll(selector);
        attempts++;
        return [
            { getText: async () => '' },
            { getText: async () => attempts === 1 ? '' : chapterFixture.verseText }
        ];
    };
    await checkChapterAndAnnotations(driver);
    assert.equal(attempts, 2);
});

test('Appium chapter assertion reports the underlying WebDriver failure', async () => {
    const driver = fixtureDriver();
    const failure = new Error('unexpected alert open: {Alert text : }');
    driver.$$ = async () => { throw failure; };
    driver.waitUntil = async callback => callback();
    await assert.rejects(checkChapterAndAnnotations(driver), error =>
        error.cause === failure && error.message.includes(failure.message));
});