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

const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');

function screenshotSetForPlatform(set, platform) {
    return Array.isArray(set.devices) ? set : { ...set, devices: set.devices?.[platform] };
}

function resolveScreenshot(shot, device) {
    const overrides = shot.deviceOverrides?.[device] || {};
    return {
        ...shot,
        ...overrides,
        tags: [overrides.tags ?? shot.tags, overrides.additionalTags].filter(Boolean).join(','),
        assign: [overrides.assign ?? shot.assign, overrides.additionalAssign].filter(Boolean).join(';')
    };
}

function includesScreenshot(shot, platform, device, theme) {
    for (const [field, allowed] of [
        ['platforms', ['ios', 'android']], ['devices', null], ['themes', ['light', 'dark']]
    ]) {
        const values = shot[field];
        if (values === undefined) continue;
        if (!Array.isArray(values) || !values.length || values.some(value =>
            typeof value !== 'string' || !value.trim() || (allowed && !allowed.includes(value)))) {
            throw new Error(`Screenshot ${shot.name || '(unnamed)'}: invalid ${field}`);
        }
    }
    return (!shot.platforms || shot.platforms.includes(platform)) &&
        (!shot.devices || shot.devices.includes(device)) &&
        (!shot.themes || shot.themes.includes(theme));
}

function validateScreenshotRuns(runs, platform) {
    if (!runs.length) throw new Error(`No screenshots match the ${platform} set`);
    const outputs = new Set();
    for (const { output } of runs) {
        if (outputs.has(output)) throw new Error(`Duplicate screenshot output: ${output}`);
        outputs.add(output);
    }
    return runs;
}

function parseReference(reference, parts) {
    const match = /^([1-3]?[A-Za-z]+)\.([1-9]\d{0,2})(?:\.([1-9]\d{0,2}))?$/.exec(reference);
    if (!match || (match[3] !== undefined) !== (parts === 3)) {
        throw new Error(`Invalid OSIS reference "${reference}", expected e.g. ${parts === 3 ? 'John.3.16' : 'John.3'}`);
    }
    return { book: match[1], chapter: Number(match[2]), verse: match[3] && Number(match[3]) };
}

function parseNotes(notes, passage) {
    if (!Array.isArray(notes)) throw new Error('Notes must be an array');
    const seen = new Set();
    return notes.map(note => {
        if (!note || typeof note !== 'object' || typeof note.reference !== 'string' ||
            typeof note.text !== 'string' || !note.text.trim()) {
            throw new Error('Each note must have a reference and non-empty text');
        }
        const reference = parseReference(note.reference, 3);
        if (reference.book !== passage.book || reference.chapter !== passage.chapter) {
            throw new Error(`${note.reference} is not part of ${passage.book}.${passage.chapter}`);
        }
        if (seen.has(reference.verse)) throw new Error(`Duplicate note for ${note.reference}`);
        seen.add(reference.verse);
        return { verse: reference.verse, text: note.text };
    });
}

function parseOptions(argv, availableLocales, platform = 'ios', root = path.resolve(__dirname, '../..')) {
    const string = fallback => ({ type: 'string', ...(fallback !== undefined && { default: fallback }) });
    const defaults = platform === 'android'
        ? { device: 'Pixel 9', outputDirectory: 'smoke-test-output/screenshots' }
        : { device: 'iPhone 17', outputDirectory: 'smoke-test-output/screenshots' };
    const { values } = parseArgs({
        args: argv,
        allowNegative: true,
        options: {
            passage: string(), tags: string(''), assign: string(''), notes: string('[]'), scene: string('passage'),
            'list-tag': string(), 'search-term': string(), device: string(defaults.device), runtime: string(),
            orientation: string(),
            locale: string('en'), translation: string('KJV'), 'translation-language': string('English'),
            repository: string('CrossWire'),
            theme: string('light'), 'status-bar': string('clean'), 'scroll-to': string(), output: string(),
            'red-letters': { type: 'boolean', default: true },
            'tag-panel': { type: 'boolean', default: false }, 'selected-verse': string(),
            'skip-build': { type: 'boolean', default: false },
            reset: { type: 'boolean', default: false }, help: { type: 'boolean', default: false }
        }
    });
    if (values.help) return { help: true };
    if (!values.passage) throw new Error('--passage is required');

    const passage = parseReference(values.passage, 2);
    let noteFixtures;
    try {
        noteFixtures = JSON.parse(values.notes);
    } catch (error) {
        throw new Error(`Invalid --notes JSON: ${error.message}`);
    }
    const notes = parseNotes(noteFixtures, passage);
    const inPassage = text => {
        const reference = parseReference(text, 3);
        if (reference.book !== passage.book || reference.chapter !== passage.chapter) {
            throw new Error(`${text} is not part of ${values.passage}`);
        }
        return reference.verse;
    };
    const list = (text, separator) => text.split(separator).map(item => item.trim()).filter(Boolean);

    const assignments = [];
    for (const entry of list(values.assign, ';')) {
        const separator = entry.lastIndexOf(':');
        const tag = entry.slice(0, separator).trim();
        if (separator < 0 || !tag) throw new Error(`Invalid assignment "${entry}", expected Tag:John.3.16`);
        for (const reference of list(entry.slice(separator + 1), ',')) {
            assignments.push({ tag, verse: inPassage(reference) });
        }
    }
    const listedTags = list(values.tags, ',');
    const unknown = listedTags.length && assignments.find(({ tag }) => !listedTags.includes(tag));
    if (unknown) throw new Error(`Assigned tag "${unknown.tag}" is missing from --tags`);
    const tags = [...new Set(listedTags.length ? listedTags : assignments.map(({ tag }) => tag))];

    if (!['passage', 'tagged-verses', 'search-chart', 'installation-assistant'].includes(values.scene)) {
        throw new Error(`Unknown screenshot scene "${values.scene}"`);
    }
    if (values.scene === 'tagged-verses') {
        if (!values['list-tag'] || !assignments.some(({ tag }) => tag === values['list-tag'])) {
            throw new Error('--list-tag must identify an assigned tag');
        }
    } else if (values['list-tag'] !== undefined) {
        throw new Error('--list-tag is only valid for tagged-verses');
    }
    if (values.scene === 'search-chart') {
        if (!values['search-term']?.trim()) throw new Error('--search-term is required for search-chart');
    } else if (values['search-term'] !== undefined) {
        throw new Error('--search-term is only valid for search-chart');
    }
    if (notes.length && values.scene !== 'passage') throw new Error('--notes is only valid for passage');
    if (values.scene !== 'passage' && (values['tag-panel'] || values['selected-verse'] !== undefined ||
        values['scroll-to'] !== undefined)) {
        throw new Error(`${values.scene} cannot verify --selected-verse, --tag-panel or --scroll-to in its final view`);
    }
    if (['search-chart', 'installation-assistant'].includes(values.scene) && (tags.length || assignments.length)) {
        throw new Error(`${values.scene} cannot verify passage tags or assignments`);
    }

    if (!availableLocales.includes(values.locale)) {
        throw new Error(`Unknown locale "${values.locale}", available: ${availableLocales.join(', ')}`);
    }
    if (!/^[A-Za-z0-9_]+$/.test(values.translation)) throw new Error('Invalid translation code');
    if (!['light', 'dark'].includes(values.theme)) throw new Error('--theme must be light or dark');
    if (!['clean', 'default'].includes(values['status-bar'])) throw new Error('--status-bar must be clean or default');
    const tablet = platform === 'android' ? /\btablet\b/i.test(values.device) : /^iPad\b/i.test(values.device);
    const orientation = values.orientation || (tablet ? 'landscape' : 'portrait');
    if (!['portrait', 'landscape'].includes(orientation)) throw new Error('--orientation must be portrait or landscape');

    return {
        passage, tags, assignments, notes, scene: values.scene,
        listTag: values['list-tag'], searchTerm: values['search-term'],
        scrollTo: values['scroll-to'] ? inPassage(values['scroll-to']) : assignments[0]?.verse ?? notes[0]?.verse,
        selectedVerse: values['selected-verse'] ? inPassage(values['selected-verse']) : null,
        device: values.device,
        orientation,
        runtime: values.runtime,
        locale: values.locale,
        translation: values.translation,
        translationLanguage: values['translation-language'],
        repository: values.repository,
        theme: values.theme,
        redLetters: values['red-letters'],
        cleanStatusBar: values['status-bar'] === 'clean',
        tagPanel: values['tag-panel'],
        skipBuild: values['skip-build'],
        reset: values.reset,
        output: path.resolve(values.output || path.join(root, defaults.outputDirectory, `${values.passage}.png`))
    };
}

function parseRenderedChapter(html, book, chapter) {
    const verses = [];
    for (const segment of html.split('abs-verse-nr="').slice(1)) {
        const absolute = /^(\d+)"/.exec(segment);
        const anchor = new RegExp(`name="[^"]* ${book} (\\d+):(\\d+)"`).exec(segment);
        const label = /class="verse-reference-content"[^>]*>([^<]+)</.exec(segment);
        if (!absolute || !anchor || !label || Number(anchor[1]) !== chapter) continue;
        const fullName = /name="([^"]+)"/.exec(segment);
        verses.push({ verse: Number(anchor[2]), absolute: Number(absolute[1]), label: label[1].trim(), anchor: fullName?.[1] || null });
    }
    return verses;
}

function parseBookTitle(menuHtml, book) {
    for (const [, attributes, title] of (menuHtml || '').matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)) {
        if (/\shref="([^"]*)"/.exec(attributes)?.[1] !== book) continue;
        return { title: title.trim(), reference: /\sbook-name="([^"]*)"/.exec(attributes)?.[1] };
    }
    return null;
}

function sqlString(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

function addSelectedVerseClasses(cachedText, absoluteVerseNumber) {
    if (!cachedText || !absoluteVerseNumber) return cachedText;
    return cachedText.replace(
        new RegExp(`(<div\\b[^>]*\\bverse-nr-${absoluteVerseNumber}\\b[^>]*>[\\s\\S]*?<div\\s+class="verse-text-container)([^"]*)(")`),
        (match, prefix, existingClasses, quote) => {
            const classes = new Set(existingClasses.trim().split(/\s+/).filter(Boolean));
            classes.add('ui-selected');
            classes.add('ui-selectee');
            return `${prefix} ${Array.from(classes).join(' ')}${quote}`;
        }
    );
}

function hasSelectedVerseClass(cachedText, absoluteVerseNumber) {
    if (!cachedText || !absoluteVerseNumber) return false;
    const verseBox = new RegExp(`<div\\b[^>]*\\bverse-nr-${absoluteVerseNumber}\\b[^>]*>`, 's').exec(cachedText);
    if (!verseBox) return false;
    const remainingHtml = cachedText.slice(verseBox.index + verseBox[0].length);
    const nextVerse = /<div\b[^>]*\bverse-nr-\d+\b/.exec(remainingHtml);
    const verseHtml = nextVerse ? remainingHtml.slice(0, nextVerse.index) : remainingHtml;
    return /<div\s+class="verse-text-container[^"]*\bui-selected\b[^"]*"/.test(verseHtml);
}

function getPngDimensions(image) {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (image.length < 24 || !image.subarray(0, 8).equals(signature)) {
        throw new Error('The captured screenshot is not a valid PNG');
    }
    return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

function buildSeedSql(passage, tags, assignments, verses, date = new Date(), notes = []) {
    const now = sqlString(date.toISOString().replace('T', ' ').replace('Z', ' +00:00'));
    const sql = ['BEGIN;', ...['VerseTags', 'TagGroupMembers', 'Tags', 'Notes', 'VerseReferences']
        .map(table => `DELETE FROM ${table};`)];
    tags.forEach((tag, index) => sql.push(
        `INSERT INTO Tags (id, title, createdAt, updatedAt) VALUES (${index + 1}, ${sqlString(tag)}, ${now}, ${now});`));
    const referenceIds = new Map();
    const links = new Set();
    for (const { verse } of [...assignments, ...notes]) {
        const rendered = verses.find(candidate => candidate.verse === verse);
        if (!rendered) throw new Error(`Verse ${passage.book}.${passage.chapter}.${verse} does not exist`);
        if (!referenceIds.has(verse)) {
            referenceIds.set(verse, referenceIds.size + 1);
            sql.push('INSERT INTO VerseReferences (id, bibleBookId, chapter, verseNr, absoluteVerseNrEng, absoluteVerseNrHeb) ' +
                `SELECT ${referenceIds.get(verse)}, id, ${passage.chapter}, ${verse}, ${rendered.absolute}, ${rendered.absolute} ` +
                `FROM BibleBooks WHERE shortTitle = ${sqlString(passage.book)};`);
        }
    }
    for (const { tag, verse } of assignments) {
        links.add(`(${referenceIds.get(verse)}, ${tags.indexOf(tag) + 1}, ${now}, ${now})`);
    }
    if (links.size) sql.push(`INSERT INTO VerseTags (verseReferenceId, tagId, createdAt, updatedAt) VALUES ${[...links].join(', ')};`);
    for (const { verse, text } of notes) {
        sql.push('INSERT INTO Notes (verseReferenceId, text, noteFileId, createdAt, updatedAt) ' +
            `VALUES (${referenceIds.get(verse)}, ${sqlString(text)}, NULL, ${now}, ${now});`);
    }
    sql.push('COMMIT;');
    return sql.join('\n');
}

function readJson(file, fallback) {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
}

module.exports = {
    screenshotSetForPlatform, resolveScreenshot, includesScreenshot, validateScreenshotRuns,
    parseReference, parseNotes, parseOptions, parseRenderedChapter, parseBookTitle, sqlString,
    addSelectedVerseClasses, hasSelectedVerseClass, getPngDimensions, buildSeedSql, readJson
};
