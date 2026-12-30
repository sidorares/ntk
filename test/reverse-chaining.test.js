// Reverse chaining substitutions, GSUB lookup type 8 (lib/text/reverse.js,
// issue #612), and what a face makes of a default-ignorable character
// (lib/text/ignorables.js). The face is KaTeX's with a GSUB written here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import Font from '../lib/text/font.js';

const require = createRequire(import.meta.url);
const file = join(dirname(require.resolve('katex/package.json')), 'dist', 'fonts', 'KaTeX_Main-Regular.ttf');
const bytes = readFileSync(file);
const plain = Font.fromData(bytes, { key: 'plain' });
const id = (ch) => plain.glyphIdFor(ch.codePointAt(0)) ?? 0;

const u16 = (...ns) => Buffer.concat(ns.map((n) => Buffer.from([(n >> 8) & 255, n & 255])));
/** A coverage table of the characters' glyphs, format 1. */
const coverage = (chars) => {
  const ids = [...chars].map(id).sort((a, b) => a - b);
  return u16(1, ids.length, ...ids);
};
/** `head(offsets)` and the tables it points at, one after another. */
const withTables = (head, tables) => {
  let at = head(tables.map(() => 0)).length;
  const offsets = tables.map((t) => (at += t.length) - t.length);
  return Buffer.concat([head(offsets), ...tables]);
};
/** Type 8: `from` becomes `to` between the characters of `before`, nearest
 *  first, and of `after`. */
const reverse = (from, to, before, after) =>
  withTables(
    ([own, ...rest]) =>
      u16(1, own, before.length, ...rest.slice(0, before.length), after.length, ...rest.slice(before.length), 1, id(to)),
    [from, ...before, ...after].map(coverage)
  );
const single = (from, to) => withTables(([own]) => u16(2, own, 1, id(to)), [coverage(from)]);
const extension = (type, sub) => Buffer.concat([u16(1, type, 0, 8), sub]);
const lookup = (type, subs, flags = 0) => withTables((at) => u16(type, flags, subs.length, ...at), subs);

/** The face with a GSUB of these lookups, all of them `calt`'s. */
function faceWith(...lookups) {
  const langSys = u16(0, 0xffff, 1, 0);
  const script = Buffer.concat([u16(4, 0), langSys]);
  const scripts = Buffer.concat([u16(1), Buffer.from('DFLT'), u16(8), script]);
  const feature = u16(0, lookups.length, ...lookups.keys());
  const features = Buffer.concat([u16(1), Buffer.from('calt'), u16(8), feature]);
  const list = withTables((at) => u16(lookups.length, ...at), lookups);
  const gsub = withTables((at) => u16(1, 0, ...at), [scripts, features, list]);
  const out = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4), gsub]);
  for (let i = 0; i < out.readUInt16BE(4); i++) {
    const at = 12 + 16 * i;
    // it has none; `gasp`, which nothing here reads, makes way for it
    if (out.toString('latin1', at, at + 4) !== 'gasp') continue;
    out.write('GSUB', at, 'latin1');
    out.writeUInt32BE(out.length - gsub.length, at + 8);
    out.writeUInt32BE(gsub.length, at + 12);
    return Font.fromData(out, { key: 'mem:reverse' });
  }
  throw new Error('KaTeX_Main has no gasp to replace');
}
const glyphs = (font, text) => font.shape(text, 16).glyphs.map((g) => g.id);
const ids = (text) => [...text].map(id);

test('a reverse chaining lookup goes over the text from its end', () => {
  // each a before a b, those it made itself among them
  const sub = reverse('a', 'b', [], ['b']);
  for (const font of [faceWith(lookup(8, [sub])), faceWith(lookup(7, [extension(8, sub)]))]) {
    assert.deepEqual(glyphs(font, 'aaab'), ids('bbbb'));
    assert.deepEqual(glyphs(font, 'aaac'), ids('aaac'));
    assert.deepEqual(glyphs(font, 'xyz'), ids('xyz'), 'text it does nothing to');
  }
});

test('the glyphs before are matched nearest first, and the first subtable to match wins', () => {
  const font = faceWith(lookup(8, [reverse('d', 'e', ['c', 'a'], ['x', 'y']), reverse('d', 'f', ['c'], [])]));
  assert.deepEqual(glyphs(font, 'acdxy'), ids('acexy'));
  assert.deepEqual(glyphs(font, 'cadxy'), ids('cadxy'));
  assert.deepEqual(glyphs(font, 'acdyx'), ids('acfyx'));
  assert.deepEqual(glyphs(font, 'cd'), ids('cf'));
});

test('lookups before and after a reverse one are applied in their order', () => {
  const font = faceWith(
    lookup(1, [single('x', 'a')]),
    lookup(8, [reverse('a', 'b', [], ['c'])]),
    lookup(1, [single('b', 'z')])
  );
  assert.deepEqual(glyphs(font, 'xcbx'), ids('zcza'));
});

// A face that computes in its rules names one coverage table from thousands of
// subtables, and a set for each naming took gigabytes.
test('subtables that name one coverage table share the set read of it', () => {
  // two subtables, `from` to `to` after a character of the one coverage, which
  // follows them both so that each can point at it
  const subtable = (from, to, shared) => Buffer.concat([u16(1, 14, 1, shared, 0, 1, id(to)), coverage(from)]);
  const size = subtable('b', 'x', 0).length;
  const shared = coverage('a');
  const header = u16(8, 0, 2, 10, 10 + size);
  const font = faceWith(
    Buffer.concat([header, subtable('b', 'x', 2 * size), subtable('c', 'y', size), shared])
  );
  assert.deepEqual(glyphs(font, 'abac'), ids('axay'));
  const [first, second] = font.fk._layoutEngine.engine.GSUBProcessor.table.lookupList.items[0].subTables;
  assert.equal(first.backtrack[0], second.backtrack[0]);
});

test('a glyph put in place of a default-ignorable character is drawn', () => {
  const shy = '\u00ad'; // glyph 0 in this face, which has none
  const font = faceWith(lookup(1, [single(shy, 'x')]));
  const [, shown] = font.shape(`a${shy}b`, 16).glyphs;
  assert.equal(shown.id, id('x'));
  assert.equal(shown.ax, plain.advanceOf(id('x'), 16));
  // and one the face leaves as it is stays hidden
  const [, hidden] = plain.shape(`a${shy}b`, 16).glyphs;
  assert.equal(hidden.id, id(' '));
  assert.equal(hidden.ax, 0);
});
