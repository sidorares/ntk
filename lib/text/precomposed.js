// A letter written as a base and its combining marks, in a face that has the
// two as one character and lacks a mark: CSS has the face support the
// cluster by the character it is canonically equivalent to (CSS Fonts 4,
// 5.3), where a code point at a time the mark was taken from another face,
// over a base from this one. File names from macOS are written so.

const MARK = /^\p{M}$/u;
const ANY_MARK = /\p{M}/u;

/** Whether a character is a combining mark. */
export function isMark(cp) {
  return cp >= 0x300 && MARK.test(String.fromCodePoint(cp));
}

/** Whether `text` has a combining mark in it. */
export function hasMarks(text) {
  // none is below U+0300, which most text is throughout
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) >= 0x300) return ANY_MARK.test(text);
  return false;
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

/**
 * The character `font` has for the base and marks that start at `at`, and
 * where they end: `{ char, end }`. Null where they are not one character, or
 * the font does not have it — or has the base and each mark, and sets them
 * itself.
 */
export function composedAt(font, text, at) {
  let end = at + (text.codePointAt(at) > 0xffff ? 2 : 1);
  let lacks = !font.hasGlyph(text.codePointAt(at));
  const base = end;
  while (end < text.length) {
    const ch = String.fromCodePoint(text.codePointAt(end));
    if (!MARK.test(ch)) break;
    lacks ||= !font.hasGlyph(ch.codePointAt(0));
    end += ch.length;
  }
  if (end === base || !lacks) return null;
  const char = text.slice(at, end).normalize('NFC');
  const code = char.codePointAt(0);
  return char.length === (code > 0xffff ? 2 : 1) && font.hasGlyph(code) ? { char, end } : null;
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
