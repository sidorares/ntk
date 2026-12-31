// Reverse chaining substitutions, GSUB lookup type 8 (the fontkit fork's,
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

/** A lookup that skips every mark but those of one mark glyph set. */
const filtered = (type, subs, set) => withTables((at) => u16(type, 0x10, subs.length, ...at, set), subs);

/** A GDEF that makes `marks` marks, with one mark glyph set of `filter`. */
function gdefWith(marks, filter) {
  const ids = [...marks].map(id).sort((a, b) => a - b);
  const classDef = u16(2, ids.length, ...ids.flatMap((g) => [g, g, 3]));
  const sets = Buffer.concat([u16(1, 1, 0, 8), coverage(filter)]);
  return withTables(([classes, marked]) => u16(1, 2, classes, 0, 0, 0, marked), [classDef, sets]);
}

/** The font file with `table` in place of one nothing here reads. */
function replaceTable(file, spare, tag, table) {
  const out = Buffer.concat([file, Buffer.alloc((4 - (file.length % 4)) % 4), table]);
  for (let i = 0; i < out.readUInt16BE(4); i++) {
    const at = 12 + 16 * i;
    if (out.toString('latin1', at, at + 4) !== spare) continue;
    out.write(tag, at, 'latin1');
    out.writeUInt32BE(out.length - table.length, at + 8);
    out.writeUInt32BE(table.length, at + 12);
    return out;
  }
  throw new Error(`KaTeX_Main has no ${spare} to replace`);
}

/** The face with a GSUB of these lookups, all of them `calt`'s. */
function faceWith(...lookups) {
  return Font.fromData(fileWith(...lookups), { key: 'mem:reverse' });
}

function fileWith(...lookups) {
  const langSys = u16(0, 0xffff, 1, 0);
  const script = Buffer.concat([u16(4, 0), langSys]);
  const scripts = Buffer.concat([u16(1), Buffer.from('DFLT'), u16(8), script]);
  const feature = u16(0, lookups.length, ...lookups.keys());
  const features = Buffer.concat([u16(1), Buffer.from('calt'), u16(8), feature]);
  const list = withTables((at) => u16(lookups.length, ...at), lookups);
  const gsub = withTables((at) => u16(1, 0, ...at), [scripts, features, list]);
  // it has no GSUB; `gasp`, which nothing here reads, makes way for one
  return replaceTable(bytes, 'gasp', 'GSUB', gsub);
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

// https://eieio.games/shellvetica/ draws a shell's output with rules that keep
// their state in marks, each rule seeing only those of its own set.
test('a mark outside the filtering set of a reverse lookup is passed over', () => {
  // m and n are marks, and m is the one the lookup is to see
  const gsub = fileWith(filtered(8, [reverse('a', 'b', [], ['c'])], 0));
  const file = replaceTable(gsub, 'prep', 'GDEF', gdefWith('mn', 'm'));
  const font = Font.fromData(file, { key: 'mem:reverse-filtered' });
  assert.deepEqual(glyphs(font, 'anc'), ids('bnc'), 'n is not in the set');
  assert.deepEqual(glyphs(font, 'amc'), ids('amc'), 'm is, so c does not follow a');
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
