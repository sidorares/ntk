// The fixture face with layout tables of the test's own in place of its GSUB
// and GPOS: rules that go on past a space, which nothing in the tree ships.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'MonelogicsSubset[wght].ttf');

const u16 = (...values) => {
  const b = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => b.writeUInt16BE(v & 0xffff, i * 2));
  return b;
};

/** `head`, 16-bit words, then `parts`, each at the offset its place in the
 *  words, a function, is replaced by. */
function block(head, parts) {
  let at = head.length * 2;
  const offsets = parts.map((p) => {
    const o = at;
    at += p.length;
    return o;
  });
  return Buffer.concat([u16(...head.map((h) => (typeof h === 'function' ? h(offsets) : h))), ...parts]);
}
const to = (i) => (offsets) => offsets[i];

const coverage = (...ids) => u16(1, ids.length, ...ids.sort((a, b) => a - b));

/** Ligatures, each `[ids, ligature]`, that all begin with one glyph. */
export function ligatures(list) {
  const set = block(
    [list.length, ...list.map((_, i) => to(i))],
    list.map(([ids, ligature]) => u16(ligature, ids.length, ...ids.slice(1)))
  );
  return { type: 4, sub: block([1, to(0), 1, to(1)], [coverage(list[0][0][0]), set]) };
}

/** A chained context: `lookup` applied to `input` after `before`. */
export function chained(type, before, input, lookup) {
  return {
    type,
    sub: block(
      [3, before.length, ...before.map((_, i) => to(i)), 1, to(before.length), 0, 1, 0, lookup],
      [...before.reverse().map((id) => coverage(id)), coverage(input)]
    )
  };
}

export const substitution = (from, id) => ({ type: 1, sub: block([2, to(0), 1, id], [coverage(from)]) });
/** A multiple substitution: `id` becomes `ids`. */
export const multiple = (id, ids) => ({
  type: 2,
  sub: block([1, to(0), 1, to(1)], [coverage(id), u16(ids.length, ...ids)])
});
/** One of no glyphs: `id` is deleted. */
export const deletion = (id) => multiple(id, []);
/** A single adjustment of a glyph's advance, in font units. */
export const adjustment = (id, by) => ({ type: 1, sub: block([1, to(0), 4, by], [coverage(id)]) });

/** A pair's kerning, in font units: the first glyph's advance, by the second. */
export const kerning = (first, second, by) => ({
  type: 2,
  sub: block([1, to(0), 4, 0, 1, to(1)], [coverage(first), u16(1, second, by)])
});

/** A GSUB or a GPOS of `lookups`, `features` naming those each applies. */
function layoutTable({ features, lookups }) {
  const tags = Object.keys(features).sort();
  const script = block([to(0), 0], [u16(0, 0xffff, tags.length, ...tags.map((_, i) => i))]);
  const tag = (name) => [name.charCodeAt(0) * 256 + name.charCodeAt(1), name.charCodeAt(2) * 256 + name.charCodeAt(3)];
  const scripts = block([1, ...tag('DFLT'), to(0)], [script]);
  const featureList = block(
    [tags.length, ...tags.flatMap((name, i) => [...tag(name), to(i)])],
    tags.map((name) => u16(0, features[name].length, ...features[name]))
  );
  const lookupList = block(
    [lookups.length, ...lookups.map((_, i) => to(i))],
    lookups.map(({ type, sub, flags = 0 }) => block([type, flags, 1, to(0)], [sub]))
  );
  return block([1, 0, to(0), to(1), to(2)], [scripts, featureList, lookupList]);
}

/** A GDEF of glyph classes, `[id, class]`: 1 a base, 2 a ligature, 3 a mark. */
export function glyphClasses(list) {
  const ranges = [...list].sort((a, b) => a[0] - b[0]).flatMap(([id, cls]) => [id, id, cls]);
  return block([1, 0, to(0), 0, 0, 0], [u16(2, list.length, ...ranges)]);
}

/** The fixture's bytes with these tables, and no others of their kind. */
export function withLayoutTables({ GSUB, GPOS, GDEF }) {
  const from = readFileSync(FIXTURE);
  const tables = new Map();
  for (let i = 0, n = from.readUInt16BE(4); i < n; i++) {
    const rec = 12 + i * 16;
    const at = from.readUInt32BE(rec + 8);
    tables.set(from.toString('latin1', rec, rec + 4), from.subarray(at, at + from.readUInt32BE(rec + 12)));
  }
  tables.delete('GSUB');
  tables.delete('GPOS');
  if (GSUB) tables.set('GSUB', layoutTable(GSUB));
  if (GPOS) tables.set('GPOS', layoutTable(GPOS));
  if (GDEF) tables.set('GDEF', GDEF);
  const tags = [...tables.keys()].sort();
  const head = Buffer.alloc(12 + tags.length * 16);
  from.copy(head, 0, 0, 4);
  head.writeUInt16BE(tags.length, 4);
  const parts = [head];
  let at = head.length;
  tags.forEach((tag, i) => {
    const data = tables.get(tag);
    const rec = 12 + i * 16;
    head.write(tag, rec, 'latin1');
    head.writeUInt32BE(at, rec + 8);
    head.writeUInt32BE(data.length, rec + 12);
    const padded = Buffer.alloc((data.length + 3) & ~3);
    data.copy(padded);
    parts.push(padded);
    at += padded.length;
  });
  return Buffer.concat(parts);
}
