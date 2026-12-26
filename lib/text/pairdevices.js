// How a pair's kerning varies, in a face that lists its pairs one by one.
//
// A value in GPOS says how it varies with an offset to a small table, which
// for a pair adjustment of format 1 is measured from the set of the pairs
// with the same first glyph. fontkit measures it from the subtable the sets
// are in, so what it read there was some other bytes, and an instance's
// kerning did not vary or varied by another pair's deltas (issue #613).
//
// So a set is given the right ones, read from the table's own bytes, when
// fontkit decodes it.

import { table } from './marks.js';

const PAIRS = 2;
const EXTENSION = 9;
const DEVICES = ['xPlaDevice', 'yPlaDevice', 'xAdvDevice', 'yAdvDevice'];
const VARIATION_INDEX = 0x8000;

// lookups are kept by a face for all its instances
const mended = new WeakSet();

/**
 * Has an instance's pairs vary by their own deltas. Nothing for a face with
 * no pair that varies in such a list.
 *
 * @param {object} fk a fontkit font, before its first layout
 */
export function mendPairDevices(fk) {
  let t;
  let list;
  let start;
  try {
    t = table(fk, 'GPOS');
    if (!t || !variesPairs(t)) return;
    list = fk.GPOS.lookupList;
    start = fk._getTableStream('GPOS').pos;
  } catch {
    return; // a table that does not read is the layout's to report
  }
  if (typeof list?.get !== 'function' || Object.hasOwn(list, 'get')) return;
  const { get } = list;
  list.get = function (index) {
    const lookup = get.call(this, index);
    if (lookup && !mended.has(lookup)) {
      mended.add(lookup);
      for (const sub of lookup.subTables) {
        if (lookup.lookupType === PAIRS) mendSubtable(t, start, sub);
        else if (lookup.lookupType === EXTENSION && sub.lookupType === PAIRS) mendSubtable(t, start, sub.extension);
      }
    }
    return lookup;
  };
}

/** Whether any pair adjustment of format 1 has a value that may vary. */
function variesPairs(t) {
  const list = t.offset(8, 0);
  for (let i = 0, n = t.u16(list); i < n; i++) {
    const lookup = t.offset(list + 2 + i * 2, list);
    const type = t.u16(lookup);
    if (type !== PAIRS && type !== EXTENSION) continue;
    for (let j = 0, m = t.u16(lookup + 4); j < m; j++) {
      let sub = t.offset(lookup + 6 + j * 2, lookup);
      if (type === EXTENSION) {
        if (t.u16(sub + 2) !== PAIRS) break;
        sub += t.u32(sub + 4);
      }
      if (t.u16(sub) === 1 && hasDevices(t, sub)) return true;
    }
  }
  return false;
}

const hasDevices = (t, sub) => ((t.u16(sub + 4) | t.u16(sub + 6)) & 0xf0) !== 0;

/** Has a decoded subtable's sets mended as each is first asked for. */
function mendSubtable(t, start, sub) {
  if (sub.version !== 1) return;
  const at = sub._startOffset - start;
  const sets = sub.pairSets;
  if (!(at >= 0) || typeof sets?.get !== 'function' || !hasDevices(t, at)) return;
  const formats = [t.u16(at + 4), t.u16(at + 6)];
  const { get } = sets;
  const done = new Set();
  sets.get = function (index) {
    const set = get.call(this, index);
    if (set && !done.has(index)) {
      done.add(index);
      mendSet(t, t.offset(at + 10 + index * 2, at), formats, set);
    }
    return set;
  };
}

/** A set's values, each with the variation of its own. */
function mendSet(t, base, formats, set) {
  let pos = base + 2;
  for (const pair of set) {
    pos += 2; // the second glyph
    for (const [i, value] of [pair.value1, pair.value2].entries()) {
      // a value has a field for each bit of its format, in their order: four
      // numbers, then the offset of how each of them varies
      for (let bit = 0; bit < 8; bit++) {
        if ((formats[i] & (1 << bit)) === 0) continue;
        if (bit >= 4) {
          const offset = t.u16(pos);
          const device = base + offset;
          // the other kind of table moves a value at small sizes, for hinting
          const varies = offset !== 0 && t.u16(device + 4) === VARIATION_INDEX;
          value[DEVICES[bit - 4]] = varies ? { a: t.u16(device), b: t.u16(device + 2) } : null;
        }
        pos += 2;
      }
    }
  }
}
