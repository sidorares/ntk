import bidiFactory from 'bidi-js';

import { graphemes } from './graphemes.js';
import { isDefaultIgnorable } from './ignorables.js';
import { hanLanguage, isHanShared } from './language.js';
import { composedAt, draws, hasMarks } from './precomposed.js';

const bidi = bidiFactory();

/** Whether a character is a private-use one, which means what the font it is
 *  drawn from has it mean. */
export function isPrivateUse(cp) {
  return (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd);
}

// characters that never force a font switch: whitespace and the characters
// that are not to be seen stay with the surrounding font, since a word shaped
// in two runs for one loses its joining and its kerning there
function neverSwitches(cp) {
  return (
    cp === 0x20 || cp === 0x09 || cp === 0x0a || cp === 0x0d || cp === 0xa0 || isDefaultIgnorable(cp)
  );
}

/**
 * UAX#9 embedding levels for a string. `direction` is 'ltr', 'rtl' or 'auto'
 * (first-strong detection). Returns bidi-js's result object, which always
 * has a first paragraph: its level is the text's base level.
 */
export function embeddingLevels(text, direction = 'auto') {
  const explicit = direction === 'ltr' || direction === 'rtl' ? direction : null;
  // An empty text is a paragraph too, at the level its direction names.
  // bidi-js finds no paragraph in it, and a base level read as 0 for want
  // of one set an empty right-to-left field's line, and the caret on it,
  // at the left — where the same field holding only a line break had it
  // at the right. Under 'auto' there is no strong character to find, and
  // the paragraph is left-to-right (UAX#9 P3).
  if (!text.length) {
    return {
      levels: new Uint8Array(0),
      paragraphs: [{ start: 0, end: -1, level: explicit === 'rtl' ? 1 : 0 }]
    };
  }
  // Text that nothing can make right-to-left is level 0 throughout, which
  // is what the algorithm would work out a character at a time: every
  // layout asks, and most text is Latin, CJK or digits with no bidi at all.
  if (levelZeroThroughout(text, explicit)) {
    return {
      levels: new Uint8Array(text.length),
      paragraphs: [{ start: 0, end: text.length - 1, level: 0 }]
    };
  }
  return bidi.getEmbeddingLevels(astralAsBmp(text), explicit);
}

// A character of the supplementary planes, as its two code units.
const ASTRAL = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;

// A character of each bidi class in the Basic Multilingual Plane, to stand
// in for one outside it (`astralAsBmp`).
const STAND_INS = {
  R: '\u05D0',
  AL: '\u0627',
  AN: '\u0660',
  EN: '0',
  NSM: '\u0300',
  BN: '\u00AD',
  ET: '%',
  ES: '+',
  CS: ',',
  ON: '!'
};

/**
 * `text` for bidi-js to resolve the levels of: each character of the
 * supplementary planes that is no left-to-right letter as two characters
 * of its bidi class from the Basic Multilingual Plane, one for each of its
 * code units.
 *
 * bidi-js reads a string a code unit at a time, and a surrogate is no
 * character of any class: it takes each for a left-to-right letter. So
 * Cypriot, Phoenician, Adlam, Hanifi Rohingya and their neighbours were
 * left-to-right text, every letter at level 0 and set in the order it was
 * written, and an emoji, which is neutral, was a strong left-to-right
 * character: one that began a Hebrew paragraph made the paragraph
 * left-to-right, and two between Hebrew words stood in the order they were
 * written, where neutrals between right-to-left words run right to left.
 * The stand-ins have the classes the characters have, the text is as long
 * as it was, and a pair's two units come to one level, so the levels are
 * the text's own. Asked only of text something can make right-to-left
 * (`levelZeroThroughout`).
 */
function astralAsBmp(text) {
  return text.replace(ASTRAL, (pair) => {
    const one = STAND_INS[bidi.getBidiCharTypeName(pair)];
    return one ? one + one : pair;
  });
}

/**
 * What can raise a level in a left-to-right paragraph: a strong
 * right-to-left character (Hebrew, Arabic, Syriac, Thaana, N'Ko and their
 * neighbours, their presentation forms, and the right-to-left blocks of the
 * supplementary planes, found by their high surrogates), an Arabic number,
 * RLM and ALM, and every explicit embedding, override and isolate. Anything
 * else resolves to 0.
 */
const MAY_REVERSE =
  /[\u0590-\u08FF\u200F\u202A-\u202E\u2066-\u2069\uFB1D-\uFDFF\uFE70-\uFEFF]|[\uD802\uD803\uD83A\uD83B]/;

/**
 * Whether every character of `text` is at embedding level 0 in a paragraph
 * of this direction: one not right-to-left by request, with nothing in it
 * that can raise a level (`MAY_REVERSE`). So is every part of such a text,
 * wherever it is cut — which is what lets a layout prepare only the start
 * of one (`TextLayout`'s `_firstLines`).
 */
export function levelZeroThroughout(text, direction) {
  return direction !== 'rtl' && !MAY_REVERSE.test(text);
}

/**
 * Compact embedding-levels encoding for the shaping memo key: a single
 * number when uniform over [start, end) — the common case — else
 * comma-separated per-char levels.
 */
export function normalizedLevels(levels, start, end) {
  let uniform = true;
  for (let i = start + 1; i < end; i++) {
    if (levels[i] !== levels[start]) {
      uniform = false;
      break;
    }
  }
  if (uniform) return String(levels[start] ?? 0);
  return Array.prototype.slice.call(levels, start, end).join(',');
}

/**
 * The ligatures a font applies by default and a reader can do without. CSS
 * turns them off wherever letters are spaced apart, since an `fi` drawn as
 * one glyph cannot be spaced in its middle: the gap would open on one side of
 * the pair and not the other. Required ones — Arabic joining forms, `rlig` —
 * stay on.
 */
const OPTIONAL_LIGATURES = ['liga', 'clig', 'dlig', 'hlig'];

/**
 * A copy of `features` for fontkit, which **adds to the object it is handed**
 * — `rvrn` and the like, as it plans the shaping. Handed a caller's own
 * object that is a style quietly growing keys, which changes the memo key it
 * is filed under next time, and a frozen one throws.
 *
 * A feature a 0 turns off, as CSS writes one (`font-feature-settings: "kern"
 * 0`, and `font-kerning: none`), goes to fontkit as `false`. It reads a 0 as
 * off where it plans the OpenType features, but where a face keeps its
 * kerning in the older `kern` table — Times New Roman's, and DejaVu's beside
 * its GPOS pairs — it asks `kern !== false`, and a 0 kerned all the same.
 */
function ownFeatures(features) {
  if (!features) return features;
  if (Array.isArray(features)) return [...features];
  const out = {};
  for (const tag in features) out[tag] = features[tag] === 0 ? false : features[tag];
  return out;
}

/**
 * The features a letter-spaced run shapes with: the optional ligatures off,
 * underneath whatever the caller asked for — a style that names `liga`
 * itself still gets it. `features` is either form fontkit takes, an array of
 * tags to turn on or an object of tag → on/off.
 */
function spacedFeatures(features) {
  const off = Object.fromEntries(OPTIONAL_LIGATURES.map((tag) => [tag, false]));
  if (!features) return off;
  if (Array.isArray(features)) {
    for (const tag of features) off[tag] = true;
    return off;
  }
  return { ...off, ...ownFeatures(features) };
}

/** The features a text in this style is shaped with: what the style asks
 *  for, and the optional ligatures off where its letters are spaced. */
export function shapingFeatures(style) {
  const spaced = Number.isFinite(style.letterSpacing) && style.letterSpacing !== 0;
  return spaced ? spacedFeatures(style.features) : ownFeatures(style.features);
}

/** Text whose every character is a letter of its own: nothing in it
 *  combines, or is of a script that reorders. */
const PLAIN = /^[\u0020-\u007e\u00a0-\u00ac\u00ae-\u02ff\u2010-\u2027\u3001-\u3029\u3041-\u3096\u30a1-\u30fa\u4e00-\u9fff]*$/;

/**
 * Space a shaped run's letters apart by `spacing` px, each a grapheme
 * cluster of `text`, the run's own: a base and the marks on it, a syllable's
 * consonant and its vowel sign, are one letter with one gap after it (CSS
 * Text 3, 8). The gap is the last glyph's of the cluster, since a mark is
 * placed from the pen its base left: added to the base, it carried the mark
 * off it by as much.
 *
 * The gap is on each letter's right in an rtl run as in an ltr one — where
 * CoreText's kerning attribute and browsers put it — so a line that changes
 * direction keeps one gap between every two neighbours: on the reading side
 * of an rtl run's glyphs it came out twice where the direction changed one
 * way and not at all where it changed back. An rtl run's glyphs are in visual
 * order, so there it is the glyph the cluster starts with.
 *
 * A glyph of no advance alone in its cluster is a character that is not
 * there (a joiner, a soft hyphen), and takes none.
 */
function spaceGlyphs(shaped, spacing, text) {
  const { glyphs } = shaped;
  if (PLAIN.test(text)) {
    for (const g of glyphs) if (g.ax > 0) g.ax += spacing;
  } else {
    const rtl = shaped.direction === 'rtl';
    const n = glyphs.length;
    // the glyph `k`th in logical order
    const at = (k) => glyphs[rtl ? n - 1 - k : k];
    let k = 0;
    let read = 0;
    let end = 0;
    for (const segment of graphemes(text)) {
      end += segment.length;
      const first = k;
      let ink = false;
      // its glyphs, by the text they stand for; one that stands for none is
      // more of the one before it
      while (k < n && (read < end || (k > first && !at(k).codePoints.length))) {
        const g = at(k);
        for (const cp of g.codePoints) read += cp > 0xffff ? 2 : 1;
        if (g.ax > 0) ink = true;
        k++;
      }
      if (k === first || !ink) continue;
      at(rtl ? first : k - 1).ax += spacing;
    }
  }
  let width = 0;
  for (const g of glyphs) width += g.ax;
  shaped.width = width;
}

/**
 * Shape a string through the full pipeline:
 *
 *   1. bidi resolution (UAX#9, bidi-js) — unless precomputed `levels` are
 *      passed in (TextLayout resolves whole paragraphs at once)
 *   2. itemization: split into maximal runs of same bidi level and same font,
 *      switching to a fallback font for codepoints the primary font lacks
 *   3. OpenType shaping per run (fontkit): kerning, ligatures, contextual
 *      forms; RTL runs come back in visual glyph order
 *
 * Runs are returned in **logical order**, each tagged with its bidi `level`;
 * use `reorderRuns()` to get visual order for drawing.
 *
 * @param {FontManager} fonts
 * @param {string} text
 * @param {object} style { font | family/weight/style, size, features,
 *   language, letterSpacing, direction: 'ltr'|'rtl'|'auto' }
 * @param {ArrayLike<number>} [levels] precomputed embedding levels for `text`
 * @returns {{text, width, baseLevel, runs: Array<{font, size, direction,
 *   level, width, glyphs, text, start, end}>}}
 */
export function shapeText(fonts, text, style, levels) {
  const size = style.size ?? 16;
  const family = style.family ?? 'sans-serif';
  // `size` is what drives the `opsz` axis, so a style that leaves it out
  // hands `match()` the size this actually sets at rather than nothing
  const baseFont =
    style.font ?? fonts.match(family, style.size === undefined ? { ...style, size } : style);

  let baseLevel = 0;
  if (!levels) {
    const emb = embeddingLevels(text, style.direction);
    levels = emb.levels;
    baseLevel = emb.paragraphs[0].level;
  } else {
    baseLevel = levels.length ? levels[0] & ~1 : 0;
  }

  // itemize: walk codepoints, splitting where bidi level or font changes
  const items = []; // { font, level, start, end }
  let cur = null;
  let curFont = baseFont;
  const byLanguage = hanLanguage(style.language) !== null;
  let i = 0;
  const marked = hasMarks(text);
  // where a cluster set as one character ends, which its marks go with
  let clusterEnd = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const level = levels[i] ?? baseLevel;
    let font = curFont;
    // a space is matched on its own like any character (CSS Fonts 4, 5.3):
    // after one of a fallback's, it is the primary font's again, whose space
    // may be another width. One the primary font lacks stays where it is,
    // where that font has one, and is looked for as a character is where
    // it has not: a face cut down to its letters drew its missing glyph
    if (cp === 0x20 || cp === 0xa0 || cp === 0x09) {
      if (draws(baseFont, cp)) font = baseFont;
      else if (!draws(font, cp)) font = fonts.fallbackFor(0x20, family, style) ?? baseFont;
    } else if (i >= clusterEnd && !neverSwitches(cp)) {
      // the primary font always wins when it covers the char, so fallback
      // runs stay as short as possible
      if (draws(baseFont, cp)) font = baseFont;
      // a run already in a fallback stays in it where it can; not for a
      // private-use character the style keeps to its own families, which
      // that fallback may be none of; nor for a letter that is another in
      // each language, which the fallback may have been picked without
      else if (byLanguage && isHanShared(cp)) font = fonts.fallbackFor(cp, family, style) ?? baseFont;
      else if (!draws(font, cp) || (style.privateUseFallback === false && isPrivateUse(cp))) {
        font = fonts.fallbackFor(cp, family, style) ?? baseFont;
      }
      if (marked) {
        // a letter and its marks are the font's that has them as one
        // character, where it lacks one of them (CSS Fonts 4, 5.3)
        let one = composedAt(baseFont, text, i);
        if (one) font = baseFont;
        else if (font !== baseFont) one = composedAt(font, text, i);
        if (one) clusterEnd = one.end;
      }
    }
    if (cur && cur.font === font && cur.level === level) {
      cur.end = i + ch.length;
    } else {
      cur = { font, level, start: i, end: i + ch.length };
      items.push(cur);
    }
    curFont = font;
    i += ch.length;
  }

  // px added after every glyph, CSS's `letter-spacing`; 0 leaves the run
  // exactly as the font shapes it, ligatures and all
  const spacing = Number.isFinite(style.letterSpacing) ? style.letterSpacing : 0;
  const features = shapingFeatures(style);

  const runs = [];
  let width = 0;
  for (const item of items) {
    const direction = item.level & 1 ? 'rtl' : 'ltr';
    const sub = text.slice(item.start, item.end);
    // a character with a mirrored form is drawn as it in a right-to-left run
    // (UAX#9 rule L4): `>` as `<`, `(` as `)`. Every pair is one code unit,
    // so offsets and clusters are the run's own
    const drawn = direction === 'rtl' ? mirrored(sub, item.font) : sub;
    const shaped = item.font.shape(drawn, size, {
      direction,
      features,
      language: style.language
    });
    if (spacing) spaceGlyphs(shaped, spacing, sub);
    shaped.level = item.level;
    shaped.text = sub;
    shaped.start = item.start;
    shaped.end = item.end;
    width += shaped.width;
    runs.push(shaped);
  }

  return { text, width, baseLevel, runs };
}

/**
 * Reorder logical runs into visual (left-to-right drawing) order —
 * UAX#9 rule L2 applied at run granularity.
 */
export function reorderRuns(runs) {
  if (runs.length < 2) return runs.slice();
  let max = 0;
  let minOdd = Infinity;
  for (const r of runs) {
    if (r.level > max) max = r.level;
    if (r.level & 1 && r.level < minOdd) minOdd = r.level;
  }
  const out = runs.slice();
  for (let level = max; level >= minOdd; level--) {
    let start = -1;
    for (let j = 0; j <= out.length; j++) {
      if (j < out.length && out[j].level >= level) {
        if (start === -1) start = j;
      } else if (start !== -1) {
        for (let a = start, b = j - 1; a < b; a++, b--) {
          const tmp = out[a];
          out[a] = out[b];
          out[b] = tmp;
        }
        start = -1;
      }
    }
  }
  return out;
}

/**
 * A right-to-left run's text with each character that has a mirrored form
 * (Unicode's Bidi_Mirroring_Glyph) swapped for it, where the font has it:
 * UAX#9 rule L4. The text unchanged where it holds none.
 */
function mirrored(text, font) {
  let out = null;
  for (let i = 0; i < text.length; i++) {
    const swap = bidi.getMirroredCharacter(text[i]);
    if (swap && swap.length === 1 && font.hasGlyph(swap.codePointAt(0))) {
      out ??= text.split('');
      out[i] = swap;
    }
  }
  return out ? out.join('') : text;
}
