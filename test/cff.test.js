// Text in a CFF font whose top DICT has FDSelect before CharStrings
// (issue #648): fontkit gave up on the table, and drawing any of it threw.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import Font from '../lib/text/font.js';
import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';

const bytes = readFileSync(new URL('./fixtures/NotoSansCJKjp-Regular-subset.otf', import.meta.url));

test('a CFF font with FDSelect before CharStrings has outlines, and text in it is laid out', () => {
  const font = Font.fromData(bytes, { key: 'cjk' });
  assert.equal(font.drawable, true);
  // U+3001, as HarfBuzz draws it from the same file
  assert.equal(
    font.fk.glyphForCodePoint(0x3001).path.toSVG(),
    'M273 -56L341 2C279 75 189 166 117 224L52 167C123 109 209 23 273 -56Z'
  );
  const source = new StaticFontSource();
  source.add(bytes, { family: 'CJK' });
  const [line] = new FontManager({ source }).layout('\u3001\u3001', { family: 'CJK', size: 20 }).lines;
  assert.equal(line.width, 40);
  assert.ok(line.runs.every(({ run }) => run.glyphs.every((g) => g.id > 0)));
});
