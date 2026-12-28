// A character that is not seen, a joiner or a soft hyphen, is hidden as the
// face's space with no advance. A face with no space has nothing to put there,
// and drew its missing-glyph box: the glyph is left out, as HarfBuzz leaves
// it, and its character is on the glyph beside it. WPT's
// css/css-text/zwnj-renders-invisible.html.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { shapeText } from '../lib/text/shape.js';
import { withCharacters } from './helpers/cmap-fixture.js';
import { substitution, withLayoutTables } from './helpers/layout-tables-fixture.js';

const A = 5;
const B = 6;
const HYPHEN = 7;
const JOINER = 9;
const MAP = { 0x2d: HYPHEN, 0x61: A, 0x62: B, 0x5d0: A, 0x5d1: B, 0x200d: JOINER };

function fontsWith(bytes) {
  const source = new StaticFontSource();
  source.add(bytes, { family: 'Test' });
  source.alias('sans-serif', 'Test');
  return new FontManager({ source });
}

const GSUB = { features: { calt: [0] }, lookups: [substitution(HYPHEN, B)] };
// shaped by fontkit's OpenType engine, and glyph for character
const FACES = {
  'with a GSUB': fontsWith(withCharacters(MAP, withLayoutTables({ GSUB }))),
  'with no layout tables': fontsWith(withCharacters(MAP, withLayoutTables({})))
};
const STYLE = { family: 'Test', size: 20 };
const glyphs = (fonts, text) => shapeText(fonts, text, STYLE).runs.flatMap((run) => run.glyphs);
const ids = (list) => list.map((g) => g.id);
const chars = (list) => list.map((g) => String.fromCodePoint(...g.codePoints));

for (const [name, fonts] of Object.entries(FACES)) {
  test(`a face with no space draws nothing for a character that is not seen, ${name}`, () => {
    for (const unseen of ['\u200d', '\u00ad', '\u034f\u200c', '\u{e0100}']) {
      const between = glyphs(fonts, `a${unseen}b`);
      assert.deepEqual(ids(between), [A, B], escape(unseen));
      assert.deepEqual(chars(between), [`a${unseen}`, 'b'], escape(unseen));
      // fontkit's own cmap reading drops a variation selector with no base
      if (unseen === '\u{e0100}') continue;
      const first = glyphs(fonts, `${unseen}ab`);
      assert.deepEqual(ids(first), [A, B], `${escape(unseen)} first`);
      assert.deepEqual(chars(first), [`${unseen}a`, 'b'], `${escape(unseen)} first`);
      assert.deepEqual(glyphs(fonts, unseen), [], `${escape(unseen)} alone`);
    }
  });

  test(`and so in right-to-left text, ${name}`, () => {
    const run = glyphs(fonts, '\u05d0\u200d\u05d1');
    assert.deepEqual(ids(run), [B, A]);
    assert.deepEqual(chars(run), ['\u05d1', '\u05d0\u200d']);
    const first = glyphs(fonts, '\u200f\u05d0\u05d1');
    assert.deepEqual(chars(first), ['\u05d1', '\u200f\u05d0']);
  });

  test(`its caret counts the character, ${name}`, () => {
    for (const [text, plain] of [['a\u200dbb', 'abb'], ['\u200dabb', 'abb']]) {
      const layout = new TextLayout(fonts, text, STYLE);
      const whole = new TextLayout(fonts, plain, STYLE);
      assert.equal(layout.width, whole.width);
      // before the character and after it is one place, not inside a letter
      const at = text.indexOf('\u200d');
      assert.equal(layout.caretPosition(at).x, whole.caretPosition(at).x);
      assert.equal(layout.caretPosition(at + 1).x, whole.caretPosition(at).x);
      assert.equal(layout.caretPosition(3).x, whole.caretPosition(2).x);
      assert.equal(layout.caretPosition(4).x, whole.width);
    }
    const alone = new TextLayout(fonts, '\u034f\u200c', STYLE);
    assert.equal(alone.width, 0);
    assert.equal(alone.caretPosition(2).x, 0);
  });

  test(`a line still ends at its soft hyphen, ${name}`, () => {
    const { width } = new TextLayout(fonts, 'aa-', STYLE);
    const layout = new TextLayout(fonts, 'aa\u00adbb', STYLE, { maxWidth: width + 0.5 });
    assert.deepEqual(
      layout.lines.map((line) => line.runs.flatMap((r) => ids(r.run.glyphs)).length),
      [3, 2]
    );
    assert.equal(ids(layout.lines.flatMap((l) => l.runs.flatMap((r) => r.run.glyphs))).includes(0), false);
  });
}

test('a glyph the face put in place of the character is drawn', () => {
  const drawn = fontsWith(
    withCharacters(MAP, withLayoutTables({ GSUB: { features: { calt: [0] }, lookups: [substitution(JOINER, B)] } }))
  );
  assert.deepEqual(ids(glyphs(drawn, 'a\u200da')), [A, B, A]);
});
