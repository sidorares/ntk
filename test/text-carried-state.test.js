// A face that runs a program in its rules keeps the program's state in glyphs
// of its own, which no character is, and reads it back words later:
// https://eieio.games/shellvetica/ draws a listing under `ls` from what was
// typed before it. Which words come out otherwise together cannot be asked of
// two neighbours there, so such a face's words are shaped as one, and a line
// keeps its share where it breaks at a space, as a browser's does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { chained, glyphClasses, multiple, substitution, withLayoutTables } from './helpers/layout-tables-fixture.js';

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

const MARK = 20; // a glyph of the fixture's that no character is
const IGNORE_LIGATURES = 4;

// a `g` leaves the mark behind it, and an `n` anywhere after it is an N. The
// space and the letters between are classed as ligatures, which the rule that
// looks back passes over, so no rule of it names them. The last rule reads the
// mark before a space, a glyph no character is, which says the face keeps state
const RULES = {
  GSUB: {
    features: { calt: [0, 1, 2] },
    lookups: [
      multiple(id('g'), [id('g'), MARK]),
      { ...chained(6, [MARK], id('n'), 3), flags: IGNORE_LIGATURES },
      chained(6, [MARK, id(' ')], id('h'), 3),
      substitution(id('n'), id('N'))
    ]
  },
  GDEF: glyphClasses([[MARK, 3], ...ids(' lo').map((g) => [g, 2])])
};

const fonts = fontsWith(withLayoutTables(RULES));
const STYLE = { family: 'Test', size: 20 };
const layout = (content, options) => new TextLayout(fonts, content, STYLE, options);
const glyphs = (l) => l.lines.map((line) => line.runs.flatMap((r) => r.run.glyphs.map((g) => g.id)));
const whole = () => [id('g'), MARK, ...ids(' lo '), id('N')];

test('what a word leaves for a later one reaches it past the words between', () => {
  assert.deepEqual(glyphs(layout('g lo n')), [whole()]);
  // a span of another colour is shaped with the rest
  const spans = [{ text: 'g lo ' }, { text: 'n', color: 'red' }];
  assert.deepEqual(glyphs(layout(spans)), [whole()]);
});

test('a line that ends at a space keeps what the whole came to', () => {
  const l = layout('g lo n', { maxWidth: layout('g lo ').width + 1 });
  assert.equal(l.lines.length, 2);
  assert.deepEqual(glyphs(l)[1], [id('N')]);
});

test('a forced break ends what is shaped together', () => {
  assert.deepEqual(glyphs(layout('g lo\nn'))[1], ids('n'));
});
