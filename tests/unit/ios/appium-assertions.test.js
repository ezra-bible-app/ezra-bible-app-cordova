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
        $$: async selector => annotationsFixture.tags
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
    const find = driver.$;
    driver.$ = async selector => {
        const element = await find(selector);
        if (selector.includes('first-bible-text')) element.getText = async () => 'Wrong text';
        return element;
    };
    await assert.rejects(checkChapterAndAnnotations(driver), /Unexpected John 1:1 text/);
});