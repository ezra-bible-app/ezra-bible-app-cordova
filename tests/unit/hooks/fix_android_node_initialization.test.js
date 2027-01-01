const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const fix = require('../../../hooks/fix_android_node_initialization');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ezra-node-init-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'platforms/android/app/src/main/java/com/janeasystems/cdvnodejsmobile/NodeJS.java');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const source = `import java.io.IOException;
import java.util.concurrent.*;
public class NodeJS {
  private static Semaphore initSemaphore = new Semaphore(1);
  private static boolean initCompleted = false;
  private static IOException ioe = null;
  private static String LOGTAG = "test";
  private static int copies = 0;
  private static boolean fail;
  private static final CountDownLatch copying = new CountDownLatch(1);
  private static final CountDownLatch finish = new CountDownLatch(1);
  private boolean wasAPKUpdated() { return true; }
  private boolean isReset() { return false; }
  private void emptyTrash() {}
  private void copyNodeJSAssets() throws IOException {
    copies++;
    copying.countDown();
    try { finish.await(); } catch (InterruptedException e) { throw new IOException(e); }
    if (fail) throw new IOException("copy failed");
  }
  private static class Log { static void e(String tag, String message) {} }
${fix.fixture.originalInit}
${fix.fixture.originalWait}
  public static void main(String[] args) throws Exception {
    fail = args.length > 0;
    NodeJS first = new NodeJS(), recreated = new NodeJS();
    first.asyncInit();
    if (!copying.await(5, TimeUnit.SECONDS)) throw new AssertionError("copy did not start");
    recreated.asyncInit();
    CountDownLatch ready = new CountDownLatch(1);
    Thread engine = new Thread(() -> { recreated.waitForInit(); ready.countDown(); });
    engine.start();
    if (ready.await(200, TimeUnit.MILLISECONDS)) throw new AssertionError("engine started before extraction");
    finish.countDown();
    if (!ready.await(5, TimeUnit.SECONDS)) throw new AssertionError("engine never became ready");
    if (copies != 1) throw new AssertionError("extraction ran " + copies + " times");
    if ((ioe != null) != fail) throw new AssertionError("copy error was not propagated");
    recreated.asyncInit();
    if (copies != 1) throw new AssertionError("extraction restarted");
  }
}
`;
    fs.writeFileSync(file, source);
    return { file, context: { opts: { projectRoot: root, cordova: { platforms: ['android'] } } } };
}

test('patches Android initialization once and rejects unexpected plugin code', t => {
    const { file, context } = fixture(t);
    fix(context);
    const patched = fs.readFileSync(file, 'utf8');
    assert.match(patched, /synchronized \(NodeJS\.class\)/);
    assert.doesNotMatch(patched, /initCompleted/);
    fix(context);
    assert.equal(fs.readFileSync(file, 'utf8'), patched);
    fs.writeFileSync(file, 'unexpected source');
    assert.throws(() => fix(context), /Unexpected plugin source/);
    fix({ opts: { cordova: { platforms: ['ios'] } } });
});

test('activity recreation waits for a single extraction and propagates errors', t => {
    const javac = spawnSync('javac', ['-version'], { encoding: 'utf8' });
    if (javac.error?.code === 'ENOENT') return t.skip('javac is not installed');
    assert.equal(javac.status, 0, javac.stderr);
    const { file, context } = fixture(t);
    fix(context);
    const directory = path.dirname(file);
    const compile = spawnSync('javac', [file], { encoding: 'utf8' });
    assert.equal(compile.status, 0, compile.stderr);
    for (const args of [[], ['fail']]) {
        const run = spawnSync('java', ['-cp', directory, 'NodeJS', ...args], { encoding: 'utf8', timeout: 10000 });
        assert.equal(run.status, 0, run.stderr || run.error?.message);
    }
});
