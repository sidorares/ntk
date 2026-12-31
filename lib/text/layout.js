import { LineBreaker } from 'linebreak';

import { rasterizePolys } from '../rasterize.js';
import { drawGlyphRuns } from './glyphs.js';
import { embeddingLevels, levelZeroThroughout, normalizedLevels, reorderRuns, shapingFeatures } from './shape.js';
import { firstGrapheme, graphemes } from './graphemes.js';
import { isDefaultIgnorable } from './ignorables.js';
import { hasGlyphBit } from './spaces.js';
import { worthKeeping } from './paragraphs.js';
import { isMark } from './precomposed.js';

// The white space a line may end on and hang past its edge: spaces and tabs,
// as CSS hangs them. A no-break space is not one — CSS measures it, and
// `&nbsp;` at the end of a cell or a span is there to take room.
const WS = new Set([0x20, 0x09]);
const HARD_BREAKS = /[\n\r\u2028\u2029]+$/;
const TRAILING_WS = /[ \t]+$/;
/** Whether a token's fragment is spaces and tabs throughout. */
const isBlank = (frag) => TRAILING_WS.exec(frag.text)?.index === 0;

// Where a justified line's room is shared out (CSS Text 3, 7.4,
// `text-justify: auto` as a browser has it): at its word separators, a space
// and a no-break space, and either side of each letter of a script written
// without them, Chinese or Japanese, once between two.
// one with an advance: a character with no glyph of its own, a soft hyphen,
// is shaped as a space with none, and is no separator of words
const separates = ({ codePoints, ax }) =>
  codePoints.length === 1 && ax !== 0 && (codePoints[0] === 0x20 || codePoints[0] === 0xa0);

/** Han and its radicals, kana, bopomofo, and the punctuation and symbols
 *  set in their square: not Hangul, whose words have spaces. */
function isIdeographic(cp) {
  if (cp < 0x2e80) return false;
  return (
    cp <= 0x2fdf ||
    (cp >= 0x2ff0 && cp <= 0x312f) ||
    (cp >= 0x3190 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff01 && cp <= 0xff9f) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1b000 && cp <= 0x1b16f) ||
    (cp >= 0x20000 && cp <= 0x3ffff)
  );
}

const isSpace = (code) => code === 0x20 || code === 0x09;

/** Whether `at` is between two spaces or tabs. */
const insideSpace = (text, at) =>
  isSpace(text.charCodeAt(at)) && isSpace(text.charCodeAt(at - 1));

/** The first place after `from`, before `to`, that a space or a tab is just
 *  before and none is at, or -1. Out here and not in the loop that asks it
 *  for every word, where it took a tenth of a paragraph's time. */
function afterSpace(text, from, to) {
  for (let i = from + 1; i < to; i++) {
    if (isSpace(text.charCodeAt(i - 1)) && !isSpace(text.charCodeAt(i))) return i;
  }
  return -1;
}

/** A forced break, which stays on the line it ends. */
const FORCED = /[\n\v\f\r\u0085\u2028\u2029]/;

// What ends a line `justify` sets as it does a paragraph's last: a line feed,
// a carriage return or a paragraph separator, as a browser's forced break
// does. A line separator, U+2028, is not one, so a caller can ask a line to
// break there and be justified.
const JUSTIFY_STOPS = /[\n\r\u2029]$/;

// `justify`'s lines as bits: those that go on to another (REST), and the
// paragraph's last with those a forced break ends (LAST).
const REST = 1;
const LAST = 2;
function justifyBits(justify) {
  if (justify === true || justify === 'rest') return REST;
  if (justify === 'last') return LAST;
  if (justify === 'all') return REST | LAST;
  return 0;
}

/** Scripts written without spaces between words, whose line breaking
 *  needs a dictionary (UAX #14's SA class, and Javanese, Balinese and
 *  Buginese, which are AL there): a token of theirs is a run of words. */
const UNSPACED =
  /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tai_Le}\p{Script=New_Tai_Lue}\p{Script=Tai_Tham}\p{Script=Tai_Viet}\p{Script=Ahom}\p{Script=Javanese}\p{Script=Balinese}\p{Script=Buginese}]/u;

/**
 * How far a line's content may reach past its width and still fit it: a
 * 64th of a pixel. The advances of a line are summed in floating point and
 * come out a hair over a width they were set to fill — a line of Verdana at
 * 12.8px measures 410.0125px in the 410px column it was written for — and
 * a browser takes the line as fitting, comparing in 64ths of a pixel with
 * that much to spare (Blink's line breaker adds a LayoutUnit's epsilon to
 * the width it fits to). What a browser compares is the line's items,
 * each rounded up to a 64th first, which a layout does with `fit: 'items'`
 * (`LineFit`).
 */
const FIT_SLACK = 1 / 64;

/** A width rounded up to a 64th of a pixel, as Blink rounds an item's
 *  shaped width up to a LayoutUnit (`ShapeResult::SnappedWidth`). The
 *  nudge keeps a sum that lands on a 64th, give or take the last bit of a
 *  double, where it lands. */
function snapUp(width) {
  return Math.ceil(width * 64 - 1e-7) / 64;
}

/**
 * A line's width as it is fitted: its spans' parts of it summed, its
 * trailing white space left out — each part rounded up to a 64th of a pixel
 * first where the layout fits as a browser does (`fit: 'items'`), as it is
 * without, a float sum.
 *
 * A browser measures a line in items — the text of one element between its
 * edges, shaped — and rounds each one's width up to a LayoutUnit before it
 * adds it (Blink's `ShapeResult::SnappedWidth`, which every text item's
 * `inline_size` on a line is), so a line of three items is up to three 64ths
 * wider than its advances. Compared with the width and its 64th to spare
 * (`FIT_SLACK`), a line of Verdana 0.002px past its 529px, the `<abbr>` in
 * it making three items, is 2 64ths past and breaks, as it does in Chrome;
 * a line that is one item and a hair over still fits. A span is an item,
 * and so is its part of a line; a `kernAcross` span is not one of its own
 * — it is a space a justified line or `word-spacing` spaces out, which a
 * browser spaces inside the item — and is measured with the span before it.
 *
 * Kept a token at a time: `add` puts one on the line, `with` is the line's
 * width were the next one put on it.
 */
class LineFit {
  constructor(round) {
    this.round = round;
    this.reset();
  }

  reset() {
    /** the items closed on the line, each rounded */
    this.closed = 0;
    /** the width of the item the line ends in, as far as it goes */
    this.open = 0;
    this.span = null;
  }

  add(token, kern) {
    const frags = token.fragments;
    for (let i = 0; i < frags.length; i++) {
      const frag = frags[i];
      const width = frag.shaped.width + (frag.kern ?? 0) + (i === 0 ? kern : 0);
      if (this.span === null || sameItem(this.span, frag.span)) {
        this.open += width;
      } else {
        this.closed += this.round(this.open);
        this.open = width;
      }
      this.span = frag.span;
    }
    // a token of no text, a forced break's, adds nothing but its kerning
    if (!frags.length) this.open += kern;
  }

  /** The line's width with `token` on it, the white space it ends on left
   *  out. */
  with(token, kern) {
    const { closed, open, span } = this;
    this.add(token, kern);
    const width = this.closed + this.round(this.open - token.wsWidth);
    this.closed = closed;
    this.open = open;
    this.span = span;
    return width;
  }
}

/** Whether a span goes on measuring the item the one before it is in: the
 *  same span, or a space spaced out apart (`kernAcross`) either side. */
function sameItem(before, span) {
  return before === span || span.kernAcross || before.kernAcross;
}

/**
 * The width a line's entries take as the line is fitted, white space and
 * all: each item's part — a span's, or a run of them `sameItem` joins —
 * rounded as the layout rounds (`LineFit`), with its kerning. A line's
 * `advance`: where the text goes on after the line on the same one, as it
 * does after a piece of a line composed a piece at a time, the white space
 * it ends on is inside the line, and in the item it ends, which is rounded
 * once with it, as Blink measures an element's text with its spaces.
 */
function fittedEntries(entries, round) {
  let fitted = 0;
  let item = 0;
  let span = null;
  for (const e of entries) {
    if (span !== null && !sameItem(span, e.span)) {
      fitted += round(item);
      item = 0;
    }
    item += (e.kern ?? 0) + e.run.width + (e.kernAfter ?? 0);
    span = e.span;
  }
  return entries.length ? fitted + round(item) : 0;
}

/** How a layout rounds its items before it adds them (`LineFit`). */
function itemRounding(options) {
  return options.fit === 'items' ? snapUp : unrounded;
}

function unrounded(width) {
  return width;
}

/** A line's tokens' width as it is fitted (`LineFit`). */
function fittedWidth(toks, round) {
  if (!toks.length) return 0;
  const fit = new LineFit(round);
  for (let i = 0; i < toks.length - 1; i++) fit.add(toks[i], i ? kernBefore(toks[i]) : 0);
  const last = toks.length - 1;
  return fit.with(toks[last], last ? kernBefore(toks[last]) : 0);
}

/** The kerning between a token and the one before it on its line
 *  (`TextLayout._kernBefore`); none for a token a line starts with. */
function kernBefore(token) {
  return token.kernBefore ?? 0;
}

const SOFT_HYPHEN = 0xad;

/** A zero-width joiner: what a letter beside it joins to, and no glyph. */
const JOINER = '\u200d';

/** A letter of a script whose letters take a form by their neighbours. */
const LETTER_THAT_JOINS =
  '[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Mandaic}\\p{Script=Mongolian}\\p{Script=Nko}\\p{Script=Phags_Pa}' +
  '\\p{Script=Manichaean}\\p{Script=Psalter_Pahlavi}\\p{Script=Adlam}\\p{Script=Hanifi_Rohingya}\\p{Script=Sogdian}]';
const JOINS = new RegExp(LETTER_THAT_JOINS, 'u');
const JOINS_BEFORE_SOFT = new RegExp(`${LETTER_THAT_JOINS}\\p{M}*\\u00ad+$`, 'u');

/** How much of `text` before `at` a letter there may join to across a soft
 *  hyphen: the letter before the hyphen, its marks and the hyphen, or 0. */
function joinedBefore(text, at) {
  if (at === 0 || text.charCodeAt(at - 1) !== SOFT_HYPHEN) return 0;
  return JOINS_BEFORE_SOFT.exec(text.slice(Math.max(0, at - 16), at))?.[0].length ?? 0;
}

/** How much of `text` from `at` a letter before a soft hyphen there may join
 *  to: the letter after it, or 0. */
function joinedAfter(text, at) {
  if (at === text.length || text.charCodeAt(at - 1) !== SOFT_HYPHEN) return 0;
  const next = String.fromCodePoint(text.codePointAt(at));
  return JOINS.test(next) ? next.length : 0;
}

/** Whether a token ends on a soft hyphen: a place a line may wrap, with a
 *  hyphen shown where it does. */
function endsSoft(text, token) {
  return token.fragments.length > 0 && text.charCodeAt(token.end - 1) === SOFT_HYPHEN;
}

/** Whether a line whose last token is `token` wrapped at a soft hyphen:
 *  the token ends on one, with text after it that no forced break parts it
 *  from. A soft hyphen a paragraph ends on, or its line, shows nothing. */
function wrapsSoft(text, token) {
  return !token.required && token.end < text.length && endsSoft(text, token);
}

/** How far apart two positions of one glyph, in pixels, are still the same:
 *  more than adding a kern to an advance and taking it off again loses. */
const SAME = 1e-4;

/** Whether two spans are one, or neither is shaped apart from the other, the
 *  first being the one before. */
function shapeTogether(before, after) {
  return before === after || !partsShaping(before, after);
}

/** Whether all of a token is shaped in one style, at one bidi level. */
function ofOneShaping(token) {
  const { shaping, levels } = token.fragments[0];
  return (
    !levels.includes(',') &&
    token.fragments.every(
      (f, i, all) => f.shaping === shaping && f.levels === levels && (i === 0 || shapeTogether(all[i - 1].span, f.span))
    )
  );
}

/**
 * A left-to-right run's glyphs as a caret has them: one that carries
 * characters and those after it that carry none, which a substitution made
 * of them, are one cluster, their advances together. A font that turns six
 * letters into a dozen glyphs, the first of no width, left the caret
 * nowhere to go inside them.
 */
function caretClusters(glyphs) {
  if (glyphs.every((g) => g.codePoints.length > 0)) return glyphs;
  const out = [];
  for (const { codePoints, ax } of glyphs) {
    const last = out[out.length - 1];
    if (last?.codePoints.length && codePoints.length === 0) last.ax += ax;
    else out.push({ codePoints, ax });
  }
  return out;
}

/**
 * A run's glyphs with the characters that are not seen, at either end of
 * what a glyph stands for, on their own with no width. A face with no space
 * has no glyph for one, and its character is on the glyph beside it
 * (`leaveOutHidden`): it is no part of the letter for a caret to be in.
 */
function unseenApart(glyphs, rtl) {
  if (!glyphs.some(({ codePoints: c }) => c.length > 1 && (isDefaultIgnorable(c[0]) || isDefaultIgnorable(c.at(-1))))) {
    return glyphs;
  }
  const out = [];
  for (const g of glyphs) {
    const { codePoints } = g;
    let from = 0;
    let to = codePoints.length;
    while (from < to && isDefaultIgnorable(codePoints[from])) from++;
    while (to > from && isDefaultIgnorable(codePoints[to - 1])) to--;
    if (from === to || to - from === codePoints.length) {
      out.push(g);
      continue;
    }
    const unseen = (cp) => ({ codePoints: [cp], ax: 0 });
    const parts = [
      ...codePoints.slice(0, from).map(unseen),
      { codePoints: codePoints.slice(from, to), ax: g.ax },
      ...codePoints.slice(to).map(unseen)
    ];
    out.push(...(rtl ? parts.reverse() : parts));
  }
  return out;
}

/** A space with a combining mark on it (`_marksOnSpaces`). */
const MARKED_SPACE = /[ \u00a0]\p{M}/u;
const LEADING_MARKS = /^\p{M}+/u;

/** Where the character before `at` starts, and where the one from it ends. */
function codePointBefore(text, at) {
  const low = text.charCodeAt(at - 1);
  return low >= 0xdc00 && low < 0xe000 && at >= 2 ? at - 2 : at - 1;
}
function codePointAfter(text, at) {
  return at + (text.codePointAt(at) > 0xffff ? 2 : 1);
}

/** A shaped text's glyphs in the order of its text. */
function logicalGlyphs(shaped) {
  return shaped.runs.flatMap((run) => (run.direction === 'rtl' ? [...run.glyphs].reverse() : run.glyphs));
}

const COMBINING = /\p{M}/u;
const isMarkOnly = (cp) => cp >= 0x300 && COMBINING.test(String.fromCodePoint(cp));

// What a face's rules past a space (`Font#glyphsAfterSpace`) may make of a
// shaped word: whether it starts with a glyph of one that begins at the
// space, or of one with a glyph before it, and whether it ends, but for its
// space, with such a glyph before.
const ALONE = 1;
const AFTER = 2;
const BEFORE = 4;

/** Which of those hold of a shaped word, kept with it, since a word's
 *  shaping is the memo's and never changes. */
function wordEnds(shaped, font, rules) {
  const words = (rules.words ??= new WeakMap());
  let ends = words.get(shaped);
  if (ends !== undefined) return ends;
  ends = 0;
  const { runs } = shaped;
  const start = runs[0];
  const first = start?.font === font && start.glyphs[start.direction === 'rtl' ? start.glyphs.length - 1 : 0];
  if (first) ends = placesOf(first, font, rules) & (ALONE | AFTER);
  const end = runs[runs.length - 1];
  if (end?.font === font) {
    const { glyphs } = end;
    for (let k = 1; k < glyphs.length; k++) {
      const g = glyphs[end.direction === 'rtl' ? k : glyphs.length - 1 - k];
      if (placesOf(g, font, rules) & BEFORE) {
        ends |= BEFORE;
        break;
      }
      // marks are looked past, as a rule may pass over them
      if (g.ax !== 0 && !g.codePoints.every(isMarkOnly)) break;
    }
  }
  words.set(shaped, ends);
  return ends;
}

/** Where a rule may have a glyph, or one it was before the word's own
 *  shaping made that of it. */
function placesOf(g, font, rules) {
  let places = placesOfId(g.id, rules);
  const known = (rules.characters ??= new Map());
  for (const cp of g.codePoints) {
    let own = known.get(cp);
    if (own === undefined) known.set(cp, (own = placesOfId(font.glyphIdFor(cp) ?? 0, rules)));
    places |= own;
  }
  return places;
}

function placesOfId(id, { alone, after, before }) {
  return (
    (hasGlyphBit(alone, id) ? ALONE : 0) | (hasGlyphBit(after, id) ? AFTER : 0) | (hasGlyphBit(before, id) ? BEFORE : 0)
  );
}

function isWsGlyph(g) {
  return g.codePoints.length > 0 && g.codePoints.every((cp) => WS.has(cp));
}

/** Whether a character a line ends on hangs past its edge with the white
 *  space around it: a space or a tab, or a bidi control (Bidi_Control), which
 *  is nothing to white space on either side of it. */
function hangs(cu) {
  return (
    WS.has(cu) ||
    cu === 0x200e ||
    cu === 0x200f ||
    cu === 0x061c ||
    (cu >= 0x202a && cu <= 0x202e) ||
    (cu >= 0x2066 && cu <= 0x2069)
  );
}

/**
 * How many separators there are among a run's glyphs, or -1 where there is an
 * ideograph, whose room is worked out by its line (`sharesOf`).
 */
function separatorsIn(glyphs) {
  let count = 0;
  for (const { codePoints, ax } of glyphs) {
    const cp = codePoints[0];
    if (cp === 0x20 || cp === 0xa0) {
      if (codePoints.length === 1 && ax !== 0) count++;
    } else if (cp >= 0x2e80 && isIdeographic(cp)) return -1;
  }
  return count;
}

/**
 * Where a line's room is shared out, for `justifyLine`: for each of its runs
 * how many go after each glyph, null for a run with none, and how many there
 * are in all. A separator has one after it wherever it is. An
 * ideograph has one before it, but for the line's first and one that has a
 * share before it already, and one after, but for the line's last (Blink's
 * expansion opportunities). A share goes after the marks on a letter, which
 * are placed from the pen it left.
 */
function sharesOf(runs) {
  const shares = runs.map(() => null);
  let count = 0;
  const share = (i, k) => {
    (shares[i] ??= new Uint8Array(runs[i].run.glyphs.length))[k]++;
    count++;
  };
  // the run and the glyph of the last so far, whether a share is owed after
  // it, and whether the next has one before it
  let run = -1;
  let last = 0;
  let owed = false;
  let shared = true;
  for (let i = 0; i < runs.length; i++) {
    const { glyphs } = runs[i].run;
    for (let k = 0; k < glyphs.length; k++) {
      const g = glyphs[k];
      // a mark, or a character that is not there
      if (g.ax === 0) {
        if (run >= 0) {
          run = i;
          last = k;
        }
        continue;
      }
      if (owed) share(run, last);
      owed = false;
      if (separates(g)) {
        share(i, k);
        shared = true;
      } else if (g.codePoints.length > 0 && isIdeographic(g.codePoints[0])) {
        if (!shared) share(run, last);
        owed = shared = true;
      } else shared = false;
      run = i;
      last = k;
    }
  }
  return { shares, count };
}

/**
 * A line set to fill `width`: what it leaves of it shared equally among the
 * places it may be (`sharesOf`), the advance of the glyph before each
 * widened by it — the white space the line ends on hangs, and takes none.
 * Its runs are made anew, those with a share in them over glyphs of their
 * own, since a shaped run is the paragraph's and shared by every layout of
 * it; caret positions, hit testing, drawing and coverage all read the
 * advances, and agree. A line with nowhere to put any, or with no room left,
 * keeps its alignment. Answers the line's width.
 */
function justifyLine(line, width) {
  const free = width - line.width;
  if (!(free > 0)) return line.width;
  const separators = [];
  let count = 0;
  for (const r of line.runs) {
    const own = separatorsIn(r.run.glyphs);
    if (own < 0) {
      count = -1;
      break;
    }
    separators.push(own);
    count += own;
  }
  // null for a line of separators alone, each of whose shares is its own
  let shares = null;
  if (count < 0) ({ shares, count } = sharesOf(line.runs));
  if (count === 0) return line.width;
  const extra = free / count;
  let shift = 0;
  line.runs = line.runs.map((r, i) => {
    const moved = shift ? { ...r, x: r.x + shift } : r;
    const own = shares?.[i];
    if (shares ? !own : separators[i] === 0) return moved;
    let wider = 0;
    const glyphs = r.run.glyphs.map((g, k) => {
      const by = own ? own[k] * extra : separates(g) ? extra : 0;
      wider += by;
      return by ? { ...g, ax: g.ax + by } : g;
    });
    shift += wider;
    return { ...moved, width: r.width + wider, run: { ...r.run, glyphs, width: r.run.width + wider } };
  });
  line.width += count * extra;
  line.advance += count * extra;
  return line.width;
}

/**
 * Multi-line text layout: breaks (possibly styled) text into lines for a
 * target container width, with full shaping — kerning, ligatures, complex
 * scripts, bidi and font fallback all apply.
 *
 * Line-break opportunities follow UAX#14 (via the `linebreak` package);
 * shaping happens per inter-break segment (so results are cached and reused
 * across relayouts), several of them together where the face has a rule that
 * goes on past a space (`_joinTokens`), and bidi reordering is applied per line (UAX#9 L2).
 *
 * Content is a plain string or an array of spans
 * `{ text, family?, size?, weight?, style?, features?, language?,
 * letterSpacing?, color?, nowrap?, shapeApart?, kernAcross?, withinLine?,
 * hyphen? }`;
 * span fields override the base style. Spans that share a truthy `nowrap` —
 * `true`, or any value a caller tells its groups apart by — have no break
 * opportunity inside them or between them, as the text of an element with
 * CSS's `white-space: nowrap` has none: the break after the last of them is
 * the next span's to allow. Neighbouring spans shaped alike — a colour
 * apart — are shaped as one text, so a word across them keeps its kerning
 * its joining and its ligatures, one an edge falls in drawn in the style of
 * the span it starts in; a span with a truthy `shapeApart` is shaped on its
 * own, as CSS breaks the shaping at an inline box with a margin, border or
 * padding, or, where it is 'before' or 'after', apart from what is on that
 * side of it alone. A span of another letter spacing is shaped on its own too, as a
 * browser shapes an element's `letter-spacing`, but one with a truthy
 * `kernAcross` keeps the kerning its letters make with its neighbours':
 * the spacing a justified line or CSS's `word-spacing` adds to a space is
 * in addition to kerning, and no element's (CSS Text 3, 7.2, 7.3). The
 * spacing of a span with a truthy `withinLine` is between two letters of a
 * line and none after the last of one, as CSS's `text-autospace` has it
 * (CSS Text 4, 6.4): a line that ends there is fitted, measured and set
 * without it, and its `advance` keeps it. A line
 * that wraps at a soft hyphen, U+00AD, ends in a hyphen it has room for,
 * in the style of the span the word ends in: that span's `hyphen` where it
 * is a string — CSS's `hyphenate-character`, an empty one for none — and
 * otherwise U+2010 or, in a font without it, a hyphen-minus (`_hyphen`).
 * Options:
 *
 * - `maxWidth` — target container width (default: unlimited)
 * - `align` — 'left' | 'right' | 'center' | 'start' | 'end'
 * - `lineHeight` — multiplier over natural font line height (default 1)
 * - `direction` — 'ltr' | 'rtl' | 'auto' base paragraph direction
 * - `maxLines` — cap the number of lines (default: unlimited)
 * - `overflow` — 'clip' (default) or 'ellipsis', what a `maxLines` cut looks
 *   like, and a line that does not wrap cut at `maxWidth`. See `_elide`.
 * - `wrap` — false lays the text out a line to each forced break however
 *   wide it is; with `overflow: 'ellipsis'` a line wider than `maxWidth` is
 *   cut there with an ellipsis, inside a word if need be, as CSS's
 *   `text-overflow` cuts text that does not wrap. Default true.
 * - `overflowWrap` — 'break-word' (default) cuts a word wider than the line
 *   at a grapheme boundary; 'normal' keeps it whole on a line of its own,
 *   past the line's end, as CSS's `overflow-wrap: normal` does — but for
 *   text in a script written without spaces (Thai, Khmer, Javanese…), whose
 *   words the breaker cannot find, which is cut as a fallback
 * - `justify` — the lines set to fill `maxWidth`, what each leaves of it
 *   shared equally among its word separators, a space and a no-break space:
 *   `true` (or `'rest'`) for every line but the paragraph's last and each a
 *   forced break ends, as CSS's `text-align: justify`; `'last'` for only
 *   those; `'all'` for every line. A line with no separator, or none of the
 *   width to spare, keeps `align`'s place, as do the lines not justified.
 *   The breaks are the layout's at its width; justifying moves none
 * - `fit` — 'items' fits and measures a line as a browser does: each span's
 *   part of it rounded up to a 64th of a pixel before it is added, as Blink
 *   rounds an element's text on a line up to a LayoutUnit; a line's `width`
 *   is that sum. Default: the advances as they add up (`LineFit`)
 *
 * The result is inspectable before/without drawing: `width`, `height`,
 * `truncated`, and `lines[] = { x, y, height, baseline, width, advance,
 * ascent, descent, runs, start, end }` with
 * `runs[] = { x, width, run, span, start, end }` in visual order
 * (`start`/`end` are logical UTF-16 ranges into the full text). A line's
 * box is `y` to `y + height`; its glyphs sit centred in it, from
 * `baseline - ascent` to `baseline + descent`. Its `width` leaves out the
 * white space it ends on, as a line's end does; its `advance` keeps it, in
 * the item it ends, which is how far the line moves the pen where text goes
 * on after it on the same line.
 *
 * `caretPosition(index)` / `indexAt(x, y)` map logical code-point indices
 * to visual caret geometry and back (bidi/ligature/trailing-whitespace
 * aware) — see docs/text.md.
 */
export class TextLayout {
  constructor(fonts, content, style = {}, options = {}) {
    this.fonts = fonts;
    this.options = options;
    const maxWidth = options.maxWidth ?? Infinity;

    // Everything up to the line fill is the same at every width, and a
    // font manager keeps it (text/paragraphs.js): a relayout at a new width
    // starts at the fill.
    // A short text skips it (`PARAGRAPH_MIN_CHARS`): a label is cheap to
    // prepare and seldom laid out at another width.
    const kept = worthKeeping(content) ? fonts._paragraphs : undefined;
    const key = kept ? kept.keyOf(content) : null;
    let paragraph = kept?.find(key, options.direction, content, style);
    const round = itemRounding(options);
    // the lines of a paragraph asked for its first few, filled from the start
    // of it alone (`_firstLines`) — the start a layout before this one kept,
    // where it holds them — or null
    let first = null;
    if (!paragraph || paragraph.partial) {
      first = this._firstLines(content, style, options, maxWidth, round, paragraph);
      if (first) {
        if (first.paragraph !== paragraph) kept?.keep(key, options.direction, content, style, first.paragraph);
        paragraph = first.paragraph;
      } else {
        paragraph = this._prepare(content, style, options.direction);
        kept?.keep(key, options.direction, content, style, paragraph);
      }
    }
    const { spans, text, tokens } = paragraph;
    // the whole text, which a caret is placed in, however much was prepared
    this._text = first ? first.text : text;
    this._cpOffsets = null; // lazy code-point index -> code-unit offset table
    this.baseLevel = paragraph.baseLevel;

    const wraps = options.wrap !== false;
    const lineTokens = first ? first.lines : this._fill(paragraph, maxWidth, options, round);

    // ---- cap the line count ----
    // The cut happens here, between filling and assembly, so the dropped
    // lines cost nothing to position and `height` counts only what is kept.
    const maxLines = Number.isFinite(options.maxLines)
      ? Math.max(0, Math.floor(options.maxLines))
      : Infinity;
    /** did `maxLines` drop content, or a line that does not wrap its end? */
    this.truncated = lineTokens.length > maxLines;
    if (this.truncated) lineTokens.length = maxLines;
    const ellipses = options.overflow === 'ellipsis';
    const elide = this.truncated && ellipses;
    // and a line that does not wrap is cut where it runs past the width
    const cutWide = ellipses && !wraps && Number.isFinite(maxWidth);

    // ---- assemble lines: strip trailing ws, bidi-reorder, position ----
    const baseSpan = spans[0];
    // a multiplier, as a number or a numeric string; anything else is the
    // font's own line height — `'24px'` made every line NaN pixels tall
    const asked = options.lineHeight == null ? NaN : Number(options.lineHeight);
    const lineHeightMul = asked >= 0 && asked < Infinity ? asked : 1;
    // each font's line metrics as whole pixels, as Blink has them (`Font.metrics`)
    const whole = options.wholePixelMetrics === true;
    const markedSpaces = MARKED_SPACE.test(text);
    this.lines = [];
    let y = 0;
    let layoutWidth = 0;

    for (let li = 0; li < lineTokens.length; li++) {
      let toks = lineTokens[li];
      const lineStart = toks.length ? toks[0].start : 0;
      let lineEnd = toks.length ? toks[toks.length - 1].end : lineStart;

      // Elision is the last kept line's business, or a line's that does not
      // wrap and runs past the width, and it happens before entries exist,
      // because dropping content means re-shaping the tail.
      const cut = (elide && li === lineTokens.length - 1) || (cutWide && fittedWidth(toks, round) > maxWidth + FIT_SLACK);
      const ellipsis = cut ? this._elide(toks, baseSpan) : null;
      if (ellipsis) {
        toks = this._fitBefore(toks, maxWidth - ellipsis.width);
        this.truncated = true;
      }

      // entries carry .level so reorderRuns can order them (UAX#9 L2);
      // .start/.end are absolute code-unit ranges into the full text, kept
      // for caret positioning (caretPosition / indexAt)
      let entries = [];
      for (let t = 0; t < toks.length; t++) {
        const token = toks[t];
        // the kerning with the token before it goes before its first run
        let kern = t ? kernBefore(token) : 0;
        for (let f = 0; f < token.fragments.length; f++) {
          const frag = token.fragments[f];
          // and a fragment's with the one before it after that one's last
          // run, where shaping puts a pair's kerning: on its first letter,
          // which keeps it when the second is a space the line ends on
          const before = entries[entries.length - 1];
          if (f && frag.kern && before) before.kernAfter = (before.kernAfter ?? 0) + frag.kern;
          for (const run of frag.shaped.runs) {
            const entry = {
              run,
              span: frag.span,
              level: run.level,
              start: frag.start + run.start,
              end: frag.start + run.end
            };
            if (kern) {
              entry.kern = kern;
              kern = 0;
            }
            entries.push(entry);
          }
        }
      }
      if (markedSpaces) entries = this._marksOnSpaces(entries);
      // how far the line moves the pen where text goes on after it on the
      // same line: its trailing white space kept, in the item it ends
      let advance = fittedEntries(entries, round);
      let trailing = stripTrailingWhitespace(entries, this._text);
      const within = !trailing && !ellipsis && dropEndSpacing(entries);
      const contentEnd = trailing
        ? trailing.start
        : entries.length
          ? entries[entries.length - 1].end
          : lineStart;
      if (ellipsis) {
        // the letter the ellipsis follows is kerned with nothing after it
        const last = entries[entries.length - 1];
        if (last?.kernAfter) entries[entries.length - 1] = { ...last, kernAfter: 0 };
        // The ellipsis takes the *paragraph* level, which is what a neutral
        // at the end of a paragraph resolves to under UAX#9 — so reorderRuns
        // puts it at the right edge of an LTR line and the left edge of an
        // RTL one, without a special case here. Its logical range is empty
        // and pinned at the cut, so caret mapping treats it as the end of
        // the visible text rather than as characters of its own.
        for (const run of ellipsis.shaped.runs) {
          entries.push({
            run,
            span: ellipsis.span,
            level: this.baseLevel,
            start: contentEnd,
            end: contentEnd,
            ellipsis: true
          });
        }
        // whatever whitespace was stripped is gone for good, not merely
        // pushed past the line edge: there is no wrap for it to precede
        trailing = null;
        advance = null;
        lineEnd = contentEnd;
      } else if (toks.length && wrapsSoft(this._text, toks[toks.length - 1]) && entries.length) {
        // A line that wraps at a soft hyphen ends in a hyphen (Unicode's
        // SHY, CSS Text 3, 5.2), at the level of the word it ends, which
        // puts it after that word whichever way the word runs. Its logical
        // range is empty and at the line's end, as an ellipsis's is.
        const last = entries[entries.length - 1];
        if (last.kernAfter) entries[entries.length - 1] = { ...last, kernAfter: 0 };
        const hyphen = this._hyphen(toks[toks.length - 1]);
        for (const run of hyphen.shaped?.runs ?? []) {
          entries.push({
            run,
            span: hyphen.span,
            level: last.level,
            start: contentEnd,
            end: contentEnd,
            hyphen: true
          });
        }
        // and the pen goes on after it
        if (advance !== null) advance += hyphen.width;
      }
      entries = reorderRuns(entries);

      let ascent = 0;
      let descent = 0;
      let natural = 0;
      const runs = [];
      let x = 0;
      // and how wide it is as it was fitted (`LineFit`): where its spans'
      // parts are each rounded up to a 64th, so is its width, and a layout
      // laid out again at its own width breaks nowhere new
      let fitted = 0;
      let item = 0;
      let itemSpan = null;
      for (const e of entries) {
        const from = x;
        if (e.kern) x += e.kern;
        const positioned = { x, width: e.run.width, run: e.run, span: e.span, start: e.start, end: e.end };
        if (e.ellipsis) positioned.ellipsis = true;
        if (e.hyphen) positioned.hyphen = true;
        runs.push(positioned);
        x += e.run.width;
        if (e.kernAfter) x += e.kernAfter;
        if (itemSpan !== null && !sameItem(itemSpan, e.span)) {
          fitted += round(item);
          item = 0;
        }
        item += x - from;
        itemSpan = e.span;
        const m = e.run.font.metrics(e.run.size, whole);
        if (m.ascent > ascent) ascent = m.ascent;
        if (m.descent > descent) descent = m.descent;
        if (m.lineHeight > natural) natural = m.lineHeight;
      }
      if (runs.length === 0) {
        // empty line (blank paragraph): base style metrics
        const m = baseSpan.font.metrics(baseSpan.size, whole);
        ascent = m.ascent;
        descent = m.descent;
        natural = m.lineHeight;
      }
      if (runs.length) fitted += round(item);
      // a line's place in the paragraph, for `justify`: its last, which a
      // `maxLines` cut leaves no line, or one a forced break ends
      const ends =
        (li === lineTokens.length - 1 && !this.truncated) ||
        JUSTIFY_STOPS.test(text.slice(Math.max(lineStart, lineEnd - 1), lineEnd));
      if (fitted > layoutWidth) layoutWidth = fitted;
      // Half-leading (CSS Inline Layout 3): the slack between the glyphs and
      // the line box is split evenly above and below, rather than all of it
      // landing under the text. This is what makes a single line sit
      // centred in a box measured from `layout.height`, and it applies at
      // `lineHeight: 1` too — a font's natural line height includes its line
      // gap, which is 8px at 16px for some UI faces.
      //
      // A multiplier small enough to make the box shorter than the glyphs
      // gives negative leading and the text overflows evenly on both sides,
      // which is also what CSS does.
      const box = natural * lineHeightMul;
      const leading = (box - (ascent + descent)) / 2;
      this.lines.push({
        x: 0,
        y,
        height: box,
        baseline: y + leading + ascent,
        width: fitted,
        // where the pen ends, short of `width` by what rounding its parts
        // up came to
        _pen: x,
        advance: (trailing || within) && advance !== null ? Math.max(fitted, advance) : fitted,
        ascent,
        descent,
        runs,
        start: lineStart,
        end: lineEnd,
        _contentEnd: contentEnd,
        _trailing: trailing,
        _ends: ends,
        _elided: !!ellipsis
      });
      y += box;
    }

    // ---- justification ----
    // After the lines are broken, so a width the lines are set at is no
    // shaping: a paragraph laid out again at another width breaks the glyphs
    // it has into other lines and spaces them, where one that spaced its
    // words through letter spacing was shaped again at every width.
    const justify = justifyBits(options.justify);
    if (justify && Number.isFinite(maxWidth)) {
      for (const line of this.lines) {
        if (line._elided || !(justify & (line._ends ? LAST : REST))) continue;
        const width = justifyLine(line, maxWidth);
        line._pen = line.width;
        if (width > layoutWidth) layoutWidth = width;
      }
    }

    this.width = layoutWidth;
    this.height = y;

    // ---- horizontal alignment ----
    const container = Number.isFinite(maxWidth) ? maxWidth : this.width;
    let align = options.align ?? 'start';
    if (align === 'start') align = this.baseLevel ? 'right' : 'left';
    if (align === 'end') align = this.baseLevel ? 'left' : 'right';
    if (align !== 'left' || this.baseLevel) {
      for (const line of this.lines) {
        const free = container - line.width;
        // a line too long for its container starts at its start edge and
        // runs past its end, whatever the alignment (CSS Text 3, 7.1)
        if (free < 0) line.x = this.baseLevel ? free : 0;
        else if (align !== 'left') line.x = align === 'right' ? free : free / 2;
        // Its glyphs end at the edge it is aligned to. Its width is its
        // spans' parts of it each rounded up (`fit: 'items'`), and measured
        // from that, the same text cut into more spans stood further from
        // the edge by a 64th a span, which put a pen near a half pixel on
        // the other side of it: a glyph a pixel away from where the text
        // unspanned had it.
        const slack = line.width - line._pen;
        if (!(slack > 0) || align === 'left') continue;
        const moved = align === 'right' ? slack : slack / 2;
        line.runs = line.runs.map((r) => ({ ...r, x: r.x + moved }));
      }
    }
  }

  /**
   * The greedy line fill: `tokens` into lines no wider than `maxWidth`, a
   * line ended early at each forced break. Tokens the face shapes otherwise
   * together (`_joinTokens`) are shaped together as far as they are on one
   * line, and where the line ends between two of them each side is shaped
   * apart from the other, as a browser shapes a line again at its break.
   */
  _fill(paragraph, maxWidth, options, round) {
    const { tokens, text, join } = paragraph;
    const lineTokens = [];
    // a word wider than the line stays whole, past the line's end, where
    // the options say so; cut inside itself where they do not — and in a
    // script written without spaces, where the breaker's "word" is a phrase
    // it had no dictionary to cut, cut anyway (CSS Text 3, 5.1)
    const whole = options.overflowWrap === 'normal';
    // text that does not wrap is a line to each forced break, however wide
    const wraps = options.wrap !== false;
    {
      let cur = [];
      const fit = new LineFit(round);
      const flush = () => {
        lineTokens.push(cur);
        cur = [];
        fit.reset();
      };
      // A line that wraps after a soft hyphen shows a hyphen there
      // (`_hyphen`), which takes room: where the line has none for it, it
      // ends at the break before, and the tokens after that one start the
      // next line. A line of one token keeps it, as a word too wide does. Of
      // tokens shaped as one, the last ones go on, still as one.
      const wrap = () => {
        const carried = [];
        while (cur.length > 1 || cur[0]?.of) {
          const last = cur[cur.length - 1];
          if (!endsSoft(text, last) || this._hyphenFits(last, fittedWidth(cur, round), maxWidth)) break;
          cur.pop();
          if (last.of) {
            const [from, to] = last.of;
            let end = to - 1;
            let head = null;
            for (; end > from; end--) {
              head = end - from > 1 ? join(this, from, end) : tokens[from];
              if (end - from === 1 && !cur.length) break;
              if (!endsSoft(text, head) || this._hyphenFits(head, fittedWidth([...cur, head], round), maxWidth)) break;
            }
            if (end > from) {
              cur.push(head);
              carried.unshift(to - end > 1 ? join(this, end, to) : tokens[end]);
              break;
            }
          }
          carried.unshift(last);
        }
        flush();
        for (const token of carried) {
          fit.add(token, cur.length ? kernBefore(token) : 0);
          cur.push(token);
        }
      };
      const together = join === null ? null : this._together(paragraph, maxWidth, wraps, fit, wrap, () => cur);
      for (let i = 0; i < tokens.length; i++) {
        let token = tokens[i];
        if (together !== null) {
          const n = together(i);
          if (n > 1) {
            token = join(this, i, i + n);
            i += n - 1;
          }
        }
        while (
          wraps &&
          fit.with(token, cur.length ? kernBefore(token) : 0) > maxWidth + FIT_SLACK
        ) {
          if (cur.length > 0) {
            wrap();
          } else if (whole && !UNSPACED.test(text.slice(token.start, token.end))) {
            break;
          } else {
            // single token wider than the container: force-break it
            const [head, rest] = this._forceBreak(token, maxWidth);
            if (!head) break; // not even one cluster fits: let it overflow
            cur.push(head);
            flush();
            token = rest;
          }
        }
        fit.add(token, cur.length ? kernBefore(token) : 0);
        cur.push(token);
        if (token.required) flush();
      }
      if (cur.length) lineTokens.push(cur);
    }
    return lineTokens;
  }

  /** Whether a line `width` wide has room for the hyphen it shows where it
   *  ends at `token`, which ends on a soft one. */
  _hyphenFits(token, width, maxWidth) {
    return width + this._hyphen(token).width <= maxWidth + FIT_SLACK;
  }

  /**
   * For `_fill`, of a paragraph with tokens shaped otherwise together: how
   * many from the `i`th on go on the line as one. `line` is the line being
   * filled, `fit` its width so far and `wrap` what ends it.
   */
  _together({ tokens, text, join }, maxWidth, wraps, fit, wrap, line) {
    // how many of the tokens from `i` to `end` fit on the line shaped as
    // one: doubled until they do not, so that a long run of them is not
    // shaped whole at every line
    const joined = (i, end) => {
      if (!wraps || maxWidth === Infinity) return end - i;
      const kern = line().length ? kernBefore(tokens[i]) : 0;
      const width = (n) => fit.with(n === 1 ? tokens[i] : join(this, i, i + n), kern);
      const fits = (n) => width(n) <= maxWidth + FIT_SLACK;
      let most = 0;
      let over = 1;
      // a ligature of a few words may be narrower than the first of them
      while (over < end - i && over < 4 && !fits(over)) over++;
      while (fits(over)) {
        most = over;
        if (over === end - i) return most;
        over = Math.min(over * 2, end - i);
      }
      while (over - most > 1) {
        const mid = (most + over) >> 1;
        if (fits(mid)) most = mid;
        else over = mid;
      }
      // the line ends after them, in a hyphen where that is at a soft one:
      // before the last ones where there is no room for it
      const least = line().length ? 0 : 1;
      while (most > least) {
        const last = tokens[i + most - 1];
        if (!endsSoft(text, last) || this._hyphenFits(last, width(most), maxWidth)) break;
        most--;
      }
      return most;
    };
    let ended = false;
    // how many tokens from `i` go on the line as one, 1 where it goes alone
    return (i) => {
      // the line ended inside tokens that go together, and this one with
      // no kerning or ligature to make it narrower does not go back on it
      if (ended && line().length) wrap();
      ended = false;
      if (!tokens[i + 1]?.joins) return 1;
      let end = i + 2;
      while (tokens[end]?.joins) end++;
      let n = joined(i, end);
      // the last of a line may go on to the next, which these then do not fit
      while (!n && line().length) {
        wrap();
        n = joined(i, end);
      }
      ended = n > 0 && i + n < end;
      return n || 1;
    };
  }

  /**
   * A layout asked for its first lines (`maxLines`) of a paragraph it has
   * not prepared: the start of the text prepared and filled, where every
   * line kept is decided before the start ends. `<Html>` lays a paragraph
   * out beside a float a line at a time, the rest of the paragraph and one
   * line of it, so each line prepared the whole rest of the paragraph again
   * — the paragraph's square — at every width of a resize.
   *
   * Two lines past the last kept one are filled before the start is trusted:
   * what a cut can change — the break opportunities and the kerning a
   * character or two either side of it, the token it falls in — is in the
   * line it falls in, and no kept line starts or ends there. The levels it
   * could change are 0 throughout in a text nothing can make right-to-left
   * (`levelZeroThroughout`), which is the only text this is tried on; other
   * text, and a start that fills too few lines at every length short of the
   * whole, is prepared whole, as before.
   *
   * The start is kept with the paragraph's (`ParagraphCache`), marked
   * `partial`, for the next layout of the same text to fill — the same line
   * of a paragraph at the next width of a drag — or to prepare further, or
   * whole, where it does not hold that layout's lines.
   *
   * @param {object} [known] the start a layout before this one kept
   * @returns {{paragraph, lines, text}|null} the start prepared, its lines
   *   filled, and the whole text; null where the whole is to be prepared
   */
  _firstLines(content, style, options, maxWidth, round, known) {
    const maxLines = options.maxLines;
    if (!Number.isFinite(maxLines) || maxLines < 0) return null;
    if (options.wrap === false || !Number.isFinite(maxWidth) || !(maxWidth > 0)) return null;
    const text = typeof content === 'string' ? content : contentText(content);
    if (!levelZeroThroughout(text, options.direction)) return null;
    const keep = Math.floor(maxLines);
    const enough = (paragraph) => {
      const lines = this._fill(paragraph, maxWidth, options, round);
      return lines.length > keep + 2 ? { paragraph, lines, text } : null;
    };
    if (known) {
      const held = enough(known);
      if (held) return held;
    }
    // a guess at how much text the lines take — a quarter of an em a
    // character — four times larger at each try that falls short
    let length = Math.ceil(((keep + 3) * maxWidth) / (0.25 * smallestSize(content, style)));
    if (known) length = Math.max(length, known.text.length * 4);
    while (length < text.length) {
      // a surrogate pair is not cut
      const code = text.charCodeAt(length - 1);
      if (code >= 0xd800 && code < 0xdc00) length++;
      const paragraph = this._prepare(cutContent(content, length), style, options.direction);
      paragraph.partial = true;
      const held = enough(paragraph);
      if (held) return held;
      length *= 4;
    }
    return null;
  }

  /**
   * The part of a layout the width does not decide: the spans normalised
   * and their faces resolved, the embedding levels, and the text cut into
   * tokens at UAX#14 break opportunities, each shaped. Kept per font manager
   * and shared by every layout of the same paragraph (text/paragraphs.js), so
   * nothing after this may change what it returns — a layout's lines are
   * built from new objects over it.
   */
  _prepare(content, style, direction) {
    const fonts = this.fonts;
    // ---- normalize spans, resolve fonts eagerly ----
    // unknown span fields ride along untouched, so a caller can attach its
    // own markers to a span and read them back off the line runs
    // An empty span list is a legitimate thing to lay out — a document view
    // reaches it for a blank paragraph while one is being typed —
    // and every line still needs a style to take its metrics from, so
    // stand one in rather than crashing on the first empty line.
    const given = typeof content === 'string' ? [{ text: content }] : content;
    // What a span is shaped with, one per distinct style rather than one a
    // span (`shapingStyleOf`): the spans of a highlighted source file are its
    // tokens, half a million for twenty thousand lines over a handful of
    // styles, and the font lookup and the shaping memo's key, worked out
    // afresh for each, were most of what laying such a file out cost.
    const styles = [];
    const shapings = [];
    const spans = (given.length ? given : [{ text: '' }]).map((s) => {
      const merged = {
        ...s,
        text: String(s.text ?? ''),
        family: s.family ?? style.family ?? 'sans-serif',
        size: s.size ?? style.size ?? 16,
        weight: s.weight ?? style.weight,
        style: s.style ?? style.style,
        variations: s.variations ?? style.variations,
        opticalSize: s.opticalSize ?? style.opticalSize,
        opticalSizing: s.opticalSizing ?? style.opticalSizing,
        textRendering: s.textRendering ?? style.textRendering,
        features: s.features ?? style.features,
        language: s.language ?? style.language,
        letterSpacing: s.letterSpacing ?? style.letterSpacing,
        privateUseFallback: s.privateUseFallback ?? style.privateUseFallback,
        color: s.color ?? style.color ?? null
      };
      const shaping = shapingStyleOf(styles, merged, s.font ?? style.font, fonts);
      merged.font = shaping.font;
      shapings.push(shaping);
      return merged;
    });

    const text = spans.map((s) => s.text).join('');
    const emb = embeddingLevels(text, direction);
    const levels = emb.levels;
    const baseLevel = emb.paragraphs[0].level & 1;

    // span boundaries, for binary search by char position
    const spanStarts = [];
    {
      let pos = 0;
      for (const s of spans) {
        spanStarts.push(pos);
        pos += s.text.length;
      }
    }
    const spanAt = (pos) => {
      let lo = 0;
      let hi = spanStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (spanStarts[mid] <= pos) lo = mid;
        else hi = mid - 1;
      }
      return {
        span: spans[lo],
        shaping: shapings[lo],
        end: lo + 1 < spanStarts.length ? spanStarts[lo + 1] : text.length
      };
    };

    // ---- tokenize at UAX#14 break opportunities ----
    // none between two characters of spans that share a `nowrap`
    const held = spans.some((s) => s.nowrap);
    const tokens = [];
    {
      const breaker = new LineBreaker(text);
      let prev = 0;
      let bk;
      const holds = (pos) => {
        const before = held && spanAt(pos - 1).span.nowrap;
        return before && before === spanAt(pos).span.nowrap;
      };
      while ((bk = breaker.nextBreak())) {
        // A line may break after any space or tab, whatever comes next, as
        // Chrome and Safari have it: UAX #14 (LB13 to LB17) keeps a space
        // and a `!`, a `/` or a closing bracket after it together, and
        // `Home / Shop` wraps at either of its spaces in a browser.
        let at = afterSpace(text, prev, bk.position);
        for (; at > 0; at = afterSpace(text, at, bk.position)) {
          if (FORCED.test(text[at]) || holds(at)) continue;
          tokens.push(this._makeToken(text, prev, at, levels, spanAt, false));
          prev = at;
        }
        if (!bk.required && bk.position < text.length) {
          // none inside a run of them, which hangs whole at a line's end
          if (insideSpace(text, bk.position)) continue;
          if (held && holds(bk.position)) continue;
        }
        tokens.push(this._makeToken(text, prev, bk.position, levels, spanAt, bk.required));
        prev = bk.position;
      }
      if (prev < text.length || tokens.length === 0) {
        tokens.push(this._makeToken(text, prev, text.length, levels, spanAt, false));
      }
      this._shapeCarried(tokens);
      // a line may break between a space and a tab, and white space hangs
      // with what is before it: a token that is nothing else takes that on
      for (let i = 1; i < tokens.length; i++) {
        const token = tokens[i];
        const first = text.charCodeAt(token.start);
        if ((first === 9 || first === 32) && !tokens[i - 1].required && token.fragments.every(isBlank)) {
          token.wsWidth += tokens[i - 1].wsWidth;
        }
      }
    }
    for (let i = 1; i < tokens.length; i++) {
      // one shaping's shares have their kerning already (`_shapeCarried`)
      if (tokens[i].carried && tokens[i - 1].carried) continue;
      const kern = this._kernBefore(text, tokens[i - 1], tokens[i], levels);
      if (kern) tokens[i].kernBefore = kern;
    }
    // Tokens `i` up to `end` as one, shaped whole. The layout is handed to
    // it: this outlives the one that made it (text/paragraphs.js).
    const join = !this._joinTokens(text, tokens)
      ? null
      : (layout, i, end) => {
          const last = tokens[end - 1];
          const token = layout._makeToken(text, tokens[i].start, last.end, levels, spanAt, last.required, true);
          if (tokens[i].kernBefore) token.kernBefore = tokens[i].kernBefore;
          token.of = [i, end];
          return token;
        };

    return { spans, text, baseLevel, tokens, join };
  }

  /**
   * Gives the words of a face that keeps state across them (`carried`,
   * text/spaces.js) their shares of one shaping of them all, up to each forced
   * break. A line that ends at a space keeps the glyphs the whole came to, as
   * a browser keeps them there: shaped a word or a line at a time, what such
   * a face draws after `ls` for what was typed before it is not there.
   *
   * Left-to-right words shaped alike, which such faces' are.
   */
  _shapeCarried(tokens) {
    let font = null;
    let shaping = null;
    let carried = false;
    const carries = (token) => {
      const frag = token.fragments[0];
      const run = frag?.shaped.runs[0];
      if (!run) return false;
      if (run.font !== font || frag.shaping !== shaping) {
        font = run.font;
        shaping = frag.shaping;
        carried = !!font.glyphsAfterSpace?.(shapingFeatures(shaping))?.carried;
      }
      return carried && frag.levels === '0' && ofOneShaping(token);
    };
    const follows = (prev, next) => {
      const a = prev.fragments[prev.fragments.length - 1];
      const b = next.fragments[0];
      return !prev.required && a.shaping === b.shaping && shapeTogether(a.span, b.span);
    };
    for (let i = 0; i < tokens.length; i++) {
      if (!carries(tokens[i])) continue;
      let end = i + 1;
      while (end < tokens.length && carries(tokens[end]) && follows(tokens[end - 1], tokens[end])) end++;
      if (end > i + 1) this._shareOut(tokens.slice(i, end));
      i = end - 1;
    }
  }

  /** `tokens` as their shares of one shaping of their text. */
  _shareOut(tokens) {
    const fragments = tokens.flatMap((token) => token.fragments);
    const whole = this.fonts._shapeCached(fragments.map((f) => f.text).join(''), fragments[0].shaping, '0');
    const cuts = [];
    for (let i = 0, at = 0; i < fragments.length - 1; i++) cuts.push((at += fragments[i].text.length));
    const pieces = splitShapedOnce(whole, cuts, true);
    if (!pieces) return;
    fragments.forEach((frag, i) => {
      frag.shaped = pieces[i];
      delete frag.kern;
    });
    for (const token of tokens) {
      token.carried = true;
      token.width = token.fragments.reduce((sum, f) => sum + f.shaped.width, 0);
      // what hangs is what the white space came to in the whole, where such a
      // face may set a space far wider than its own
      let wsWidth = 0;
      for (let i = token.fragments.length - 1; i >= 0; i--) {
        const { text, shaped } = token.fragments[i];
        const spaces = TRAILING_WS.exec(text)?.[0].length ?? 0;
        wsWidth += endWidth(shaped, spaces);
        if (spaces < text.length) break;
      }
      token.wsWidth = wsWidth || endSpacing(token.fragments[token.fragments.length - 1].span);
    }
  }

  /**
   * Marks each token (`joins`) that shapes otherwise together with the one
   * before it than apart, past the kerning of the two letters that meet
   * (`_kernBefore`): a ligature or a context of the face's that goes on past
   * a space — `zoom in` as one icon — and whatever the letters around a soft
   * hyphen have of each other. True where there is one.
   *
   * Nearly every face has no rule for a space, which its tables say once
   * (`Font#glyphsAfterSpace`), and its words are done with there. In one
   * that has, the tokens whose glyphs a rule may take after a space are
   * shaped together here, and only those that come out otherwise are marked.
   */
  _joinTokens(text, tokens) {
    let any = false;
    let shaping = null;
    let font = null;
    let bits = null;
    const mayJoin = (prev, next) => {
      const b = next.fragments[0];
      const run = b?.shaped.runs[0];
      // shares of one shaping are not shaped again (`_shapeCarried`)
      if (!run || prev.required || next.carried) return false;
      const between = text.charCodeAt(next.start - 1);
      if (between !== 0x20 && between !== SOFT_HYPHEN) return false;
      const a = prev.fragments[prev.fragments.length - 1];
      const alike = () => {
        if (!a || a.shaping !== b.shaping || a.levels !== b.levels || !shapeTogether(a.span, b.span)) return false;
        return a.shaped.runs[a.shaped.runs.length - 1]?.font === run.font && ofOneShaping(prev) && ofOneShaping(next);
      };
      // the letters either side of a soft hyphen are of one word, which most
      // faces have a rule for: a pair's kerning, a ligature
      if (between === SOFT_HYPHEN) return alike();
      if (run.font !== font || b.shaping !== shaping) {
        font = run.font;
        shaping = b.shaping;
        bits = font.glyphsAfterSpace?.(shapingFeatures(shaping)) ?? null;
      }
      if (bits === null) return false;
      const starts = wordEnds(b.shaped, font, bits);
      if (!(starts & (AFTER | ALONE))) return false;
      if (!alike()) return false;
      return (starts & ALONE) !== 0 || (wordEnds(a.shaped, font, bits) & BEFORE) !== 0;
    };
    for (let i = 1; i < tokens.length; i++) {
      if (!mayJoin(tokens[i - 1], tokens[i])) continue;
      let end = i + 1;
      while (end < tokens.length && mayJoin(tokens[end - 1], tokens[end])) end++;
      if (this._markJoins(text, tokens.slice(i - 1, end))) any = true;
      i = end;
    }
    return any;
  }

  /** Marks which of `tokens`, a run of neighbours shaped alike, come out
   *  otherwise shaped as one text (`_joinTokens`). */
  _markJoins(text, tokens) {
    const { shaping, levels } = tokens[0].fragments[0];
    const start = tokens[0].start;
    const whole = this.fonts._shapeCached(
      text.slice(start, tokens[tokens.length - 1].end).replace(HARD_BREAKS, ''),
      shaping,
      levels
    );
    let any = false;
    const mark = (k) => {
      if (k > 0 && k < tokens.length) any = tokens[k].joins = true;
    };
    // the whole's glyphs as they fall to each token
    const shares = tokens.map(() => []);
    let k = 0;
    let at = start;
    for (const g of logicalGlyphs(whole)) {
      const units = cuLength(g.codePoints);
      while (units && k < tokens.length - 1 && at >= tokens[k].end) k++;
      shares[k].push(g);
      at += units;
      // one glyph of two tokens, or of more
      for (let past = k; past < tokens.length - 1 && at > tokens[past].end; past++) mark(past + 1);
    }
    for (k = 0; k < tokens.length; k++) {
      const alone = tokens[k].fragments.flatMap((frag) => logicalGlyphs(frag.shaped));
      const kern = tokens[k + 1]?.kernBefore ?? 0;
      const share = shares[k];
      const same =
        share.length === alone.length &&
        share.every(
          (g, j) =>
            g.id === alone[j].id &&
            Math.abs(g.dx - alone[j].dx) < SAME &&
            Math.abs(g.dy - alone[j].dy) < SAME &&
            Math.abs(g.ax - alone[j].ax - (j === alone.length - 1 ? kern : 0)) < SAME
        );
      if (!same) {
        mark(k);
        mark(k + 1);
      }
    }
    return any;
  }

  /**
   * The kerning between the last letter of one token and the first of the
   * next, where the two are on one line. Each token is shaped apart, so a
   * pair either side of a break opportunity was never kerned — Trebuchet MS
   * sets a space closer to an A, a T or a Y — and a line of it came out
   * wider than a browser's, which shapes a line whole: shaping breaks only
   * at an inline box's margin, border or padding (CSS Text 3, 7.3). A line
   * that breaks there never meets it.
   */
  _kernBefore(text, prev, next, levels) {
    if (prev.required) return 0;
    return this._kernBetween(text, prev.fragments[prev.fragments.length - 1], next.fragments[0], levels);
  }

  /**
   * The kerning between the last letter of fragment `a` and the first of
   * `b`, which follows it: at one left-to-right level, between letters
   * shaped alike, or alike but for the spacing a `kernAcross` span adds
   * (`pairShaping`). A justified line spaces its spaces and nothing else,
   * so each is a span apart, and the pairs a space makes (Arial's space and
   * T, its L and space) were dropped there, where the same line unjustified
   * kept them: it came out wider and broke a word before a browser does.
   */
  _kernBetween(text, a, b, levels) {
    // a `shapeApart` span is apart from its neighbours, not from itself: two
    // tokens of one meet as any two of a span do
    if (!a || !b || (a.span !== b.span && partsShaping(a.span, b.span))) return 0;
    const shaping = pairShaping(a, b);
    if (!shaping) return 0;
    const at = a.start + a.text.length;
    if (at !== b.start) return 0;
    // two glyphs the face's tables cannot move against each other are set
    // together as apart, and asked about no further: most faces kern no
    // space, and a paragraph meets one at every word
    const l = a.shaped.runs[a.shaped.runs.length - 1];
    const r = b.shaped.runs[0];
    if (!l || !r || l.font !== r.font) return 0;
    const lg = l.glyphs[l.glyphs.length - 1];
    const rg = r.glyphs[0];
    if (!lg || !rg || (l.font.mayKern && !l.font.mayKern(lg.id, rg.id))) return 0;
    const low = text.charCodeAt(at - 1);
    const before = low >= 0xdc00 && low < 0xe000 && at >= 2 ? 2 : 1;
    const after = text.codePointAt(at) > 0xffff ? 2 : 1;
    const key = normalizedLevels(levels, at - before, at + after);
    if (key.includes(',') || Number(key) & 1) return 0;
    return this.fonts._kernAcross(text.slice(at - before, at + after), before, spacedByOne(shaping), key);
  }

  /**
   * A line's `entries`, in the order of its text, with the marks that come
   * after a space where the face sets them on it. A line may break after a
   * space, so it is shaped apart from what follows, as is one a `kernAcross`
   * span spaces out, and a mark that follows was set at the pen as one with
   * no base: HarfBuzz shapes the line as one text, and a face that anchors
   * its marks to the space has them there (WPT's
   * word-spacing-combining-mark-001). The room added to the space is no part
   * of it, and the space is beside the letter before it, in a right-to-left
   * run too. A line the mark starts has no space for it.
   */
  _marksOnSpaces(entries) {
    return entries.map((entry, i) => {
      const before = entries[i - 1];
      const { run } = entry;
      if (!before || before.end !== entry.start || before.level !== entry.level) return entry;
      if (before.run.font !== run.font || before.run.size !== run.size) return entry;
      if (before.span !== entry.span && partsShaping(before.span, entry.span)) return entry;
      const marks = LEADING_MARKS.exec(run.text)?.[0];
      const space = before.run.text.at(-1);
      if (!marks || !(space === ' ' || space === '\u00a0')) return entry;
      const rtl = run.direction === 'rtl';
      const { letterSpacing, ...style } = before.span;
      const whole = this.fonts._shapeCached(space + marks, { ...style, font: run.font }, String(entry.level));
      const set = logicalGlyphs(whole);
      const own = logicalGlyphs({ runs: [run] });
      const count = set.length - 1;
      // a face that draws them otherwise beside a space is not followed
      for (let k = 0; k < count; k++) if (own[k]?.id !== set[k + 1].id) return entry;
      const added = before.run.glyphs[rtl ? 0 : before.run.glyphs.length - 1].ax - set[0].ax;
      const glyphs = own.map((g, k) => {
        if (k >= count) return g;
        const { dx, dy } = set[k + 1];
        // one set at the pen is attached to nothing
        if (dx === g.dx && dy === g.dy && !rtl) return g;
        return { ...g, dx: dx + (rtl ? added : -added), dy };
      });
      if (rtl) glyphs.reverse();
      return { ...entry, run: { ...run, glyphs } };
    });
  }

  /**
   * Whether the letters that meet at an edge between two spans of a group
   * shape otherwise together than apart: their glyphs or their advances
   * change. Compared as a set and a sum, which holds in a right-to-left
   * pair as in a left-to-right one.
   */
  _meets(text, group, levels, shaping) {
    const first = group[0].start;
    const last = group[group.length - 1].end;
    for (let i = 1; i < group.length; i++) {
      const at = group[i].start;
      // the letters that meet across a character that is not seen, a word
      // joiner in a span of its own, are the ones beside it
      let from = codePointBefore(text, at);
      while (from > first && isDefaultIgnorable(text.codePointAt(from))) from = codePointBefore(text, from);
      let to = codePointAfter(text, at);
      while (to < last && isDefaultIgnorable(text.codePointAt(codePointBefore(text, to)))) to = codePointAfter(text, to);
      // Joiners at the edge give both letters the forms they have together, so
      // the two would seem to need nothing of each other. A font's rules for a
      // joining script may still go by the letters around, past the joiners.
      const unseen = isDefaultIgnorable(text.codePointAt(at)) || isDefaultIgnorable(text.codePointAt(codePointBefore(text, at)));
      if (unseen && JOINS.test(text.slice(from, to))) return true;
      if (this.fonts._meets(text.slice(from, to), at - from, shaping, normalizedLevels(levels, from, to))) return true;
    }
    return false;
  }

  /** `whole` for a text known to shape otherwise together (`_joinTokens`),
   *  whose spans are not asked whether they do. */
  _makeToken(text, start, end, levels, spanAt, required, whole = false) {
    const fragments = [];
    let width = 0;
    let pos = start;
    while (pos < end) {
      // The spans of the token shaped alike — a colour apart, say — are
      // shaped as one text and the glyphs shared out among them after, so
      // a word that crosses from one to the next keeps the kerning between
      // its letters there, and a script its joining, as a browser shapes
      // it: an opening quote an `::before` makes kerned with nothing, and
      // an Arabic word in two colours came apart into isolated letters.
      // A span marked `shapeApart` is shaped on its own, or apart from what
      // is on one side of it, as CSS breaks the shaping at an inline box's
      // margin, border or padding.
      const group = [];
      let shaping = null;
      for (let at = pos; at < end; ) {
        const next = spanAt(at);
        if (shaping && (next.shaping !== shaping || partsShaping(group[group.length - 1].span, next.span))) break;
        shaping = next.shaping;
        const fragEnd = Math.min(end, next.end);
        group.push({ span: next.span, start: at, end: fragEnd });
        at = fragEnd;
      }
      const groupEnd = group[group.length - 1].end;
      // Only where the letters either side of a span's edge shape otherwise
      // together than apart — a kerning pair, a joining script, a mark on
      // the letter before — is the word shaped whole: two letters are a
      // lookup the memo almost always holds, and a syntax-coloured line of
      // code, a span to a token, shaped each of its words afresh otherwise,
      // at twice the cost of the line.
      //
      // And with the letter across a soft hyphen in a script that joins: a
      // line may break there, but a word does not come apart at one, wrapped
      // or not (CSS Text 3, 5.1), where each side took the forms of a word.
      let pieces = null;
      const from = pos === start ? pos - joinedBefore(text, pos) : pos;
      const to = groupEnd === end ? groupEnd + joinedAfter(text, groupEnd) : groupEnd;
      const beside = from < pos || to > groupEnd;
      if (group.length > 1 || beside) {
        const joined = text.slice(pos, groupEnd);
        if (!HARD_BREAKS.test(joined)) {
          let one = null;
          if (beside) {
            const around = this.fonts._shapeCached(text.slice(from, to), shaping, normalizedLevels(levels, from, to));
            const edges = [];
            if (from < pos) edges.push(pos - from);
            if (to > groupEnd) edges.push(groupEnd - from);
            // no glyph is shared over a place the line may end
            one = splitShapedOnce(around, edges)?.[from < pos ? 1 : 0] ?? null;
          }
          if (!one && group.length > 1 && (whole || this._meets(text, group, levels, shaping))) {
            one = this.fonts._shapeCached(joined, shaping, normalizedLevels(levels, pos, groupEnd));
          }
          if (one && group.length > 1) {
            pieces = splitShapedOnce(
              one,
              group.slice(1).map((g) => g.start - pos),
              true
            );
          } else if (one) pieces = [one];
        }
      }
      for (let i = 0; i < group.length; i++) {
        const { span, start: fragStart, end: fragEnd } = group[i];
        // hard-break controls only terminate the line; never shape them
        const fragText = text.slice(fragStart, fragEnd).replace(HARD_BREAKS, '');
        if (fragText.length === 0) continue;
        const fragLevels = normalizedLevels(levels, fragStart, fragStart + fragText.length);
        const shaped = pieces ? pieces[i] : this.fonts._shapeCached(fragText, shaping, fragLevels);
        // the levels ride along so a later split can re-shape a piece at the
        // level it actually has, rather than assuming ltr
        const frag = { text: fragText, span, shaping, shaped, start: fragStart, levels: fragLevels };
        // a group shaped apart from the one before it for the spacing a
        // `kernAcross` span adds still kerns against it (`_kernBetween`)
        if (i === 0 && fragments.length) {
          const kern = this._kernBetween(text, fragments[fragments.length - 1], frag, levels);
          if (kern) {
            frag.kern = kern;
            width += kern;
          }
        }
        fragments.push(frag);
        width += shaped.width;
      }
      pos = groupEnd;
    }
    // trailing whitespace does not count against the container width, in
    // every span it runs back through: a fragment that is all white space
    // leaves the one before it to count too
    let wsWidth = 0;
    for (let i = fragments.length - 1; i >= 0; i--) {
      const frag = fragments[i];
      const m = TRAILING_WS.exec(frag.text);
      if (!m) break;
      // nearly always the one space after a word
      if (m[0] !== ' ' && m[0].includes('\t')) {
        wsWidth += endWidth(frag.shaped, m[0].length);
      } else {
        const spacing = Number.isFinite(frag.span.letterSpacing) ? frag.span.letterSpacing : 0;
        wsWidth += m[0].length * (frag.span.font.spaceAdvance(frag.span.size) + spacing);
      }
      if (m[0].length < frag.text.length) break;
    }
    // nor the spacing of a letter that has it only within a line
    if (wsWidth === 0 && fragments.length) wsWidth = endSpacing(fragments[fragments.length - 1].span);
    return { fragments, width, wsWidth, required, start, end };
  }

  /**
   * The ellipsis to append to a line that was cut short: `{ text, span,
   * shaped, width }`.
   *
   * Shaped in the style of the line's **logically trailing** span, so an
   * elided line ending in a large or bold word gets a matching ellipsis
   * rather than one in the paragraph's base style. That span is chosen
   * before the cut, not after: choosing it after would make the ellipsis
   * width depend on a cut that depends on the ellipsis width.
   *
   * U+2026 is not universal — a subsetted icon or maths face may well lack
   * it — so when neither the span's font nor any fallback covers it, three
   * periods stand in. Shaping the real character through a font that has no
   * glyph for it would draw a .notdef box, which is a worse way to say
   * "there is more text".
   */
  _elide(toks, baseSpan) {
    let span = baseSpan;
    for (let i = toks.length - 1; i >= 0; i--) {
      const frags = toks[i].fragments;
      if (frags.length) {
        span = frags[frags.length - 1].span;
        break;
      }
    }
    const covered =
      span.font.hasGlyph(0x2026) || this.fonts.fallbackFor(0x2026, span.family, span) !== null;
    const text = covered ? '…' : '...';
    const shaped = this.fonts._shapeCached(text, span, String(this.baseLevel));
    return { text, span, shaped, width: shaped.width };
  }

  /**
   * The hyphen a line shows where it wraps after `token`'s soft hyphen:
   * `{ text, span, shaped, width }`, in the style of the span the token
   * ends in. The span's own `hyphen` where it has one — CSS's
   * `hyphenate-character`, and nothing at all for an empty string — and
   * otherwise U+2010 where the span's font has it and a hyphen-minus where
   * it does not, as a browser picks one: a monospace face seldom has the
   * first, and a fallback's would be another width than its letters.
   */
  _hyphen(token) {
    const frags = token.fragments;
    const span = frags[frags.length - 1].span;
    const text = typeof span.hyphen === 'string' ? span.hyphen : span.font.hasGlyph(0x2010) ? '\u2010' : '-';
    if (!text) return { text, span, shaped: null, width: 0 };
    const shaped = this.fonts._shapeCached(text, span, String(this.baseLevel));
    return { text, span, shaped, width: shaped.width };
  }

  /**
   * The longest prefix of a line's tokens whose width fits `budget` — whole
   * tokens while they fit, then a grapheme-boundary cut into the first one
   * that does not.
   *
   * Cutting has to happen here rather than by slicing the text, because the
   * tail is re-shaped: kerning and ligatures across the cut change widths,
   * and in a mixed-direction line the visually-last run is not the logically
   * last one. Working in tokens keeps both facts inside the machinery that
   * already knows them.
   */
  _fitBefore(toks, budget) {
    const kept = [];
    let used = 0;
    for (const token of toks) {
      // trailing whitespace does not count against the budget, exactly as it
      // does not count during the greedy fill
      const kern = kept.length ? kernBefore(token) : 0;
      if (used + kern + token.width - token.wsWidth <= budget + FIT_SLACK) {
        kept.push(token);
        used += kern + token.width;
        continue;
      }
      const [head] = this._forceBreak(token, budget - used);
      if (head && head.fragments.length) kept.push(head);
      break;
    }
    return kept;
  }

  /**
   * A token's fragments with none holding a part of a glyph (`shareGlyph`):
   * each that does shaped on its own, since a line may end at any letter of
   * a word that is cut, and a ligature is drawn whole on one line.
   */
  _unshared(fragments) {
    if (!fragments.some((frag) => frag.shaped.shared)) return fragments;
    return fragments.map((frag) =>
      frag.shaped.shared
        ? { ...frag, shaped: this.fonts._shapeCached(frag.text, frag.shaping ?? frag.span, frag.levels) }
        : frag
    );
  }

  /**
   * The two sides of a cut inside a fragment of a script whose letters join,
   * shaped as though the word were whole (CSS Text 3, 5.1: a word broken at
   * no place of its own keeps its joining forms): each shaped alone, the
   * letter a line ended on took its final form and the next line's first its
   * initial one, as though two words. They are the whole's glyphs shared out,
   * or, where a ligature is over the cut, each side shaped against a joiner:
   * what makes one ligature of a joining script joins. `frag.word` is the
   * word a fragment was cut from, which its first letter may join to. Null
   * where neither can be had, and the sides are shaped apart.
   */
  _joinedCut(frag, shaping, cut) {
    if (cut >= frag.text.length) return [frag.shaped, null];
    const pieces = splitShapedOnce(frag.shaped, [cut]);
    if (pieces) return pieces;
    const { text, levels, start } = frag.word ?? frag;
    const from = frag.start - start;
    const at = from + cut;
    const shape = (str, key) => this.fonts._shapeCached(str, shaping, key);
    const each = levels.includes(',') ? levels.split(',') : null;
    const heads = splitShapedOnce(
      shape(text.slice(0, at) + JOINER, each ? [...each.slice(0, at), each[at - 1]].join(',') : levels),
      from > 0 ? [from, at] : [at]
    );
    const rests = splitShapedOnce(
      shape(JOINER + text.slice(at), each ? [each[at], ...each.slice(at)].join(',') : levels),
      [1]
    );
    return heads && rests ? [heads[from > 0 ? 1 : 0], rests[1]] : null;
  }

  // split an over-wide token at the widest cluster boundary that fits
  _forceBreak(token, maxWidth) {
    const headFrags = [];
    const fragments = this._unshared(token.fragments);
    let used = 0;
    for (let i = 0; i < fragments.length; i++) {
      const frag = fragments[i];
      // the kerning with the fragment before it, which a token's first has
      // none of: it starts a line
      const kern = i && frag.kern ? frag.kern : 0;
      if (used + kern + frag.shaped.width <= maxWidth + FIT_SLACK) {
        headFrags.push(frag);
        used += kern + frag.shaped.width;
        continue;
      }
      // shaped at the bidi level this text actually has: assuming level 0
      // here re-shapes an rtl word as ltr, which lays its glyphs out
      // backwards and hands reorderRuns an even level that stops it from
      // being reordered at all
      const shaping = frag.shaping ?? frag.span;
      const shape = (text, from, to) =>
        this.fonts._shapeCached(text, shaping, sliceLevels(frag.levels, from, to));
      // a word of a script that joins keeps the forms it had whole, either
      // side of the cut (`_joinedCut`)
      const joins = JOINS.test(frag.text);
      const headTo = (to) =>
        (joins && this._joinedCut(frag, shaping, to)?.[0]) || shape(frag.text.slice(0, to), 0, to);
      let best = null;
      // Graphemes rather than code points: cutting between a base character
      // and its combining mark, or inside an emoji ZWJ sequence, leaves a
      // dotted circle or a pair of half-emoji on the two sides of the break.
      const lead = firstGrapheme(frag.text);
      if (used + kern + shape(lead, 0, lead.length).width <= maxWidth + FIT_SLACK) {
        // binary search the longest grapheme prefix of this fragment that fits
        const cps = graphemes(frag.text);
        let lo = 0;
        let hi = cps.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const prefix = cps.slice(0, mid + 1).join('');
          const shaped = headTo(prefix.length);
          if (used + kern + shaped.width <= maxWidth + FIT_SLACK) {
            best = { len: prefix.length, shaped, text: prefix };
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
      } else if (!headFrags.length) {
        // Not even its first cluster fits, so nothing of the token does: the
        // caller lets it overflow whole. That is every word at width 0, where
        // a layout is asked for the narrowest it can be, and the search found
        // it out by segmenting the whole word and shaping a dozen prefixes of
        // it, each a word the memo had never seen.
        return [null, token];
      }
      if (best) {
        headFrags.push({
          text: best.text,
          span: frag.span,
          shaping,
          shaped: best.shaped,
          start: frag.start,
          levels: sliceLevels(frag.levels, 0, best.len),
          ...(kern ? { kern } : null)
        });
      }

      const restFrags = [];
      const cut = best ? best.len : 0;
      const restText = frag.text.slice(cut);
      if (restText) {
        const restLevels = sliceLevels(frag.levels, cut, frag.text.length);
        restFrags.push({
          text: restText,
          span: frag.span,
          shaping,
          shaped:
            (joins && cut > 0 && this._joinedCut(frag, shaping, cut)?.[1]) ||
            this.fonts._shapeCached(restText, shaping, restLevels),
          start: frag.start + cut,
          levels: restLevels,
          ...(joins ? { word: frag.word ?? frag } : null)
        });
      }
      restFrags.push(...fragments.slice(i + 1));
      const sum = (frags) => frags.reduce((w, f, j) => w + f.shaped.width + (j && f.kern ? f.kern : 0), 0);
      const splitAt = restFrags.length ? restFrags[0].start : token.end;
      const head = headFrags.length
        ? { fragments: headFrags, width: sum(headFrags), wsWidth: 0, required: false, start: token.start, end: splitAt }
        : null;
      const rest = {
        fragments: restFrags,
        width: sum(restFrags),
        wsWidth: token.wsWidth,
        required: token.required,
        start: splitAt,
        end: token.end
      };
      return [head, rest];
    }
    // everything fit after all (float rounding): no split needed
    return [
      { ...token, required: false },
      { fragments: [], width: 0, wsWidth: 0, required: token.required, start: token.end, end: token.end }
    ];
  }

  /**
   * Draw onto a 2d context at (x, y) = top-left of the layout box, in the
   * context's **user space**: the current transform applies to the origin,
   * the same way it applies to `fillText`, `fillRect` and `drawImage`, so a
   * paragraph drawn into a translated context lands where the rest of the
   * drawing does (issue #280). The glyphs themselves are not rotated or
   * scaled by it — set the span size instead.
   *
   * Span `color`s override the context fillStyle; consecutive same-color
   * runs are batched into single CompositeGlyphs requests.
   *
   * `caretPosition`/`indexAt` and the line/run geometry speak the same
   * layout-relative coordinates as the (x, y) here, so hit testing stays
   * `layout.indexAt(px - x, py - y)` — with (px, py) in user space too,
   * which for a pointer event under a transformed context means undoing
   * `ctx.getTransform()` first.
   */
  draw(ctx, x = 0, y = 0) {
    const app = ctx.window.app;
    const Render = app.display.Render;
    // The context's composite op, as `fillText` takes it. A context that is
    // not ntk's has none to give, and its text goes source-over.
    const op = ctx._op?.() ?? Render.PictOp.Over;
    // One batch for the whole layout, not one per line: every positioned
    // run carries its own absolute baseline, so a uniformly coloured
    // paragraph becomes a single glyph composite instead of one per line.
    // Only a colour change forces a flush.
    let batch = [];
    let batchColor;
    const flush = () => {
      if (batch.length === 0) return;
      const src = batchColor ? ctx._stylePicture(batchColor) : ctx._backgroundPicture;
      // via the context so the clip and the transform are applied
      // (drawGlyphRuns composites straight onto the picture and can see
      // neither)
      if (typeof ctx.drawGlyphs === 'function') {
        ctx.drawGlyphs(op, src, batch);
      } else {
        drawGlyphRuns(app, op, src.id, ctx.picture.id, batch);
      }
      batch = [];
    };
    // Only the lines the context can show. A layout taller than the view it
    // is drawn in — a code block of twenty thousand lines in a scroll pane —
    // built every line's glyphs, sent them, and had the server clip them
    // away, on every paint. A line is skipped when its box, grown by its
    // height and its font's extent again on either side for ink that
    // overhangs the box, is outside the rows the clip lets through: nothing
    // of it could have landed on a pixel.
    const rows = visibleRows(ctx, y, op);
    for (const line of this.lines) {
      if (rows) {
        const reach = line.height + line.ascent + line.descent;
        if (line.y + line.height + reach < rows.top) continue;
        if (line.y - reach > rows.bottom) continue;
      }
      for (const r of line.runs) {
        const color = r.span.color;
        if (batch.length && color !== batchColor) flush();
        batchColor = color;
        batch.push({
          run: r.run,
          x: x + line.x + r.x,
          y: y + line.baseline,
          // per run, because it is a span property: one paragraph may hold
          // a display word that wants exact positions and body text that
          // wants its glyph cache. `drawGlyphRuns` already partitions.
          textRendering: r.span.textRendering,
          // as its colour is: what a colour font's layers are painted in
          palette: r.span.palette
        });
      }
    }
    flush();
    ctx._markDirty();
    return this;
  }

  /**
   * How much of each pixel the glyphs cover, one byte a pixel, without
   * drawing them anywhere — for text that is drawn where a 2d context is
   * not: a GL surface's label atlas, a distance field (react-x11#673).
   *
   * The raster is the layout box in whole pixels with `pad` pixels round it
   * (`width` × `height` bytes, row-major), and the layout's origin — the
   * (x, y) of `draw(ctx, x, y)` — is at (pad, pad). Every glyph's outline is
   * placed where the shaped runs put it, unrounded, and the whole layout is
   * filled once, nonzero, so overlapping glyphs cover a pixel once: the
   * outlines' own coverage, unhinted, which is what a raster that will be
   * scaled wants. Nothing is uploaded and nothing is read back.
   *
   * @param {{ pad?: number }} [options]
   * @returns {{ width: number, height: number, data: Uint8Array } | null}
   */
  coverage({ pad = 0 } = {}) {
    const p = pad > 0 ? Math.ceil(pad) : 0;
    const width = Math.ceil(this.width) + p * 2;
    const height = Math.ceil(this.height) + p * 2;
    if (!(width > 0 && height > 0)) return null;
    const polys = [];
    for (const line of this.lines) {
      for (const r of line.runs) {
        const { font, size, glyphs } = r.run;
        let cursor = p + line.x + r.x;
        const baseline = p + line.baseline;
        for (const g of glyphs) {
          const gx = cursor + g.dx;
          const gy = baseline - g.dy;
          cursor += g.ax;
          // a colour glyph covers what its layers do
          for (const { id } of font.colorGlyphs?.bases.get(g.id) ?? [g]) {
            for (const poly of font.outline(id, size)) {
              const placed = new Float64Array(poly.length);
              for (let i = 0; i < poly.length; i += 2) {
                placed[i] = poly[i] + gx;
                placed[i + 1] = poly[i + 1] + gy;
              }
              polys.push(placed);
            }
          }
        }
      }
    }
    const data = new Uint8Array(width * height);
    if (polys.length > 0) rasterizePolys(polys, width, height, 'nonzero', { out: data });
    return { width, height, data };
  }

  // ---- caret positioning / hit testing ----------------------------------
  //
  // Both methods speak logical **code-point** indices (what you get from
  // `Array.from(text)` / caret arithmetic on code points), converted
  // internally to the code-unit ranges the shaped runs carry.
  //
  // Conventions (v1):
  // - Direction boundaries: a single caret, placed at the trailing edge of
  //   the character logically before the index (the run containing the
  //   previous character wins). At a line start the leading edge of the
  //   run containing the index is used. Indices on both sides of a
  //   direction boundary may therefore map to the same visual x.
  // - Ligature/cluster interior indices interpolate proportionally (by
  //   code-point count) across the cluster's advance.
  // - An index just after a hard break belongs to the next line; the index
  //   of the break character itself sits at the end of its line. An index
  //   at a soft wrap boundary belongs to the start of the wrapped line.
  // - Trailing whitespace stripped from a line end still advances the
  //   caret, extending past the line edge on the paragraph-direction side.

  /** lazy code-point index -> code-unit offset table (n + 1 entries) */
  _offsets() {
    if (!this._cpOffsets) {
      const offs = [];
      let cu = 0;
      for (const ch of this._text) {
        offs.push(cu);
        cu += ch.length;
      }
      offs.push(cu);
      this._cpOffsets = offs;
    }
    return this._cpOffsets;
  }

  /** code-unit offset -> code-point index (binary search) */
  _cpOf(cu) {
    const offs = this._offsets();
    let lo = 0;
    let hi = offs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (offs[mid] <= cu) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /**
   * Visual caret geometry for a logical code-point index in
   * `[0, codePointCount]` (out-of-range indices clamp).
   *
   * @returns {{ x, y, height, line }} `x` is the caret's visual x within
   *   the layout box (alignment included), `y` the top of the **glyphs**,
   *   `height` = ascent + descent, `line` the line index.
   *
   * `y` tracks the text rather than the line box, so a caret drawn from it
   * stays locked to the glyphs whatever the leading. For a full-height
   * selection band instead, the line box is `line.y` to `line.y +
   * line.height`.
   */
  caretPosition(index) {
    const offs = this._offsets();
    const n = offs.length - 1;
    const i = Math.max(0, Math.min(Math.floor(index), n));
    const cu = offs[i];
    let li = 0;
    for (let l = this.lines.length - 1; l >= 0; l--) {
      if (cu >= this.lines[l].start) {
        li = l;
        break;
      }
    }
    const line = this.lines[li];
    return {
      x: this._caretXInLine(line, cu),
      y: line.baseline - line.ascent,
      height: line.ascent + line.descent,
      line: li
    };
  }

  /**
   * Hit test: the logical code-point index of the caret boundary closest
   * to layout-box coordinates (x, y). Picks the line by y (clamping above
   * the first / below the last line), then the nearest boundary by x in
   * visual order — a click past the midpoint of a cluster snaps to its far
   * edge. Inverse of `caretPosition` up to bidi boundary ambiguity.
   */
  indexAt(x, y) {
    const lines = this.lines;
    if (lines.length === 0) return 0;
    let li = lines.length - 1;
    for (let l = 0; l < lines.length; l++) {
      const bottom = l + 1 < lines.length ? lines[l + 1].y : Infinity;
      if (y < bottom) {
        li = l;
        break;
      }
    }
    const line = lines[li];
    const lx = x - line.x;
    const t = line._trailing;
    const rightSide = !(this.baseLevel & 1);
    if (t && (rightSide ? lx > line.width : lx < 0)) {
      // in the stripped trailing-whitespace zone past the line edge
      const dist = rightSide ? lx - line.width : -lx;
      let pos = t.start;
      let edge = 0;
      for (const g of t.glyphs) {
        if (dist < edge + g.ax / 2) return this._cpOf(pos);
        edge += g.ax;
        pos += g.len;
      }
      return this._cpOf(pos);
    }
    if (line.runs.length === 0) return this._cpOf(line.start);
    const cx = Math.max(0, Math.min(lx, line.width));
    let target = line.runs[line.runs.length - 1];
    for (const r of line.runs) {
      if (cx <= r.x + r.width) {
        target = r;
        break;
      }
    }
    // the ellipsis stands for text that is not displayed, so anywhere on it
    // is the end of what is: it has no indices of its own to land in. Nor
    // has the hyphen a line shows where it wraps at a soft one
    if (target.ellipsis || target.hyphen) return this._cpOf(line._contentEnd);
    return this._cpOf(this._runIndexAt(target, cx));
  }

  /** caret x (layout-box coords) for an absolute code-unit offset on `line` */
  _caretXInLine(line, cu) {
    const t = line._trailing;
    if (t && cu > t.start) {
      // inside (or past) the stripped trailing whitespace: extend beyond
      // the visual line edge on the paragraph-direction side
      let adv = 0;
      let pos = t.start;
      for (const g of t.glyphs) {
        if (cu >= pos + g.len) {
          adv += g.ax;
          pos += g.len;
        } else {
          if (cu > pos) adv += (g.ax * (cu - pos)) / g.len;
          break;
        }
      }
      return this.baseLevel & 1 ? line.x - adv : line.x + line.width + adv;
    }
    if (line.runs.length === 0) return line.x;
    const cc = Math.min(cu, line._contentEnd);
    // previous-character rule: the run containing the char before the index
    let target = null;
    if (cc > line.start) {
      for (const r of line.runs) {
        if (r.start < cc && cc <= r.end) {
          target = r;
          break;
        }
      }
    }
    if (!target) {
      for (const r of line.runs) {
        if (r.start <= cc && cc < r.end) {
          target = r;
          break;
        }
      }
    }
    if (!target) target = line.runs[this.baseLevel & 1 ? line.runs.length - 1 : 0];
    return line.x + this._boundaryX(target, cc);
  }

  /** x of logical boundary `cu` within a positioned line run (run-local + run.x) */
  _boundaryX(lineRun, cu) {
    const { run, start, end } = lineRun;
    let x = lineRun.x;
    if (run.direction === 'rtl') {
      // glyphs stored in visual order; leftmost glyph is logically last
      let pos = end;
      for (const g of unseenApart(run.glyphs, true)) {
        const len = cuLength(g.codePoints);
        if (len === 0) {
          x += g.ax;
          continue;
        }
        if (cu >= pos) return x;
        if (cu > pos - len) {
          // fraction of the cluster left of the caret = its letters after cu
          const letters = lettersOf(g.codePoints);
          let k = 0;
          let c = pos;
          for (let j = letters.length - 1; j >= 0; j--) {
            if (c - letters[j] < cu) break;
            c -= letters[j];
            k++;
          }
          return x + (g.ax * k) / letters.length;
        }
        pos -= len;
        x += g.ax;
      }
      return x;
    }
    let pos = start;
    for (const g of caretClusters(unseenApart(run.glyphs, false))) {
      const len = cuLength(g.codePoints);
      if (len === 0) {
        x += g.ax;
        continue;
      }
      if (cu <= pos) return x;
      if (cu < pos + len) {
        const letters = lettersOf(g.codePoints);
        let k = 0;
        let c = pos;
        // one inside a letter and its marks is after them, either way round
        for (const l of letters) {
          if (c >= cu) break;
          c += l;
          k++;
        }
        return x + (g.ax * k) / letters.length;
      }
      pos += len;
      x += g.ax;
    }
    return x;
  }

  /** nearest caret boundary (code units) to line-local x within a line run */
  _runIndexAt(lineRun, lx) {
    const { run, start, end } = lineRun;
    const rtl = run.direction === 'rtl';
    let pos = rtl ? end : start;
    let gx = lineRun.x;
    const glyphs = unseenApart(run.glyphs, rtl);
    for (const g of rtl ? glyphs : caretClusters(glyphs)) {
      const len = cuLength(g.codePoints);
      if (len === 0 || g.ax <= 0) {
        gx += g.ax;
        if (g.ax <= 0) pos += rtl ? -len : len;
        continue;
      }
      if (lx <= gx + g.ax) {
        const letters = lettersOf(g.codePoints);
        let k = Math.round(((lx - gx) / g.ax) * letters.length);
        k = Math.max(0, Math.min(k, letters.length));
        // move k letters into the cluster from its left edge
        let c = pos;
        if (rtl) {
          for (let j = letters.length - 1; j >= letters.length - k; j--) c -= letters[j];
        } else {
          for (let j = 0; j < k; j++) c += letters[j];
        }
        return c;
      }
      pos += rtl ? -len : len;
      gx += g.ax;
    }
    return pos;
  }
}

/** The letters a glyph stands for, each by its UTF-16 length: what a caret
 *  goes between. The two of an `fi`, and the one of an `é`, whose mark is
 *  never apart from it however it was written. */
function lettersOf(codePoints) {
  const letters = [];
  for (const cp of codePoints) {
    const units = cp > 0xffff ? 2 : 1;
    if (letters.length && isMark(cp)) letters[letters.length - 1] += units;
    else letters.push(units);
  }
  return letters;
}

// UTF-16 length of a glyph cluster's codePoints array
function cuLength(codePoints) {
  let len = 0;
  for (const cp of codePoints) len += cp > 0xffff ? 2 : 1;
  return len;
}

/** The spacing after a span's letters that a line ending in one leaves off:
 *  a `withinLine` span's, and 0 for any other. */
function endSpacing(span) {
  return span.withinLine && Number.isFinite(span.letterSpacing) ? span.letterSpacing : 0;
}

/** Takes the spacing within a line (`endSpacing`) off the last letter of one,
 *  in place, its run made anew, since a shaped run is the paragraph's.
 *  Answers whether there was any. */
function dropEndSpacing(entries) {
  const last = entries[entries.length - 1];
  const spacing = last ? endSpacing(last.span) : 0;
  if (!spacing) return false;
  const { run } = last;
  const glyphs = [...run.glyphs];
  const rtl = run.direction === 'rtl';
  // the last in logical order that has an advance, which a mark has none of
  let i = rtl ? 0 : glyphs.length - 1;
  while (glyphs[i] && !glyphs[i].ax) i += rtl ? 1 : -1;
  if (!glyphs[i]) return false;
  glyphs[i] = { ...glyphs[i], ax: glyphs[i].ax - spacing };
  entries[entries.length - 1] = { ...last, run: { ...run, glyphs, width: run.width - spacing } };
  return true;
}

// Drop trailing whitespace glyphs from the logical end of a line.
// Shaped runs are shared via the shaping cache — clone instead of mutating.
// Returns what was stripped — `{ start, glyphs: [{ ax, len }] }` in logical
// order (absolute code-unit start, per-glyph advance and code-unit length) —
// so caret positioning can still walk through trailing spaces, or null when
// nothing was stripped. Adjusts the surviving entries' logical `end`.
//
// A character with no glyph of its own is shaped as a space of no advance
// (fontkit hides a default ignorable so), which is no white space: a
// zero-width space after a space is where the line ends, and the space
// before it is in the line, as every browser has it. So a glyph is stripped
// only where `text` has a space or a tab for it, or a bidi control, which
// white space is found through as though it were not there (CSS Text 3,
// 4.1.1): an isolate's end after a space leaves the space hanging.
function stripTrailingWhitespace(entries, text) {
  const stripped = [];
  let strippedStart = null;
  const result = () => (stripped.length ? { start: strippedStart, glyphs: stripped } : null);
  for (let i = entries.length - 1; i >= 0; i--) {
    const run = entries[i].run;
    // rtl runs store glyphs in visual order: their logical end is index 0
    const fromFront = run.direction === 'rtl';
    let count = 0;
    let wsWidth = 0;
    // the code unit a glyph at the logical end stands for
    let at = entries[i].end - 1;
    // the soft hyphen a line wraps at is no content of it, which its
    // hyphen stands for at the end, but it is no white space either: what
    // is before it stays in the line, as Chromium and WebKit keep it
    let last = false;
    while (count < run.glyphs.length && !last) {
      const g = run.glyphs[fromFront ? count : run.glyphs.length - 1 - count];
      if (!isWsGlyph(g)) break;
      const cu = text.charCodeAt(at);
      if (cu === SOFT_HYPHEN && stripped.length === 0 && count === 0) last = true;
      else if (!hangs(cu)) break;
      at -= cuLength(g.codePoints);
      count++;
      wsWidth += g.ax;
    }
    if (count === 0) return result();
    // stripped glyphs in logical order (rtl glyph storage is reversed)
    const tail = fromFront
      ? run.glyphs.slice(0, count).reverse()
      : run.glyphs.slice(run.glyphs.length - count);
    let cuStripped = 0;
    const info = tail.map((g) => {
      const len = cuLength(g.codePoints);
      cuStripped += len;
      return { ax: g.ax, len };
    });
    stripped.unshift(...info);
    strippedStart = entries[i].end - cuStripped;
    if (count === run.glyphs.length) {
      entries.splice(i, 1);
      if (last) return result();
      continue;
    }
    entries[i] = {
      ...entries[i],
      // its kerning with what came after it went with its last letter
      kernAfter: 0,
      end: entries[i].end - cuStripped,
      run: {
        ...run,
        glyphs: fromFront ? run.glyphs.slice(count) : run.glyphs.slice(0, -count),
        width: run.width - wsWidth
      }
    };
    return result();
  }
  return result();
}

/** How wide the last `units` code units of a shaped text are set: the glyphs
 *  of its trailing white space, by their own advances, which is what a line
 *  that ends there leaves out (`stripTrailingWhitespace`). A tab is as wide
 *  as the face's glyph for one, or a space where it has none; taken for a
 *  space, a wider one counted against the word before it. */
function endWidth(shaped, units) {
  let width = 0;
  for (let i = shaped.runs.length - 1; i >= 0; i--) {
    const { glyphs, direction } = shaped.runs[i];
    // a right-to-left run's glyphs are in visual order, its end first
    const rtl = direction === 'rtl';
    for (let j = 0; j < glyphs.length; j++) {
      if (units <= 0) return width;
      const g = glyphs[rtl ? j : glyphs.length - 1 - j];
      units -= cuLength(g.codePoints);
      // a glyph the white space shares with a letter does not hang
      if (units < 0) return width;
      width += g.ax;
    }
  }
  return width;
}

// The levels key for a code-unit slice of a fragment. A uniform key covers
// any slice of itself; a per-character one has to be cut to match.
/**
 * A shaped text (`shapeText`) cut at `cuts` — code-unit offsets inside it,
 * ascending — into as many shaped texts, each of its own piece of the text
 * with its runs and their glyphs. A glyph keeps the advance shaping gave
 * it, so the kerning between the last letter before a cut and the first
 * after it stays with the first piece. Null where a cut falls inside what
 * a glyph was made from — a ligature, or a letter and its marks set as one
 * — unless `share` is true, for pieces that are drawn side by side: the
 * glyph is then the piece's it starts in, which draws all of it, as
 * browsers do, and its advance is shared out by the letters each piece has
 * of it (`shareGlyph`). A right-to-left run's glyphs are in visual order,
 * and are walked from their end.
 */
/** `splitShaped`, kept per shaped text and cut, since a shaped text is the
 *  memo's and never changes, and a word a paragraph lays out again is cut
 *  the same way. */
const SPLITS = new WeakMap();
function splitShapedOnce(shaped, cuts, share = false) {
  const key = share ? `${cuts.join(',')}|` : cuts.join(',');
  let byCut = SPLITS.get(shaped);
  if (!byCut) {
    byCut = new Map();
    SPLITS.set(shaped, byCut);
  }
  if (byCut.has(key)) return byCut.get(key);
  const pieces = splitShaped(shaped, cuts, share);
  byCut.set(key, pieces);
  return pieces;
}

function splitShaped(shaped, cuts, share) {
  const bounds = [0, ...cuts, shaped.text.length];
  const pieces = cuts.concat(shaped.text.length).map((to, i) => ({
    text: shaped.text.slice(bounds[i], to),
    width: 0,
    baseLevel: shaped.baseLevel,
    runs: []
  }));
  for (const run of shaped.runs) {
    const rtl = (run.level & 1) === 1;
    const logical = rtl ? [...run.glyphs].reverse() : run.glyphs;
    let piece = 0;
    while (bounds[piece + 1] <= run.start) piece++;
    let at = run.start;
    let from = at;
    let glyphs = [];
    const close = () => {
      if (at === from && glyphs.length === 0) return;
      const offset = bounds[piece];
      let width = 0;
      for (const g of glyphs) width += g.ax;
      pieces[piece].runs.push({
        ...run,
        glyphs: rtl ? glyphs.reverse() : glyphs,
        width,
        text: shaped.text.slice(from, at),
        start: from - offset,
        end: at - offset
      });
      pieces[piece].width += width;
    };
    for (const g of logical) {
      let units = 0;
      for (const cp of g.codePoints ?? []) units += cp > 0xffff ? 2 : 1;
      if (units > 0 && at >= bounds[piece + 1]) {
        close();
        while (at >= bounds[piece + 1]) piece++;
        from = at;
        glyphs = [];
      }
      if (at + units <= bounds[piece + 1]) {
        glyphs.push(g);
        at += units;
        continue;
      }
      if (!share) return null;
      const end = at + units;
      const inside = bounds.filter((bound) => bound > at && bound < end);
      const shares = shareGlyph(g, run.font, shaped.text, [at, ...inside, end], rtl);
      if (!shares) return null;
      for (let i = 0; i < shares.length; i++) {
        if (i > 0) {
          close();
          piece++;
          from = at;
          glyphs = [];
        }
        // what a line may not come between (`_unshared`)
        pieces[piece].shared = true;
        glyphs.push(shares[i]);
        at = inside[i] ?? end;
      }
    }
    if (at !== run.end) return null;
    close();
  }
  return pieces;
}

/**
 * A glyph made from the text between `bounds`, shared out among the pieces
 * its inner bounds cut that text into: the glyph itself with the first
 * one's part of its advance, and a blank with each other's. A part is by
 * the grapheme clusters that start in it, so a mark apart from its letter
 * takes none. Null where the face has no blank.
 */
function shareGlyph(g, font, text, bounds, rtl) {
  const blank = font.glyphIdFor?.(0x20) ?? null;
  if (blank === null) return null;
  const count = bounds.length - 1;
  const starts = new Array(count).fill(0);
  let at = bounds[0];
  for (const cluster of graphemes(text.slice(at, bounds[count]))) {
    let i = 0;
    while (at >= bounds[i + 1]) i++;
    starts[i]++;
    at += cluster.length;
  }
  const total = starts.reduce((sum, n) => sum + n, 0);
  return starts.map((n, i) => {
    const ax = (g.ax * n) / total;
    const codePoints = Array.from(text.slice(bounds[i], bounds[i + 1]), (c) => c.codePointAt(0));
    if (i > 0) return { id: blank, ax, dx: 0, dy: 0, codePoints };
    // a right-to-left glyph is drawn from its left, which is where the last
    // piece's part of it starts
    return { ...g, ax, dx: rtl ? g.dx - (g.ax - ax) : g.dx, codePoints };
  });
}

/** Whether the letters of one span are shaped apart from those of the one
 *  after it, whatever the two are alike in (`shapeApart`). */
function partsShaping(before, after) {
  const end = before.shapeApart;
  const start = after.shapeApart;
  return (!!end && end !== 'before') || (!!start && start !== 'after');
}

function sliceLevels(key, start, end) {
  if (key === undefined) return '0';
  if (!key.includes(',')) return key;
  return key.split(',').slice(start, end).join(',');
}

/**
 * The rows of a layout drawn at `y` that the context can show — its clip's
 * box, or the whole surface with no clip — in the layout's own coordinates.
 * Null where that cannot be said, and the whole layout is drawn: a context
 * that is not ntk's, a transform that is more than a translation, a
 * shadow, which lands where the text is not, or an `op` like `copy` that
 * clears the box round all the glyphs drawn — a line the clip hides still
 * widens that box along the rows it does not hide.
 */
function visibleRows(ctx, y, op) {
  if (typeof ctx.drawGlyphs !== 'function') return null;
  if (typeof ctx._clipExtents !== 'function') return null;
  if (typeof ctx._maskBounded === 'function' && !ctx._maskBounded(op)) return null;
  const m = ctx._m;
  if (!m || m[0] !== 1 || m[1] !== 0 || m[2] !== 0 || m[3] !== 1) return null;
  if (typeof ctx._shadowed !== 'function' || ctx._shadowed()) return null;
  const height = ctx.height;
  if (!(height > 0)) return null;
  // the clip's extents skip a region clip, so they are never smaller than
  // what the server lets through
  const box = ctx._clipExtents() ?? { y: 0, h: height };
  const top = box.y - (y + m[5]);
  return { top, bottom: top + box.h };
}

/**
 * How many distinct styles one layout shares shaping styles among. Past it a
 * span is shaped with a style of its own, as every span once was, rather
 * than the search growing with the document.
 */
const MAX_SHAPING_STYLES = 16;

/**
 * What the letters either side of fragments `a` and `b` are shaped with as
 * a pair: the style both were shaped with, or where the two differ in
 * their letter spacing alone and one is a `kernAcross` span's, the spaced
 * one — spacing is in addition to kerning, and a pair with spacing between
 * it takes no optional ligature (CSS Text 3, 7.2). None otherwise: an
 * element's own letter spacing is a change of formatting a browser breaks
 * the shaping at.
 */
/**
 * The shaping a pair's kern is asked under: spaced by one pixel where it is
 * spaced at all. How far spacing sets two letters apart is no part of the
 * kern they make — it is added to every glyph's advance (`spaceGlyphs`), to
 * the pair shaped whole and to each half alike, and drops out of
 * `_kernAcross`'s difference — but whether they are spaced is, since
 * spacing turns optional ligatures off. A justified line spaces each of its
 * spaces by its own share, and a share is new at each line and each width,
 * so the kern memo, keyed by the shaping's spacing, missed at every pair of
 * every justified line laid out at a new width, and shaped three strings
 * for each: most of what laying out a justified paragraph beside a float
 * cost at each step of a resize.
 */
function spacedByOne(shaping) {
  if (!shaping.letterSpacing || shaping.letterSpacing === 1) return shaping;
  let one = SPACED_BY_ONE.get(shaping);
  if (!one) SPACED_BY_ONE.set(shaping, (one = { ...shaping, letterSpacing: 1 }));
  return one;
}

const SPACED_BY_ONE = new WeakMap();

function pairShaping(fa, fb) {
  const a = fa.shaping;
  const b = fb.shaping;
  if (a === b) return a;
  if (!fa.span.kernAcross && !fb.span.kernAcross) return null;
  if (
    a.given !== b.given ||
    a.font !== b.font ||
    a.family !== b.family ||
    a.size !== b.size ||
    a.weight !== b.weight ||
    a.style !== b.style ||
    a.variations !== b.variations ||
    a.opticalSize !== b.opticalSize ||
    a.opticalSizing !== b.opticalSizing ||
    a.features !== b.features ||
    a.language !== b.language
  ) {
    return null;
  }
  return a.letterSpacing ? a : b;
}

/**
 * The style `span` is shaped with: one already made for a span whose every
 * property shaping reads is the same (`===`), or a new one. Its font is the
 * one the span or the layout named (`given`), else the one its family
 * matches, looked up once for all the spans that share it. What shaping
 * reads is what `shapeText`, `fallbackFor` and the memo key read: the face
 * and what picks it, the size, features, language and spacing, and whether
 * private-use characters fall back.
 */
function shapingStyleOf(known, span, given, fonts) {
  for (let i = 0; i < known.length; i++) {
    const k = known[i];
    if (
      k.given === given &&
      k.family === span.family &&
      k.size === span.size &&
      k.weight === span.weight &&
      k.style === span.style &&
      k.variations === span.variations &&
      k.opticalSize === span.opticalSize &&
      k.opticalSizing === span.opticalSizing &&
      k.features === span.features &&
      k.language === span.language &&
      k.letterSpacing === span.letterSpacing &&
      k.privateUseFallback === span.privateUseFallback
    ) {
      return k;
    }
  }
  const k = {
    given,
    font: given ?? fonts.match(span.family, span),
    family: span.family,
    size: span.size,
    weight: span.weight,
    style: span.style,
    variations: span.variations,
    opticalSize: span.opticalSize,
    opticalSizing: span.opticalSizing,
    features: span.features,
    language: span.language,
    letterSpacing: span.letterSpacing,
    privateUseFallback: span.privateUseFallback
  };
  if (known.length < MAX_SHAPING_STYLES) known.push(k);
  return k;
}

/** A span list's text, joined (`_firstLines`). */
function contentText(spans) {
  let text = '';
  for (const span of spans) text += String(span.text ?? '');
  return text;
}

/** The first `length` code units of a layout's content: a string, or the
 *  spans that hold them, the last cut short (`_firstLines`). */
function cutContent(content, length) {
  if (typeof content === 'string') return content.slice(0, length);
  const out = [];
  let at = 0;
  for (const span of content) {
    if (at >= length) break;
    const text = String(span.text ?? '');
    out.push(at + text.length <= length ? span : { ...span, text: text.slice(0, length - at) });
    at += text.length;
  }
  return out;
}

/** The smallest size any of a layout's text is set at, for a guess at how
 *  much of it a line takes (`_firstLines`). */
function smallestSize(content, style) {
  const base = style.size ?? 16;
  if (typeof content === 'string') return base > 0 ? base : 16;
  let least = Infinity;
  for (const span of content) {
    const size = span.size ?? base;
    if (size > 0 && size < least) least = size;
  }
  return least < Infinity ? least : 16;
}
