// setTitle() must publish both the legacy WM_NAME — STRING for a Latin-1
// title, COMPOUND_TEXT past it — and the EWMH UTF-8 _NET_WM_NAME. Hermetic: the in-process pure-JS X server supports
// InternAtom / ChangeProperty / GetProperty, so the round-trip is verified
// server-side.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import xserver from 'x11/lib/xserver/index.js';

import { createClient, StaticFontSource } from '../lib/index.js';

const { createServer, createStreamPair } = xserver;

let app = null;

before(async () => {
  const server = createServer({ width: 320, height: 240 });
  const [serverEnd, clientEnd] = createStreamPair();
  server.addClientStream(serverEnd);
  app = await createClient({ stream: clientEnd, fontSource: new StaticFontSource() });
});

after(async () => {
  if (app) await app.close();
});

const internAtom = (name) =>
  new Promise((resolve, reject) =>
    app.X.InternAtom(false, name, (err, atom) => (err ? reject(err) : resolve(atom)))
  );

const getProperty = (wid, prop) =>
  new Promise((resolve, reject) =>
    app.X.GetProperty(0, wid, prop, 0, 0, 1000, (err, res) => (err ? reject(err) : resolve(res)))
  );

// setTitle sends _NET_WM_NAME after two InternAtom round-trips — poll until
// the property materializes server-side
async function waitForProperty(wid, prop) {
  for (let i = 0; i < 50; i++) {
    const res = await getProperty(wid, prop);
    if (res.data.length) return res;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('property never appeared');
}

test('setTitle publishes _NET_WM_NAME as UTF8_STRING alongside WM_NAME', async () => {
  const title = 'héllo — ✓ 標題';
  const wnd = app.createWindow({ width: 40, height: 30, title });

  const [netWmName, utf8String] = await Promise.all([
    internAtom('_NET_WM_NAME'),
    internAtom('UTF8_STRING')
  ]);

  const net = await waitForProperty(wnd.id, netWmName);
  assert.equal(net.type, utf8String, '_NET_WM_NAME typed as UTF8_STRING');
  assert.deepEqual(net.data, Buffer.from(title, 'utf8'), 'full UTF-8 byte sequence stored');
  assert.equal(net.data.toString('utf8'), title, 'round-trips back to the original string');

  // legacy WM_NAME is written too, as COMPOUND_TEXT since the title is not
  // Latin-1 (the bytes are pinned below)
  const legacy = await waitForProperty(wnd.id, app.X.atoms.WM_NAME);
  assert.equal(legacy.type, await internAtom('COMPOUND_TEXT'), 'WM_NAME typed COMPOUND_TEXT');
  assert.equal(await wnd.getProperty('WM_NAME', { as: 'string' }), title);
  wnd.destroy();
});

test('setTitle after creation updates both properties', async () => {
  const wnd = app.createWindow({ width: 40, height: 30, title: 'first' });
  const netWmName = await internAtom('_NET_WM_NAME');
  await waitForProperty(wnd.id, netWmName);

  wnd.setTitle('второй ✓');
  for (let i = 0; i < 50; i++) {
    const res = await getProperty(wnd.id, netWmName);
    if (res.data.equals(Buffer.from('второй ✓', 'utf8'))) {
      wnd.destroy();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('_NET_WM_NAME was not updated');
});

// the _NET_WM_NAME write trails setTitle by two InternAtom round-trips; if
// the window dies first, the stale ChangeProperty must be dropped — on a
// real server it would BadWindow, and an unhandled X error wedges the
// whole connection (this hung CI: sidorares/ntk#60)
test('destroying a window right after setTitle leaves the connection usable', async () => {
  const wnd = app.createWindow({ width: 40, height: 30, title: 'ephemeral' });
  wnd.destroy(); // before the InternAtom replies arrive

  // connection must still round-trip and serve new windows afterwards
  const survivor = app.createWindow({ width: 40, height: 30, title: 'survivor' });
  const netWmName = await internAtom('_NET_WM_NAME');
  const net = await waitForProperty(survivor.id, netWmName);
  assert.deepEqual(net.data, Buffer.from('survivor', 'utf8'));
  survivor.destroy();
});

const ESC = '\x1b';
const ct = (s) => Buffer.from(s, 'latin1');

// The title is read back once the _NET_WM_NAME of the last setTitle has
// landed: that write trails every WM_NAME write the same calls issued, so
// by then any stale COMPOUND_TEXT write has had its chance to land too.
async function settledWmName(wnd, lastTitle) {
  const netWmName = await internAtom('_NET_WM_NAME');
  const want = Buffer.from(lastTitle, 'utf8');
  for (let i = 0; i < 50; i++) {
    const res = await getProperty(wnd.id, netWmName);
    if (res.data.equals(want)) return getProperty(wnd.id, app.X.atoms.WM_NAME);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`_NET_WM_NAME never became ${JSON.stringify(lastTitle)}`);
}

test('a Latin-1 title is WM_NAME as STRING, one byte a character', async () => {
  const wnd = app.createWindow({ width: 40, height: 30, title: 'café  naïve' });
  const legacy = await settledWmName(wnd, 'café  naïve');
  assert.equal(legacy.type, app.X.atoms.STRING);
  assert.deepEqual(legacy.data, Buffer.from('café  naïve', 'latin1'));
  wnd.destroy();
});

test('controls other than tab and newline are written as ?', async () => {
  const title = 'a\tb\nc\x07d\x7fe\x85f';
  const wnd = app.createWindow({ width: 40, height: 30, title });
  const legacy = await settledWmName(wnd, title);
  assert.equal(legacy.type, app.X.atoms.STRING);
  assert.deepEqual(legacy.data, ct('a\tb\nc?d?e?f'));
  wnd.destroy();
});

// the title that started it: an em dash used to arrive as its low byte,
// 0x14, so `xprop WM_NAME` showed "Counter.tsx \024 error"
test('a title past Latin-1 is COMPOUND_TEXT with a UTF-8 segment', async () => {
  const title = 'Counter.tsx — error';
  const wnd = app.createWindow({ width: 40, height: 30, title });
  const legacy = await settledWmName(wnd, title);
  assert.equal(legacy.type, await internAtom('COMPOUND_TEXT'));
  assert.deepEqual(
    legacy.data,
    Buffer.concat([ct(`Counter.tsx ${ESC}%G`), Buffer.from('—', 'utf8'), ct(`${ESC}%@ error`)])
  );
  assert.equal(await wnd.getProperty('WM_NAME', { as: 'string' }), title);
  wnd.destroy();
});

test('Latin-1 characters around a segment stay single bytes', async () => {
  const title = 'é✓ü 標題';
  const wnd = app.createWindow({ width: 40, height: 30, title });
  const legacy = await settledWmName(wnd, title);
  assert.deepEqual(
    legacy.data,
    Buffer.concat([
      ct(`\xe9${ESC}%G`),
      Buffer.from('✓', 'utf8'),
      ct(`${ESC}%@\xfc ${ESC}%G`),
      Buffer.from('標題', 'utf8'),
      ct(`${ESC}%@`)
    ])
  );
  wnd.destroy();
});

// COMPOUND_TEXT waits on an InternAtom reply, and node-x11 answers even a
// cached atom on a later tick, while STRING goes out at once: an earlier
// title's late write must not land over a later one's. Run twice, so the
// second round is the cached-atom path.
test('a later title is not overwritten by an earlier COMPOUND_TEXT write', async () => {
  const compoundText = await internAtom('COMPOUND_TEXT');
  for (let round = 0; round < 2; round++) {
    const wnd = app.createWindow({ width: 40, height: 30, title: 'start' });

    wnd.setTitle('earlier — non-latin');
    wnd.setTitle('later, latin');
    let legacy = await settledWmName(wnd, 'later, latin');
    assert.equal(legacy.type, app.X.atoms.STRING, `round ${round}: STRING kept`);
    assert.deepEqual(legacy.data, ct('later, latin'));

    wnd.setTitle('first ✓');
    wnd.setTitle('second ✓✓');
    legacy = await settledWmName(wnd, 'second ✓✓');
    assert.equal(legacy.type, compoundText);
    assert.equal(await wnd.getProperty('WM_NAME', { as: 'string' }), 'second ✓✓');

    wnd.setTitle('latin again');
    wnd.setTitle('and back — out');
    legacy = await settledWmName(wnd, 'and back — out');
    assert.equal(legacy.type, compoundText);
    assert.equal(await wnd.getProperty('WM_NAME', { as: 'string' }), 'and back — out');
    wnd.destroy();
  }
});

test('destroying a window right after a non-Latin setTitle leaves the connection usable', async () => {
  const wnd = app.createWindow({ width: 40, height: 30, title: 'gone — soon' });
  wnd.destroy(); // before the COMPOUND_TEXT InternAtom reply arrives
  const survivor = app.createWindow({ width: 40, height: 30, title: 'still — here' });
  const legacy = await settledWmName(survivor, 'still — here');
  assert.equal(legacy.type, await internAtom('COMPOUND_TEXT'));
  survivor.destroy();
});
