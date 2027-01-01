const { chapterFixture, annotationsFixture } = require('../scenarios.json');

async function findExisting(driver, selector, timeoutMs = 60000) {
    await driver.waitUntil(async () => {
        const element = await driver.$(selector);
        return await element.isExisting();
    }, { timeout: timeoutMs, timeoutMsg: `Timed out waiting for ${selector}` });
    return await driver.$(selector);
}

async function checkChapter(driver) {
    const text = await findExisting(driver, '.verse-box[abs-verse-nr="1"] .first-bible-text', 120000);
    const verseText = await text.getText();
    if (!verseText.includes(chapterFixture.verseText)) {
        throw new Error(`Unexpected John 1:1 text: ${verseText}`);
    }
}

async function checkAnnotations(driver) {
    for (const tag of annotationsFixture.tags) {
        for (const verse of tag.verses) {
            const selector = `.verse-box[abs-verse-nr="${verse}"] .tag-box .tag`;
            await findExisting(driver, selector);
            const elements = await driver.$$(selector);
            const titles = [];
            for (const element of elements) titles.push(await element.getText());
            if (!titles.includes(tag.title)) {
                throw new Error(`Missing tag ${tag.title} on John 1:${verse}; found ${JSON.stringify(titles)}`);
            }
        }
    }

    for (const note of annotationsFixture.notes) {
        const element = await findExisting(driver, `.verse-box[abs-verse-nr="${note.verse}"] .verse-notes-text`);
        const text = await element.getText();
        if (!text.includes(note.text)) throw new Error(`Missing note ${note.text} on John 1:${note.verse}`);
    }
}

async function checkChapterAndAnnotations(driver) {
    await checkChapter(driver);
    await checkAnnotations(driver);
}

module.exports = { findExisting, checkChapter, checkAnnotations, checkChapterAndAnnotations };