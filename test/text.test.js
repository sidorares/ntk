import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';

import { charsetHas } from '../lib/fontconfig.js';
import Font from '../lib/text/font.js';
import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';
import { encodeGlyphItems } from '../lib/text/glyphs.js';
import { TextLayout } from '../lib/text/layout.js';
import { embeddingLevels, reorderRuns, shapeText } from '../lib/text/shape.js';
import { withCharacters } from './helpers/cmap-fixture.js';

let hasFontconfig = true;
try {
  execFileSync('fc-match', ['--version'], { stdio: 'ignore' });
} catch {
  hasFontconfig = false;
}
const needsFonts = { skip: !hasFontconfig && 'fc-match not installed' };

// A FontManager that needs no fontconfig, on the .ttf files katex ships —
// the same trick test/fontsource.test.js uses. Elision is mostly arithmetic
// over shaped widths, so it can be tested without asking what fonts the host
// happens to have; only the bidi cases below need real script coverage.
const require = createRequire(import.meta.url);
const katexFonts = join(dirname(require.resolve('katex/package.json')), 'dist', 'fonts');
const fontBytes = (file) => readFileSync(join(katexFonts, file));

function fixedFonts(files = ['KaTeX_Main-Regular.ttf']) {
  const source = new StaticFontSource();
  for (const file of files) source.add(fontBytes(file), { family: 'Test' });
  source.alias('sans-serif', 'Test');
  return new FontManager({ source });
}

// ---------- pure: CompositeGlyphs elt encoder ----------

test('encoder: unkerned run costs one elt', () => {
  const items = [];
  for (let i = 0; i < 10; i++) items.push({ gs: 7, lid: i, adv: 12, x: 5 + i * 12, y: 40 });
  const enc = encodeGlyphItems(items, 8);
  assert.equal(enc.gsid, 7);
  assert.equal(enc.elts.length, 1);
  assert.deepEqual(enc.elts[0].slice(0, 2), [5, 40]);
  assert.equal(enc.elts[0][2].length, 10);
});

test('encoder: kerning deviation opens exactly one new elt', () => {
  const items = [];
  let x = 0;
  for (let i = 0; i < 6; i++) {
    if (i === 3) x -= 2; // kern pair
    items.push({ gs: 1, lid: i, adv: 10, x, y: 0 });
    x += 10;
  }
  const enc = encodeGlyphItems(items, 8);
  assert.equal(enc.elts.length, 2);
  assert.deepEqual(enc.elts[1].slice(0, 2), [-2, 0]);
});

test('encoder: glyphset switch entries appear between runs', () => {
  const items = [
    { gs: 1, lid: 0, adv: 10, x: 0, y: 0 },
    { gs: 1, lid: 1, adv: 10, x: 10, y: 0 },
    { gs: 2, lid: 0, adv: 10, x: 20, y: 0 }
  ];
  const enc = encodeGlyphItems(items, 8);
  assert.equal(enc.gsid, 1);
  assert.equal(enc.elts.length, 3); // [glyphs], switch, [glyphs]
  assert.equal(enc.elts[1], 2);
  // pen carries across the switch: second elt needs no correction
  assert.deepEqual(enc.elts[2].slice(0, 2), [0, 0]);
});

test('encoder: elts split at 254 glyphs', () => {
  const items = [];
  for (let i = 0; i < 300; i++) items.push({ gs: 1, lid: i % 200, adv: 5, x: i * 5, y: 0 });
  const enc = encodeGlyphItems(items, 8);
  assert.equal(enc.elts.length, 2);
  assert.equal(enc.elts[0][2].length, 254);
  assert.equal(enc.elts[1][2].length, 46);
});

test('encoder: empty input', () => {
  assert.equal(encodeGlyphItems([], 8), null);
});

// ---------- pure: bidi run reordering (UAX#9 L2) ----------

test('reorderRuns reverses rtl sequences', () => {
  const runs = [{ level: 0, id: 'a' }, { level: 1, id: 'b' }, { level: 1, id: 'c' }, { level: 0, id: 'd' }];
  assert.deepEqual(
    reorderRuns(runs).map((r) => r.id),
    ['a', 'c', 'b', 'd']
  );
});

test('reorderRuns handles nested levels', () => {
  // "he SAYS 123 ok" style: ltr inside rtl inside ltr
  const runs = [{ level: 1, id: 'A' }, { level: 2, id: 'n' }, { level: 1, id: 'B' }];
  assert.deepEqual(
    reorderRuns(runs).map((r) => r.id),
    ['B', 'n', 'A']
  );
});

// ---------- pure: fontconfig charset parsing ----------

test('charsetHas parses fontconfig range format', () => {
  const c = { charset: '20-7e a0-ff 131 1e00-1eff', _ranges: null };
  assert.equal(charsetHas(c, 0x41), true);
  assert.equal(charsetHas(c, 0x131), true);
  assert.equal(charsetHas(c, 0x130), false);
  assert.equal(charsetHas(c, 0x1e45), true);
  assert.equal(charsetHas(c, 0x2603), false);
});

// ---------- shaping with real fonts ----------

test('shapeText produces positioned glyphs and applies kerning', needsFonts, () => {
  const fonts = new FontManager();
  const font = fonts.match('serif');
  const size = 32;
  const shaped = shapeText(fonts, 'Hello', { font, size });
  assert.equal(shaped.runs.length, 1);
  assert.equal(shaped.runs[0].glyphs.length, 5);
  assert.ok(shaped.width > size, `width ${shaped.width}`);
  // sum of advances equals run width
  const sum = shaped.runs[0].glyphs.reduce((w, g) => w + g.ax, 0);
  assert.ok(Math.abs(sum - shaped.width) < 1e-6);
});

test('shapeText splits mixed-direction text into level runs', needsFonts, () => {
  const fonts = new FontManager();
  const shaped = shapeText(fonts, 'abc عرب xyz', { family: 'sans-serif', size: 16 });
  assert.ok(shaped.runs.length >= 3, `got ${shaped.runs.length} runs`);
  const levels = shaped.runs.map((r) => r.level & 1);
  assert.ok(levels.includes(1), 'has an rtl run');
  assert.ok(levels.includes(0), 'has ltr runs');
  // logical order preserved in .runs
  assert.equal(shaped.runs[0].text.trim(), 'abc');
});

test('a line may break after any space, whatever comes next', () => {
  // UAX #14 keeps a space with a `!`, a `/` or a closing bracket after it,
  // and a browser breaks there
  const fonts = fixedFonts(['KaTeX_Typewriter-Regular.ttf']);
  const style = { family: 'Test', size: 20 };
  const ch = new TextLayout(fonts, 'x', style, {}).lines[0].width;
  const lines = (text, chars, spans = text) => {
    const layout = new TextLayout(fonts, spans, style, { maxWidth: ch * chars + 0.01, overflowWrap: 'normal' });
    return layout.lines.map((line) => text.slice(line.start, line.end).trimEnd());
  };
  for (const mark of ['!', '?', '/', ')', ']', '}', ',', '.', ':', ';']) {
    assert.deepEqual(lines(`abc ${mark}de fg`, 4), ['abc', `${mark}de`, 'fg'], mark);
    assert.deepEqual(lines(`abc ${mark} de`, 4), ['abc', `${mark} de`], mark);
  }
  assert.deepEqual(lines('Home / Shop', 5), ['Home', '/', 'Shop']);
  assert.deepEqual(lines('a  \t! b', 1), ['a', '!', 'b']);
  // none before a mark with no space, none inside a word, and no line of its
  // own for a forced break after a space
  assert.deepEqual(lines('ab!) cd', 1), ['ab!)', 'cd']);
  assert.deepEqual(lines('ab \ncd', 9), ['ab', 'cd']);
  // nor inside a group that does not wrap
  const nowrap = {};
  assert.deepEqual(lines('ab )cd )ef', 1, [{ text: 'ab )cd', nowrap }, { text: ' )ef' }]), ['ab )cd', ')ef']);
});

test('a line that wraps at a soft hyphen ends in a hyphen, which it has room for', () => {
  // a monospace face, so a line's width counts its characters
  const fonts = fixedFonts(['KaTeX_Typewriter-Regular.ttf']);
  const style = { family: 'Test', size: 20 };
  const ch = new TextLayout(fonts, 'x', style, {}).lines[0].width;
  const lines = (text, chars, options = {}) =>
    new TextLayout(fonts, text, style, { maxWidth: ch * chars + 0.01, ...options }).lines.map((line) => ({
      // what is drawn: a soft hyphen itself is a glyph of no width
      text: line.runs
        .map((r) =>
          r.run.glyphs
            .filter((g) => g.ax > 0)
            .map((g) => String.fromCodePoint(...g.codePoints))
            .join('')
        )
        .join(''),
      chars: Math.round((line.width / ch) * 100) / 100
    }));
  const dna = 'Deoxy\u00ADribo\u00ADnucleic acid';
  // no wrap at one, no hyphen
  assert.deepEqual(lines(dna, 30), [{ text: 'Deoxyribonucleic acid', chars: 21 }]);
  // the hyphen fits exactly: ten characters in ten
  assert.deepEqual(lines(dna, 10), [
    { text: 'Deoxyribo-', chars: 10 },
    { text: 'nucleic', chars: 7 },
    { text: 'acid', chars: 4 }
  ]);
  // nine letters fit in nine and their hyphen does not: the line ends at
  // the soft hyphen before, and the next at the one it could not
  assert.deepEqual(lines(dna, 9), [
    { text: 'Deoxy-', chars: 6 },
    { text: 'ribo-', chars: 5 },
    { text: 'nucleic', chars: 7 },
    { text: 'acid', chars: 4 }
  ]);
  // a line of one token keeps it, hyphen and all, as a word too wide does
  assert.deepEqual(lines(dna, 5)[0], { text: 'Deoxy-', chars: 6 });
  // a soft hyphen a forced break follows, or the text ends on, shows none
  assert.deepEqual(
    lines('ab\u00AD\ncd\u00AD', 10).map((l) => l.text.trim()),
    ['ab', 'cd']
  );
  // a span says what its hyphen is, CSS's `hyphenate-character`: a string,
  // or none for an empty one, where the line still wraps
  const said = (hyphen) =>
    new TextLayout(fonts, [{ text: dna, hyphen }], style, { maxWidth: ch * 10 + 0.01 }).lines.map((line) =>
      line.runs
        .map((r) =>
          r.run.glyphs
            .filter((g) => g.ax > 0)
            .map((g) => String.fromCodePoint(...g.codePoints))
            .join('')
        )
        .join('')
    );
  assert.deepEqual(said('='), ['Deoxyribo=', 'nucleic', 'acid']);
  assert.deepEqual(said(''), ['Deoxyribo', 'nucleic', 'acid']);
  // two characters need the room of two: the line ends a soft hyphen sooner
  assert.deepEqual(said('=>')[0], 'Deoxy=>');
  // the hyphen is no character of the text: a point on it is where the
  // line's letters end, before the soft hyphen
  const layout = new TextLayout(fonts, dna, style, { maxWidth: ch * 10 + 0.01 });
  const [first] = layout.lines;
  const hyphen = first.runs[first.runs.length - 1];
  assert.equal(hyphen.hyphen, true);
  assert.equal(hyphen.start, hyphen.end);
  assert.equal(layout.indexAt(hyphen.x + hyphen.width / 2, first.y + 1), dna.indexOf('nucleic') - 1);
  // and a line it is on is as wide as it is drawn
  assert.ok(Math.abs(first.width - ch * 10) < 0.01, `${first.width}`);
});

test('a character of the supplementary planes has the level its bidi class gives it', () => {
  // bidi-js reads a code unit at a time, and takes a surrogate for a
  // left-to-right letter
  const levels = (text, direction) => [...embeddingLevels(text, direction).levels];
  // Cypriot, a right-to-left script, alone and among Latin
  const cypriot = '\u{10800}\u{10830}';
  assert.deepEqual(levels(cypriot), [1, 1, 1, 1]);
  assert.equal(embeddingLevels(cypriot).paragraphs[0].level, 1);
  assert.deepEqual(levels(`a ${cypriot} b`), [0, 0, 1, 1, 1, 1, 0, 0]);
  // Adlam and a number after it, as Hebrew and one
  assert.deepEqual(levels('\u{1E900} 12'), levels('\u05D0\u05D0 12'));
  // Hanifi Rohingya, an Arabic-type letter and its own digit, as Arabic's
  assert.deepEqual(levels('\u{10D00}\u{10D30}'), levels('\u0627\u0627\u0660\u0660'));
  // an emoji is neutral: it does not make a Hebrew paragraph left-to-right,
  // and two between Hebrew words are at the words' level
  assert.equal(embeddingLevels('\u{1F600}\u05D0').paragraphs[0].level, 1);
  assert.deepEqual(levels('\u05D0 \u{1F600}\u{1F601} \u05D1'), [1, 1, 1, 1, 1, 1, 1, 1]);
  // and a left-to-right letter of the planes is one still
  assert.deepEqual(levels('\u05D0 \u{1D400} \u05D1'), [1, 1, 2, 2, 1, 1]);
  // each as long as its text, with nothing to resolve where nothing can
  // be right-to-left
  assert.deepEqual(levels('ab \u{1F600}'), [0, 0, 0, 0, 0]);
});

test('a right-to-left run of a face with no shaping tables is in visual order too', () => {
  // fontkit reverses a right-to-left run in its OpenType and AAT engines,
  // and a face with no GSUB, GPOS or morx has neither: KaTeX's, and Ahem,
  // which the web platform tests are set in
  const fonts = fixedFonts();
  const font = fonts.match('Test');
  const tables = font.fk.directory.tables;
  assert.ok(!tables.GSUB && !tables.GPOS && !tables.morx, 'the face has none, or this tests nothing');
  const points = (run) => run.glyphs.map((g) => String.fromCodePoint(...g.codePoints)).join('');
  const shaped = shapeText(fonts, '\u202Eab c\u202C', { font, size: 16 });
  const rtl = shaped.runs.find((r) => r.level & 1 && r.text === 'ab c');
  assert.ok(rtl, 'an rtl run');
  assert.equal(rtl.direction, 'rtl');
  assert.equal(points(rtl), 'c ba');
  // each glyph with its own advance
  const ltr = shapeText(fonts, 'ab c', { font, size: 16 }).runs[0];
  assert.equal(points(ltr), 'ab c');
  assert.deepEqual(
    rtl.glyphs.map((g) => g.ax),
    ltr.glyphs.map((g) => g.ax).reverse()
  );
  // so the space a line ends on is found at the run's logical end, and
  // hangs: the line is as wide as its letters
  const style = { family: 'Test', size: 16 };
  const line = (text) => new TextLayout(fonts, text, style, { width: 1000 }).lines[0];
  const hung = line('\u202Eab \u202C');
  assert.ok(Math.abs(hung.width - line('ab').width) < 0.01, `${hung.width}`);
});

test('a right-to-left run draws a character with a mirrored form as it (UAX#9 L4)', needsFonts, () => {
  const fonts = new FontManager();
  const font = fonts.match('serif');
  // an override puts `(a>` in a right-to-left run: its `(` is drawn as `)`
  // and its `>` as `<`, and the text and its offsets stay what they were
  const shaped = shapeText(fonts, '\u202E(a>\u202C', { font, size: 16 });
  const rtl = shaped.runs.find((r) => r.level & 1);
  assert.ok(rtl, 'an rtl run');
  assert.equal(rtl.text, '(a>');
  const ids = rtl.glyphs.map((g) => g.id).sort((a, b) => a - b);
  const want = shapeText(fonts, ')a<', { font, size: 16 })
    .runs[0].glyphs.map((g) => g.id)
    .sort((a, b) => a - b);
  assert.deepEqual(ids, want);
  // and none where the run reads left to right
  const ltr = shapeText(fonts, '(a>', { font, size: 16 }).runs[0];
  const plain = ltr.glyphs.map((g) => g.id).sort((a, b) => a - b);
  assert.notDeepEqual(plain, want);
});

test('font fallback picks a covering font for unsupported scripts', needsFonts, (t) => {
  const fonts = new FontManager();
  const base = fonts.match('Times New Roman');
  if (base.hasGlyph(0x4e16)) return t.skip('base font covers CJK');
  const fallback = fonts.fallbackFor(0x4e16, 'Times New Roman', {});
  if (!fallback) return t.skip('no CJK font installed');
  assert.ok(fallback.hasGlyph(0x4e16));
  const shaped = shapeText(fonts, 'a 世 b', { font: base, family: 'Times New Roman', size: 16 });
  const fontsUsed = new Set(shaped.runs.map((r) => r.font.key));
  assert.ok(fontsUsed.size >= 2, 'fallback font used for CJK char');
});

// ---------- layout ----------

test('TextLayout wraps to maxWidth and never overflows', needsFonts, () => {
  const fonts = new FontManager();
  const layout = new TextLayout(
    fonts,
    'one two three four five six seven eight nine ten eleven twelve',
    { family: 'sans-serif', size: 16 },
    { maxWidth: 160 }
  );
  assert.ok(layout.lines.length > 1);
  for (const line of layout.lines) {
    assert.ok(line.width <= 160 + 0.5, `line ${line.width} overflows`);
  }
  assert.ok(layout.height >= layout.lines.length * 10);
});

test('TextLayout honors explicit newlines', needsFonts, () => {
  const fonts = new FontManager();
  const layout = new TextLayout(fonts, 'a\nb\n\nc', { family: 'sans-serif', size: 16 }, {});
  assert.equal(layout.lines.length, 4);
  assert.equal(layout.lines[2].runs.length, 0); // blank paragraph
});

test('TextLayout copes with an empty span list', needsFonts, () => {
  const fonts = new FontManager();
  // A document view hands over an empty span list for a blank block, which
  // happens while one is being typed — every line still needs a style to
  // take its metrics from, and this used to throw on the first one
  // ("undefined is not an object (evaluating 'baseSpan.font')")
  const layout = new TextLayout(fonts, [], { family: 'sans-serif', size: 16 }, {});
  assert.equal(layout.lines.length, 1);
  assert.equal(layout.lines[0].runs.length, 0);
  assert.ok(layout.height > 0, 'the empty line still has the base line height');
});

test('TextLayout strips trailing whitespace at line ends', needsFonts, () => {
  const fonts = new FontManager();
  const wrapped = new TextLayout(
    fonts,
    'aaaa bbbb',
    { family: 'sans-serif', size: 16 },
    { maxWidth: 45 }
  );
  assert.equal(wrapped.lines.length, 2);
  const single = new TextLayout(fonts, 'aaaa', { family: 'sans-serif', size: 16 }, {});
  // first line width equals the bare word width (no trailing space)
  assert.ok(Math.abs(wrapped.lines[0].width - single.lines[0].width) < 0.01);
});

test('a no-break space a line ends on keeps its room; spaces and tabs hang', () => {
  // CSS hangs the spaces and tabs left at a line's end. U+00A0 is not one of
  // them — `&nbsp;` at the end of a cell or a span is there to take room —
  // and it was stripped with them, #395.
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 20 };
  const width = (text) => new TextLayout(fonts, text, style).lines[0].width;
  const nbsp = width('x\u00a0x') - 2 * width('x');
  assert.ok(nbsp > 0, 'the face has a no-break space');
  assert.ok(Math.abs(width('x\u00a0') - (width('x') + nbsp)) < 0.01, 'measured where it ends a line');
  assert.equal(width('x '), width('x'), 'where a space hangs');
  assert.equal(width('x\t'), width('x'), 'and a tab');
});

test('white space a face has no glyph for is its space, or a fallback\'s, and a non-breaking hyphen its hyphen (issue #649)', () => {
  // glyph ids of the fixture's, any that differ in width
  const [A, SPACE, WIDE, HYPHEN] = [11, 72, 14, 16];
  const layout = (text, ...faces) => {
    const source = new StaticFontSource();
    faces.forEach((glyphs, i) => source.add(withCharacters(glyphs), { family: `F${i}` }));
    source.alias('sans-serif', 'F0');
    const style = { family: faces.map((_, i) => `F${i}`).join(', '), size: 20 };
    return new TextLayout(new FontManager({ source }), text, style).lines[0];
  };
  const ids = (line) => line.runs.flatMap((r) => r.run.glyphs.map((g) => g.id));
  // a web font cut down to ASCII has no U+00A0, and none has a tab
  const ascii = { 0x20: SPACE, 0x61: A };
  const spaced = layout('a a', ascii);
  for (const text of ['a\u00a0a', 'a\ta']) {
    const line = layout(text, ascii);
    assert.deepEqual(ids(line), [A, SPACE, A], JSON.stringify(text));
    assert.equal(line.width, spaced.width, JSON.stringify(text));
    // the text's own character still, which justifying and wrapping go by
    const codes = line.runs.flatMap((r) => r.run.glyphs.flatMap((g) => g.codePoints));
    assert.equal(codes[1], text.charCodeAt(1));
  }
  // its own glyph for one wins
  assert.deepEqual(ids(layout('a\u00a0a', { ...ascii, 0xa0: WIDE })), [A, WIDE, A]);
  // and a face with no space at all takes the next one's
  for (const text of ['a a', 'a\u00a0a', 'a\ta']) {
    assert.deepEqual(ids(layout(text, { 0x61: A }, { 0x20: SPACE })), [A, SPACE, A], JSON.stringify(text));
  }
  // where none has one it is the missing glyph, as it was
  assert.deepEqual(ids(layout('a a', { 0x61: A })), [A, 0, A]);
  // the breaking hyphen is a non-breaking one to look at, and the face's own
  // is as long and as high as its text wants it
  const hyphened = { 0x61: A, 0x2010: HYPHEN };
  assert.deepEqual(ids(layout('a\u2011a', hyphened, { 0x2011: WIDE })), [A, HYPHEN, A]);
  assert.deepEqual(ids(layout('a\u2011a', { ...hyphened, 0x2011: WIDE })), [A, WIDE, A]);
  assert.deepEqual(ids(layout('a\u2011a', { 0x61: A }, { 0x2011: WIDE })), [A, WIDE, A]);
});

test('the spaces a line ends on hang across the spans they are in', () => {
  // only the last span's trailing spaces counted as hanging where a line
  // filled, so spaces in spans of their own each but the last took room:
  // a document lays a kept tab out as a space spaced out to its stop, a
  // span a tab, and `X X\t\tXX` in two letters' room broke after the first
  // X, where two tabs a line ends on hang (WPT's pre-wrap-tab-005)
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 20 };
  const x = new TextLayout(fonts, 'XX', style).lines[0].width;
  const lines = (spans) =>
    new TextLayout(fonts, spans, style, { maxWidth: x + 0.01 }).lines.map((l) => [l.start, l.end]);
  const spaced = (letterSpacing) => ({ text: ' ', letterSpacing });
  assert.deepEqual(lines([{ text: 'XX' }, spaced(40), spaced(60), { text: 'XX' }]), [
    [0, 4],
    [4, 6]
  ]);
  // and a span that ends in spaces after its letters, before one that is all
  // spaces
  assert.deepEqual(lines([{ text: 'XX ' }, spaced(60), { text: 'XX' }]), [
    [0, 4],
    [4, 6]
  ]);
});

test('a tab hangs by its own width where a line is filled', () => {
  // the white space a word ends in was taken off it at a space's width a
  // character: a tab the face sets wider counted against the word before it,
  // which went to the next line, or was cut, with room for it (issue #598)
  const source = new StaticFontSource();
  // with a glyph of its own for a tab: one with none sets it as its space
  source.add(withCharacters({ 0x09: 75, 0x20: 72, 0x6e: 16 }), { family: 'Test' });
  source.alias('sans-serif', 'Test');
  const fonts = new FontManager({ source });
  const style = { family: 'Test', size: 20 };
  const advance = (text) => new TextLayout(fonts, `${text}n`, style).lines[0].width - new TextLayout(fonts, 'n', style).lines[0].width;
  assert.ok(advance('\t') > advance(' ') + 1, 'the face sets a tab wider than a space');
  const lines = (text, maxWidth, options) =>
    new TextLayout(fonts, text, style, { maxWidth, ...options }).lines.map((l) => text.slice(l.start, l.end));
  const width = (text) => new TextLayout(fonts, text, style).lines[0].width + 0.01;
  assert.deepEqual(lines('nn\tnn', width('nn')), ['nn\t', 'nn']);
  // every one a line ends on, as WPT's pre-wrap-tab-005 and Chrome have it
  assert.deepEqual(lines('nn\t\tnn', width('nn')), ['nn\t\t', 'nn']);
  assert.deepEqual(lines('n nn \t nn', width('n nn')), ['n nn \t ', 'nn']);
  assert.deepEqual(lines('n nn \t  \t nn', width('n nn')), ['n nn \t  \t ', 'nn']);
  // one inside the line takes its room
  assert.deepEqual(lines('n\tnn', width('n\tnn')), ['n\tnn']);
  assert.deepEqual(lines('n\tnn', width('n\tnn') - 1), ['n\t', 'nn']);
  // right-to-left, where the glyphs are in visual order
  assert.deepEqual(lines('nn\tnn', width('nn'), { direction: 'rtl' }), ['nn\t', 'nn']);
  assert.deepEqual(lines('\u202enn\tnn', width('\u202enn')), ['\u202enn\t', 'nn']);
});

test('a space before a zero-width space is in the line, and only the spaces after the last character hang', () => {
  // fontkit shapes a character with no glyph of its own as a space of no
  // advance, so U+200B after a space read as more trailing white space and
  // took the space with it: `1. ` and a zero-width space was as wide as
  // `1.`, where Chromium, Firefox and WebKit all keep the space.
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 20 };
  const width = (text) => new TextLayout(fonts, text, style).lines[0].width;
  const space = width('x x') - 2 * width('x');
  assert.ok(space > 0, 'the face has a space');
  const near = (a, b, message) => assert.ok(Math.abs(a - b) < 0.01, `${message}: ${a} and ${b}`);
  near(width('x \u200b'), width('x') + space, 'the space before it is kept');
  near(width('x\u200b'), width('x'), 'and it is no wider for itself');
  near(width('x \u200b '), width('x') + space, 'a space after it hangs');
  near(width('x \u200b \u200b'), width('x') + 2 * space, 'and one before the next is kept');
  // and a space before a soft hyphen, which shows nothing where no line
  // wraps at it
  near(width('x \u00ad'), width('x') + space, 'a space before a soft hyphen is kept');
  // a bidi control is nothing to the white space around it: a space before
  // the end of an isolate hangs as it did
  near(width('x \u2069'), width('x'), 'a space before a bidi control hangs');
  near(width('x \u200e '), width('x'), 'and on either side of one');
  // a caret still walks the space that hangs
  const hung = new TextLayout(fonts, 'x \u200b ', style).lines[0];
  assert.equal(hung._trailing.start, 3, 'what hangs starts after the zero-width space');
  assert.equal(hung._trailing.glyphs.length, 1);
});

test('TextLayout force-breaks tokens wider than the container', needsFonts, () => {
  const fonts = new FontManager();
  const layout = new TextLayout(
    fonts,
    'Pneumonoultramicroscopicsilicovolcanoconiosis',
    { family: 'sans-serif', size: 20 },
    { maxWidth: 90 }
  );
  assert.ok(layout.lines.length > 1);
  for (const line of layout.lines) {
    assert.ok(line.width <= 90.5, `line ${line.width}`);
  }
});

test("overflowWrap: 'normal' keeps a word wider than the line whole", needsFonts, () => {
  // CSS's overflow-wrap: normal — a long URL runs past its box instead of
  // being cut inside itself — on a line of its own, with the words around
  // it wrapping as they would
  const fonts = new FontManager();
  const word = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
  const style = { family: 'sans-serif', size: 20 };
  const alone = new TextLayout(fonts, word, style, {
    maxWidth: 90,
    overflowWrap: 'normal'
  });
  assert.equal(alone.lines.length, 1, 'one line');
  assert.ok(alone.lines[0].width > 90, `past the line's end: ${alone.lines[0].width}`);
  const around = new TextLayout(fonts, `a ${word} b`, style, {
    maxWidth: 90,
    overflowWrap: 'normal'
  });
  assert.equal(around.lines.length, 3, 'a line before it and one after');
  const [before, middle, after] = around.lines;
  assert.deepEqual(
    [around._text.slice(before.start, before.end).trim(), around._text.slice(middle.start, middle.end).trim(), around._text.slice(after.start, after.end).trim()],
    ['a', word, 'b']
  );
  // and the default still cuts it
  const cut = new TextLayout(fonts, word, style, { maxWidth: 90 });
  assert.ok(cut.lines.length > 1);
  // as does 'normal', where the word is a phrase in a script written
  // without spaces: the breaker found no words in it to break between
  const thai = new TextLayout(fonts, 'ภาษาไทยเขียนติดกันโดยไม่เว้นวรรคระหว่างคำ', style, {
    maxWidth: 90,
    overflowWrap: 'normal'
  });
  assert.ok(thai.lines.length > 1, 'Thai falls back to cutting');
  assert.ok(thai.lines.every((line) => line.width <= 90 + 0.5));
});

test('spans that share nowrap have no break inside them or between them', needsFonts, () => {
  // CSS's white-space: nowrap on an element: a hyphenated word in one does
  // not break at its hyphens, and the break between two such elements, or
  // after one, is the paragraph's
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 16 };
  const texts = (layout) => layout.lines.map((l) => layout._text.slice(l.start, l.end).trim());
  const word = 'state-of-the-art';
  const room = new TextLayout(fonts, word, style, {}).width + 2;
  const spans = (nowrap) => [{ text: 'a ' }, { text: word, nowrap }, { text: ' design' }];
  const free = texts(new TextLayout(fonts, spans(undefined), style, { maxWidth: room }));
  assert.ok(
    free.some((line) => line.endsWith('-')),
    `a hyphen ends a line without it: ${JSON.stringify(free)}`
  );
  const held = texts(new TextLayout(fonts, spans(true), style, { maxWidth: room }));
  assert.ok(held.includes(word), `the word whole: ${JSON.stringify(held)}`);
  // two groups may break between them, at the space the first ends on
  const a = {};
  const b = {};
  const two = (x, y) => [
    { text: 'alpha-beta ', nowrap: x },
    { text: 'gamma-delta', nowrap: y }
  ];
  const width = new TextLayout(fonts, 'gamma-delta', style, {}).width + 2;
  const apart = texts(new TextLayout(fonts, two(a, b), style, { maxWidth: width }));
  assert.deepEqual(apart, ['alpha-beta', 'gamma-delta']);
  // one group is one run of text, whatever the room
  const one = texts(
    new TextLayout(fonts, two(a, a), style, { maxWidth: width, overflowWrap: 'normal' })
  );
  assert.deepEqual(one, ['alpha-beta gamma-delta']);
});

test('wrap: false with an ellipsis cuts a line at the width, inside a word', needsFonts, () => {
  // CSS's text-overflow on text that does not wrap: the ellipsis goes where
  // the box ends, and the line is cut there, inside a word if that is where
  // it is. maxLines: 1 wrapped the text first and put the ellipsis after
  // the last word that fitted, a word short of the box's end.
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 16 };
  const text = 'Leslie Alexander, Co-Founder and Chief Executive Officer';
  const maxWidth = 200;
  const clamp = new TextLayout(fonts, text, style, { maxWidth, maxLines: 1, overflow: 'ellipsis' });
  const cut = new TextLayout(fonts, text, style, { maxWidth, wrap: false, overflow: 'ellipsis' });
  assert.equal(cut.lines.length, 1);
  assert.ok(cut.truncated);
  assert.ok(cut.lines[0].width <= maxWidth + 0.5, `within the width: ${cut.lines[0].width}`);
  assert.ok(
    cut.lines[0].width > clamp.lines[0].width,
    `fuller than a clamp: ${cut.lines[0].width} against ${clamp.lines[0].width}`
  );
  // each line to a forced break is cut on its own, and one that fits is not
  const two = new TextLayout(fonts, `short\n${text}`, style, { maxWidth, wrap: false, overflow: 'ellipsis' });
  assert.equal(two.lines.length, 2);
  assert.ok(two.lines[1].width <= maxWidth + 0.5);
  assert.equal(two._text.slice(two.lines[0].start, two.lines[0].end).trim(), 'short');
  // with no ellipsis a line that does not wrap runs past the width whole
  const long = new TextLayout(fonts, text, style, { maxWidth, wrap: false });
  assert.equal(long.lines.length, 1);
  assert.ok(long.lines[0].width > maxWidth);
  assert.equal(long.truncated, false);
});

test('a line too long for its container starts at its start edge', needsFonts, () => {
  // CSS Text 3, 7.1: whatever the alignment, a line that does not fit runs
  // past its end edge, not its start — right-aligned, it was pushed out of
  // the container's left side, where nothing would scroll to it
  const fonts = new FontManager();
  const word = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
  const style = { family: 'sans-serif', size: 20 };
  for (const align of ['right', 'center', 'end']) {
    const layout = new TextLayout(fonts, `${word} a`, style, {
      maxWidth: 90,
      overflowWrap: 'normal',
      align
    });
    assert.equal(layout.lines[0].x, 0, `${align}: the long line at the left edge`);
    assert.ok(layout.lines[1].x > 0, `${align}: the short one still aligned`);
  }
  // and in a right-to-left paragraph the start is the right edge
  const rtl = new TextLayout(fonts, word, style, {
    maxWidth: 90,
    overflowWrap: 'normal',
    align: 'left',
    direction: 'rtl'
  });
  assert.equal(rtl.lines[0].x, 90 - rtl.lines[0].width);
});

// ---------- leading ----------

test('leading is split evenly above and below the glyphs', () => {
  const fonts = fixedFonts();
  const style = { family: 'sans-serif', size: 16 };
  for (const lineHeight of [1, 1.25, 1.5, 2, 0.8, 0.5]) {
    const layout = new TextLayout(fonts, 'Hg\nHg', style, { lineHeight });
    for (const line of layout.lines) {
      const above = line.baseline - line.ascent - line.y;
      const below = line.y + line.height - (line.baseline + line.descent);
      assert.ok(
        Math.abs(above - below) < 1e-9,
        `lineHeight ${lineHeight}: ${above} above vs ${below} below`
      );
      // a multiplier too small for the glyphs overflows evenly, as in CSS
      if (lineHeight >= 1) assert.ok(above >= 0);
      else assert.ok(above < 0);
    }
  }
});

test('leading applies at lineHeight 1, because a line gap is leading too', () => {
  // the bug was visible at the default setting, not just above it: a face
  // whose natural line height exceeds ascent+descent has slack to split
  const fonts = fixedFonts();
  const style = { family: 'sans-serif', size: 16 };
  const m = fonts.match('sans-serif').metrics(16);
  assert.ok(m.lineGap > 0, 'precondition: this face has a line gap');
  const line = new TextLayout(fonts, 'Hg', style, {}).lines[0];
  assert.ok(line.baseline - line.ascent > 0, 'glyphs are not pinned to the box top');
  assert.ok(Math.abs(line.baseline - line.ascent - m.lineGap / 2) < 1e-9);
});

test('the line box still tiles the layout height exactly', () => {
  const fonts = fixedFonts();
  const style = { family: 'sans-serif', size: 16 };
  for (const lineHeight of [1, 1.4]) {
    const layout = new TextLayout(fonts, 'one\ntwo\nthree', style, { lineHeight });
    assert.equal(layout.lines.length, 3);
    let y = 0;
    for (const line of layout.lines) {
      assert.equal(line.y, y, 'line boxes are contiguous, with no gap or overlap');
      y += line.height;
    }
    assert.equal(layout.height, y);
  }
});

test('a single line sits centred in a box measured from layout.height', () => {
  // the reported symptom: text rides high in any box sized from the layout
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, 'Hg', { family: 'sans-serif', size: 16 }, { lineHeight: 1.5 });
  const line = layout.lines[0];
  const above = line.baseline - line.ascent;
  const below = layout.height - (line.baseline + line.descent);
  assert.ok(Math.abs(above - below) < 1e-9, `${above} above vs ${below} below`);
  assert.ok(above > 1, 'precondition: there is real leading to distribute');
});

test('the caret box is the glyph band, centred in the line box', () => {
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, 'Hg', { family: 'sans-serif', size: 16 }, { lineHeight: 2 });
  const line = layout.lines[0];
  const caret = layout.caretPosition(0);
  assert.equal(caret.y, line.baseline - line.ascent);
  assert.equal(caret.height, line.ascent + line.descent);
  assert.ok(caret.y > line.y, 'the caret starts below the line box top');
  assert.ok(caret.y + caret.height < line.y + line.height, 'and ends above its bottom');
});

test('hit testing still uses the whole line box', () => {
  // clicking in the leading belongs to that line, not to a gap between lines
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, 'one\ntwo', { family: 'sans-serif', size: 16 }, { lineHeight: 2 });
  const second = layout.lines[1];
  assert.equal(layout.caretPosition(layout.indexAt(0, second.y + 0.5)).line, 1);
  assert.equal(layout.caretPosition(layout.indexAt(0, second.y + second.height - 0.5)).line, 1);
});

// ---------- maxLines / ellipsis ----------

const LONG = 'one two three four five six seven eight nine ten eleven twelve';
const ELIDE = { maxWidth: 160, maxLines: 2, overflow: 'ellipsis' };
const marker = (line) => line.runs.find((r) => r.ellipsis);

// What a line actually shows, taken from its logical range rather than from
// the runs: a run's `text` is the whole shaped segment even after trailing
// whitespace is stripped from its glyphs, and rtl runs hold glyphs in visual
// order, so reading either back would misreport what was drawn.
const visible = (layout, i) => layout._text.slice(layout.lines[i].start, layout.lines[i]._contentEnd);

test('maxLines caps the lines, and the height with them', () => {
  const fonts = fixedFonts();
  const full = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, { maxWidth: 160 });
  assert.ok(full.lines.length > 2, 'precondition: this wraps to more than two lines');
  assert.equal(full.truncated, false);

  const capped = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, { maxWidth: 160, maxLines: 2 });
  assert.equal(capped.lines.length, 2);
  assert.equal(capped.truncated, true);
  assert.ok(capped.height < full.height, 'dropped lines take their height with them');
  // 'clip' is the default: the cap alone, no marker
  assert.equal(marker(capped.lines[1]), undefined);
  assert.deepEqual(
    [visible(capped, 0), visible(capped, 1)],
    [visible(full, 0), visible(full, 1)],
    'the kept lines are untouched'
  );
});

test('maxLines that content does not reach changes nothing', () => {
  const fonts = fixedFonts();
  const style = { family: 'sans-serif', size: 16 };
  const plain = new TextLayout(fonts, LONG, style, { maxWidth: 160 });
  const roomy = new TextLayout(fonts, LONG, style, { maxWidth: 160, maxLines: 99, overflow: 'ellipsis' });
  assert.equal(roomy.truncated, false);
  assert.equal(roomy.lines.length, plain.lines.length);
  assert.equal(roomy.height, plain.height);
  assert.deepEqual(
    roomy.lines.map((_, i) => visible(roomy, i)),
    plain.lines.map((_, i) => visible(plain, i))
  );
  assert.equal(roomy.lines.some(marker), false, 'nothing was cut, so nothing is marked');
});

test('overflow: ellipsis marks the last line and still fits maxWidth', () => {
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, ELIDE);
  assert.equal(layout.truncated, true);
  assert.equal(layout.lines.length, 2);
  const last = layout.lines[1];
  assert.equal(marker(last).run.text, '…');
  for (const line of layout.lines) {
    assert.ok(line.width <= 160 + 0.5, `line ${line.width} overflows the container`);
  }
  // the marker is the visually last run of an ltr line, and content precedes it
  assert.equal(marker(last), last.runs[last.runs.length - 1]);
  assert.ok(visible(layout, 1).length > 0);
  // and it really did cost content: the same two lines without eliding are longer
  const clipped = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, { maxWidth: 160, maxLines: 2 });
  assert.ok(visible(layout, 1).length < visible(clipped, 1).length);
});

test('single-line elision is just maxLines: 1', () => {
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, { maxWidth: 160, maxLines: 1, overflow: 'ellipsis' });
  assert.equal(layout.lines.length, 1);
  assert.ok(layout.lines[0].width <= 160.5);
  assert.equal(marker(layout.lines[0]).run.text, '…');
});

test('whitespace at the cut is dropped, not left in front of the ellipsis', () => {
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, ELIDE);
  const last = layout.lines[1];
  assert.doesNotMatch(visible(layout, 1), /\s$/);
  // trailing whitespace on an elided line has no wrap to precede, so it is
  // gone rather than extending the caret past the line edge
  assert.equal(last._trailing, null);
});

test('the ellipsis is shaped in the style of the span it cuts into', () => {
  const fonts = fixedFonts();
  const spans = [{ text: 'BIGTAILWORDS', size: 32 }, { text: ' and a tail' }];
  const layout = new TextLayout(fonts, spans, { family: 'sans-serif', size: 16 }, { maxWidth: 150, maxLines: 1, overflow: 'ellipsis' });
  const m = marker(layout.lines[0]);
  assert.equal(m.span.size, 32, 'the line was cut inside the 32px span');
  // and a line that never reaches that span gets the base style instead
  const small = new TextLayout(
    fonts,
    [{ text: 'aaaaaaaaaaaaaaaaaaaa ' }, { text: 'B', size: 32 }],
    { family: 'sans-serif', size: 16 },
    { maxWidth: 100, maxLines: 1, overflow: 'ellipsis' }
  );
  assert.equal(marker(small.lines[0]).span.size, 16);
});

test('a font without U+2026 elides with three periods instead of a .notdef box', () => {
  // Fraktur has no horizontal ellipsis, and nothing else is in this source
  const fonts = fixedFonts(['KaTeX_Fraktur-Regular.ttf']);
  assert.equal(fonts.match('sans-serif').hasGlyph(0x2026), false, 'precondition');
  assert.equal(fonts.fallbackFor(0x2026, 'sans-serif'), null, 'precondition: no fallback either');
  const layout = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, { maxWidth: 160, maxLines: 1, overflow: 'ellipsis' });
  const m = marker(layout.lines[0]);
  assert.equal(m.run.text, '...');
  assert.ok(
    m.run.glyphs.every((g) => g.id !== 0),
    'the stand-in has to be drawable, which is the whole point of using it'
  );
});

test('a cut never lands inside a grapheme cluster', () => {
  const fonts = fixedFonts();
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const prefixes = (text) => {
    const out = [''];
    for (const { segment } of segmenter.segment(text)) out.push(out[out.length - 1] + segment);
    return out;
  };
  for (const text of [
    'aaaaéaaaa',
    'aa\u{1F468}‍\u{1F469}‍\u{1F466}aa',
    'नमस्ते नमस्ते',
    // a mark on the first letter is the first cluster, and a CR and the LF
    // after it are one: the ways ASCII text joins into a cluster
    'e\u0301aaaaaa',
    'aa\r\naa',
    // Latin letters and the punctuation typeset around them, which are cut
    // without a segmenter — and a mark after a dash, which is not
    'naïve—“café”…ÆØÅ',
    '—\u0301aaaaaa',
    'aa\u200d\u200caa'
  ]) {
    const valid = prefixes(text);
    for (let maxWidth = 8; maxWidth <= 120; maxWidth += 4) {
      const layout = new TextLayout(fonts, text, { family: 'sans-serif', size: 16 }, { maxWidth, maxLines: 1, overflow: 'ellipsis' });
      const kept = visible(layout, 0);
      assert.ok(
        valid.includes(kept),
        `cut ${JSON.stringify(kept)} of ${JSON.stringify(text)} at ${maxWidth} is not a grapheme boundary`
      );
    }
  }
});

test('Latin text and its punctuation are cut without a segmenter', (t) => {
  // UAX#29 joins nothing below U+0300, nor in the general punctuation block
  // but its two joiners, so cutting such text asks no segmenter — which is
  // a microsecond a word, and 10 ms for the first one made
  const fonts = fixedFonts();
  const segment = t.mock.method(Intl.Segmenter.prototype, 'segment');
  for (const text of ['naïve—“café”…', 'Æsir – ‘quoted’ ÿ']) {
    for (let maxWidth = 8; maxWidth <= 120; maxWidth += 4) {
      new TextLayout(fonts, text, { family: 'sans-serif', size: 16 }, { maxWidth, maxLines: 1, overflow: 'ellipsis' });
      new TextLayout(fonts, text, { family: 'sans-serif', size: 16 }, { maxWidth, overflowWrap: 'anywhere' });
    }
  }
  assert.equal(segment.mock.callCount(), 0);
  // …and a mark after a dash still goes to it
  new TextLayout(fonts, '—\u0301aaaaaa', { family: 'sans-serif', size: 16 }, { maxWidth: 8, maxLines: 1, overflow: 'ellipsis' });
  assert.ok(segment.mock.callCount() > 0);
});

test('the ellipsis stands for the text after it, for caret purposes', () => {
  const fonts = fixedFonts();
  const layout = new TextLayout(fonts, LONG, { family: 'sans-serif', size: 16 }, { maxWidth: 160, maxLines: 1, overflow: 'ellipsis' });
  const line = layout.lines[0];
  const m = marker(line);
  const cut = layout._cpOf(line._contentEnd);
  assert.ok(cut > 0 && cut < Array.from(LONG).length, 'precondition: something was cut');
  // clicking anywhere on the marker is the end of the visible text
  for (const frac of [0.1, 0.5, 0.9]) {
    assert.equal(layout.indexAt(m.x + m.width * frac, 2), cut);
  }
  // and an index into the dropped text clamps to that same place
  const end = layout.caretPosition(Array.from(LONG).length);
  assert.equal(end.line, 0);
  assert.equal(end.x, layout.caretPosition(cut).x);
  assert.ok(end.x <= line.width, 'the caret does not wander past the line');
});

test('an rtl paragraph puts the ellipsis on the left', () => {
  // `direction` rather than Hebrew text, so this asserts the paragraph-level
  // rule on any machine, whatever fonts it has
  const fonts = fixedFonts();
  const style = { family: 'sans-serif', size: 16 };
  const rtl = new TextLayout(fonts, LONG, style, { maxWidth: 160, maxLines: 1, overflow: 'ellipsis', direction: 'rtl' });
  assert.equal(rtl.truncated, true);
  assert.equal(rtl.baseLevel, 1);
  assert.equal(marker(rtl.lines[0]), rtl.lines[0].runs[0], 'leading edge of an rtl line is its left');
  assert.equal(marker(rtl.lines[0]).x, 0);

  // the same content with an ltr base keeps the marker on the right, so it
  // is the paragraph direction talking, not the script of the trailing run
  const ltr = new TextLayout(fonts, LONG, style, { maxWidth: 160, maxLines: 1, overflow: 'ellipsis', direction: 'ltr' });
  const line = ltr.lines[0];
  assert.equal(marker(line), line.runs[line.runs.length - 1]);
});

test('a cut inside a word keeps that word at its own bidi level', () => {
  // Regression: the force-break re-shaped its prefix at level 0 no matter
  // what level the text was, so a cut inside an rtl word produced an
  // ltr-shaped run — glyphs backwards, and an even level that stopped
  // reorderRuns from placing it. Visible as the ellipsis landing on the
  // wrong side, but wrong on master too for any force-broken rtl word.
  // Hebrew characters, so the bidi levels are genuinely odd — the test font
  // has no Hebrew glyphs and does not need any, because levels come from the
  // text and this is asserting levels, not shapes
  const fonts = fixedFonts();
  const style = { family: 'sans-serif', size: 16 };
  const unbroken = 'שלוםעולםוברוכיםהבאיםלכאןועודטקסטארוךמאוד'; // no break opportunity
  for (const opts of [
    { maxWidth: 90 }, // plain force-break, no elision: wrong on master too
    { maxWidth: 90, maxLines: 1, overflow: 'ellipsis' }
  ]) {
    const layout = new TextLayout(fonts, unbroken, style, opts);
    for (const r of layout.lines[0].runs) {
      assert.equal(r.run.level & 1, 1, `run ${JSON.stringify(r.run.text)} lost its rtl level`);
      assert.equal(r.run.direction, 'rtl');
    }
  }
  const elided = new TextLayout(fonts, unbroken, style, { maxWidth: 90, maxLines: 1, overflow: 'ellipsis' });
  assert.equal(marker(elided.lines[0]), elided.lines[0].runs[0], 'and the marker still lands on the left');
});

test('real rtl script elides on the left, at a word and mid-word', needsFonts, () => {
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 16 };
  const opts = { maxWidth: 90, maxLines: 1, overflow: 'ellipsis' };
  for (const text of [
    'שלום עולם וברוכים הבאים לכאן', // the cut can land on a space
    'שלוםעולםוברוכיםהבאיםלכאןועודטקסט' // one long word: the cut is mid-token
  ]) {
    const layout = new TextLayout(fonts, text, style, opts);
    assert.equal(layout.truncated, true, text);
    assert.equal(marker(layout.lines[0]), layout.lines[0].runs[0], text);
    assert.equal(marker(layout.lines[0]).x, 0, text);
  }
});

test('TextLayout aligns center and right', needsFonts, () => {
  const fonts = new FontManager();
  const mk = (align) =>
    new TextLayout(fonts, 'hi', { family: 'sans-serif', size: 16 }, { maxWidth: 200, align });
  const left = mk('left');
  const center = mk('center');
  const right = mk('right');
  assert.equal(left.lines[0].x, 0);
  assert.ok(Math.abs(center.lines[0].x - (200 - center.lines[0].width) / 2) < 0.01);
  assert.ok(Math.abs(right.lines[0].x - (200 - right.lines[0].width)) < 0.01);
});

test('TextLayout styled spans produce separate runs with span colors', needsFonts, () => {
  const fonts = new FontManager();
  const layout = new TextLayout(
    fonts,
    [
      { text: 'red', color: 'red' },
      { text: ' plain ' },
      { text: 'bold', weight: 700 }
    ],
    { family: 'sans-serif', size: 16 },
    {}
  );
  const runs = layout.lines[0].runs;
  assert.ok(runs.length >= 3);
  assert.equal(runs[0].span.color, 'red');
  assert.equal(runs[runs.length - 1].span.color, null);
});

test('shaping cache reuses results across layouts', needsFonts, () => {
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 16 };
  new TextLayout(fonts, 'repeat me repeat me', style, { maxWidth: 500 });
  const shaped = fonts._shapeCount;
  new TextLayout(fonts, 'repeat me repeat me', style, { maxWidth: 300 });
  assert.equal(fonts._shapeCount, shaped, 'relayout added no new shaping work');
});

test('shaping cache keeps what the last generation asked for, and drops the rest', () => {
  const fonts = fixedFonts();
  const style = { font: fonts.match('sans-serif'), family: 'sans-serif', size: 16 };
  const keep = fonts._shapeCached('keep', style);
  const drop = fonts._shapeCached('drop', style);
  let i = 0;
  const turn = () => {
    // fill the generation; the next word starts a new one
    while (fonts._shapeCount < 4000) fonts._shapeCached(`w${i++}`, style);
    fonts._shapeCached(`w${i++}`, style);
    assert.equal(fonts._shapeCount, 1, 'the generation turned');
  };
  turn();
  assert.equal(fonts._shapeCached('keep', style), keep, 'the generation before still answers');
  turn(); // 'drop' was asked for in neither of the two now kept
  assert.equal(fonts._shapeCached('keep', style), keep, 'asked for in the last generation: kept');
  assert.notEqual(fonts._shapeCached('drop', style), drop, 'asked for in neither: dropped');
});

test('a hit is the entry itself, and a new style object with the same fields shares it', () => {
  const fonts = fixedFonts();
  const font = fonts.match('sans-serif');
  const first = fonts._shapeCached('shared', { font, family: 'sans-serif', size: 16 });
  const count = fonts._shapeCount;
  assert.equal(fonts._shapeCached('shared', { font, family: 'sans-serif', size: 16 }), first);
  assert.equal(fonts._shapeCount, count, 'no second entry');
  assert.notEqual(
    fonts._shapeCached('shared', { font, family: 'sans-serif', size: 17 }),
    first,
    'another size is another entry'
  );
});

test('fillText-path shaping reuses the memo and keeps the paragraph level', () => {
  const fonts = fixedFonts();
  const style = { font: fonts.match('sans-serif'), family: 'sans-serif', size: 16 };
  const first = fonts._shapeCachedWhole('hello', style);
  assert.equal(fonts._shapeCachedWhole('hello', style), first, 'ltr string shapes once');
  // rtl: the memoed entry alone reads back as an even base level, and
  // start/end alignment flips for rtl strings if the paragraph level is lost
  const rtl = fonts._shapeCachedWhole('שלום', style);
  const direct = shapeText(fonts, 'שלום', style);
  assert.equal(rtl.baseLevel & 1, 1, 'rtl paragraph level preserved');
  assert.equal(rtl.baseLevel, direct.baseLevel);
  assert.equal(rtl.width, direct.width);
  assert.equal(fonts._shapeCachedWhole('שלום', style).runs, rtl.runs, 'rtl shaping still cached');
});

// ---------- markdown parser ----------

test('TextLayout: a narrow maxWidth is not a min-content probe', needsFonts, () => {
  const fonts = new FontManager();
  const style = { family: 'sans-serif', size: 16 };
  const span = { text: 'value', ...style };
  const whole = new TextLayout(fonts, [span], style, {}).width;

  // Laying a single token out at a tiny maxWidth looks like a way to measure
  // min-content, and is not one. `_forceBreak` splits a token wider than the
  // container whenever a single cluster fits, so the reported width is a
  // *fragment* — and whether a cluster fits at a given maxWidth depends on the
  // font, which is how a table column floor built on this probe came out below
  // the word it existed to protect on one machine and not another.
  //
  // The width is therefore not monotonic in maxWidth. This pins that, so the
  // probe does not come back as an obvious simplification.
  const widths = [1, 16].map(
    (maxWidth) => new TextLayout(fonts, [span], style, { maxWidth }).width
  );
  assert.equal(widths[0], whole, 'at maxWidth 1 no cluster fits, so it overflows whole');
  assert.ok(
    widths[1] < whole,
    `at maxWidth 16 the token force-breaks and reports a fragment, got ${widths[1]} of ${whole}`
  );

  // Measuring one token unconstrained is the reliable answer, and is what a
  // table column floor has to be built on.
  assert.equal(new TextLayout(fonts, [span], style, {}).width, whole);
});

test('TextLayout: at a width no cluster fits, a word is not searched for a cut', () => {
  // Width 0 is where a layout is asked for the narrowest it can be — react-x11
  // measures a column's width floor there, once a word of every paragraph.
  // Every word overflows whole, and the search for a cut used to find that
  // out by segmenting the whole word and shaping a dozen prefixes of it, each
  // a word the memo had never seen.
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16 };
  const words = ['Pneumonoultramicroscopicsilicovolcanoconiosis', 'antidisestablishment', 'x'];
  const text = words.join(' ');
  const shaped = [];
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (word, ...rest) {
    shaped.push(word);
    return inner.call(this, word, ...rest);
  };
  const layout = new TextLayout(fonts, text, style, { maxWidth: 0 });
  fonts._shapeCached = inner;

  assert.deepEqual(
    layout.lines.map((line) => text.slice(line.start, line._contentEnd)),
    words,
    'a word a line, each whole'
  );
  const prefixes = shaped.filter((w) => !words.includes(w.trimEnd()));
  assert.ok(
    prefixes.length <= words.length,
    `${prefixes.length} pieces shaped to find no cut: ${prefixes.join(', ')}`
  );
});


test('TextLayout: a pair kerned across a break opportunity is kerned on a line, and not across a line break', () => {
  // Each token between break opportunities is shaped apart, so a pair
  // either side of one — Trebuchet MS kerns a space against an A — was
  // never kerned, and a line of it came out wider than a browser's. A face
  // standing in for it here: its space and an A set 2px closer together.
  const fonts = fixedFonts();
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (text, ...rest) {
    const shaped = inner.call(this, text, ...rest);
    if (!text.includes(' A')) return shaped;
    const runs = shaped.runs.map((r, i) => (i ? r : { ...r, width: r.width - 2 }));
    return { ...shaped, width: shaped.width - 2, runs };
  };
  const style = { family: 'Test', size: 16 };
  // and its tables say so, as Trebuchet's do (./pairs.js)
  fonts.match('Test', style).mayKern = () => true;
  const apart = (text) => inner.call(fonts, text, { ...style, font: fonts.match('Test', style) }).width;
  const kerned = apart('x ') + apart('A') - 2;

  const one = new TextLayout(fonts, 'x A', style);
  assert.equal(one.lines.length, 1);
  assert.ok(Math.abs(one.width - kerned) < 1e-6, `${one.width} is the kerned ${kerned}`);
  const [first, second] = one.lines[0].runs;
  assert.ok(Math.abs(second.x - (first.width - 2)) < 1e-6, 'the A is set 2px closer');

  // a line just as wide as the kerned pair holds both
  assert.equal(new TextLayout(fonts, 'x A', style, { maxWidth: kerned + 1e-3 }).lines.length, 1);
  // and where the line breaks between them, the A starts its own line
  const broken = new TextLayout(fonts, 'x A', style, { maxWidth: apart('x') + 1 });
  assert.equal(broken.lines.length, 2);
  assert.equal(broken.lines[1].runs[0].x, 0);
  assert.ok(Math.abs(broken.lines[1].width - apart('A')) < 1e-6);
});

test('TextLayout: a span shaped apart from its neighbours keeps the kerning across its own break opportunities', () => {
  // `shapeApart` breaks the shaping at an inline box's margin or padding
  // (CSS Text 3, 7.3), and took the kerning between the words inside the
  // box with it: a sentence in a padded span came out wider than the same
  // sentence in a plain one
  const fonts = fixedFonts();
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (text, ...rest) {
    const shaped = inner.call(this, text, ...rest);
    if (!text.includes(' A')) return shaped;
    const runs = shaped.runs.map((r, i) => (i ? r : { ...r, width: r.width - 2 }));
    return { ...shaped, width: shaped.width - 2, runs };
  };
  const style = { family: 'Test', size: 16 };
  fonts.match('Test', style).mayKern = () => true;
  const width = (content) => new TextLayout(fonts, content, style).width;
  assert.equal(width([{ text: 'x A', shapeApart: true }]), width('x A'));
  // and none with the span beside it
  const apart = width([{ text: 'x ' }, { text: 'A', shapeApart: true }]);
  assert.ok(Math.abs(apart - (width('x A') + 2)) < 1e-6, `${apart}`);
});

test('TextLayout: a pair shaped otherwise together than apart is left as it is', () => {
  // a contextual glyph across a break opportunity is no offset between the
  // two: only a pair whose glyphs are the same either way is kerned
  const fonts = fixedFonts();
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (text, ...rest) {
    const shaped = inner.call(this, text, ...rest);
    if (!text.includes(' A')) return shaped;
    const runs = shaped.runs.map((r, i) =>
      i ? r : { ...r, width: r.width - 2, glyphs: r.glyphs.map((g, j) => (j ? g : { ...g, id: g.id + 1 })) }
    );
    return { ...shaped, width: shaped.width - 2, runs };
  };
  const style = { family: 'Test', size: 16 };
  fonts.match('Test', style).mayKern = () => true;
  const apart = (text) => inner.call(fonts, text, { ...style, font: fonts.match('Test', style) }).width;
  const layout = new TextLayout(fonts, 'x A', style);
  assert.ok(Math.abs(layout.width - (apart('x ') + apart('A'))) < 1e-6);
});

test('a face whose tables kern no space is not asked to shape a pair', () => {
  // KaTeX's main face kerns letters and not its space: a paragraph of it
  // shapes its words and nothing more
  const fonts = fixedFonts();
  const shaped = [];
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (text, ...rest) {
    shaped.push(text);
    return inner.call(this, text, ...rest);
  };
  new TextLayout(fonts, 'x A b C', { family: 'Test', size: 16 });
  assert.deepEqual(shaped.sort(), ['A ', 'C', 'b ', 'x ']);
});

test('TextLayout: Trebuchet MS kerns a space against an A, as a browser sets it', needsFonts, (t) => {
  const fonts = new FontManager();
  const face = fonts.match('Trebuchet MS', { size: 12 });
  if (face.fk?.familyName !== 'Trebuchet MS') return t.skip('Trebuchet MS is not installed');
  const style = { family: 'Trebuchet MS', size: 12 };
  // Chrome sets this sentence 429.73px wide, and on one line at 430
  const text = 'Chrome, Firefox, iOS and Android browsers (run by over 90% of the population).';
  const layout = new TextLayout(fonts, text, style, { maxWidth: 430 });
  assert.equal(layout.lines.length, 1);
  assert.ok(Math.abs(layout.width - 429.73) < 0.05, `${layout.width}`);
});

test('TextLayout: a line a hair past its width fits it, as a browser fits it', () => {
  // A line's advances summed in floating point come out a hair over the
  // width they were set to fill, and a browser takes the line as fitting,
  // comparing in 64ths of a pixel with one to spare: under a 64th past,
  // the words stay on the line; past it, the last one goes to the next
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16 };
  const width = new TextLayout(fonts, 'alpha beta', style).width;
  assert.equal(new TextLayout(fonts, 'alpha beta', style, { maxWidth: width - 1 / 128 }).lines.length, 1);
  assert.equal(new TextLayout(fonts, 'alpha beta', style, { maxWidth: width - 1 / 32 }).lines.length, 2);
});

test('TextLayout: a pair either side of a kernAcross span is kerned, as it is unspaced', () => {
  // Spacing is in addition to kerning (CSS Text 3, 7.2), and a justified
  // line spaces its spaces alone, each a span of its own: the pairs a space
  // makes with the letters beside it were dropped there, and the line came
  // out wider than the same line unjustified. A face standing in for
  // Arial: a space set 2px closer to an A after it, and an A 3px closer to
  // a space after it.
  const fonts = fixedFonts();
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (text, ...rest) {
    const shaped = inner.call(this, text, ...rest);
    const kern = (text.includes(' A') ? 2 : 0) + (text.includes('A ') ? 3 : 0);
    if (!kern) return shaped;
    const runs = shaped.runs.map((r, i) => (i ? r : { ...r, width: r.width - kern }));
    return { ...shaped, width: shaped.width - kern, runs };
  };
  const style = { family: 'Test', size: 16 };
  fonts.match('Test', style).mayKern = () => true;
  const spaced = (text) =>
    text
      .split(/( )/)
      .filter(Boolean)
      .map((t) => (t === ' ' ? { text: t, letterSpacing: 1, kernAcross: true } : { text: t }));

  // the pair across a break opportunity, and the pair inside a word
  const plain = new TextLayout(fonts, 'x A x', style).width;
  const apart = new TextLayout(fonts, spaced('x A x'), style).width;
  assert.ok(Math.abs(apart - (plain + 2)) < 1e-6, `${apart} is ${plain} and its two spaces' spacing`);

  // an A a line ends on keeps its kerning with the space it hangs
  const head = new TextLayout(fonts, spaced('x A'), style).width;
  const broken = new TextLayout(fonts, spaced('x A x'), style, { maxWidth: head + 1 });
  assert.equal(broken.lines.length, 2);
  assert.ok(Math.abs(broken.lines[0].width - (head - 3)) < 1e-6, `${broken.lines[0].width}`);

  // an element's letter spacing is shaped apart, as a browser shapes it,
  // and so is a span that differs in more than its spacing
  const bare = (text) => inner.call(fonts, text, { ...style, font: fonts.match('Test', style) }).width;
  const spacedA = inner.call(fonts, 'A', { ...style, letterSpacing: 1, font: fonts.match('Test', style) }).width;
  const element = new TextLayout(fonts, [{ text: 'x ' }, { text: 'A', letterSpacing: 1 }], style).width;
  assert.ok(Math.abs(element - (bare('x ') + spacedA)) < 1e-6, `${element}`);
  const bold = new TextLayout(fonts, [{ text: 'x ' }, { text: 'A', weight: 700, kernAcross: true }], style).width;
  assert.ok(Math.abs(bold - (bare('x ') + bare('A'))) < 1e-6, `${bold}`);
});

// A layout asked for its first lines prepares the start of the text and
// fills that (`_firstLines`): <Html> lays a paragraph beside a float out a
// line at a time, the rest of the paragraph for one line of it, and each
// prepared the whole rest again. What it keeps has to be what the whole
// paragraph's first lines are, line for line and run for run.
const PARAGRAPH = Array.from(
  { length: 40 },
  (_, i) => `Sentence ${i} of a long paragraph, with words of several lengths in it.`
).join(' ');

/** Each `_prepare` a layout makes, by the length of the text it prepared. */
function preparedLengths(run) {
  const lengths = [];
  const inner = TextLayout.prototype._prepare;
  TextLayout.prototype._prepare = function (content, ...rest) {
    const text = typeof content === 'string' ? content : content.map((s) => s.text).join('');
    lengths.push(text.length);
    return inner.call(this, content, ...rest);
  };
  try {
    return { result: run(), lengths };
  } finally {
    TextLayout.prototype._prepare = inner;
  }
}

/** A layout's lines as numbers to compare, the last `ellipsis`'s aside. */
function linesOf(layout, count = layout.lines.length) {
  return layout.lines.slice(0, count).map((line) => ({
    x: line.x,
    y: line.y,
    width: line.width,
    advance: line.advance,
    height: line.height,
    baseline: line.baseline,
    start: line.start,
    end: line.end,
    runs: line.runs.map((r) => [r.x, r.width, r.start, r.end, !!r.ellipsis, r.run.glyphs.length])
  }));
}

test('TextLayout: a layout asked for its first lines prepares the start of the text, and lays them out as the whole', () => {
  const style = { family: 'Test', size: 16 };
  for (const options of [
    { maxWidth: 300, maxLines: 1 },
    { maxWidth: 300, maxLines: 3 },
    { maxWidth: 300, maxLines: 2, justify: true },
    { maxWidth: 300, maxLines: 2, overflow: 'ellipsis' },
    { maxWidth: 220, maxLines: 4, fit: 'items' }
  ]) {
    // two font managers, so the whole paragraph prepared for the reference is
    // no kept paragraph the subject finds
    const { result: part, lengths } = preparedLengths(() => new TextLayout(fixedFonts(), PARAGRAPH, style, options));
    const whole = new TextLayout(fixedFonts(), PARAGRAPH, style, { ...options, maxLines: undefined });
    const label = JSON.stringify(options);
    assert.ok(lengths.length && lengths.every((n) => n < PARAGRAPH.length), `${label}: the start prepared, ${lengths}`);
    assert.equal(part.truncated, true, label);
    assert.equal(part.lines.length, options.maxLines, label);
    const kept = options.overflow === 'ellipsis' ? options.maxLines - 1 : options.maxLines;
    assert.deepEqual(linesOf(part, kept), linesOf(whole, kept), `${label}: the whole's lines`);
    if (options.overflow === 'ellipsis') {
      const last = part.lines[part.lines.length - 1];
      assert.equal(last.start, whole.lines[kept].start, `${label}: the cut line starts where the whole's does`);
      assert.ok(last.runs.some((r) => r.ellipsis), `${label}: and ends in an ellipsis`);
    }
    // a caret goes where the whole would put it, the text being the whole
    const at = part.lines[0].end - 1;
    assert.deepEqual(part.caretPosition(at), whole.caretPosition(at), `${label}: a caret`);
  }
});

test('TextLayout: the start of a span list is its spans up to the cut, the last cut short', () => {
  const style = { family: 'Test', size: 16 };
  const words = PARAGRAPH.split(/(?<= )/);
  const spans = words.map((text, i) => ({ text, color: i % 2 ? '#f00' : '#00f', size: 14 + (i % 3) }));
  const options = { maxWidth: 260, maxLines: 2 };
  const { result: part, lengths } = preparedLengths(() => new TextLayout(fixedFonts(), spans, style, options));
  const whole = new TextLayout(fixedFonts(), spans, style, { maxWidth: 260 });
  assert.ok(lengths.every((n) => n < PARAGRAPH.length), `the start prepared, ${lengths}`);
  assert.deepEqual(linesOf(part), linesOf(whole, 2));
  assert.deepEqual(
    part.lines[0].runs.map((r) => r.span.color),
    whole.lines[0].runs.map((r) => r.span.color),
    'the spans the runs came from'
  );
});

test('TextLayout: text that may be right-to-left is prepared whole for its first lines', () => {
  // a cut could change the levels of what is kept; nothing is cut
  const style = { family: 'Test', size: 16 };
  const text = `${PARAGRAPH} שלום`;
  const { lengths } = preparedLengths(() => new TextLayout(fixedFonts(), text, style, { maxWidth: 300, maxLines: 1 }));
  assert.deepEqual(lengths, [text.length]);
  const rtl = preparedLengths(
    () => new TextLayout(fixedFonts(), PARAGRAPH, style, { maxWidth: 300, maxLines: 1, direction: 'rtl' })
  );
  assert.deepEqual(rtl.lengths, [PARAGRAPH.length], 'and so is a paragraph set right to left');
});

test('TextLayout: a start too short for the lines asked for is made longer until it is not', () => {
  // letters set closer than a quarter of an em apart fill a line with more
  // of them than the first guess holds
  const style = { family: 'Test', size: 16, letterSpacing: -4 };
  const options = { maxWidth: 300, maxLines: 2 };
  const { result: part, lengths } = preparedLengths(() => new TextLayout(fixedFonts(), PARAGRAPH, style, options));
  const whole = new TextLayout(fixedFonts(), PARAGRAPH, style, { maxWidth: 300 });
  assert.ok(lengths.length >= 2, `tried again: ${lengths}`);
  assert.ok(lengths[1] > lengths[0], `longer: ${lengths}`);
  assert.deepEqual(linesOf(part), linesOf(whole, 2));
});

test("TextLayout: the start prepared for a paragraph's first lines is kept, for the next layout of it", () => {
  // the same line of a paragraph at the next width of a drag is the same
  // text, and fills from the start kept for it; a layout that needs more of
  // it prepares more, and one of the whole paragraph prepares it whole —
  // which a layout of its first lines then fills as it is
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16 };
  const at = (options) => preparedLengths(() => new TextLayout(fonts, PARAGRAPH, style, options));
  const reference = (options) => new TextLayout(fixedFonts(), PARAGRAPH, style, { ...options, maxLines: undefined });
  const same = (layout, options) =>
    assert.deepEqual(linesOf(layout), linesOf(reference(options), options.maxLines), JSON.stringify(options));

  const first = at({ maxWidth: 300, maxLines: 1 });
  assert.equal(first.lengths.length, 1);
  assert.ok(first.lengths[0] < PARAGRAPH.length, 'the start');
  const next = at({ maxWidth: 304, maxLines: 1 });
  assert.deepEqual(next.lengths, [], 'filled from the start kept');
  same(next.result, { maxWidth: 304, maxLines: 1 });

  const more = at({ maxWidth: 300, maxLines: 12 });
  assert.ok(more.lengths.length >= 1 && more.lengths[0] > first.lengths[0], `more of it: ${more.lengths}`);
  same(more.result, { maxWidth: 300, maxLines: 12 });

  const whole = at({ maxWidth: 300 });
  assert.deepEqual(whole.lengths, [PARAGRAPH.length], 'the whole, for a layout of the whole');
  const after = at({ maxWidth: 296, maxLines: 1 });
  assert.deepEqual(after.lengths, [], 'and the whole kept, for the first lines too');
  same(after.result, { maxWidth: 296, maxLines: 1 });
});

test('TextLayout: a pair across a spaced space is kerned once, however far it is spaced', () => {
  // A justified line spaces each of its spaces by its own share, and a share
  // is new at each line and each width. The kern a pair makes is the same
  // at every one of them — spacing is added to each glyph alike and drops
  // out of the difference — but the memo was keyed by the spacing, so every
  // pair of every justified line laid out again was shaped again, three
  // strings at a time.
  const fonts = fixedFonts();
  const inner = fonts._shapeCached;
  fonts._shapeCached = function (text, ...rest) {
    const out = inner.call(this, text, ...rest);
    const kern = (text.includes(' A') ? 2 : 0) + (text.includes('A ') ? 3 : 0);
    if (!kern) return out;
    const runs = out.runs.map((r, i) => (i ? r : { ...r, width: r.width - kern }));
    return { ...out, width: out.width - kern, runs };
  };
  const style = { family: 'Test', size: 16 };
  fonts.match('Test', style).mayKern = () => true;
  const spaced = (text, by) =>
    text
      .split(/( )/)
      .filter(Boolean)
      .map((t) => (t === ' ' ? { text: t, letterSpacing: by, kernAcross: true } : { text: t }));
  const plain = new TextLayout(fonts, 'x A x', style).width;
  const kerns = () => fonts._kerns.size;
  new TextLayout(fonts, spaced('x A x', 0.5), style);
  const pairs = kerns();
  for (const by of [0.75, 1.25, 2, 3.5, 7]) {
    const width = new TextLayout(fonts, spaced('x A x', by), style).width;
    // the kern is the one the pair makes unspaced, at every spacing
    assert.ok(Math.abs(width - (plain + 2 * by)) < 1e-6, `${width} at ${by}`);
  }
  assert.equal(kerns(), pairs, 'each pair asked once, at the first spacing');
  // what a new spacing shapes is its space, and no pair of letters
  const words = () => [...fonts._shapeCache.values()].reduce((n, group) => n + group.size, 0);
  const before = words();
  new TextLayout(fonts, spaced('x A x', 9), style);
  assert.equal(words() - before, 1, 'one word shaped: the space, spaced');
});

test('TextLayout: a line of Arial with its spaces spaced for justifying keeps their pairs', needsFonts, (t) => {
  const fonts = new FontManager();
  const face = fonts.match('Arial', { size: 11 });
  if (face.fk?.familyName !== 'Arial') return t.skip('Arial is not installed');
  const style = { family: 'Arial', size: 11 };
  // Chrome sets this line 188.94px wide, justified or not, and on one line
  // in a column of 189: Arial kerns a space against a T, and an L against
  // a space
  const text = 'into this very page. The HTML remains';
  const spaced = text
    .split(/( )/)
    .filter(Boolean)
    .map((s) => (s === ' ' ? { text: s, letterSpacing: 1e-6, kernAcross: true } : { text: s }));
  const plain = new TextLayout(fonts, text, style, { maxWidth: 189 });
  const justified = new TextLayout(fonts, spaced, style, { maxWidth: 189 });
  assert.equal(justified.lines.length, 1);
  assert.ok(Math.abs(justified.width - plain.width) < 1e-4, `${justified.width} is ${plain.width}`);
});

test('TextLayout: a line fitted a span at a time ends where its glyphs do, however it is cut into spans', () => {
  // Its width is its spans' parts each rounded up to a 64th, and set against
  // the right edge by that, three spans stood two roundings further from it
  // than the same text in one: a pen a hair from a half pixel fell on the
  // other side of it, and one glyph was drawn a pixel away
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16.3 };
  const words = ['alpha ', 'beta', ' gamma'];
  const spans = words.map((text) => ({ text }));
  const pens = (line) =>
    line.runs.flatMap((r) => {
      let pen = line.x + r.x;
      return r.run.glyphs.map((g) => (pen += g.ax) - g.ax);
    });
  const end = (line) => line.x + Math.max(...line.runs.map((r) => r.x + r.width));
  const from = { left: 0, center: 150, right: 300 };
  for (const [align, edge] of Object.entries(from)) {
    const options = { fit: 'items', maxWidth: 300, align };
    const [whole] = new TextLayout(fonts, words.join(''), style, options).lines;
    const [split] = new TextLayout(fonts, spans, style, options).lines;
    assert.ok(split.width > whole.width, `the parts round up past the whole: ${split.width} ${whole.width}`);
    const cut = pens(split);
    pens(whole).forEach((pen, i) => assert.ok(Math.abs(pen - cut[i]) < 1e-9, `${align} ${i}: ${pen} ${cut[i]}`));
    const at = align === 'left' ? split.x : align === 'right' ? end(split) : (split.x + split.runs[0].x + end(split)) / 2;
    assert.ok(Math.abs(at - edge) < 1e-9, `${align}: ${at}`);
  }
  // and right to left, which ends at its right edge
  const rtl = { fit: 'items', maxWidth: 300, direction: 'rtl' };
  const [line] = new TextLayout(fonts, spans, style, rtl).lines;
  assert.ok(Math.abs(end(line) - 300) < 1e-9, `${end(line)}`);
});

test('TextLayout: a line fits as a browser fits it, each span rounded up to a 64th', () => {
  // A browser rounds each item of a line, an element's text, up to a 64th
  // of a pixel before it adds it (Blink's SnappedWidth), and fits the sum
  // with a 64th to spare. Words that fit as one span, a hair over, break as
  // three, each part rounded up; spaces spaced out apart, as a justified
  // line's are, are part of the text around them and round with it; and a
  // line is as wide as it was fitted, so it fits its own width again
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16.3 };
  const items = { fit: 'items' };
  const up = (width) => Math.ceil(width * 64 - 1e-7) / 64;
  const words = ['alpha ', 'beta', ' gamma'];
  const spans = words.map((text) => ({ text }));
  const whole = new TextLayout(fonts, words.join(''), style).width;
  const split = new TextLayout(fonts, spans, style);
  const rounded = split.lines[0].runs.reduce((sum, run) => sum + up(run.width), 0);
  assert.ok(rounded > up(whole), `the parts round up past the whole: ${rounded} ${up(whole)}`);
  const maxWidth = up(whole) - 1 / 64;
  assert.equal(new TextLayout(fonts, words.join(''), style, { ...items, maxWidth }).lines.length, 1, 'one span fits');
  assert.equal(
    new TextLayout(fonts, spans, style, { ...items, maxWidth }).lines.length,
    2,
    'three spans, rounded up, do not'
  );
  assert.equal(new TextLayout(fonts, spans, style, { maxWidth }).lines.length, 1, 'unless asked to be');
  const spaced = [
    { text: 'alpha' },
    { text: ' ', kernAcross: true },
    { text: 'beta' },
    { text: ' ', kernAcross: true },
    { text: 'gamma' }
  ];
  assert.equal(
    new TextLayout(fonts, spaced, style, { ...items, maxWidth }).lines.length,
    1,
    'spaces spaced apart round with the text around them'
  );
  const measured = new TextLayout(fonts, spans, style, items);
  assert.equal(measured.width, rounded, 'as wide as it was fitted');
  assert.equal(measured.lines[0].width, rounded, 'and so is its line');
  assert.equal(
    new TextLayout(fonts, spans, style, { ...items, maxWidth: measured.width }).lines.length,
    1,
    'and it fits its own width'
  );
});

test("TextLayout: a line's advance keeps the white space it ends on, rounded once in its item", () => {
  // A line's width leaves out the white space it ends on. Where text goes on
  // after it on the same line — a piece of a line composed a piece at a
  // time — the space is on the line, and a browser rounds an element's text
  // up to a 64th with its spaces in it, once: the text and the space rounded
  // apart, a hair more each, came to more than a line that Chrome fits
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16.3 };
  const items = { fit: 'items' };
  const up = (width) => Math.ceil(width * 64 - 1e-7) / 64;
  const bare = (text) => new TextLayout(fonts, text, style).lines[0].width;
  // the word and a space, as the line would take them were an x after them
  const spaced = bare('alpha x') - bare('x');
  assert.ok(spaced > bare('alpha') + 1, `a space is some width: ${spaced} ${bare('alpha')}`);

  const raw = new TextLayout(fonts, 'alpha ', style).lines[0];
  assert.equal(raw.width, bare('alpha'), 'its width is the word');
  assert.ok(Math.abs(raw.advance - spaced) < 1e-9, `its advance the word and the space: ${raw.advance} ${spaced}`);

  const fitted = new TextLayout(fonts, 'alpha ', style, items).lines[0];
  assert.equal(fitted.width, up(bare('alpha')), 'fitted, the word rounded up');
  assert.equal(fitted.advance, up(spaced), 'and the word and its space rounded up together');

  // each span its own item, the last one with its space
  const two = new TextLayout(fonts, [{ text: 'alpha ' }, { text: 'beta ' }], style, items).lines[0];
  const beta = bare('beta x') - bare('x');
  assert.equal(two.width, up(spaced) + up(bare('beta')), 'two items, the last without its space');
  assert.equal(two.advance, up(spaced) + up(beta), 'and with it');

  // a line that ends on no white space, or one a wrap ended
  const none = new TextLayout(fonts, 'alpha', style, items).lines[0];
  assert.equal(none.advance, none.width, 'nothing to keep');
  const wrapped = new TextLayout(fonts, 'alpha beta', style, { ...items, maxWidth: bare('alpha') + 2 });
  assert.equal(wrapped.lines.length, 2, 'the words wrap');
  assert.equal(wrapped.lines[0].advance, up(spaced), 'the first line keeps the space it wrapped after');
});

/**
 * A WOFF of a TrueType font with its last glyph emptied: its `loca` entry
 * made the same as the one after it, and the glyph table cut to where its
 * data ends, so the empty glyph sits at the table's very end. Each table is
 * compressed, as a WOFF's are, which gives the glyph table a buffer of its
 * own in fontkit.
 */
function woffWithEmptyLastGlyph(ttf) {
  const numTables = ttf.readUInt16BE(4);
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const at = 12 + i * 16;
    const tag = ttf.toString('latin1', at, at + 4);
    const offset = ttf.readUInt32BE(at + 8);
    const length = ttf.readUInt32BE(at + 12);
    tables.push({ tag, data: Buffer.from(ttf.subarray(offset, offset + length)) });
  }
  const table = (tag) => tables.find((t) => t.tag === tag);
  const numGlyphs = table('maxp').data.readUInt16BE(4);
  const long = table('head').data.readInt16BE(50) === 1;
  const loca = table('loca').data;
  const read = (i) => (long ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2);
  const write = (i, v) => (long ? loca.writeUInt32BE(v, i * 4) : loca.writeUInt16BE(v / 2, i * 2));
  const end = read(numGlyphs);
  write(numGlyphs - 1, end);
  const glyf = table('glyf');
  glyf.data = glyf.data.subarray(0, end);
  const entries = tables.map((t) => ({ ...t, packed: deflateSync(t.data) }));
  let offset = 44 + 20 * numTables;
  const header = Buffer.alloc(offset);
  header.write('wOFF', 0, 'latin1');
  header.writeUInt32BE(ttf.readUInt32BE(0), 4);
  header.writeUInt16BE(numTables, 12);
  let sfntSize = 12 + 16 * numTables;
  const bodies = [];
  entries.forEach((t, i) => {
    const stored = t.packed.length < t.data.length ? t.packed : t.data;
    const at = 44 + i * 20;
    header.write(t.tag, at, 'latin1');
    header.writeUInt32BE(offset, at + 4);
    header.writeUInt32BE(stored.length, at + 8);
    header.writeUInt32BE(t.data.length, at + 12);
    const padded = Buffer.alloc((stored.length + 3) & ~3);
    stored.copy(padded);
    bodies.push(padded);
    offset += padded.length;
    sfntSize += (t.data.length + 3) & ~3;
  });
  header.writeUInt32BE(offset, 8);
  header.writeUInt32BE(sfntSize, 16);
  return Buffer.concat([header, ...bodies]);
}

test('Font: an empty glyph at the end of a WOFF glyph table has an empty box', () => {
  // fontkit reads a TrueType glyph's box from a header the glyph may not
  // have: at the end of a WOFF's glyph table, past it, and every layout in
  // a face from fonts.com that ends on four empty glyphs threw
  const font = Font.fromData(woffWithEmptyLastGlyph(fontBytes('KaTeX_Main-Regular.ttf')));
  const last = font.fk.getGlyph(font.fk.numGlyphs - 1);
  let advance;
  assert.doesNotThrow(() => {
    advance = last.advanceWidth;
  }, 'its metrics read');
  assert.ok(Number.isFinite(advance), `an advance of its own: ${advance}`);
  const box = font.glyphExtents(font.fk.numGlyphs - 1, 16);
  assert.ok(!(box.maxX > box.minX), `an empty box: ${JSON.stringify(box)}`);
  const a = font.fk.glyphForCodePoint(0x41).cbox;
  assert.ok(a.maxX > a.minX, `and a drawn glyph keeps its own: ${JSON.stringify(a)}`);
});

test('TextLayout: a ligature runs across spans shaped alike, drawn by the one it starts in, and not across a cut', () => {
  // An inline element's edge with nothing on it breaks no shaping (CSS Text
  // 3, 7.3), and a word was shaped apart wherever an edge fell in a ligature:
  // "o<b>f</b>fice" came out with three letters where "office" has one glyph
  // (WPT's boundary-shaping-001 and -010, shaping_lig-000).
  const LIGATURES = ['ffi', 'ff', 'fi', '\u0644\u0627'];
  const BLANK = 3;
  const font = {
    key: 'ligature stub',
    metrics: () => ({ ascent: 16, descent: 4, lineHeight: 20 }),
    hasGlyph: () => true,
    glyphIdFor: () => BLANK,
    spaceAdvance: () => 5,
    mayKern: () => false,
    shape(text, size, { direction }) {
      const glyphs = [];
      for (let i = 0; i < text.length; ) {
        const made = LIGATURES.find((l) => text.startsWith(l, i)) ?? text[i];
        glyphs.push({
          id: made,
          ax: made.length > 1 ? 6 * made.length : 10,
          dx: 0,
          dy: 0,
          codePoints: Array.from(made, (c) => c.codePointAt(0))
        });
        i += made.length;
      }
      if (direction === 'rtl') glyphs.reverse();
      return { font: this, size, direction, glyphs, width: glyphs.reduce((w, g) => w + g.ax, 0) };
    }
  };
  const fonts = new FontManager({ source: new StaticFontSource() });
  const style = { font, size: 16 };
  /** Every glyph drawn, with where it is drawn, and the blanks left out. */
  const drawn = (line) =>
    line.runs.flatMap((r) => {
      let pen = r.x;
      return r.run.glyphs.flatMap((g) => {
        const at = pen + g.dx;
        pen += g.ax;
        return g.id === BLANK ? [] : [[g.id, at]];
      });
    });
  const spans = (...texts) => texts.map((t) => (typeof t === 'string' ? { text: t } : t));
  const lay = (content, options) => new TextLayout(fonts, content, style, options);

  const whole = lay('office');
  assert.deepEqual(drawn(whole.lines[0]), [
    ['o', 0],
    ['ffi', 10],
    ['c', 28],
    ['e', 38]
  ]);
  const cut = lay(spans('of', { text: 'f', color: 'red' }, 'ice'));
  assert.deepEqual(drawn(cut.lines[0]), drawn(whole.lines[0]), 'one glyph, where the whole word has it');
  assert.equal(cut.width, whole.width);
  // each span has its letter's share of it, so a caret in it stands where it
  // does in the whole
  for (let i = 0; i <= 6; i++) {
    assert.ok(Math.abs(cut.caretPosition(i).x - whole.caretPosition(i).x) < 1e-6, `the caret at ${i}`);
  }

  // right to left the glyph starts at its left, which is the later span's end
  const lamAlef = '\u0628\u0644\u0627\u0628';
  const rtl = lay(lamAlef);
  const rtlCut = lay(spans('\u0628\u0644', { text: '\u0627', color: 'red' }, '\u0628'));
  assert.deepEqual(drawn(rtlCut.lines[0]).sort(), drawn(rtl.lines[0]).sort());

  // a word that is cut into lines is drawn a line at a time: no ligature runs
  // from one to the next, nor leaves its place blank
  const narrow = lay(spans('of', { text: 'f', color: 'red' }, 'ice'), { maxWidth: 20 });
  assert.deepEqual(
    narrow.lines.map((line) => drawn(line).map(([id]) => id)),
    [['o', 'f'], ['f', 'i'], ['c', 'e']]
  );

  // and an edge with room on one side parts that side alone
  const ids = (content) => drawn(lay(content).lines[0]).map(([id]) => id);
  assert.deepEqual(ids(spans('of', { text: 'f', shapeApart: 'before' }, 'ice')), ['o', 'f', 'fi', 'c', 'e']);
  assert.deepEqual(ids(spans('of', { text: 'f', shapeApart: 'after' }, 'ice')), ['o', 'ff', 'i', 'c', 'e']);
  assert.deepEqual(ids(spans('of', { text: 'f', shapeApart: true }, 'ice')), ['o', 'f', 'f', 'i', 'c', 'e']);
});

test('TextLayout: the spacing of a withinLine span is between two letters of a line, and none at its end', () => {
  // CSS's `text-autospace` puts room between an ideograph and a letter beside
  // it on one line (CSS Text 4, 6.4): counted at the line's end, the last
  // ideograph that fits went to the next one (WPT's text-autospace-break-001)
  const fonts = fixedFonts();
  const style = { family: 'Test', size: 16 };
  const HAN = '\u56fd';
  const spaced = { text: HAN, letterSpacing: 4, kernAcross: true, withinLine: true };
  const lay = (content, options) => new TextLayout(fonts, content, style, options);
  const one = lay(HAN).width;
  const x = lay('x').width;
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a}, not ${b}`);

  // on one line it is there
  const whole = lay([{ text: HAN }, spaced, { text: 'x' }]);
  near(whole.width, 2 * one + 4 + x, 'the line');
  near(whole.caretPosition(2).x, 2 * one + 4, 'the letter after it');
  // two ideographs fit in the room of two, where the line ends after them
  const broken = lay([{ text: HAN }, spaced, { text: 'x' }], { maxWidth: 2 * one + 1, align: 'right' });
  assert.deepEqual(
    broken.lines.map((line) => [line.start, line.end]),
    [
      [0, 2],
      [2, 3]
    ]
  );
  near(broken.lines[0].width, 2 * one, 'the first line');
  near(broken.lines[0].x, 1, 'and it is set against the edge by that');
  near(broken.lines[0].advance, 2 * one + 4, 'what goes on after it on the line is after its room');
  // an element's letter spacing is after its every letter
  const own = lay([{ text: HAN }, { ...spaced, withinLine: false }, { text: 'x' }], { maxWidth: 2 * one + 4.5 });
  near(own.lines[0].width, 2 * one + 4, 'letter spacing');
  // and the paragraph's shaped runs are as they were for its next layout
  near(lay([{ text: HAN }, spaced, { text: 'x' }]).width, whole.width, 'laid out again');
});

// A face of beh, which joins both ways, alef, which joins the letter before
// it alone, and the lam-alef ligature; a glyph's id is the character, and
// its form 1 where it joins the one before and 2 where it joins the one after
const [BEH, ALEF, LAM] = ['\u0628', '\u0627', '\u0644'];
function joiningStub() {
  const passed = (ch) => ch === '\u00ad' || ch === '\u2060';
  const joinsNext = (ch) => ch === BEH || ch === LAM || ch === '\u200d';
  const joinsPrevious = (ch) => joinsNext(ch) || ch === ALEF;
  return {
    key: 'joining stub',
    metrics: () => ({ ascent: 16, descent: 4, lineHeight: 20 }),
    hasGlyph: () => true,
    spaceAdvance: () => 5,
    mayKern: () => false,
    shape(text, size, { direction }) {
      const chars = [...text];
      const beside = (i, step) => {
        do i += step;
        while (passed(chars[i]));
        return chars[i];
      };
      const glyphs = [];
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        const before = beside(i, -1);
        const hidden = passed(ch) || ch === '\u200d';
        const ligates = ch === LAM && chars[i + 1] === ALEF;
        const after = beside(ligates ? i + 1 : i, 1);
        const form = hidden
          ? 'none'
          : `${ligates ? 'la' : ch}${joinsPrevious(ch) && joinsNext(before ?? '') ? 1 : ''}${!ligates && joinsNext(ch) && joinsPrevious(after ?? '') ? 2 : ''}`;
        glyphs.push({
          id: form,
          ax: hidden ? 0 : ligates ? 15 : 10,
          dx: 0,
          dy: 0,
          codePoints: (ligates ? [ch, ALEF] : [ch]).map((c) => c.codePointAt(0))
        });
        if (ligates) i++;
      }
      if (direction === 'rtl') glyphs.reverse();
      return { font: this, size, direction, glyphs, width: glyphs.reduce((w, g) => w + g.ax, 0) };
    }
  };
}

test('TextLayout: a word of a joining script keeps its forms where a line cuts it, and across a soft hyphen', () => {
  // CSS Text 3, 5.1: a word broken at no place of its own, or at a hyphen, is
  // shaped as though it were whole. Each side was shaped alone, so the letter
  // a line ended on took its final form and the next line's first its initial
  // one, as two words' would (WPT's overflow-wrap-shaping-001,
  // line-break-shaping-001, word-break-break-all-004, hyphens-shaping-001).
  // And a soft hyphen took a word apart on one line as well.
  const font = joiningStub();
  const forms = (content, options) =>
    new TextLayout(new FontManager({ source: new StaticFontSource() }), content, { font, size: 20 }, options).lines.map(
      (line) =>
        line.runs
          .flatMap((r) => r.run.glyphs.map((g) => g.id))
          .reverse()
          .filter((id) => id !== 'none')
    );
  const word = BEH.repeat(4);
  assert.deepEqual(forms(word), [[`${BEH}2`, `${BEH}12`, `${BEH}12`, `${BEH}1`]], 'whole');
  assert.deepEqual(
    forms(word, { maxWidth: 20 }),
    [
      [`${BEH}2`, `${BEH}12`],
      [`${BEH}12`, `${BEH}1`]
    ],
    'cut in two'
  );
  assert.deepEqual(
    forms(BEH + ALEF + BEH + BEH, { maxWidth: 20 }),
    [
      [`${BEH}2`, `${ALEF}1`],
      [`${BEH}2`, `${BEH}1`]
    ],
    'after a letter that joins nothing after it'
  );
  // a ligature over the cut: either half joins the other
  assert.deepEqual(
    forms(BEH + LAM + ALEF, { maxWidth: 10 }),
    [[`${BEH}2`], [`${LAM}12`], [`${ALEF}1`]],
    'a ligature cut in two'
  );
  const soft = `${BEH}${BEH}\u00ad${BEH}`;
  assert.deepEqual(forms(soft), [[`${BEH}2`, `${BEH}12`, `${BEH}1`]], 'a soft hyphen on one line');
  assert.deepEqual(
    forms([{ text: BEH + BEH }, { text: '\u00ad' }, { text: BEH }]),
    [[`${BEH}2`, `${BEH}12`, `${BEH}1`]],
    'in a span of its own'
  );
  const wrapped = forms([{ text: soft, hyphen: '' }], { maxWidth: 20 });
  assert.deepEqual(wrapped, [[`${BEH}2`, `${BEH}12`], [`${BEH}1`]], 'and wrapped at');
});

test('TextLayout: a word is one word across a character that is not seen, which the face has no glyph for', () => {
  // A soft hyphen a face lacks was looked for in the fallbacks, and the word
  // shaped as three texts: the letters either side of it took the forms of a
  // word's end and start (WPT's hyphens-shaping-001, in Noto Naskh Arabic).
  // hb-shape gives the letters the forms they have in the word unhyphenated.
  const other = { ...joiningStub(), key: 'another face' };
  const font = { ...joiningStub(), hasGlyph: (cp) => cp === 0x20 || (cp >= 0x600 && cp < 0x700) };
  const fonts = new FontManager({ source: new StaticFontSource() });
  fonts.fallbackFor = () => other;
  const lay = (content, options) => new TextLayout(fonts, content, { font, size: 20 }, options).lines;
  const forms = (lines) =>
    lines.map((line) =>
      line.runs
        .flatMap((r) => r.run.glyphs.map((g) => g.id))
        .reverse()
        .filter((id) => id !== 'none')
    );
  const joined = [[`${BEH}2`, `${BEH}12`, `${BEH}12`, `${BEH}1`]];
  // a soft hyphen, and a word joiner
  for (const unseen of ['\u00ad', '\u2060']) {
    const name = unseen.codePointAt(0).toString(16);
    const lines = lay(BEH + BEH + unseen + BEH + BEH);
    assert.deepEqual(forms(lines), joined, `U+${name} in one span`);
    assert.ok(
      lines[0].runs.every((r) => r.run.font === font),
      `U+${name} is no reason for another face`
    );
    assert.deepEqual(
      forms(lay([{ text: BEH + BEH }, { text: unseen, color: 'red' }, { text: BEH + BEH }])),
      joined,
      `U+${name} in a span of its own`
    );
  }
  assert.deepEqual(
    forms(lay([{ text: BEH + BEH }, { text: '\u00ad', hyphen: '' }, { text: BEH + BEH }], { maxWidth: 20 })),
    [
      [`${BEH}2`, `${BEH}12`],
      [`${BEH}12`, `${BEH}1`]
    ],
    'and where a line breaks there'
  );
});

test('TextLayout: a joining word in spans that meet at joiners is shaped as one', () => {
  // A joiner either side of the edge gives the letters the forms they have
  // together, so the two alone looked as though they could be shaped apart.
  // A font may go by more of the word: Noto Sans Mongolian has another medial
  // na between two others (WPT's shaping-023). This one has forms of its own
  // for three letters and more.
  const stub = joiningStub();
  const font = {
    ...stub,
    shape(text, size, options) {
      const run = stub.shape(text, size, options);
      const letters = text.split(BEH).length - 1;
      // numbers, as a face's are: the layout sorts them to compare two sets
      for (const g of run.glyphs) g.id = g.id === 'none' ? 0 : Number(g.id.slice(1)) + (letters > 2 ? 100 : 0);
      return { ...run, font: this };
    }
  };
  const ids = (content) =>
    new TextLayout(new FontManager({ source: new StaticFontSource() }), content, { font, size: 20 }).lines[0].runs
      .flatMap((r) => r.run.glyphs.map((g) => g.id))
      .filter((id) => id !== 0);
  const J = '\u200d';
  const word = [BEH + J, J + BEH + J, J + BEH];
  assert.deepEqual(ids(word.map((text, i) => ({ text, color: `#00000${i}` }))), ids(word.join('')));
});
