// A private-use character kept to the families a style names
// (`privateUseFallback: false`, issue #616).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';

const require = createRequire(import.meta.url);
const fontDir = join(dirname(require.resolve('katex/package.json')), 'dist', 'fonts');
const face = (name) => readFileSync(join(fontDir, `KaTeX_${name}.ttf`));
const ICON = '\ue00c'; // AMS has it, Main and Caligraphic have not
const BETH = '\u2136'; // the same, and no private-use character
const MAIN = 'KaTeX_Main-Regular';
const AMS = 'KaTeX_AMS-Regular';
const NAMED = { privateUseFallback: false };

function manager() {
  const source = new StaticFontSource();
  source.add(face('Main-Regular'), { family: 'Text' });
  source.add(face('AMS-Regular'), { family: 'Icons' });
  source.alias('sans-serif', 'Text');
  source.alias('fantasy', 'Icons');
  return new FontManager({ source });
}
const drawn = (fonts, text, style) =>
  fonts
    .layout(text, { size: 20, ...style })
    .lines[0].runs.flatMap(({ run }) => run.glyphs.map((g) => [run.font.postscriptName, g.id]));
const faces = (...args) => drawn(...args).map(([name]) => name);

test('a private-use character no named family has is the first one’s missing glyph', () => {
  const fonts = manager();
  // the default, asked for before and after, is any face that has it
  assert.deepEqual(faces(fonts, ICON, { family: 'Text' }), [AMS]);
  assert.deepEqual(drawn(fonts, ICON, { family: 'Text', ...NAMED }), [[MAIN, 0]]);
  assert.deepEqual(faces(fonts, ICON, { family: 'Text', privateUseFallback: true }), [AMS]);
  assert.deepEqual(drawn(fonts, ICON, { family: 'Nowhere, Text', ...NAMED }), [[MAIN, 0]]);
  // no other character is kept so, and none takes the private-use one along
  assert.deepEqual(drawn(fonts, BETH + ICON, { family: 'Text', ...NAMED }).map(([name, id]) => [name, id > 0]), [
    [AMS, true],
    [MAIN, false]
  ]);
});

test('it is drawn from a named family, a generic, or a registered font of one', () => {
  const fonts = manager();
  for (const family of ['Text, Icons', 'Text, Nowhere, icons', 'Text, fantasy']) {
    assert.deepEqual(faces(fonts, ICON, { family, ...NAMED }), [AMS], family);
  }
  assert.deepEqual(drawn(fonts, ICON, { family: 'Text, Mine', ...NAMED }), [[MAIN, 0]]);
  fonts.load(face('AMS-Regular'), { family: 'Mine' });
  assert.deepEqual(faces(fonts, ICON, { family: 'Text, Mine', ...NAMED }), [AMS]);
});

test('it is a span’s own', () => {
  const fonts = manager();
  const spans = [{ text: ICON, ...NAMED }, { text: ICON }];
  assert.deepEqual(faces(fonts, spans, { family: 'Text' }), [MAIN, AMS]);
  const others = [{ text: ICON }, { text: ICON, privateUseFallback: true }];
  assert.deepEqual(faces(fonts, others, { family: 'Text', ...NAMED }), [MAIN, AMS]);
});

test('a source that cannot say is read by its candidates’ family names', () => {
  const source = new StaticFontSource();
  source.add(face('Main-Regular'));
  source.add(face('AMS-Regular'));
  source.isOfFamily = undefined;
  const fonts = new FontManager({ source });
  assert.deepEqual(faces(fonts, ICON, { family: 'KaTeX_Main', ...NAMED }), [MAIN]);
  assert.deepEqual(faces(fonts, ICON, { family: 'KaTeX_Main, katex_ams', ...NAMED }), [AMS]);
});
