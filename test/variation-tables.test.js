// Instances fontkit cuts at the wrong point, kerns by the wrong deltas or
// does not cut at all (lib/text/avar.js, lib/text/pairdevices.js, issue #613).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import Font, { normalizeVariations } from '../lib/text/font.js';

const bytes = readFileSync(new URL('./fixtures/MonelogicsSubset[wght].ttf', import.meta.url));

const u16 = (...ns) => Buffer.concat(ns.map((n) => Buffer.from([(n >> 8) & 255, n & 255])));
const u32 = (...ns) => Buffer.concat(ns.map((n) => u16(n >>> 16, n & 0xffff)));
const f2 = (...ns) => u16(...ns.map((n) => Math.round(n * 16384)));

/** The font with tables put in place of its own, or left out for a null. */
function withTables(tables) {
  let out = Buffer.from(bytes);
  for (const [tag, data] of Object.entries(tables)) {
    const count = out.readUInt16BE(4);
    const at = Array.from({ length: count }, (_, i) => 12 + 16 * i).find((p) => out.toString('latin1', p, p + 4) === tag);
    assert.ok(at, `the font has ${tag}`);
    if (data === null) {
      out.write('none', at, 'latin1');
      continue;
    }
    out = Buffer.concat([out, Buffer.alloc((4 - (out.length % 4)) % 4)]);
    out.writeUInt32BE(out.length, at + 8);
    out.writeUInt32BE(data.length, at + 12);
    out = Buffer.concat([out, data]);
  }
  return Font.fromData(out, { key: 'mem:tables' });
}

/** An ItemVariationStore over one axis: its regions, and a row of deltas,
 *  one a region, for each item. */
function store(regions, items) {
  const list = Buffer.concat([u16(1, regions.length), ...regions.map((r) => f2(...r))]);
  const data = Buffer.concat([
    u16(items.length, regions.length, regions.length, ...regions.keys()),
    ...items.map((row) => u16(...row))
  ]);
  return Buffer.concat([u16(1), u32(12), u16(1), u32(12 + list.length), list, data]);
}

/** An avar of version 2: a straight map along the axis, then a store, and
 *  a map to its items where one is given. */
function avar2(variations, map = Buffer.alloc(0)) {
  const head = Buffer.concat([u16(2, 0, 0, 1, 3), f2(-1, -1, 0, 0, 1, 1)]);
  const at = head.length + 8;
  return Buffer.concat([head, u32(map.length ? at : 0, at + map.length), map, variations]);
}

const { max, default: normal } = Font.fromData(bytes, { key: 'mem:plain' }).variationAxes.wght;
const coordsOf = (font, settings) => font.variation(settings).fk._variationProcessor.normalizedCoords;
const outlines = (font) => [...'aeo'].map((ch) => font.outline(font.glyphIdFor(ch.codePointAt(0)), 40));

test('an avar’s version 2 deltas move the point an instance is cut at', () => {
  const back = store([[0, 1, 1]], [[-8192]]); // the far end is the middle
  const font = withTables({ avar: avar2(back) });
  assert.deepEqual(coordsOf(font, { wght: max }), [0.5]);
  assert.deepEqual(coordsOf(font, { wght: normal + (max - normal) / 2 }), [0.25]);
  // the outlines are the ones a straight avar has there
  const straight = withTables({ avar: avar2(store([[0, 1, 1]], [[0]])) });
  assert.deepEqual(outlines(font.variation({ wght: max })), outlines(straight.variation({ wght: (normal + max) / 2 })));
});

test('its map says which deltas an axis has, and a coordinate stays in range', () => {
  const rows = store([[0, 1, 1]], [[0], [16384], [-4096]]);
  // one byte an entry, four bits of it the item's; past the end, the last
  assert.deepEqual(coordsOf(withTables({ avar: avar2(rows, Buffer.from([0, 3, 0, 1, 2])) }), { wght: max }), [0.75]);
  assert.deepEqual(coordsOf(withTables({ avar: avar2(rows, Buffer.from([0, 3, 0, 1, 1])) }), { wght: max }), [1]);
  // an item there is none of has none
  assert.deepEqual(coordsOf(withTables({ avar: avar2(rows, Buffer.from([0, 3, 0, 1, 9])) }), { wght: max }), [1]);
});

test('a face with no gvar is cut too', () => {
  const font = withTables({ gvar: null });
  const instance = font.variation({ wght: max });
  assert.notEqual(instance, font);
  assert.deepEqual(outlines(instance), outlines(font), 'with no outline to vary');
  assert.equal(instance.shape('ae', 20).glyphs.length, 2);
});

test('pairs listed one by one are kerned by their own deltas', () => {
  const plain = Font.fromData(bytes, { key: 'mem:plain' });
  const [a, e] = [...'ae'].map((ch) => plain.glyphIdFor(ch.codePointAt(0)));
  const sorted = [a, e].sort((x, y) => x - y);
  // both sets hold one pair, whose advance is kerned -10 and varies by an
  // item of its own; the offset to that is from the set
  const set = (item) => u16(1, a, -10, 8, 0, item, 0x8000);
  const sets = sorted.map((_, i) => set(i));
  const head = 10 + sorted.length * 2;
  const coverage = u16(1, sorted.length, ...sorted);
  const pairs = Buffer.concat([
    u16(1, head + sets[0].length * 2, 0x44, 0, sorted.length, head, head + sets[0].length),
    ...sets,
    coverage
  ]);
  const extended = Buffer.concat([u16(1, 2), u32(8), pairs]);
  const gdef = Buffer.concat([u16(1, 3, 0, 0, 0, 0, 0), u32(18), store([[0, 1, 1]], [[-100], [60]])]);
  for (const [type, sub] of [[2, pairs], [9, extended]]) {
    const gpos = Buffer.concat([
      u16(1, 0, 10, 30, 44),
      u16(1), Buffer.from('DFLT'), u16(8, 4, 0, 0, 0xffff, 1, 0),
      u16(1), Buffer.from('kern'), u16(8, 0, 1, 0),
      u16(1, 4, type, 0, 1, 8),
      sub
    ]);
    const font = withTables({ GPOS: gpos, GDEF: gdef });
    const kern = (f, ch) => {
      const [first] = f.shape(`${ch}a`, f.unitsPerEm).glyphs;
      return Math.round(first.ax - f.advanceOf(first.id, f.unitsPerEm));
    };
    const [first, second] = sorted.map((id) => (id === a ? 'a' : 'e'));
    assert.deepEqual([kern(font, first), kern(font, second)], [-10, -10], 'as the face is');
    for (const [wght, by] of [[max, 1], [(normal + max) / 2, 0.5], [max, 1]]) {
      const instance = font.variation({ wght });
      assert.deepEqual([kern(instance, first), kern(instance, second)], [-10 - 100 * by, -10 + 60 * by]);
    }
  }
});

test('an axis a few units long is set finer than in hundredths', () => {
  const axes = { FILL: { min: 0, default: 0, max: 1 }, wght: { min: 100, default: 400, max: 900 } };
  assert.deepEqual(normalizeVariations({ FILL: 1 / 3, wght: 460.123456 }, axes), { FILL: 0.3333, wght: 460.12 });
});
