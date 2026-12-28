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
import { chained, kerning, ligatures, substitution, withLayoutTables } from './helpers/layout-tables-fixture.js';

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

test('and across a soft hyphen that no line ends on, though one may', () => {
  assert.deepEqual(laidOut(`le${SOFT_HYPHEN}n`), ids('leN'));
  assert.deepEqual(laidOut(`g${SOFT_HYPHEN}al`), ids('Dl'));
  assert.deepEqual(laidOut([{ text: `le${SOFT_HYPHEN}`, color: 'red' }, { text: 'n' }]), ids('leN'));
  // a span set apart from its neighbours, by a margin say, is shaped apart
  assert.deepEqual(laidOut([{ text: `le${SOFT_HYPHEN}`, shapeApart: true }, { text: 'n' }]), ids('len'));
});

test('a line that ends on a soft hyphen is shaped as it is, and has room for its hyphen', () => {
  const width = (part) => shapeText(fonts, part, STYLE).runs.reduce((w, run) => w + run.width, 0);
  const hyphen = new TextLayout(fonts, `l${SOFT_HYPHEN}l`, STYLE, { maxWidth: width('l') }).lines[0].runs.at(-1);
  assert.ok(hyphen.hyphen && hyphen.width > 0);
  let ended = 0;
  for (const written of [
    'll-eg-an-el g-a n-g-ale-n g-a-ga le-n-g-a',
    // the last of a few shaped as one goes on to the next line, or all but the
    // first of them, still as one; and what goes on may do so twice
    'll le-n-ga-e-n-ga',
    'le-n-ga-ll',
    'l-g-a-l-l',
    'en-g-a-l-l',
    'a ll-le-n-l'
  ]) {
    const text = written.replaceAll('-', SOFT_HYPHEN);
    const breaks = [...text].flatMap((c, i) => (c === ' ' || c === SOFT_HYPHEN ? [i + 1] : [])).concat(text.length);
    const soft = (end) => end < text.length && text[end - 1] === SOFT_HYPHEN;
    // a line that has room for the widest part and a hyphen, to one with room for all
    const widest = Math.max(...text.split(/[ \u00ad]/).map(width));
    for (let maxWidth = Math.ceil(widest + hyphen.width); maxWidth < width(text) + 1; maxWidth++) {
      let at = 0;
      for (const line of new TextLayout(fonts, text, STYLE, { maxWidth }).lines) {
        // the furthest break the text up to which fits
        const fits = (b) => width(text.slice(at, b).trimEnd()) + (soft(b) ? hyphen.width : 0) <= maxWidth;
        const end = breaks.filter((b) => b > at && fits(b)).at(-1);
        const name = `${written} in ${maxWidth}, from ${at}`;
        assert.deepEqual([line.start, line.end], [at, end], name);
        const runs = line.runs.filter((r) => !r.hyphen).map((r) => r.run);
        assert.deepEqual(drawn(runs), shaped(text.slice(at, end).trimEnd()), name);
        const hyphens = line.runs.filter((r) => r.hyphen).map((r) => r.width);
        assert.deepEqual(hyphens, soft(end) ? [hyphen.width] : [], name);
        if (soft(end)) ended++;
        at = end;
      }
      assert.equal(at, text.length);
    }
  }
  assert.ok(ended > 20, 'lines did end on one');
});

test('two letters are kerned across a character that is not seen', () => {
  const GPOS = { features: { kern: [0] }, lookups: [kerning(id('l'), id('e'), -200)] };
  const kerned = fontsWith(withLayoutTables({ GPOS }));
  const width = (content) => new TextLayout(kerned, content, STYLE).width;
  const near = (a, b, name) => assert.ok(Math.abs(a - b) < 1e-6, `${name}: ${a}, ${b}`);
  const pair = width('le');
  assert.ok(pair < width('l') + width('e') - 1);
  for (const between of [JOINER, SOFT_HYPHEN, SOFT_HYPHEN + JOINER]) {
    near(width(`l${between}e`), pair, escape(between));
    near(width([{ text: `l${between}`, color: 'red' }, { text: 'e' }]), pair, `in two spans, ${escape(between)}`);
  }
  // and not where a line ends between them: the hyphen comes after the first
  const { lines } = new TextLayout(kerned, `l${SOFT_HYPHEN}e`, STYLE, { maxWidth: pair - 1 });
  assert.equal(lines.length, 2);
  near(lines[0].runs[0].width, width('l'), 'the first alone');
});
