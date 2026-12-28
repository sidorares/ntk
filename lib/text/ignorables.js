// Which default-ignorable characters fontkit hides once a run is shaped.
//
// A character such as a joiner, a soft hyphen or a variation selector is not
// to be seen, and fontkit puts the space glyph with no advance in place of
// each. HarfBuzz leaves alone those the face's GSUB has put another glyph in
// place of, since the face draws that one on purpose: a Mongolian vowel
// separator (U+180E) is a narrow gap between a word's stem and its last
// vowel, and it came out with no width at all. And it deletes those of a face
// with no space, where there is nothing to put in their place (issue #685).

/**
 * Whether a character is one that is not to be seen: Unicode's
 * Default_Ignorable_Code_Point but for the Hangul fillers, as HarfBuzz and
 * fontkit have them. None is a reason to change font: a word with a soft
 * hyphen in it is one word, in a face with no glyph for one as well.
 */
export function isDefaultIgnorable(cp) {
  if (cp < 0x034f) return cp === 0xad;
  return (
    cp === 0x034f ||
    cp === 0x061c ||
    cp === 0x17b4 ||
    cp === 0x17b5 ||
    (cp >= 0x180b && cp <= 0x180f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0xfeff ||
    (cp >= 0xfff0 && cp <= 0xfff8) ||
    (cp >= 0x1bca0 && cp <= 0x1bca3) ||
    (cp >= 0x1d173 && cp <= 0x1d17a) ||
    (cp >= 0xe0000 && cp <= 0xe0fff)
  );
}

/** A glyph to be left out of the run it is in (`leaveOutHidden`). */
const HIDDEN = Symbol('hidden');

/**
 * Has a face keep what its GSUB made of a default-ignorable character, and,
 * where it has no space to hide one as, mark its glyph as one to leave out:
 * fontkit puts the face's missing glyph there, which is drawn as a box.
 *
 * @param {object} fk a fontkit font
 * @returns {boolean} whether its runs may hold glyphs to leave out
 */
export function hideIgnorables(fk) {
  let engine;
  let substitutes;
  let blank;
  try {
    engine = fk._layoutEngine;
    substitutes = !!engine?.engine?.GSUBProcessor;
    blank = fk.hasGlyphForCodePoint(0x20);
  } catch {
    return false; // a table that does not read is the layout's to report
  }
  if (typeof engine?.isDefaultIgnorable !== 'function') return false;
  if (!Object.hasOwn(engine, 'hideDefaultIgnorables') && (substitutes || !blank)) {
    engine.hideDefaultIgnorables = function (glyphs, positions) {
      for (let i = 0; i < glyphs.length; i++) {
        const ch = glyphs[i].codePoints[0];
        if (!this.isDefaultIgnorable(ch)) continue;
        if (substitutes && glyphs[i].id !== fk.glyphForCodePoint(ch).id) continue;
        glyphs[i] = blank ? fk.glyphForCodePoint(0x20) : Object.create(glyphs[i], { [HIDDEN]: { value: true } });
        positions[i].xAdvance = 0;
        positions[i].yAdvance = 0;
      }
    };
  }
  return !blank;
}

/** Whether a glyph fontkit laid out is one to leave out. */
export const isHidden = (glyph) => glyph[HIDDEN] === true;

/**
 * A run's glyphs without those at the indexes `hidden`, as HarfBuzz deletes
 * them. A run still stands for all of its text: the characters of one left
 * out are the glyph's before it, or, where it is the first, the one's after
 * it. A run of nothing else has no glyphs.
 *
 * @param {Array<{codePoints: number[]}>} glyphs in visual order
 * @param {Set<number>} hidden
 * @param {boolean} rtl
 */
export function leaveOutHidden(glyphs, hidden, rtl) {
  const kept = [];
  let leading = [];
  for (let k = 0; k < glyphs.length; k++) {
    const i = rtl ? glyphs.length - 1 - k : k;
    const g = glyphs[i];
    if (!hidden.has(i)) {
      if (leading.length) g.codePoints = [...leading, ...g.codePoints];
      leading = [];
      kept.push(g);
    } else if (kept.length) {
      const before = kept[kept.length - 1];
      before.codePoints = [...before.codePoints, ...g.codePoints];
    } else leading.push(...g.codePoints);
  }
  return rtl ? kept.reverse() : kept;
}
