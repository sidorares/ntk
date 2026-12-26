// A paragraph is shaped a word at a time, and a face's rules that go on past
// a space — a ligature of two words, a context that reaches the word before —
// are applied across it all the same, where the words are on one line
// (issue #594). WPT's css/css-fonts/font-features-across-space-1 to -3.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { shapeText } from '../lib/text/shape.js';
import { adjustment, chained, ligatures, substitution, withLayoutTables } from './helpers/layout-tables-fixture.js';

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

// `ga lo` is one glyph, D, and an `n` after a space is N; an `s` after one is
// set 200 units further from what follows it. One glyph of context: fontkit
// reads a longer backtrack the wrong way round
const RULES = {
  GSUB: {
    features: { liga: [0], calt: [1] },
    lookups: [ligatures([[ids('ga lo'), id('D')]]), chained(6, ids(' '), id('n'), 2), substitution(id('n'), id('N'))]
  },
  GPOS: { features: { kern: [0] }, lookups: [chained(8, ids(' '), id('s'), 1), adjustment(id('s'), 200)] }
};

const fonts = fontsWith(withLayoutTables(RULES));
const STYLE = { family: 'Test', size: 20 };
const layout = (content, options, style = STYLE, manager = fonts) => new TextLayout(manager, content, style, options);
const glyphs = (l) => l.lines.map((line) => line.runs.flatMap((r) => r.run.glyphs.map((g) => g.id)));
const shapedWhole = (text, style = STYLE) => shapeText(fonts, text, style).runs.flatMap((r) => r.glyphs);

describe('shaping across spaces', () => {
  test('a ligature, a context and its kerning go on past a space, as the text shaped whole has them', () => {
    for (const text of ['ga lo', 'del nod', 'he sad', 'an ga load of gall nodes and he sang ga lo', 'san dolna']) {
      const l = layout(text);
      const whole = shapedWhole(text);
      assert.deepEqual(glyphs(l), [whole.map((g) => g.id)], text);
      const width = whole.reduce((w, g) => w + g.ax, 0);
      assert.ok(Math.abs(l.width - width) < 1e-6, `${text}: ${l.width}, ${width}`);
    }
    assert.deepEqual(glyphs(layout('ga lo')), [[id('D')]]);
    assert.deepEqual(glyphs(layout('del nod')), [ids('del Nod')]);
  });

  test('a line that ends between the words shapes each apart', () => {
    const apart = Math.max(layout('ga').width, layout('lo').width);
    // room for the ligature, which is narrower than the words, and not
    const l = layout('ga lo', { maxWidth: apart });
    assert.deepEqual(glyphs(l), layout('ga lo').width <= apart ? [[id('D')]] : [ids('ga'), ids('lo')]);
    const one = layout('del nod', { maxWidth: Math.max(layout('del').width, layout('nod').width) + 1 });
    assert.deepEqual(glyphs(one), [ids('del'), ids('nod')]);
    // nor is a word cut that is wider than the ligature it is in, as an icon's
    // name is in the icon's box
    const box = { maxWidth: layout('ga lo').width + 1 };
    assert.ok(box.maxWidth < layout('ga').width);
    assert.deepEqual(glyphs(layout('ga lo', box)), [[id('D')]]);
    assert.deepEqual(glyphs(layout('n ga lo', box)), [ids('n'), [id('D')]]);
    // a word before it on the line ends the line and not the ligature
    const after = layout('sang ga lo', { maxWidth: layout('sang').width + 1 });
    assert.deepEqual(glyphs(after), [ids('sang'), [id('D')]]);
    // which goes on the line where it fits and its first word would not
    const beside = layout('sang ga lo', { maxWidth: layout('sang ga').width - 1 });
    assert.deepEqual(glyphs(beside), [[...ids('sang '), id('D')]]);
    // and a forced break is no space
    assert.deepEqual(glyphs(layout('ga\nlo')), [ids('ga'), ids('lo')]);
  });

  test('a run of words that go together is broken where it fits, each line shaped as it is on its own', () => {
    const text = Array(40).fill('nel').join(' ');
    for (const maxWidth of [60, 133, 200, 415]) {
      const l = layout(text, { maxWidth });
      let at = 0;
      for (const line of l.lines) {
        const words = text.slice(line.start, line.end).trimEnd();
        assert.equal(line.start, at);
        assert.deepEqual(line.runs.flatMap((r) => r.run.glyphs.map((g) => g.id)), shapedWhole(words).map((g) => g.id));
        assert.ok(line.width <= maxWidth, `${line.width} in ${maxWidth}`);
        // and no word more would have fitted
        const more = text.slice(line.start, line.end + 3);
        if (line.end < text.length) assert.ok(layout(more).width > maxWidth, 'the line is full');
        at = line.end;
      }
      assert.equal(at, text.length);
    }
  });

  test('carets, spans, features and spacing', () => {
    // the caret goes through the ligature a letter at a time
    const l = layout('ga lo');
    const xs = [0, 1, 2, 3, 4, 5].map((i) => l.caretPosition(i).x);
    assert.ok(xs.every((x, i) => i === 0 || x > xs[i - 1]), String(xs));
    assert.equal(l.indexAt(xs[3], 1), 3);
    // across two spans shaped alike a context is applied, and one glyph is
    // drawn by the span it starts in, a blank standing for it in the other
    assert.deepEqual(glyphs(layout([{ text: 'del ', color: 'red' }, { text: 'nod' }])), [ids('del Nod')]);
    assert.deepEqual(glyphs(layout([{ text: 'ga ', color: 'red' }, { text: 'lo' }])), [[id('D'), id(' ')]]);
    // nor across an edge that breaks the shaping
    assert.deepEqual(glyphs(layout([{ text: 'del ' }, { text: 'nod', shapeApart: true }])), [ids('del nod')]);
    // which is apart from its neighbours and not from itself
    assert.deepEqual(glyphs(layout([{ text: 'n ' }, { text: 'ga lo', shapeApart: true }])), [[...ids('n '), id('D')]]);
    assert.deepEqual(glyphs(layout([{ text: 'del nod', shapeApart: true }])), [ids('del Nod')]);
    // a feature turned off, and letters spaced apart, which turns `liga` off
    assert.deepEqual(glyphs(layout('ga lo', {}, { ...STYLE, features: { liga: 0 } })), [ids('ga lo')]);
    assert.deepEqual(glyphs(layout('ga lo', {}, { ...STYLE, letterSpacing: 2 })), [ids('ga lo')]);
    assert.deepEqual(glyphs(layout('ga lo', {}, { ...STYLE, letterSpacing: 2, features: { liga: 1 } })), [[id('D')]]);
    // set to fill a line, and cut with an ellipsis
    const filled = layout('sang ga lo', { maxWidth: 300, justify: 'all' });
    assert.ok(Math.abs(filled.lines[0].width - 300) < 1e-6);
    assert.ok(layout('del nod del nod', { maxWidth: 80, maxLines: 1, overflow: 'ellipsis' }).width <= 80);
  });

  test('a rule applied a syllable at a time reaches no glyph past a space', () => {
    // Arial Unicode's, of `abvs`, for Devanagari and Gujarati, are by classes
    // nearly every glyph it has is in, and each word of a Latin text was
    // shaped twice for them
    const lookups = [chained(6, ids(' '), id('n'), 1), substitution(id('n'), id('N'))];
    const reaches = (tag) =>
      fontsWith(withLayoutTables({ GSUB: { features: { [tag]: [0] }, lookups } }))
        .match('Test', { size: 20 })
        .glyphsAfterSpace() !== null;
    for (const tag of ['nukt', 'rphf', 'half', 'pres', 'abvs', 'blws', 'psts', 'haln']) assert.equal(reaches(tag), false, tag);
    for (const tag of ['calt', 'ccmp', 'init']) assert.equal(reaches(tag), true, tag);
  });

  test('only words that begin and end as a rule has them are shaped together', () => {
    const manager = fontsWith(withLayoutTables({ GSUB: { features: { liga: [0] }, lookups: RULES.GSUB.lookups.slice(0, 1) } }));
    const shaped = [];
    const { _shapeCached } = manager;
    manager._shapeCached = function (text, ...rest) {
      shaped.push(text);
      return _shapeCached.call(this, text, ...rest);
    };
    // an `l` after a space, of `ga lo`, and no `a` before it
    layout('and he led on long nodes', {}, STYLE, manager);
    assert.deepEqual(shaped.filter((t) => t.trim().includes(' ')), []);
    layout('sang ga lo', {}, STYLE, manager);
    assert.deepEqual([...new Set(shaped.filter((t) => t.trim().includes(' ')))], ['ga lo']);
  });

  test('a face with no such rule is asked once, and shapes no words together', () => {
    const manager = fontsWith(readFileSync(FIXTURE));
    const shaped = [];
    const { _shapeCached } = manager;
    manager._shapeCached = function (text, ...rest) {
      shaped.push(text);
      return _shapeCached.call(this, text, ...rest);
    };
    layout('and he sang ga load of gall nodes', { maxWidth: 100 }, STYLE, manager);
    assert.deepEqual(shaped.filter((t) => t.trim().includes(' ')), []);
    assert.equal(manager.match('Test', { size: 20 }).glyphsAfterSpace(), null);
  });
});
