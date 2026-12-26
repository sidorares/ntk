// A face's cap height and x-height, where its OS/2 table states them and
// where it cannot: a table older than version 2 has neither field, and a
// face with no OS/2 table at all — Apple's Courier.ttc — has no table.
// Both are measured from the face's own `H` and `x` then (CSS Values 4,
// 6.1.1), as browsers measure them, rather than coming out as nothing: an
// `ex` in Courier was half an em in react-x11-components' <Html>, and five
// of them set a line 4.5px taller than Chrome does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import Font from '../lib/text/font.js';

const require = createRequire(import.meta.url);
const fontDir = join(dirname(require.resolve('katex/package.json')), 'dist', 'fonts');
const bytes = readFileSync(join(fontDir, 'KaTeX_Main-Regular.ttf'));

/** The sfnt's table records: tag, and where the record is. */
function records(buf) {
  const out = [];
  for (let i = 0; i < buf.readUInt16BE(4); i++) {
    const at = 12 + 16 * i;
    out.push({ tag: buf.toString('latin1', at, at + 4), at, offset: buf.readUInt32BE(at + 8) });
  }
  return out;
}

/** The font with one table left out of its directory. */
function without(buf, tag) {
  const out = Buffer.from(buf);
  const list = records(out);
  const drop = list.findIndex((r) => r.tag === tag);
  assert.ok(drop >= 0, `the font has ${tag}`);
  // the records after it move up one, and the count goes down
  out.copy(out, 12 + 16 * drop, 12 + 16 * (drop + 1), 12 + 16 * list.length);
  out.writeUInt16BE(list.length - 1, 4);
  return out;
}

/** The font with its OS/2 table's version set. */
function os2Version(buf, version) {
  const out = Buffer.from(buf);
  const os2 = records(out).find((r) => r.tag === 'OS/2');
  out.writeUInt16BE(version, os2.offset);
  return out;
}

test('a stated x-height and cap height are the ones used', () => {
  const font = Font.fromData(bytes);
  const os2 = font.fk['OS/2'];
  assert.ok(os2.version >= 2 && os2.xHeight > 0, 'KaTeX states both');
  const m = font.metrics(1000);
  const upem = font.fk.unitsPerEm;
  assert.equal(m.xHeight, (os2.xHeight / upem) * 1000);
  assert.equal(m.capHeight, (os2.capHeight / upem) * 1000);
});

for (const [name, buf] of [
  ['an OS/2 table older than version 2', os2Version(bytes, 1)],
  ['no OS/2 table at all', without(bytes, 'OS/2')],
]) {
  test(`with ${name}, the x-height and cap height are its x's and H's`, () => {
    const font = Font.fromData(buf);
    const upem = font.fk.unitsPerEm;
    const top = (cp) => (font.fk.glyphForCodePoint(cp).bbox.maxY / upem) * 1000;
    const m = font.metrics(1000);
    assert.ok(top(0x78) > 0 && top(0x48) > top(0x78), 'glyphs to measure');
    assert.equal(m.xHeight, top(0x78));
    assert.equal(m.capHeight, top(0x48));
  });
}

test('whole-pixel line metrics round each of ascent, descent and line gap', async () => {
  // as Blink rounds a font's line metrics (`SimpleFontData::PlatformInit`):
  // each part to a whole pixel, and the line height their sum
  const font = Font.fromData(bytes);
  const size = 15;
  const m = font.metrics(size);
  const w = font.metrics(size, true);
  assert.equal(w.ascent, Math.round(m.ascent));
  assert.equal(w.descent, Math.round(m.descent));
  assert.equal(w.lineGap, Math.round(m.lineGap));
  assert.equal(w.lineHeight, w.ascent + w.descent + w.lineGap);
  assert.notEqual(m.lineHeight, w.lineHeight, 'the fractional sum is another height');

  // and a layout asked for them sets its lines in them, which by default it
  // does not
  const { default: FontManager } = await import('../lib/text/fontmanager.js');
  const { TextLayout } = await import('../lib/text/layout.js');
  const fm = new FontManager({ source: { matchSorted: () => [] } });
  fm.load(bytes, { family: 'Main' });
  const style = { family: 'Main', size };
  const plain = new TextLayout(fm, [{ text: 'A' }], style).lines[0];
  const whole = new TextLayout(fm, [{ text: 'A' }], style, { wholePixelMetrics: true }).lines[0];
  assert.equal(plain.height, m.lineHeight);
  assert.equal(whole.height, w.lineHeight);
  assert.equal(whole.ascent, w.ascent);
  assert.equal(whole.descent, w.descent);
  assert.equal(whole.baseline, (w.lineHeight - w.ascent - w.descent) / 2 + w.ascent);
});

/** The font with its typographic line metrics set, and whether it asks for
 *  its lines to be made from them: bit 7 of `fsSelection`. */
function typoMetrics(buf, use, [ascender, descender, lineGap]) {
  const out = Buffer.from(buf);
  const os2 = records(out).find((r) => r.tag === 'OS/2').offset;
  const selection = out.readUInt16BE(os2 + 62);
  out.writeUInt16BE(use ? selection | 0x80 : selection & ~0x80, os2 + 62);
  out.writeInt16BE(ascender, os2 + 68);
  out.writeInt16BE(descender, os2 + 70);
  out.writeInt16BE(lineGap, os2 + 72);
  return out;
}

test('a face that asks for its typographic metrics has its lines made from them', () => {
  // as browsers have it on every platform (issue #615)
  const typo = [800, -200, 1300];
  const lines = ({ ascent, descent, lineGap, lineHeight }) => [ascent, descent, lineGap, lineHeight];
  const asks = Font.fromData(typoMetrics(bytes, true, typo), { key: 'typo' });
  for (const whole of [false, true]) {
    lines(asks.metrics(100, whole)).forEach((v, i) => assert.ok(Math.abs(v - [80, 20, 130, 230][i]) < 1e-9));
  }
  // the grid a line of it is set on is the same ascent's
  assert.ok(Math.abs(asks.gridShift(99) - (79 - 79.2)) < 1e-9);
  // one that does not keeps hhea's
  const plain = Font.fromData(bytes, { key: 'plain' });
  const without = Font.fromData(typoMetrics(bytes, false, typo), { key: 'hhea' });
  assert.deepEqual(lines(without.metrics(100)), lines(plain.metrics(100)));
});
