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

const { chapterFixture, annotationsFixture } = require('../scenarios.json');

async function findExisting(driver, selector, timeoutMs = 60000) {
    await driver.waitUntil(async () => {
        const element = await driver.$(selector);
        return await element.isExisting();
    }, { timeout: timeoutMs, timeoutMsg: `Timed out waiting for ${selector}` });
    return await driver.$(selector);
}

async function checkChapter(driver) {
    const selector = '.verse-box[abs-verse-nr="1"] .first-bible-text';
    let observed = [];
    try {
        await driver.waitUntil(async () => {
            observed = [];
            for (const element of await driver.$$(selector)) {
                const text = await element.getText();
                observed.push(text);
                if (text.includes(chapterFixture.verseText)) return true;
            }
            return false;
        }, { timeout: 120000, timeoutMsg: 'Timed out waiting for visible John 1:1 text' });
    } catch (error) {
        throw new Error(`Expected visible John 1:1 text; last observed: ${JSON.stringify(observed)}; wait failed: ${error.message}`, { cause: error });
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