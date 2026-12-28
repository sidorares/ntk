// What shapes a run beyond its face and size: OpenType features, and letter
// spacing.
//
// Features were passed through to fontkit, and fontkit applied them — but the
// shaping memo keyed a word by face, size, weight and levels only, so a word
// shaped once plain answered every later request for it with the plain
// glyphs. `tnum` on a counter worked until the same digits had been shaped
// anywhere without it, which in an app is almost at once. The first test is
// that, in both orders, through TextLayout, which is the path that was keyed
// without them.
//
// `letterSpacing` is CSS's letter-spacing, in px: added after every glyph,
// the last on a line included, the way CoreText's kerning attribute and most
// toolkits add it. Everything a layout does with a width reads glyph
// advances, so the spacing is put there once, at shaping, and the line fill,
// the alignment, the carets and the drawing all follow from it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { TextLayout } from '../lib/text/layout.js';
import { shapeText } from '../lib/text/shape.js';

let hasFontconfig = true;
try {
  execFileSync('fc-match', ['--version'], { stdio: 'ignore' });
} catch {
  hasFontconfig = false;
}
const needsFonts = { skip: !hasFontconfig && 'fc-match not installed' };

const require = createRequire(import.meta.url);
const katexFonts = join(dirname(require.resolve('katex/package.json')), 'dist', 'fonts');
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'MonelogicsSubset[wght].ttf');

function fontsWith(bytes) {
  const source = new StaticFontSource();
  source.add(bytes, { family: 'Test' });
  source.alias('sans-serif', 'Test');
  return new FontManager({ source });
}

const glyphIds = (layout) => layout.lines[0].runs.flatMap((r) => r.run.glyphs.map((g) => g.id));

test('features take effect whatever the same text was shaped with before', () => {
  // `sups` swaps the fixture's digits for superscript glyphs
  const style = { family: 'Test', size: 16 };
  const plainFirst = fontsWith(readFileSync(FIXTURE));
  const plain = glyphIds(new TextLayout(plainFirst, [{ text: '123' }], style));
  const sups = glyphIds(new TextLayout(plainFirst, [{ text: '123', features: ['sups'] }], style));
  assert.notDeepEqual(sups, plain, 'the feature applies after a plain shape of the same word');
  assert.deepEqual(
    glyphIds(new TextLayout(plainFirst, [{ text: '123', features: { sups: true } }], style)),
    sups,
    'and the object form means the same'
  );

  const featuredFirst = fontsWith(readFileSync(FIXTURE));
  assert.deepEqual(
    glyphIds(new TextLayout(featuredFirst, [{ text: '123', features: ['sups'] }], style)),
    sups
  );
  assert.deepEqual(
    glyphIds(new TextLayout(featuredFirst, [{ text: '123' }], style)),
    plain,
    'a plain shape after a featured one is plain'
  );
  // an object that turns the feature off is a different request from one
  // that turns it on
  assert.deepEqual(
    glyphIds(new TextLayout(featuredFirst, [{ text: '123', features: { sups: true } }], style)),
    sups
  );
  assert.deepEqual(
    glyphIds(new TextLayout(featuredFirst, [{ text: '123', features: { sups: false } }], style)),
    plain
  );

  // …and now that they are keyed, the fillText path memoizes featured text
  // instead of shaping it afresh every paint
  const face = { font: featuredFirst.match('Test'), family: 'Test', size: 16, features: ['sups'] };
  assert.equal(featuredFirst._shapeCachedWhole('42', face), featuredFirst._shapeCachedWhole('42', face));
});

test('a feature asked for applies to every glyph, numr and dnom too', () => {
  // `font-feature-settings: "numr"`, which apple.com sets its footnote
  // markers in. fontkit plans numr and dnom for the digits around a
  // fraction slash, and kept them there when a run asked for them, so the
  // run's digits came out full size. HarfBuzz applies a feature asked for
  // to the whole run, and so does the fork from 2.0.4-windowkit.4.
  const fonts = fontsWith(readFileSync(FIXTURE));
  const style = { family: 'Test', size: 16 };
  const ids = (text, features) => glyphIds(new TextLayout(fonts, [{ text, features }], style));
  // the fixture's numerator and denominator digits, as its fractions make them
  const [numerator] = ids('1⁄2');
  const denominator = ids('1⁄2').at(-1);
  assert.notEqual(numerator, ids('1')[0]);
  assert.equal(ids('1', { numr: 1 })[0], numerator);
  assert.equal(ids('2', { dnom: 1 })[0], denominator);
  assert.deepEqual(ids('12', ['numr']), ids('12', { numr: 1 }));
});

test('an alternate substitution picks the alternate its value names', () => {
  // `font-feature-settings: "aalt" 2`, or `font-variant-alternates` through
  // `@font-feature-values`: the value of an alternate substitution's feature
  // is the 1-based alternate it picks. fontkit picked the first whatever it
  // was asked for (`let USER_INDEX = 0; // TODO`) until it took upstream's
  // foliojs/fontkit#371, and the shaping memo kept every value but off as one
  // key, so a second alternate shaped after the first would have been the
  // first again. The fixture's digits have three alternates under `aalt`.
  const fonts = fontsWith(readFileSync(FIXTURE));
  const style = { family: 'Test', size: 16 };
  const ids = (features) => glyphIds(new TextLayout(fonts, [{ text: '0', features }], style));
  const plain = ids(undefined)[0];
  const [first] = ids({ aalt: true });
  const [second] = ids({ aalt: 2 });
  const [third] = ids({ aalt: 3 });
  assert.equal(new Set([plain, first, second, third]).size, 4, 'four glyphs for four requests');
  assert.equal(ids({ aalt: 1 })[0], first, '1 is the first, as true is');
  assert.equal(ids(['aalt'])[0], first, 'and so is the array form');
  assert.equal(ids({ aalt: 9 })[0], first, 'an alternate the glyph has not is the first');
  assert.equal(ids({ aalt: 0 })[0], plain, '0 is off');
  // …in any order, since each value is its own key in the memo
  assert.equal(ids({ aalt: 2 })[0], second);
  assert.equal(ids({ aalt: true })[0], first);
});

test('letterSpacing is added after every glyph, and a layout measures, breaks and places carets with it', () => {
  const fonts = fontsWith(readFileSync(join(katexFonts, 'KaTeX_Main-Regular.ttf')));
  const style = { family: 'Test', size: 20 };
  const plain = new TextLayout(fonts, 'abc', style);
  const spaced = new TextLayout(fonts, 'abc', { ...style, letterSpacing: 3 });
  assert.equal(spaced.width, plain.width + 9, 'three glyphs, three gaps');
  for (let i = 0; i <= 3; i++) {
    assert.equal(
      spaced.caretPosition(i).x,
      plain.caretPosition(i).x + 3 * i,
      `the caret before character ${i}`
    );
  }
  // …and the spacing is part of what shaping remembers: the plain layout
  // above, made first, did not leave its widths for the spaced one
  assert.equal(new TextLayout(fonts, 'abc', style).width, plain.width);

  // a line that fits unspaced and not spaced wraps
  const words = 'abc abc';
  const fits = new TextLayout(fonts, words, style).width + 1;
  assert.equal(new TextLayout(fonts, words, style, { maxWidth: fits }).lines.length, 1);
  assert.equal(
    new TextLayout(fonts, words, { ...style, letterSpacing: 3 }, { maxWidth: fits }).lines.length,
    2
  );
  // negative spacing tightens
  assert.equal(new TextLayout(fonts, 'abc', { ...style, letterSpacing: -1 }).width, plain.width - 3);
});

test('letterSpacing on a span spaces that span only', () => {
  const fonts = fontsWith(readFileSync(join(katexFonts, 'KaTeX_Main-Regular.ttf')));
  const style = { family: 'Test', size: 20 };
  const plain = new TextLayout(fonts, [{ text: 'ab' }, { text: 'cd' }], style);
  const spaced = new TextLayout(fonts, [{ text: 'ab' }, { text: 'cd', letterSpacing: 2 }], style);
  assert.equal(spaced.width, plain.width + 4);
});

test('letter spacing turns the optional ligatures off, unless they are asked for', needsFonts, (t) => {
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 20 };
  const font = fonts.match('sans-serif', style);
  const glyphs = (extra) =>
    new TextLayout(fonts, [{ text: 'office', ...extra }], style).lines[0].runs.reduce(
      (n, r) => n + r.run.glyphs.length,
      0
    );
  if (glyphs({}) === 6) {
    t.skip(`${font.familyName} forms no ligature in "office"`);
    return;
  }
  assert.equal(glyphs({ letterSpacing: 1 }), 6, 'spaced: one glyph per letter');
  assert.ok(glyphs({ letterSpacing: 1, features: { liga: true } }) < 6, 'unless the style names liga');
  assert.ok(glyphs({ letterSpacing: 1, features: ['liga'] }) < 6, 'in either form');
});

test('the gap is on the right of every glyph, whichever way its run reads', () => {
  // One gap between every two neighbours on a line, as CoreText and browsers
  // set it. Opened on the reading side of an rtl run's glyphs, it came out
  // twice where the direction changed one way and not at all where it
  // changed back — WPT's css/CSS2/bidi-text/bidi-005b, #394.
  const fonts = fontsWith(readFileSync(join(katexFonts, 'KaTeX_Main-Regular.ttf')));
  const style = { family: 'Test', size: 20 };
  // `bc` under an override is an rtl run, drawn `cb`, between two ltr letters
  const text = 'a\u202Ebc\u202Cd';
  const drawn = (layout) => {
    const xs = [];
    for (const r of layout.lines[0].runs) {
      let pen = r.x;
      for (const g of r.run.glyphs) {
        if (g.ax > 0) xs.push(pen + g.dx);
        pen += g.ax;
      }
    }
    return xs;
  };
  const plain = drawn(new TextLayout(fonts, text, style));
  const spaced = drawn(new TextLayout(fonts, text, { ...style, letterSpacing: 10 }));
  assert.equal(spaced.length, 4, 'four letters');
  assert.deepEqual(
    spaced.map((x, k) => Math.round(x - plain[k])),
    [0, 10, 20, 30],
    'each a gap further along than the letter before it'
  );
});

test('a spaced line’s trailing whitespace still does not count against its width', () => {
  // The fill subtracts a token's trailing whitespace before comparing with
  // the container, and that width is worked out apart from the shaped run.
  // It has to carry the spacing too, or a line that exactly fits wraps.
  const fonts = fontsWith(readFileSync(join(katexFonts, 'KaTeX_Main-Regular.ttf')));
  const style = { family: 'Test', size: 20, letterSpacing: 5 };
  const exact = new TextLayout(fonts, 'abc abc', style).width;
  const layout = new TextLayout(fonts, 'abc abc ', style, { maxWidth: exact });
  assert.equal(layout.lines.length, 1, 'the trailing space hangs past the edge');
});

test('a combining mark takes no spacing of its own', needsFonts, (t) => {
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 20 };
  const text = 'é';
  const run = new TextLayout(fonts, text, style).lines[0].runs[0].run;
  if (run.glyphs.length !== 2 || run.glyphs[1].ax !== 0) {
    t.skip('the matched font composes the accent into one glyph');
    return;
  }
  const plain = new TextLayout(fonts, text, style).width;
  assert.equal(new TextLayout(fonts, text, { ...style, letterSpacing: 4 }).width, plain + 4);
});

test('letter spacing goes after a letter and the marks on it, which stay where they were', () => {
  // The marks of a cluster are placed from the pen their base left, and the
  // gap was in it: each moved off its base by the spacing (WPT's
  // letter-spacing-combining-mark-001). A letter is a grapheme cluster, so
  // one whose vowel sign takes room of its own has one gap, not two.
  const font = {
    metrics: () => ({ ascent: 16, descent: 4, lineHeight: 20 }),
    hasGlyph: () => true,
    spaceAdvance: () => 5,
    // a letter is 10 wide, an accent sits 6 back over it, and a sign that
    // takes room is 4
    shape(text, size, { direction }) {
      const glyphs = [...text].map((ch) => {
        const mark = ch === '\u0301';
        const sign = ch === '\u17b6';
        return { id: ch.codePointAt(0), ax: mark ? 0 : sign ? 4 : 10, dx: mark ? -6 : 0, dy: 0, codePoints: [ch.codePointAt(0)] };
      });
      if (direction === 'rtl') glyphs.reverse();
      return { font: this, size, direction, glyphs, width: glyphs.reduce((w, g) => w + g.ax, 0) };
    }
  };
  const shaped = (text, spacing, direction) =>
    shapeText({}, text, { font, size: 20, letterSpacing: spacing, direction }).runs[0];
  const inked = (run) => {
    let pen = 0;
    return run.glyphs.map((g) => {
      const x = pen + g.dx;
      pen += g.ax;
      return x;
    });
  };
  assert.deepEqual(inked(shaped('a\u0301a\u0301b', 0)), [0, 4, 10, 14, 20]);
  assert.deepEqual(inked(shaped('a\u0301a\u0301b', 7)), [0, 4, 17, 21, 34], 'each mark over its base');
  assert.equal(shaped('a\u0301a\u0301b', 7).width, 30 + 3 * 7);
  // Khmer SA and its vowel sign, twice
  assert.deepEqual(inked(shaped('\u179f\u17b6\u179f\u17b6', 7)), [0, 10, 21, 31], 'a gap a syllable');
  // right to left the glyphs are in visual order, a mark ahead of its base
  const hebrew = '\u05d0\u0301\u05d1';
  const [plain, spaced] = [0, 7].map((by) => shaped(hebrew, by, 'rtl'));
  assert.deepEqual(plain.glyphs.map((g) => g.ax), [10, 0, 10]);
  assert.deepEqual(spaced.glyphs.map((g) => g.ax), [17, 0, 17], 'on the right of each letter');
});

test('shaping does not write to the features object it is given', () => {
  // fontkit adds the features it plans with to the object it is handed; a
  // style's own object must come back as it went in, and a frozen one must
  // not throw
  const fonts = fontsWith(readFileSync(FIXTURE));
  const style = { family: 'Test', size: 16 };
  const features = { sups: true };
  new TextLayout(fonts, [{ text: '123', features }], style);
  assert.deepEqual(Object.keys(features), ['sups']);
  const frozen = Object.freeze({ sups: true });
  assert.doesNotThrow(() => new TextLayout(fonts, [{ text: '456', features: frozen }], style));
  const tags = Object.freeze(['sups']);
  assert.doesNotThrow(() => new TextLayout(fonts, [{ text: '789', features: tags }], style));
});

test('a feature a 0 turns off reaches fontkit as false', () => {
  // CSS turns a feature off with a 0 — `font-feature-settings: "kern" 0`,
  // `font-kerning: none`. fontkit reads a 0 as off where it plans the
  // OpenType features, but where a face's GPOS has no kerning and its older
  // `kern` table has, it asks `kern !== false`: Times New Roman's pairs were
  // kerned under `font-kerning: none`, spaced or not. No face CI has keeps
  // its kerning there alone, so this asks what fontkit is handed.
  const fonts = fontsWith(readFileSync(FIXTURE));
  const style = { family: 'Test', size: 16 };
  const fk = fonts.match('Test', style).fk;
  const seen = [];
  const layout = fk.layout;
  fk.layout = function (text, features, ...rest) {
    // as handed over: fontkit writes what it plans with back into it
    seen.push({ ...features });
    return layout.call(this, text, features, ...rest);
  };
  new TextLayout(fonts, [{ text: 'AV', features: { kern: 0 } }], style);
  new TextLayout(fonts, [{ text: 'AW', features: { kern: 0, sups: 1 }, letterSpacing: 1 }], style);
  assert.deepEqual(
    seen.map((f) => [f.kern, f.sups]),
    [
      [false, undefined],
      [false, 1]
    ]
  );
});

test('a word across spans shaped alike keeps its kerning, and each span its glyphs', () => {
  // each span was shaped on its own, so the pair between a word's letters
  // in two colours was lost: an opening quote an `::before` makes was
  // kerned with nothing, and the rest of its line came out that much wider
  const fonts = fontsWith(readFileSync(FIXTURE));
  const style = { family: 'Test', size: 40 };
  const whole = new TextLayout(fonts, [{ text: 'AV' }], style);
  const split = new TextLayout(fonts, [{ text: 'A', color: '#ff0000' }, { text: 'V', color: '#0000ff' }], style);
  const apart = new TextLayout(fonts, [{ text: 'A' }], style).width + new TextLayout(fonts, [{ text: 'V' }], style).width;
  assert.ok(whole.width < apart, 'precondition: the face kerns AV');
  assert.equal(split.width, whole.width, 'kerned as one word');
  const runs = split.lines[0].runs;
  assert.deepEqual(
    runs.map((r) => [r.span.color, r.start, r.end]),
    [
      ['#ff0000', 0, 1],
      ['#0000ff', 1, 2]
    ]
  );
  assert.equal(split.caretPosition(1).x, whole.caretPosition(1).x, 'the caret between them where the glyphs meet');
  // spans shaped otherwise are shaped apart, as before, and so is one
  // marked to be, as an inline box with padding is
  const sized = new TextLayout(fonts, [{ text: 'A' }, { text: 'V', size: 40, letterSpacing: 0.5 }], style);
  assert.equal(sized.width, apart + 0.5);
  const marked = new TextLayout(fonts, [{ text: 'A' }, { text: 'V', shapeApart: true }], style);
  assert.equal(marked.width, apart);
  const before = new TextLayout(fonts, [{ text: 'A', shapeApart: true }, { text: 'V' }], style);
  assert.equal(before.width, apart);
});

test('a mark on a space is on it whatever room the space has', () => {
  // A face of letters 10 wide and spaces 8 wide, whose acute is 6 to the left
  // of the pen on a letter and 8 on a space, where hb-shape has it for WPT's
  // word-spacing-combining-mark-001 and -002. A run of spaces with a spacing
  // of its own is shaped apart from the mark after it, which was then set at
  // the pen, past the room.
  const MARK = '\u0301';
  const font = {
    key: 'marks on spaces',
    metrics: () => ({ ascent: 16, descent: 4, lineHeight: 20 }),
    hasGlyph: () => true,
    spaceAdvance: () => 8,
    mayKern: () => false,
    shape(text, size, { direction }) {
      const chars = [...text];
      const glyphs = chars.map((ch, i) => {
        const base = chars[i - 1];
        const mark = ch === MARK;
        // from the pen after the base, or before it where text runs left
        const reach = base === ' ' ? 8 : 6;
        return {
          id: ch,
          ax: mark ? 0 : ch === ' ' ? 8 : 10,
          dx: !mark || base === undefined ? 0 : direction === 'rtl' ? 1 : -reach,
          dy: mark && base !== undefined ? -2 : 0,
          codePoints: [ch.codePointAt(0)]
        };
      });
      if (direction === 'rtl') glyphs.reverse();
      return { font: this, size, direction, glyphs, width: glyphs.reduce((w, g) => w + g.ax, 0) };
    }
  };
  const lay = (content, options) =>
    new TextLayout(new FontManager({ source: new StaticFontSource() }), content, { font, size: 20 }, options);
  // where each glyph is drawn, from the line's left
  const drawn = (layout) =>
    layout.lines.map((line) => {
      let pen = 0;
      return Object.fromEntries(
        line.runs.flatMap((r) => r.run.glyphs.map((g) => {
          const at = [g.id, [pen + g.dx, g.dy]];
          pen += g.ax;
          return at;
        }))
      );
    });
  const spaced = (letter) => [
    { text: letter },
    { text: ' ', letterSpacing: 100, kernAcross: true },
    { text: MARK }
  ];
  // the space is at 10, and so is the mark
  assert.deepEqual(drawn(lay(`A ${MARK}`))[0][MARK], [10, -2], 'as shaped');
  assert.deepEqual(drawn(lay(spaced('A')))[0][MARK], [10, -2], 'with room after the space');
  assert.deepEqual(drawn(lay([{ text: `A ${MARK}`, letterSpacing: 5 }]))[0][MARK], [15, -2], 'and after each letter');
  // right to left the mark is drawn at the left end, before the room, and the
  // space is after it, beside the letter
  const plain = drawn(lay(`\u05d0 ${MARK}`, { direction: 'rtl' }))[0];
  const roomy = drawn(lay(spaced('\u05d0'), { direction: 'rtl' }))[0];
  assert.deepEqual(plain[MARK], [1, -2]);
  assert.deepEqual(roomy[MARK], [101, -2], 'right to left');
  // a mark a line starts has nothing to be on
  assert.deepEqual(drawn(lay([{ text: `A\n${MARK}` }]))[1][MARK], [0, 0]);
});

test('a Bengali vowel and its ya-phala are one letter, to space and to cut', () => {
  // The first letter of the word for "antigua": a, virama, ya, then the sign
  // aa. UAX#29 joins what is around a virama after a consonant only, so the
  // ya began a letter of its own (WPT's letter-spacing-bengali-yaphala-001).
  // hb-shape has the four as one cluster.
  const LETTER = '\u0985\u09cd\u09af\u09be';
  const KA = '\u0995';
  // the virama and the ya are one glyph, the ya-phala, as in every such face
  const font = {
    key: 'ya-phala',
    metrics: () => ({ ascent: 16, descent: 4, lineHeight: 20 }),
    hasGlyph: () => true,
    spaceAdvance: () => 5,
    mayKern: () => false,
    shape(text, size, { direction }) {
      const glyphs = (text.match(/\u09cd\u09af|./gsu) ?? []).map((part) => ({
        id: part,
        ax: 10,
        dx: 0,
        dy: 0,
        codePoints: [...part].map((c) => c.codePointAt(0))
      }));
      return { font: this, size, direction, glyphs, width: 10 * glyphs.length };
    }
  };
  const lay = (text, style, options) =>
    new TextLayout(new FontManager({ source: new StaticFontSource() }), text, { font, size: 20, ...style }, options);
  const word = LETTER + KA + LETTER;
  const spaced = lay(word, { letterSpacing: 3 });
  assert.deepEqual(
    spaced.lines[0].runs.flatMap((r) => r.run.glyphs.map((g) => g.ax)),
    [10, 10, 13, 13, 10, 10, 13],
    'one gap after the letter, which is three glyphs'
  );
  // room for the ka, the vowel and the ya-phala, and not for the sign
  const cut = lay(KA + LETTER, {}, { maxWidth: 35 });
  assert.deepEqual(
    cut.lines.map((l) => l.runs.map((r) => r.run.text).join('')),
    [KA, LETTER],
    'and a line is not cut in it'
  );
  // a vowel and a ya with no virama between are two
  assert.deepEqual(
    lay('\u0985\u09af', { letterSpacing: 3 }).lines[0].runs.flatMap((r) => r.run.glyphs.map((g) => g.ax)),
    [13, 13]
  );
});
