// A letter written as a base and combining marks, in a face that has it as
// one character and not the mark: set in that face, as that character (CSS
// Fonts 4, 5.3; issue #604). The mark went to a fallback, over a base from
// the first face. WPT's css/css-fonts/cluster-matching-canonical-equivalence.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { withCharacters } from './helpers/cmap-fixture.js';

const ACUTE = 0x301;
const DOT = 0x323;
const HIRIQ = 0x5b4;
// glyph ids of the fixture's, any that differ
const [A, E, X, SPACE, E_ACUTE, E_BOTH, MARK, YOD, YOD_HIRIQ] = [11, 13, 14, 72, 2, 7, 9, 15, 16];

const composed = {
  0x20: SPACE, 0x61: A, 0x65: E, 0x78: X, 0xe9: E_ACUTE, 0x5d9: YOD, 0xfb1d: YOD_HIRIQ
};
const marks = { 0x20: SPACE, 0x65: E, [ACUTE]: MARK, [DOT]: MARK };

function fontsOf(...faces) {
  const source = new StaticFontSource();
  faces.forEach((glyphs, i) => source.add(withCharacters(glyphs), { family: `F${i}` }));
  source.alias('sans-serif', 'F0');
  return new FontManager({ source });
}
const style = { family: 'F0', size: 20 };
const set = (fonts, text, options) =>
  new TextLayout(fonts, text, style, options).lines[0].runs.map((r) => [r.run.font.family ?? r.run.font.key, r.run.glyphs.map((g) => g.id)]);
const ids = (...args) => set(...args).map(([, glyphs]) => glyphs);

test('a base and a mark the face lacks are the one character it has for them', () => {
  const fonts = fontsOf(composed, marks);
  assert.deepEqual(ids(fonts, 'xe\u0301a'), [[X, E_ACUTE, A]], 'one run, in the first face');
  assert.deepEqual(ids(fonts, 'x\u00e9a'), [[X, E_ACUTE, A]], 'as the one character is');
  // the face alone, and the canvas's whole text
  const face = fonts.match('F0', { size: 20 });
  const { glyphs } = face.shape('xe\u0301', 20);
  assert.deepEqual(glyphs.map((g) => [g.id, g.codePoints]), [[X, [0x78]], [E_ACUTE, [0x65, ACUTE]]]);
  assert.deepEqual(fonts.shape('e\u0301', style).runs[0].glyphs.map((g) => g.id), [E_ACUTE]);
});

test('carets and lines go by the text as written', () => {
  const fonts = fontsOf(composed, marks);
  const text = 'xe\u0301a xe\u0301';
  const layout = new TextLayout(fonts, text, style);
  const x = [0, 1, 2, 3, 4].map((i) => layout.caretPosition(i).x);
  assert.ok(x[1] < x[3] && x[3] < x[4], String(x));
  // between the letter and its mark is after the two, and a point in the
  // glyph is before them or after
  assert.equal(x[2], x[3]);
  assert.deepEqual([0.2, 0.45, 0.55, 0.8].map((at) => layout.indexAt(x[1] + (x[3] - x[1]) * at, 1)), [1, 1, 3, 3]);
  const rtl = new TextLayout(fonts, `\u202e${text.slice(0, 4)}`, style);
  const [, , before, inside, after] = [0, 1, 2, 3, 4].map((i) => rtl.caretPosition(i).x);
  assert.ok(before > after && inside === after, `${before} ${inside} ${after}`);
  assert.deepEqual([0.2, 0.8].map((at) => rtl.indexAt(after + (before - after) * at, 1)), [4, 2]);
  assert.equal(layout.indexAt(x[3], 1), 3);
  assert.equal(layout.indexAt(x[4], 1), 4);
  const wrapped = new TextLayout(fonts, text, style, { maxWidth: x[4] + 0.01 });
  assert.deepEqual(wrapped.lines.map((l) => [l.start, l.end]), [[0, 5], [5, 8]]);
});

test('a letter takes as many of its marks as the face has a character for, and one without the character goes without', () => {
  // the base and the mark, both the face's: the glyph drawn with the two all
  // the same, as HarfBuzz composes them, and not a mark placed over a letter
  // (WPT's text-transform-upperlower-035)
  const all = { ...composed, [ACUTE]: MARK, [DOT]: X };
  assert.deepEqual(ids(fontsOf(all), 'e\u0301'), [[E_ACUTE]]);
  // a mark more than it has one for is placed over that
  assert.deepEqual(ids(fontsOf(all), 'e\u0301\u0301'), [[E_ACUTE, MARK]]);
  assert.deepEqual(ids(fontsOf(all), 'x\u0301'), [[X, MARK]], 'none for the two');
  // a mark with no letter, and one of a script whose shaper places it
  assert.deepEqual(ids(fontsOf(all), '\u0301\u0301'), [[MARK, MARK]]);
  assert.deepEqual(ids(fontsOf({ 0x9c7: A, 0x9be: X, 0x9cb: E }), '\u09c7\u09be'), [[A, X]]);
  // no such character: the mark from the next face, as ever
  assert.deepEqual(ids(fontsOf({ 0x65: E }, marks), 'e\u0301'), [[E], [MARK]]);
  // two marks are one character or none: in either order written
  const both = fontsOf({ ...composed, 0x1eb9: X, 0x1ec7: E_BOTH, 0xea: A });
  assert.deepEqual(ids(both, 'e\u0302\u0323'), [[E_BOTH]]);
  assert.deepEqual(ids(both, 'e\u0323\u0302'), [[E_BOTH]]);
  // the base missing too, and a fallback that has the character
  assert.deepEqual(ids(fontsOf({ 0xe9: E_ACUTE }), 'e\u0301'), [[E_ACUTE]]);
  assert.deepEqual(ids(fontsOf({ 0x78: X }, { 0x65: E, 0xe9: E_ACUTE }), 'xe\u0301'), [[X], [E_ACUTE]]);
});

test('a Hangul syllable written in jamo is the one glyph the face has for it', () => {
  // fontkit composes them only where a face lists the Hangul script, and in
  // Arial Unicode a syllable was three letters side by side (WPT's
  // word-break-break-all-032)
  const [L, V, T] = ['\u1112', '\u1161', '\u11ab'];
  const jamo = { [L.charCodeAt(0)]: A, [V.charCodeAt(0)]: E, [T.charCodeAt(0)]: X };
  const fonts = fontsOf({ ...jamo, 0xd55c: E_ACUTE, 0xd558: E_BOTH });
  // a line may break between the two, so they are a run each
  assert.deepEqual(ids(fonts, L + V + T + L + V), [[E_ACUTE], [E_BOTH]]);
  assert.deepEqual(ids(fonts, `\ud558${T}`), [[E_ACUTE]], 'a syllable, and the jamo that ends it');
  // the glyph stands for the three, and a caret is before them or after
  const layout = new TextLayout(fonts, L + V + T + L, style);
  const x = [0, 1, 2, 3, 4].map((i) => layout.caretPosition(i).x);
  assert.ok(x[0] < x[1] && x[1] === x[2] && x[2] === x[3] && x[3] < x[4], String(x));
  // one the face has no glyph for is its jamo, as it was
  assert.deepEqual(ids(fontsOf(jamo), L + V + T), [[A, E, X]]);
});

test('right-to-left, the glyphs keep their text in visual order', () => {
  // U+FB1D is a composition exclusion: not what NFC makes, so not used
  const fonts = fontsOf(composed);
  const face = fonts.match('F0', { size: 20 });
  assert.equal(face.shape(`\u05d9${String.fromCodePoint(HIRIQ)}`, 20, { direction: 'rtl' }).glyphs.some((g) => g.id === YOD_HIRIQ), false);
  const { glyphs } = face.shape('xe\u0301a', 20, { direction: 'rtl' });
  assert.deepEqual(glyphs.map((g) => [g.id, g.codePoints]), [[A, [0x61]], [E_ACUTE, [0x65, ACUTE]], [X, [0x78]]]);
});
