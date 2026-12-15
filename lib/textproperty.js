// The legacy text properties of an X11 window — `WM_NAME` above all, the
// title every pre-EWMH tool reads (`xprop`, `xdotool search --name`,
// `wmctrl -l`, an old window manager) — encoded the way Xlib's
// `Xutf8TextListToTextProperty` encodes them under `XStdICCTextStyle`, which
// is also what GTK does:
//
//  - **`STRING`** when every character is in Latin-1, which is what ICCCM
//    defines `STRING` as;
//  - **`COMPOUND_TEXT`** otherwise, with Latin-1 characters as single bytes
//    and each run of characters past U+00FF in a UTF-8 segment
//    (`ESC % G` … `ESC % @`, ISO 2022's switch into UTF-8 and back, which
//    Xlib, GTK and Qt all decode).
//
// Before this, `setTitle` wrote `WM_NAME` as `STRING` whatever the title
// held, and node-x11 writes a JavaScript string as Latin-1 by keeping each
// UTF-16 unit's low byte: an em dash, U+2014, became 0x14, so
// "Counter.tsx — error" read back as "Counter.tsx \024 error" and a search
// by title found nothing. `_NET_WM_NAME` (UTF-8) was always right, and
// stays the property a modern window manager reads.
//
// Pure: strings and buffers in, buffers and strings out.

const ESC = 0x1b;
// ESC % G and ESC % @: into UTF-8, and back to the ISO 2022 state compound
// text starts in, where GL is ASCII and GR is Latin-1's upper half
const INTO_UTF8 = [ESC, 0x25, 0x47];
const OUT_OF_UTF8 = [ESC, 0x25, 0x40];
const REPLACEMENT = 0x3f; // '?'

/**
 * Whether ICCCM lets a byte stand in `STRING` and in compound text's
 * Latin-1 state: the graphic characters, tab and newline. The other
 * controls — and C1, which Latin-1 leaves unassigned — are replaced.
 */
function graphic(code) {
  return (
    code === 0x09 ||
    code === 0x0a ||
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0xff)
  );
}

/** Whether `text` fits `STRING`, which is Latin-1. */
export function isLatin1(text) {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 0xff) return false;
  }
  return true;
}

/**
 * `text` as a legacy X text property: `{ type, data }`, `type` the name of
 * the property type's atom (`'STRING'` or `'COMPOUND_TEXT'`) and `data` the
 * bytes, format 8.
 *
 * @param {string} text
 * @returns {{ type: 'STRING' | 'COMPOUND_TEXT', data: Buffer }}
 */
export function encodeTextProperty(text) {
  const value = String(text ?? '');
  if (isLatin1(value)) {
    const data = Buffer.alloc(value.length);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      data[i] = graphic(code) ? code : REPLACEMENT;
    }
    return { type: 'STRING', data };
  }
  const bytes = [];
  let inUtf8 = false;
  // by code point, so a surrogate pair is one character in the segment
  for (const char of value) {
    const code = char.codePointAt(0);
    if (code <= 0xff) {
      if (inUtf8) bytes.push(...OUT_OF_UTF8);
      inUtf8 = false;
      bytes.push(graphic(code) ? code : REPLACEMENT);
    } else {
      if (!inUtf8) bytes.push(...INTO_UTF8);
      inUtf8 = true;
      // a lone surrogate comes out as U+FFFD, which is still a character
      for (const b of Buffer.from(char, 'utf8')) bytes.push(b);
    }
  }
  if (inUtf8) bytes.push(...OUT_OF_UTF8);
  return { type: 'COMPOUND_TEXT', data: Buffer.from(bytes) };
}

/**
 * Compound text back to a string — the subset `encodeTextProperty` writes,
 * which is also what Xlib's UTF-8 text style and GTK write: ASCII and
 * Latin-1 bytes, and UTF-8 segments between `ESC % G` and `ESC % @`.
 *
 * Any other ISO 2022 escape — a designation of ASCII or Latin-1, which
 * changes nothing here, or one of a legacy CJK or Cyrillic charset, which
 * this does not carry tables for — is skipped, and the bytes after it are
 * read as Latin-1. So text from an old client in one of those charsets
 * comes back garbled rather than dropped, which is no worse than reading
 * the property as `STRING` was.
 *
 * @param {Buffer} data
 * @returns {string}
 */
export function decodeCompoundText(data) {
  let out = '';
  let i = 0;
  let utf8From = -1;
  while (i < data.length) {
    if (data[i] !== ESC) {
      if (utf8From < 0) out += String.fromCharCode(data[i]);
      i++;
      continue;
    }
    // ESC, intermediates 0x20-0x2f, one final byte 0x30-0x7e
    let end = i + 1;
    while (end < data.length && data[end] >= 0x20 && data[end] <= 0x2f) end++;
    const isPercent = end === i + 2 && data[i + 1] === 0x25;
    if (utf8From >= 0) {
      // only ESC % @ ends a UTF-8 segment; anything else inside it is bytes
      if (isPercent && data[end] === 0x40) {
        out += data.subarray(utf8From, i).toString('utf8');
        utf8From = -1;
        i = end + 1;
      } else {
        i++;
      }
      continue;
    }
    if (isPercent && data[end] === 0x47) utf8From = end + 1;
    i = Math.min(end + 1, data.length);
  }
  if (utf8From >= 0) out += data.subarray(utf8From).toString('utf8');
  return out;
}
