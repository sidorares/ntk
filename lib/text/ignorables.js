// Which default-ignorable characters fontkit hides once a run is shaped.
//
// A character such as a joiner, a soft hyphen or a variation selector is not
// to be seen, and fontkit puts the space glyph with no advance in place of
// each. HarfBuzz leaves alone those the face's GSUB has put another glyph in
// place of, since the face draws that one on purpose: a Mongolian vowel
// separator (U+180E) is a narrow gap between a word's stem and its last
// vowel, and it came out with no width at all.

/**
 * Has a face keep what its GSUB made of a default-ignorable character.
 * Nothing for a face fontkit does not shape through one.
 *
 * @param {object} fk a fontkit font
 */
export function keepSubstituted(fk) {
  let engine;
  try {
    engine = fk._layoutEngine;
    if (!engine?.engine?.GSUBProcessor) return;
  } catch {
    return; // a table that does not read is the layout's to report
  }
  if (typeof engine.isDefaultIgnorable !== 'function' || Object.hasOwn(engine, 'hideDefaultIgnorables')) return;
  engine.hideDefaultIgnorables = function (glyphs, positions) {
    for (let i = 0; i < glyphs.length; i++) {
      const ch = glyphs[i].codePoints[0];
      if (!this.isDefaultIgnorable(ch) || glyphs[i].id !== fk.glyphForCodePoint(ch).id) continue;
      glyphs[i] = fk.glyphForCodePoint(0x20);
      positions[i].xAdvance = 0;
      positions[i].yAdvance = 0;
    }
  };
}
