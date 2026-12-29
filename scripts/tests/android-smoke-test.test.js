const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { checkTagsAndNotes } = require('../android-smoke-test.js');

function makeWebView({ missingTag = false, missingNote = false, failCreate = false } = {}) {
  const tags = {};
  const notes = {};
  let nextId = 0;
  const ipcDb = {
    async createNewTag(title) {
      if (failCreate) return { success: false, exception: 'database error' };
      return { success: true, dbObject: { id: ++nextId, title } };
    },
    _ipcRenderer: {
      async call(channel, id, verses, versification, action) {
        assert.equal(channel, 'db_updateTagsOnVerses');
        assert.equal(versification, 'ENGLISH');
        assert.equal(action, 'add');
        for (const verse of verses) {
          assert.equal(verse._bibleBookShortTitle, 'John');
          assert.equal(verse._chapter, 1);
          const key = `eng-john-${verse._absoluteVerseNr}`;
          (tags[key] ||= []).push({ tagId: id, tagTitle: [
            'Smoke test: Word', 'Smoke test: Life', 'Smoke test: Light'
          ][id - 1] });
        }
        return { success: true };
      }
    },
    async persistNote(text, verse, versification) {
      assert.equal(versification, 'ENGLISH');
      notes[`eng-john-${verse._absoluteVerseNr}`] = { text };
      return { success: true };
    },
    async getBibleBook(title) {
      assert.equal(title, 'John');
      return { id: 1 };
    },
    async getBookVerseTags(id, versification) {
      assert.equal(id, 1);
      assert.equal(versification, 'eng');
      if (missingTag) tags['eng-john-2'].pop();
      return tags;
    },
    async getVerseNotesByBook(id, versification) {
      assert.equal(id, 1);
      assert.equal(versification, 'eng');
      if (missingNote) delete notes['eng-john-3'];
      return notes;
    }
  };
  return { evaluate: expression => vm.runInNewContext(expression, { ipcDb }) };
}

test('creates and reads back tags and notes on multiple verses', async () => {
  await checkTagsAndNotes(makeWebView());
});

test('fails when creating a tag fails', async () => {
  await assert.rejects(checkTagsAndNotes(makeWebView({ failCreate: true })), /Could not create tag/);
});

test('fails when an assignment or note is missing on readback', async () => {
  await assert.rejects(checkTagsAndNotes(makeWebView({ missingTag: true })), /Missing tag/);
  await assert.rejects(checkTagsAndNotes(makeWebView({ missingNote: true })), /Missing note/);
});
