// A rule may delete a glyph, by substituting none for it: the font
// moonotype.jross.dev does, to take its program's text out of the output. The
// characters of the glyph stay in the run, on a neighbour, as HarfBuzz's
// cluster does, so a caret still counts every one of them. And a rule may make
// several glyphs of one, of which only the first stands for its character.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { deletion, multiple, withLayoutTables } from './helpers/layout-tables-fixture.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'MonelogicsSubset[wght].ttf');

function fontsWith(bytes) {
  const source = new StaticFontSource();
  source.add(bytes, { family: 'Test' });
  source.alias('sans-serif', 'Test');
  return new FontManager({ source });
}

const plain = fontsWith(readFileSync(FIXTURE)).match('Test', { size: 16 });
const id = (ch) => plain.glyphIdFor(ch.codePointAt(0));
const STYLE = { family: 'Test', size: 20 };

test('the caret counts the character of a deleted glyph', () => {
  const fonts = fontsWith(
    withLayoutTables({ GSUB: { features: { calt: [0] }, lookups: [deletion(id('e'))] } })
  );
  const layout = new TextLayout(fonts, 'aen', STYLE);
  const runs = layout.lines.flatMap((line) => line.runs.map((r) => r.run));
  const glyphs = runs.flatMap((run) => run.glyphs);
  assert.deepEqual(
    glyphs.map((g) => g.id),
    [id('a'), id('n')]
  );
  const [a] = glyphs;
  const at = (index) => layout.caretPosition(index).x;
  // the two characters before `n` are across the one glyph before it
  assert.equal(at(2), a.ax);
  assert.equal(at(3), layout.width);
  assert.ok(at(1) > 0 && at(1) < at(2), `${at(1)} between them`);
});

// fontkit keeps a Glyph by its id with the characters of whoever made it
// first, and answered a second of the same id with them, so a character was
// counted twice (https://eieio.games/shellvetica/ makes many of one mark).
test('a second glyph of one kind made from a character stands for none', () => {
  const rule = multiple(id('a'), [id('e'), id('e')]);
  const fonts = fontsWith(withLayoutTables({ GSUB: { features: { calt: [0] }, lookups: [rule] } }));
  const layout = new TextLayout(fonts, 'an', STYLE);
  const glyphs = layout.lines.flatMap((line) => line.runs.flatMap((r) => r.run.glyphs));
  assert.deepEqual(
    glyphs.map((g) => [g.id, g.codePoints]),
    [
      [id('e'), [0x61]],
      [id('e'), []],
      [id('n'), [0x6e]]
    ]
  );
});
