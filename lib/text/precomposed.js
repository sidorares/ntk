// A letter written as a base and its combining marks, or as the jamo of a
// Hangul syllable, in a face that has them as one character: set as that, as
// HarfBuzz composes them. A mark placed over a letter is a guess beside the
// glyph drawn with it, and a syllable was two or three letters side by side.
// And where the face lacks a mark, CSS has it support the cluster by the
// character it is canonically equivalent to (CSS Fonts 4, 5.3), where a code
// point at a time the mark was taken from another face, over a base from this
// one. File names from macOS are written so.

/** The jamo that follow another in a syllable: its vowel and its end. */
const PART = '\\p{M}\\u1161-\\u1175\\u11a8-\\u11c2';
const MARK = new RegExp(`^[${PART}]$`, 'u');
const ANY_MARK = new RegExp(`[${PART}]`, 'u');

/** What a letter is composed with in a face that has the two apart as well:
 *  the diacritics, Arabic's madda and hamzas, kana's sound marks and the jamo.
 *  An Indic script's marks are its shaper's to place, which knows them apart. */
const COMPOSING = /^[\u0300-\u036f\u0653-\u0655\u1161-\u1175\u11a8-\u11c2\u3099\u309a]+$/;

/** Whether a character is a part of the letter before it: a combining mark,
 *  or a jamo that follows another. */
export function isMark(cp) {
  return cp >= 0x300 && MARK.test(String.fromCodePoint(cp));
}

/** Whether `text` has such a character in it. */
export function hasMarks(text) {
  // none is below U+0300, which most text is throughout
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) >= 0x300) return ANY_MARK.test(text);
  return false;
}

/**
 * The character `font` has for the base that starts at `at` and the marks
 * after it, and where they end: `{ char, end }`. As many of the marks as it
 * has a character for: `Ϊ` and an acute for an `Ι` with both, which are no
 * one character. Null where it has none.
 */
export function composedAt(font, text, at) {
  const start = text.codePointAt(at);
  const base = at + (start > 0xffff ? 2 : 1);
  if (base >= text.length || !isMark(text.codePointAt(base)) || isMark(start)) return null;
  let lacks = !font.hasGlyph(start);
  const ends = [];
  for (let end = base; end < text.length; ) {
    const cp = text.codePointAt(end);
    if (!isMark(cp)) break;
    lacks ||= !font.hasGlyph(cp);
    end += cp > 0xffff ? 2 : 1;
    ends.push(end);
  }
  for (let i = ends.length - 1; i >= 0; i--) {
    if (!lacks && !COMPOSING.test(text.slice(base, ends[i]))) continue;
    const char = text.slice(at, ends[i]).normalize('NFC');
    const code = char.codePointAt(0);
    if (char.length === (code > 0xffff ? 2 : 1) && font.hasGlyph(code)) return { char, end: ends[i] };
  }
  return null;
}

/**
 * `text` with each such cluster as the one character `font` has for it, and a
 * character it has no glyph for as the one that stands in for it, and
 * `restore`, which gives the shaped glyphs back the code points the text was
 * written in, so that a caret and a selection still see those. Null for a
 * text with none.
 */
export function composeFor(font, text) {
  if (!hasMarks(text) && !LOOKS_LIKE.test(text)) return null;
  let composed = '';
  const written = new Map(); // where a character is in `composed` -> as written
  for (let i = 0; i < text.length; ) {
    const one = composedAt(font, text, i);
    if (one) written.set(composed.length, Array.from(text.slice(i, one.end), (ch) => ch.codePointAt(0)));
    let ch = one ? one.char : String.fromCodePoint(text.codePointAt(i));
    i = one ? one.end : i + ch.length;
    const like = one ? 0 : standIn(font, ch.codePointAt(0));
    if (like) {
      written.set(composed.length, [ch.codePointAt(0)]);
      ch = String.fromCodePoint(like);
    }
    composed += ch;
  }
  if (!written.size) return null;
  return {
    text: composed,
    /** `glyphs` in the order of the text */
    restore(glyphs) {
      let at = 0;
      for (const g of glyphs) {
        const codePoints = [];
        for (const cp of g.codePoints) {
          codePoints.push(...(written.get(at) ?? [cp]));
          at += cp > 0xffff ? 2 : 1;
        }
        g.codePoints = codePoints;
      }
    }
  };
}

/**
 * The character whose glyph `font` draws `cp` with where it has none for it,
 * and 0 where there is none or it needs none: its space for a no-break space
 * or a tab, and its hyphen for a non-breaking one, as HarfBuzz has it. Many a
 * web font is cut down to a set that leaves them out, and drew its missing
 * glyph, or another face's hyphen, of another length and height.
 */
function standIn(font, cp) {
  const like = cp === 0xa0 || cp === 0x09 ? 0x20 : cp === 0x2011 ? 0x2010 : 0;
  return like && !font.hasGlyph(cp) && font.hasGlyph(like) ? like : 0;
}

/** Whether `font` draws `cp`: with a glyph of its own, or with that of the
 *  character it looks like. */
export const draws = (font, cp) => font.hasGlyph(cp) || standIn(font, cp) !== 0;

/** Whether `text` has a character another may stand in for. */
const LOOKS_LIKE = /[\t\u00a0\u2011]/;
