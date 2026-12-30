const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkTagsAndNotes, showTagsAndNotes, findAppBundle } = require('../../ios/smoke-test.js');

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

test('iOS creates and reads back tags and notes on multiple verses', async () => {
  await checkTagsAndNotes(makeWebView());
});

test('iOS fails when creating a tag fails', async () => {
  await assert.rejects(checkTagsAndNotes(makeWebView({ failCreate: true })), /Could not create tag/);
});

test('iOS fails when an assignment or note is missing on readback', async () => {
  await assert.rejects(checkTagsAndNotes(makeWebView({ missingTag: true })), /Missing tag/);
  await assert.rejects(checkTagsAndNotes(makeWebView({ missingNote: true })), /Missing note/);
});

test('iOS enables tags and notes, reloads the book and checks rendered content', async () => {
  const calls = [];
  const boxes = [
    { tags: ['Smoke test: Word'], note: 'Smoke test note on John 1:1' },
    { tags: ['Smoke test: Word', 'Smoke test: Life'] },
    { tags: ['Smoke test: Life', 'Smoke test: Light'], note: 'Smoke test note on John 1:3' }
  ].map(({ tags, note }) => ({
    querySelectorAll: () => tags.map(innerText => ({ innerText, getClientRects: () => [1] })),
    querySelector: () => note ? { innerText: note, getClientRects: () => [1] } : null
  }));
  const context = {
    ipcSettings: { set: async (key, value) => calls.push(['set', key, value]) },
    document: {
      getElementById: id => ({ setOptionChecked: async () => calls.push(['check', id]) }),
      querySelectorAll: selector => {
        const match = selector.match(/abs-verse-nr="(\d+)"/);
        return match ? [boxes[Number(match[1]) - 1]] : [];
      }
    },
    app_controller: {
      optionsMenu: {
        showOrHideVerseNotesBasedOnOption: () => calls.push(['showNotes']),
        showOrHideVerseTagsBasedOnOption: () => calls.push(['showTags'])
      },
      text_controller: {
        loadBook: async (...args) => { calls.push(['loadBook', ...args]); return true; }
      }
    }
  };
  const webView = {
    evaluate: expression => vm.runInNewContext(expression, context),
    waitFor: async (description, expression) => {
      assert.equal(description, 'tags and notes to be displayed on John 1');
      assert.equal(vm.runInNewContext(expression, context), true);
      boxes[0].querySelector = () => ({ innerText: 'wrong', getClientRects: () => [1] });
      assert.equal(vm.runInNewContext(expression, context), false);
      boxes[0].querySelector = () => ({ innerText: 'Smoke test note on John 1:1', getClientRects: () => [] });
      assert.equal(vm.runInNewContext(expression, context), false);
    }
  };
  await showTagsAndNotes(webView);
  assert.deepEqual(calls, [
    ['set', 'showNotes', true], ['set', 'showTags', true],
    ['check', 'showNotesOption'], ['check', 'showTagsOption'],
    ['showNotes'], ['showTags'], ['loadBook', 'John', 'John', 'John', true, 1]
  ]);
});

test('iOS app discovery accepts an app bundle with Info.plist', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-ios-app-'));
  const app = path.join(tempDir, 'Test.app');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'Info.plist'), '');

  assert.equal(findAppBundle(app), app);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('iOS app discovery rejects a directory without Info.plist', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-ios-app-'));
  const app = path.join(tempDir, 'Test.app');
  fs.mkdirSync(app);

  assert.equal(findAppBundle(app), null);
  fs.rmSync(tempDir, { recursive: true, force: true });
});
