// The glyphs a face shapes otherwise after a space for what is before it,
// read from its tables' bytes the way ./marks.js reads its marks. A layout
// shapes a paragraph a word at a time, each word with the space after it, so
// a ligature or a context that goes on past the space is cut in two there:
// `zoom in` set as one icon, a colon raised between two spaced digits. Most
// faces have no such rule, and their words are shaped apart as they are
// shaped together; a layout asks which words are not (`TextLayout`'s
// `_joinTokens`).
//
// A rule goes on past a space where its glyphs have a space next to another:
// a ligature's components, or a context's backtrack, input and lookahead
// read as one sequence. Its glyph after the space is what counts, so a word
// is asked about by the glyph it begins with.
//
// A superset, which costs a shaping and changes nothing: scripts are not
// told apart, nor what a context's lookups then do. Null — nothing is known
// to — for a face shaped through AAT's morx, or tables this cannot read.

import { addCoverage, table } from './marks.js';

/** The features a shaping applies unasked, in any of fontkit's shapers, but
 *  for the ones an Indic or Southeast Asian script is shaped with a syllable
 *  at a time (`nukt`, `half`, `abvs` and their like): a syllable ends at a
 *  space, so no rule of theirs goes past one. Arial Unicode's reach every
 *  glyph it has, by classes that are nearly all of them. */
const DEFAULT_FEATURES = new Set(
  (
    'rvrn ltra ltrm rtla rtlm ccmp locl rlig calt clig liga rclt curs kern dist abvm blwm ' +
    'isol fina fin2 fin3 medi med2 init mset stch ljmo vjmo tjmo'
  ).split(' ')
);

/**
 * @param {object} fk a fontkit font
 * @param {number} space its glyph for a space
 * @param {object|string[]} [features] what a style asks of the shaping, in
 *   either form fontkit takes: tags to turn on, or a tag → on/off object
 * @returns {Uint8Array|null} a bit per glyph id, set for every glyph a rule
 *   may have right after a space; null where there is none
 */
export function glyphsAfterSpace(fk, space, features) {
  try {
    if (fk.directory?.tables?.morx) return null;
    const on = (tag) => {
      if (Array.isArray(features)) return features.includes(tag) || DEFAULT_FEATURES.has(tag);
      const asked = features?.[tag];
      return asked === undefined ? DEFAULT_FEATURES.has(tag) : !!asked;
    };
    const found = { space, bits: new Uint8Array(8192), any: false, spaced: null };
    for (const [tag, context] of [
      ['GSUB', 5],
      ['GPOS', 7]
    ]) {
      const t = table(fk, tag);
      if (!t) continue;
      found.spaced = new Map();
      const lookupList = t.offset(8, 0);
      for (const index of lookupsOf(t, on)) readLookup(t, lookupList, index, context, found);
    }
    return found.any ? found.bits : null;
  } catch {
    return null;
  }
}

/** Whether `bits` (from `glyphsAfterSpace`) has glyph `id`. */
export function comesAfterSpace(bits, id) {
  return (bits[id >> 3] & (1 << (id & 7))) !== 0;
}

/** The lookups of every feature `on` says is applied, in any script. */
function lookupsOf(t, on) {
  const list = t.offset(6, 0);
  const lookups = new Set();
  for (let i = 0, n = t.u16(list); i < n; i++) {
    const rec = list + 2 + i * 6;
    const tag = String.fromCharCode(t.u16(rec) >> 8, t.u16(rec) & 255, t.u16(rec + 2) >> 8, t.u16(rec + 2) & 255);
    if (!on(tag)) continue;
    const feature = t.offset(rec + 4, list);
    for (let j = 0, m = t.u16(feature + 2); j < m; j++) lookups.add(t.u16(feature + 4 + j * 2));
  }
  return lookups;
}

/** `context` is the table's type for a context lookup: a chained one is the
 *  next, and an extension the seventh of GSUB and the ninth of GPOS. */
function readLookup(t, lookupList, index, context, found) {
  const lookup = t.offset(lookupList + 2 + index * 2, lookupList);
  const type = t.u16(lookup);
  const extension = context + 2;
  for (let i = 0, n = t.u16(lookup + 4); i < n; i++) {
    let sub = t.offset(lookup + 6 + i * 2, lookup);
    let subType = type;
    if (subType === extension) {
      subType = t.u16(sub + 2);
      sub += t.u32(sub + 4);
    }
    if (context === 5 && subType === 4) ligatures(t, sub, found);
    else if (subType === context) contexts(t, sub, false, found);
    else if (subType === context + 1) contexts(t, sub, true, found);
    else if (context === 5 && subType === 8) reverseChain(t, sub, found);
  }
}

function add(found, id) {
  found.bits[id >> 3] |= 1 << (id & 7);
  found.any = true;
}

function ligatures(t, sub, found) {
  const { space } = found;
  const firsts = coverageGlyphs(t, t.offset(sub + 2, sub));
  for (let i = 0, n = t.u16(sub + 4); i < n; i++) {
    const set = t.offset(sub + 6 + i * 2, sub);
    for (let j = 0, m = t.u16(set); j < m; j++) {
      const ligature = t.offset(set + 2 + j * 2, set);
      let before = firsts[i];
      for (let k = 0, parts = t.u16(ligature + 2) - 1; k < parts; k++) {
        const id = t.u16(ligature + 4 + k * 2);
        if (before === space) add(found, id);
        before = id;
      }
    }
  }
}

/** The glyphs of a coverage in its order, which a ligature set's index is
 *  of. */
function coverageGlyphs(t, at) {
  const out = [];
  const format = t.u16(at);
  for (let i = 0, n = t.u16(at + 2); i < n; i++) {
    if (format === 1) out.push(t.u16(at + 4 + i * 2));
    else for (let id = t.u16(at + 4 + i * 6), last = t.u16(at + 6 + i * 6); id <= last; id++) out.push(id);
  }
  return out;
}

function covers(t, at, id) {
  const format = t.u16(at);
  for (let i = 0, n = t.u16(at + 2); i < n; i++) {
    if (format === 1) {
      if (t.u16(at + 4 + i * 2) === id) return true;
    } else if (t.u16(at + 4 + i * 6) <= id && id <= t.u16(at + 6 + i * 6)) return true;
  }
  return false;
}

/** A context's three formats, chained or not. */
function contexts(t, sub, chained, found) {
  const format = t.u16(sub);
  if (format === 3) {
    coverageContext(t, sub, chained, found);
    return;
  }
  if (format !== 1 && format !== 2) return;
  // rules by the first input glyph, or by its class
  const byClass = format === 2;
  let at = sub + 4;
  // the classes the backtrack, the input and the lookahead are read in: one
  // table of them for all three where the context is not chained
  let defs = null;
  if (byClass) {
    if (chained) {
      defs = [t.offset(at, sub), t.offset(at + 2, sub), t.offset(at + 4, sub)];
      at += 6;
    } else {
      const input = t.offset(at, sub);
      defs = [input, input, input];
      at += 2;
    }
  }
  const spaces = byClass ? defs.map((def) => classOf(t, def, found.space)) : null;
  const firsts = byClass ? null : coverageGlyphs(t, t.offset(sub + 2, sub));
  const isSpace = byClass ? (part, value) => value === spaces[part] : (part, value) => value === found.space;
  const after = byClass ? (part, value) => addClass(t, defs[part], value, found) : (part, value) => add(found, value);
  for (let i = 0, n = t.u16(at); i < n; i++) {
    const offset = t.u16(at + 2 + i * 2);
    if (!offset) continue;
    const set = sub + offset;
    const first = byClass ? i : firsts[i];
    for (let j = 0, m = t.u16(set); j < m; j++) {
      const rule = t.offset(set + 2 + j * 2, set);
      const sequence = [];
      let p = rule;
      if (chained) {
        const back = t.u16(p);
        // a backtrack is written from the input outwards
        for (let k = back - 1; k >= 0; k--) sequence.push([0, t.u16(p + 2 + k * 2)]);
        p += 2 + back * 2;
      }
      sequence.push([1, first]);
      const input = t.u16(p) - 1;
      // the lookups' count comes before the glyphs of a context not chained
      p += chained ? 2 : 4;
      for (let k = 0; k < input; k++) sequence.push([1, t.u16(p + k * 2)]);
      if (chained) {
        p += input * 2;
        for (let k = 0, ahead = t.u16(p); k < ahead; k++) sequence.push([2, t.u16(p + 2 + k * 2)]);
      }
      for (let k = 1; k < sequence.length; k++) {
        if (isSpace(...sequence[k - 1])) after(...sequence[k]);
      }
    }
  }
}

function coverageContext(t, sub, chained, found) {
  let p = sub + 2;
  const sequence = [];
  const read = (backwards) => {
    const count = t.u16(p);
    const part = [];
    for (let k = 0; k < count; k++) part.push(t.offset(p + 2 + k * 2, sub));
    p += 2 + count * 2;
    sequence.push(...(backwards ? part.reverse() : part));
  };
  if (chained) {
    read(true);
    read(false);
    read(false);
  } else {
    // the glyph count, the lookups' count, then the glyphs
    for (let k = 0, count = t.u16(p); k < count; k++) sequence.push(t.offset(p + 4 + k * 2, sub));
  }
  coverageSequence(t, sequence, found);
}

function reverseChain(t, sub, found) {
  let p = sub + 4;
  const read = () => {
    const part = [];
    const count = t.u16(p);
    for (let k = 0; k < count; k++) part.push(t.offset(p + 2 + k * 2, sub));
    p += 2 + count * 2;
    return part;
  };
  const back = read().reverse();
  coverageSequence(t, [...back, t.offset(sub + 2, sub), ...read()], found);
}

function coverageSequence(t, sequence, found) {
  for (let k = 1; k < sequence.length; k++) {
    // subtables share their coverages, thousands of them a handful: Noto
    // Nastaliq Urdu's contexts are most of its tables
    const at = sequence[k - 1];
    let spaced = found.spaced.get(at);
    if (spaced === undefined) found.spaced.set(at, (spaced = covers(t, at, found.space)));
    if (!spaced) continue;
    addCoverage(t, sequence[k], found.bits);
    found.any = true;
  }
}

function classOf(t, def, id) {
  const format = t.u16(def);
  if (format === 1) {
    const i = id - t.u16(def + 2);
    return i >= 0 && i < t.u16(def + 4) ? t.u16(def + 6 + i * 2) : 0;
  }
  for (let i = 0, n = t.u16(def + 2); i < n; i++) {
    const rec = def + 4 + i * 6;
    if (t.u16(rec) <= id && id <= t.u16(rec + 2)) return t.u16(rec + 4);
  }
  return 0;
}

/** Adds the glyphs of a class; class 0 is every glyph no other class has. */
function addClass(t, def, value, found) {
  const { bits } = found;
  found.any = true;
  const others = value === 0 ? new Uint8Array(8192) : null;
  const each = (id, cls) => {
    if (others) {
      if (cls) others[id >> 3] |= 1 << (id & 7);
    } else if (cls === value) bits[id >> 3] |= 1 << (id & 7);
  };
  if (t.u16(def) === 1) {
    const start = t.u16(def + 2);
    for (let i = 0, n = t.u16(def + 4); i < n; i++) each(start + i, t.u16(def + 6 + i * 2));
  } else {
    for (let i = 0, n = t.u16(def + 2); i < n; i++) {
      const rec = def + 4 + i * 6;
      const cls = t.u16(rec + 4);
      if (!others && cls !== value) continue;
      for (let id = t.u16(rec), last = t.u16(rec + 2); id <= last; id++) each(id, cls);
    }
  }
  if (others) for (let i = 0; i < bits.length; i++) bits[i] |= ~others[i];
}
