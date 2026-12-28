// A face's rules go on past a character that is not seen: a joiner or a soft
// hyphen between two letters leaves them in each other's context and in their
// ligature, as HarfBuzz has it (issue #672). WPT's
// css/css-text/shaping/shaping-023 and -025.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { shapeText } from '../lib/text/shape.js';
import { chained, ligatures, substitution, withLayoutTables } from './helpers/layout-tables-fixture.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'MonelogicsSubset[wght].ttf');

function fontsWith(bytes) {
  const source = new StaticFontSource();
  source.add(bytes, { family: 'Test' });
  source.alias('sans-serif', 'Test');
  return new FontManager({ source });
}

const plain = fontsWith(readFileSync(FIXTURE)).match('Test', { size: 16 });
const id = (ch) => plain.glyphIdFor(ch.codePointAt(0));
const ids = (text) => [...text].map(id);

// `ga` is one glyph, D, and an `n` after an `e` is N
const fonts = fontsWith(
  withLayoutTables({
    GSUB: {
      features: { liga: [0], calt: [1] },
      lookups: [ligatures([[ids('ga'), id('D')]]), chained(6, ids('e'), id('n'), 2), substitution(id('n'), id('N'))]
    }
  })
);
const STYLE = { family: 'Test', size: 20 };
// the glyphs with a width: an unseen character has none
const drawn = (runs) => runs.flatMap((run) => run.glyphs.filter((g) => g.ax > 0).map((g) => g.id));
const shaped = (text) => drawn(shapeText(fonts, text, STYLE).runs);
const laidOut = (content) =>
  new TextLayout(fonts, content, STYLE).lines.flatMap((line) => drawn(line.runs.map((r) => r.run)));

const JOINER = '\u200d';
const SOFT_HYPHEN = '\u00ad';

test('a context and a ligature reach across a character that is not seen', () => {
  assert.deepEqual(shaped('len'), ids('leN'));
  assert.deepEqual(shaped('gal'), ids('Dl'));
  for (const between of [JOINER, JOINER + JOINER, SOFT_HYPHEN]) {
    const name = escape(between);
    assert.deepEqual(shaped(`le${between}n`), ids('leN'), `a context, ${name}`);
    assert.deepEqual(shaped(`g${between}al`), ids('Dl'), `a ligature, ${name}`);
  }
});

test('and so in a layout, whose text may be in spans of its own', () => {
  assert.deepEqual(laidOut(`le${JOINER}n`), ids('leN'));
  const spans = [`le${JOINER}`, `${JOINER}n${JOINER}`, `${JOINER}l`].map((text) => ({ text }));
  assert.deepEqual(laidOut(spans), ids('leNl'));
});
