const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const {
  checkTagsAndNotes, showTagsAndNotes, dismissLauncherAnr, checkPrivacyAfterRelaunch, checkChapter,
  checkAnnotationsAfterRelaunch, wasKilledByFontProvider, startAppWithFontProviderRetry
} = require('../../android/smoke-test.js');
const { chapterFixture, annotationsFixture } = require('../../scenarios.json');

const providerDeath = 'I ActivityManager: Killing 5787:net.ezrabibleapp.cordova/u0a192 (adj 0): ' +
  'depends on provider com.google.android.gms/.fonts.provider.FontsProvider in dying proc com.google.android.gms.persistent (adj -10000)';

test('only identifies a font-provider kill after the current startup marker', () => {
  assert.equal(wasKilledByFontProvider(`marker-1\n${providerDeath}`, 'marker-1'), true);
  assert.equal(wasKilledByFontProvider(`${providerDeath}\nmarker-2`, 'marker-2'), false);
  assert.equal(wasKilledByFontProvider(providerDeath, 'missing'), false);
  assert.equal(wasKilledByFontProvider(`marker-1\n${providerDeath.replace('net.ezrabibleapp.cordova', 'other.app')}`, 'marker-1'), false);
  assert.equal(wasKilledByFontProvider(`marker-1\n${providerDeath.replace('FontsProvider', 'OtherProvider')}`, 'marker-1'), false);
});

test('retries one provider-killed startup, but not unrelated failures', async () => {
  let attempts = 0;
  const failure = new Error('process disappeared');
  const mark = attempt => `marker-${attempt}`;
  const result = await startAppWithFontProviderRetry(async () => {
    if (++attempts === 1) throw failure;
    return 'ready';
  }, mark, () => `marker-1\n${providerDeath}`);
  assert.equal(result, 'ready');
  assert.equal(attempts, 2);

  attempts = 0;
  await assert.rejects(startAppWithFontProviderRetry(async () => {
    attempts++;
    throw failure;
  }, mark, () => 'marker-1\nunrelated failure'), error => error === failure);
  assert.equal(attempts, 1);

  attempts = 0;
  await assert.rejects(startAppWithFontProviderRetry(async () => {
    attempts++;
    throw failure;
  }, mark, () => `marker-1\n${providerDeath}`), error => error === failure);
  assert.equal(attempts, 2);
});

test('reports failure to read logs without losing the startup error', async () => {
  const error = new Error('process disappeared');
  await assert.rejects(startAppWithFontProviderRetry(async () => { throw error; },
    () => 'marker', () => { throw new Error('adb failed'); }),
  result => result.cause === error && /could not inspect Android log.*adb failed/.test(result.message));
});

test('loads and verifies the chapter defined in the shared fixture', async () => {
  const calls = [];
  const context = {
    app_controller: { text_controller: { loadBook: (...args) => calls.push(args) } },
    document: { querySelectorAll: () => [{ getClientRects: () => [1], innerText: chapterFixture.verseText }] }
  };
  await checkChapter({
    evaluate: async expression => vm.runInNewContext(expression, context),
    waitFor: async (description, expression) => {
      assert.equal(vm.runInNewContext(expression, context), true);
      context.document.querySelectorAll = () => [{ getClientRects: () => [1], innerText: 'wrong verse' }];
      assert.equal(vm.runInNewContext(expression, context), false);
    }
  });
  assert.deepEqual(calls, [[chapterFixture.book, chapterFixture.book, chapterFixture.book, true, chapterFixture.chapter]]);
});

test('requires privacy settings to remain saved and the dialog to stay closed after relaunch', async () => {
  const state = { confirmed: true, crashReports: false, privacyVisible: false };
  const webView = { waitFor: async () => true, evaluate: async () => state };
  await checkPrivacyAfterRelaunch(webView);
  state.confirmed = false;
  await assert.rejects(checkPrivacyAfterRelaunch(webView), /Privacy settings did not persist/);
  state.confirmed = true;
  state.privacyVisible = true;
  await assert.rejects(checkPrivacyAfterRelaunch(webView), /Privacy settings did not persist/);
  state.privacyVisible = false;
  state.crashReports = true;
  await assert.rejects(checkPrivacyAfterRelaunch(webView), /Privacy settings did not persist/);
});

test('rechecks the chapter and annotations after relaunch and propagates missing content', async () => {
  const checks = [];
  const webView = {
    evaluate: async expression => {
      assert.doesNotMatch(expression, /createNewTag|persistNote|db_updateTagsOnVerses/);
    },
    waitFor: async description => { checks.push(description); }
  };
  await checkAnnotationsAfterRelaunch(webView);
  assert.deepEqual(checks, ['John 1 to be displayed', 'tags and notes to be displayed on John 1']);
  webView.waitFor = async description => {
    if (description === 'tags and notes to be displayed on John 1') throw new Error('annotations missing');
  };
  await assert.rejects(checkAnnotationsAfterRelaunch(webView), /annotations missing/);
});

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
          (tags[key] ||= []).push({ tagId: id, tagTitle: annotationsFixture.tags[id - 1].title });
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

test('enables tags and notes, reloads the book and checks rendered content', async () => {
  const calls = [];
  const boxes = [1, 2, 3].map(verse => ({
    tags: annotationsFixture.tags.filter(tag => tag.verses.includes(verse)).map(tag => tag.title),
    note: annotationsFixture.notes.find(note => note.verse === verse)?.text
  })).map(({ tags, note }) => ({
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

test('dismisses only the focused Pixel Launcher ANR and preserves the original first', async () => {
  const calls = [];
  let dismissed = false;
  const adb = args => {
    calls.push(args);
    if (args[1] === 'dumpsys') {
      return dismissed ? 'mCurrentFocus=Window{u0 net.ezrabibleapp.cordova}' :
        'mCurrentFocus=Window{u0 Application Not Responding: com.google.android.apps.nexuslauncher}';
    }
    if (args[1] === 'cat') {
      return '<hierarchy><node bounds="[100,200][500,300]" resource-id="android:id/aerr_close" /></hierarchy>';
    }
    if (args[1] === 'input') dismissed = true;
    return '';
  };
  assert.equal(await dismissLauncherAnr(adb, () => calls.push(['preserve'])), true);
  const preserve = calls.findIndex(args => args[0] === 'preserve');
  const tap = calls.findIndex(args => args[1] === 'input');
  assert.ok(preserve >= 0 && preserve < tap);
  assert.deepEqual(calls[tap], ['shell', 'input', 'tap', '300', '250']);
  assert.ok(calls.some(args => args[1] === 'rm'));
});

test('does not dismiss another app ANR', async () => {
  const calls = [];
  const adb = args => {
    calls.push(args);
    return 'mCurrentFocus=Window{u0 Application Not Responding: net.ezrabibleapp.cordova}';
  };
  assert.equal(await dismissLauncherAnr(adb, () => assert.fail('must not preserve')), false);
  assert.equal(calls.length, 1);
});

test('does not tap when the launcher ANR close button cannot be identified', async () => {
  const calls = [];
  const adb = args => {
    calls.push(args);
    if (args[1] === 'dumpsys') return 'mCurrentFocus=Window{u0 Application Not Responding: com.google.android.apps.nexuslauncher}';
    if (args[1] === 'cat') return '<hierarchy><node resource-id="android:id/aerr_wait" /></hierarchy>';
    return '';
  };
  await assert.rejects(dismissLauncherAnr(adb, () => assert.fail('must not preserve')), /close button/);
  assert.ok(calls.some(args => args[1] === 'rm'));
  assert.ok(!calls.some(args => args[1] === 'input'));
});
