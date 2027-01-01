// A key event's state carries the XKB layout group only for a client that has
// used XKB, so createClient does. Such a client is then told of a replaced or
// changed keyboard by XKB's events and no longer by MappingNotify, so it has to
// select them and fetch the key map again. node-x11's in-process server has no
// XKEYBOARD of its own: one that answers those two requests stands in.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import xserver from 'x11/lib/xserver/index.js';

import { createClient, StaticFontSource } from '../lib/index.js';

const { createServer, createStreamPair } = xserver;

const KEYCODE = 38;
const group = (n) => n << 13;
const [q, Q, at, OMEGA, shorti, SHORTI] = [0x71, 0x51, 0x40, 0x7d9, 0x6ca, 0x6ea];
// `de,us,ru` on one key: three groups of four levels, as XkbGetMap lists them
let layouts = [q, Q, at, OMEGA, q, Q, 0, 0, shorti, SHORTI, 0, 0];
const GET_MAP = 8;
const NEW_KEYBOARD_NOTIFY = 1 << 0;
const MAP_NOTIFY = 1 << 1;

let server = null;
let app = null;
let xkb = null;
let xclient = null;
const asked = [];

/** A GetMap reply holding `layouts` for the one key. */
function keyMap(client) {
  const reply = client.startReply((40 + 8 + layouts.length * 4 - 32) / 4, 0);
  reply.writeUInt16LE(1 << 1, 12); // present: key symbols
  reply.writeUInt8(KEYCODE, 17);
  reply.writeUInt8(1, 20); // one key
  reply.writeUInt8(3, 44); // three groups, wrapping
  reply.writeUInt8(4, 45); // four levels wide
  reply.writeUInt16LE(layouts.length, 46);
  layouts.forEach((sym, i) => reply.writeUInt32LE(sym, 48 + i * 4));
  return reply;
}

before(async () => {
  server = createServer({ width: 64, height: 64 });
  xkb = server.registerExtension('XKEYBOARD', {
    name: 'XKEYBOARD',
    eventsCount: 1,
    errorsCount: 1,
    handleRequest(_server, client, minor, body) {
      xclient = client;
      asked.push({ minor, body: Buffer.from(body) });
      if (minor === GET_MAP) return client.send(keyMap(client));
      // UseExtension has a reply too: supported, and the version
      if (minor !== 0) return;
      const reply = client.startReply(0, 1);
      reply.writeUInt16LE(1, 8);
      reply.writeUInt16LE(0, 10);
      client.send(reply);
    }
  });
  const [serverEnd, clientEnd] = createStreamPair();
  server.addClientStream(serverEnd);
  app = await createClient({ stream: clientEnd, fontSource: new StaticFontSource() });
});

after(async () => {
  if (app) await app.close();
});

const settle = () => new Promise((resolve) => app.X.GetInputFocus(() => setImmediate(resolve)));

test('createClient uses XKB and selects its keyboard events', async () => {
  await settle();
  assert.deepEqual(
    asked.map((request) => request.minor),
    [0, 1, GET_MAP],
    'UseExtension, SelectEvents, then GetMap'
  );
  // SelectEvents: device, affectWhich, clear, selectAll
  const affected = asked[1].body.readUInt16LE(2);
  assert.equal(affected & (NEW_KEYBOARD_NOTIFY | MAP_NOTIFY), NEW_KEYBOARD_NOTIFY | MAP_NOTIFY);
});

for (const [name, xkbType] of [
  ['XkbNewKeyboardNotify', 0],
  ['XkbMapNotify', 1]
]) {
  test(`${name} fetches the key map again`, async () => {
    await settle();
    const before = app.X.keycode2keysyms[KEYCODE];
    app.X.keycode2keysyms[KEYCODE] = [1];

    const event = Buffer.alloc(32);
    event.writeUInt8(xkb.firstEvent, 0);
    event.writeUInt8(xkbType, 1);
    xclient.sendEvent(event);
    await settle();
    await settle();

    assert.deepEqual(app.X.keycode2keysyms[KEYCODE], before);
  });
}

/** Deliver a KeyPress to `wnd` carrying `state`, and resolve with the event. */
const press = (wnd, state) =>
  new Promise((resolve) => {
    wnd.once('keydown', resolve);
    app.X.SendEvent(wnd.id, 0, 0, {
      name: 'KeyPress',
      keycode: KEYCODE,
      time: 0,
      root: app.display.screen[0].root,
      wid: wnd.id,
      child: 0,
      rootx: 0,
      rooty: 0,
      x: 0,
      y: 0,
      buttons: state,
      sameScreen: 1
    });
  });

test('a third layout is read from the XKB map, past the first one AltGr row', async () => {
  const wnd = app.createWindow({ width: 10, height: 10 });
  assert.equal((await press(wnd, group(2))).codepoint, 0x439, 'й, not the German @');
  assert.equal((await press(wnd, group(1))).codepoint, q);
});

test('a replaced keyboard replaces the XKB map too', async () => {
  layouts = [q, Q, 0, 0, q, Q, 0, 0, at, OMEGA, 0, 0];
  const event = Buffer.alloc(32);
  event.writeUInt8(xkb.firstEvent, 0);
  xclient.sendEvent(event);
  await settle();
  await settle();

  assert.deepEqual(app.X.keycode2groups[KEYCODE].slice(4, 6), [at, OMEGA]);
});
