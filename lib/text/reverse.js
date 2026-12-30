// Reverse chaining substitutions (GSUB lookup type 8), which fontkit has not.
//
// Such a lookup replaces one glyph by another where the glyphs before and
// after it are ones it names, and goes over the text from its end to its
// start, so that what it made of a glyph is what the glyph before is read
// against: how a Mongolian or a Nastaliq face carries a form back through a
// word. fontkit's struct for one lacks a field, so that decoding it threw
// `Not a fixed size` out of any text set in the face, Latin included, and
// its processor has no case for it (issue #612).
//
// So they are read here, from the table's own bytes, and put in fontkit's
// cache of the face's lookups before it decodes any, as ./marks.js puts its
// stand-ins; and the face's processor is wrapped to apply them. A face that
// has none is left as it is.

import { table } from './marks.js';

const REVERSE = 8;
const EXTENSION = 7;

/**
 * Has a face's reverse chaining lookups read and applied.
 *
 * @param {object} fk a fontkit font, before its first layout
 */
export function applyReverseChaining(fk) {
  let lookups;
  let gsub;
  let items;
  try {
    lookups = reverseLookups(fk);
    if (lookups === null) return;
    gsub = fk._layoutEngine?.engine?.GSUBProcessor;
    items = gsub?.table?.lookupList?.items;
  } catch {
    return; // a table that does not read is the layout's to report
  }
  if (!Array.isArray(items) || Object.hasOwn(gsub, 'applyLookups')) return;
  for (const [index, lookup] of lookups) items[index] = lookup;

  const { applyLookups, applyLookup } = gsub;
  gsub.applyLookups = function (list, glyphs, positions) {
    // each run of the others goes to fontkit whole, in its order
    let from = 0;
    for (let i = 0; i <= list.length; i++) {
      if (i < list.length && list[i].lookup.lookupType !== REVERSE) continue;
      if (i > from) applyLookups.call(this, list.slice(from, i), glyphs, positions);
      if (i < list.length) substituteBackwards(list[i], glyphs);
      from = i + 1;
    }
  };
  // a context may not nest one, and one that does has it do nothing
  gsub.applyLookup = function (lookupType, sub) {
    return lookupType === REVERSE ? false : applyLookup.call(this, lookupType, sub);
  };
}

/** One lookup over the text, from its last glyph to its first. */
function substituteBackwards({ feature, lookup }, glyphs) {
  const skips = skipping(lookup.flags);
  for (let i = glyphs.length - 1; i >= 0; i--) {
    const glyph = glyphs[i];
    if (!(feature in glyph.features) || skips(glyph)) continue;
    for (const sub of lookup.subTables) {
      const substitute = sub.substitutes.get(glyph.id);
      if (substitute === undefined) continue;
      if (!follows(glyphs, i, -1, sub.backtrack, skips) || !follows(glyphs, i, 1, sub.lookahead, skips)) continue;
      glyph.id = substitute;
      break;
    }
  }
}

/** Whether the glyphs from `i` on, one way, are in the coverages in turn. */
function follows(glyphs, i, step, coverages, skips) {
  for (const coverage of coverages) {
    do i += step;
    while (i >= 0 && i < glyphs.length && skips(glyphs[i]));
    if (i < 0 || i >= glyphs.length || !coverage.has(glyphs[i].id)) return false;
  }
  return true;
}

/** The glyphs a lookup's flags have it pass over, as fontkit's iterator has it. */
function skipping({ flags, markAttachmentType }) {
  return (glyph) =>
    (flags.ignoreMarks && glyph.isMark) ||
    (flags.ignoreBaseGlyphs && glyph.isBase) ||
    (flags.ignoreLigatures && glyph.isLigature) ||
    (markAttachmentType !== 0 && glyph.isMark && glyph.markAttachmentType !== markAttachmentType);
}

/** A face's reverse chaining lookups by index, in the shape fontkit's own
 *  lookups have as far as it reads one; null where it has none. */
function reverseLookups(fk) {
  const t = table(fk, 'GSUB');
  if (!t) return null;
  const list = t.offset(8, 0);
  let found = null;
  const coverage = coverageSets(t);
  for (let i = 0, n = t.u16(list); i < n; i++) {
    const at = t.offset(list + 2 + i * 2, list);
    const type = t.u16(at);
    const count = t.u16(at + 4);
    if (type !== REVERSE && (type !== EXTENSION || count === 0)) continue;
    const subs = [];
    for (let j = 0; j < count; j++) {
      let sub = t.offset(at + 6 + j * 2, at);
      if (type === EXTENSION) {
        // the real subtable's type, the same for all of a lookup's, and a
        // 32-bit offset to it
        if (t.u16(sub + 2) !== REVERSE) break;
        sub += t.u32(sub + 4);
      }
      subs.push(sub);
    }
    if (type === EXTENSION && subs.length === 0) continue;
    const flag = t.u16(at + 2);
    (found ??= new Map()).set(i, {
      lookupType: REVERSE,
      flags: {
        markAttachmentType: flag >> 8,
        flags: {
          ignoreBaseGlyphs: (flag & 2) !== 0,
          ignoreLigatures: (flag & 4) !== 0,
          ignoreMarks: (flag & 8) !== 0
        }
      },
      subTableCount: subs.length,
      subTables: subs.map((sub) => readSubtable(t, sub, coverage))
    });
  }
  return found;
}

/**
 * The glyphs of the coverage table at a place in the GSUB, one set for every
 * rule that names it. Subtables share their coverages: a face that computes
 * in its rules names a thousand of them seven thousand times, and a set for
 * each naming was gigabytes.
 */
function coverageSets(t) {
  const sets = new Map();
  return (at) => {
    let set = sets.get(at);
    if (set === undefined) sets.set(at, (set = new Set(covered(t, at))));
    return set;
  };
}

/** A subtable: what each glyph becomes, and the coverages of the glyphs
 *  before it, nearest first, and after it. */
function readSubtable(t, sub, coverage) {
  const coverages = (at) => {
    const out = [];
    for (let i = 0, n = t.u16(at); i < n; i++) out.push(coverage(t.offset(at + 2 + i * 2, sub)));
    return out;
  };
  const backtrack = coverages(sub + 4);
  const ahead = sub + 6 + backtrack.length * 2;
  const lookahead = coverages(ahead);
  const glyphs = ahead + 2 + lookahead.length * 2;
  const count = t.u16(glyphs);
  const substitutes = new Map();
  covered(t, t.offset(sub + 2, sub)).forEach((id, i) => {
    if (i < count) substitutes.set(id, t.u16(glyphs + 2 + i * 2));
  });
  return { substitutes, backtrack, lookahead };
}

/** A coverage table's glyphs, in the order it counts them. */
function covered(t, at) {
  const format = t.u16(at);
  const count = t.u16(at + 2);
  const ids = [];
  for (let i = 0; i < count; i++) {
    if (format === 1) ids.push(t.u16(at + 4 + i * 2));
    else {
      const range = at + 4 + i * 6;
      for (let id = t.u16(range), end = t.u16(range + 2); id <= end; id++) ids.push(id);
    }
  }
  return ids;
}
