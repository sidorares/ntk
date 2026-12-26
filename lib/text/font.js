// Must stay above fontkit, whose import loads brotli's decoder: this keeps
// the decoder's static dictionary from loading with it (see the module).
import './brotlidictionary.js';
import { builtin } from '../builtin.js';
import { flatten, rasterizePath } from '../rasterize.js';
// the windowkit fork's build, which ntk carries (scripts/vendor-fontkit.mjs)
import * as fontkit from '../vendor/fontkit.js';
import { heedFeat } from './aat.js';
import { NO_ANCHOR, tolerateAnchors, watchAnchors } from './anchors.js';
import { instanceOf } from './avar.js';
import { plainOutlines, readColorGlyphs } from './colorglyphs.js';
import { marksCover, standInMarks } from './marks.js';
import { mendPairDevices } from './pairdevices.js';
import { pairGlyphs, pairsCover } from './pairs.js';
import { composeFor } from './precomposed.js';
import { sfntOf } from './sfnt.js';
import { glyphsAfterSpace } from './spaces.js';
import { opened, useNativeBrotli } from './woff2.js';

// a WOFF2 decompresses with the runtime's Brotli where it has one (see the module)
useNativeBrotli(fontkit);

// Axis coordinates are rounded to this many decimals before anything is
// instantiated or cached. Every distinct coordinate is a font in its own
// right — its own rasterized glyphs, its own server-side glyphset — so the
// precision of the number that reaches here is the precision of the cache,
// and a slider handing over 459.9999999997 must not mint a face that
// 460 will never hit again. Two decimals is far finer than any axis is
// perceptible at, and makes the coordinate that reaches fontkit and the
// coordinate in the key the same number by construction.
const AXIS_DECIMALS = 2;
// On an axis a few units long, from 0 to 1 say, two decimals are steps to be
// seen: a hundredth of it, where they are 90,000th parts of a weight's.
const SHORT_AXIS = 10;
const SHORT_AXIS_DECIMALS = 4;
const round = (v, { min, max }) =>
  Number(v.toFixed(max - min < SHORT_AXIS ? SHORT_AXIS_DECIMALS : AXIS_DECIMALS));

// Instances kept per base font. Reached only by an app driving an axis
// continuously — an animation, a drag — where the tail is cold by
// definition; a design system's handful of weights never approaches it.
// Server-side glyph pages have their own byte budget (text/glyphs.js), and
// evicting a Font here does not strand them: the key is derived from the
// coordinates, so re-instantiating the same point produces the same key and
// finds the same page.
const MAX_INSTANCES = 64;

/**
 * Clamp `settings` into a font's design space: drop axes it does not have,
 * clamp the rest to their range, round, and drop anything left sitting on
 * its own default (the base font already *is* the default instance).
 *
 * @returns {object|null} the coordinates to instantiate, or null for "this
 *   font already is that instance"
 */
export function normalizeVariations(settings, axes) {
  if (!settings || !axes) return null;
  const coords = {};
  let any = false;
  for (const tag of Object.keys(settings).sort()) {
    const axis = axes[tag];
    if (!axis) continue; // a font that has no such axis is not wrong, just flat
    const value = Number(settings[tag]);
    if (!Number.isFinite(value)) continue;
    const clamped = round(Math.min(axis.max, Math.max(axis.min, value)), axis);
    if (clamped === round(axis.default, axis)) continue;
    coords[tag] = clamped;
    any = true;
  }
  return any ? coords : null;
}

/** Canonical cache key for normalized coordinates: `wdth=87.5,wght=460`. */
export function variationKey(coords) {
  if (!coords) return '';
  return Object.keys(coords)
    .sort()
    .map((tag) => `${tag}=${coords[tag]}`)
    .join(',');
}

/**
 * A single font face (one entry of a .ttc collection, or a whole .ttf/.otf),
 * parsed with fontkit. Wraps everything the text pipeline needs:
 *
 * - metrics scaled to a pixel size
 * - unicode coverage queries (`hasGlyph`)
 * - shaping (`shape`): OpenType GSUB/GPOS — kerning, ligatures, contextual
 *   forms for complex scripts — via fontkit's layout engine
 * - glyph rasterization to a8 bitmaps for XRender upload
 *
 * Fonts are cheap-ish to open (tables parse lazily) and are cached by the
 * FontManager — always obtain them via `app.fonts`.
 */
/**
 * fontkit keeps one Glyph object per id and gives it the characters of
 * whichever call made it first. A glyph asked for by id alone — its extents,
 * its outline, or a component of a composite, which fontkit makes from inside
 * the composite's path with no characters — is made with none, and every
 * later shaping of that letter was handed the same object: a run read `e` as
 * no characters at all, so every caret, selection edge and hit test after it
 * on the line was a character over. Two code points that share a glyph (a
 * space and a no-break space) had the same trouble the other way round.
 *
 * Asked with characters the cached glyph does not carry, the face answers a
 * view of it that does — its prototype is the cached glyph, so the outline,
 * the metrics and every cache on it stay shared — one view per glyph and
 * characters. Installed once per fontkit font, on the instance, which is
 * where fontkit's own shaping looks it up.
 */
function answerWithCharacters(fk) {
  if (fk.__ntkCharacters) return;
  const getGlyph = fk.getGlyph;
  const views = new Map();
  fk.getGlyph = function (id, characters = []) {
    const glyph = getGlyph.call(this, id, characters);
    if (!glyph || characters.length === 0) return glyph;
    const had = glyph.codePoints;
    if (had.length === characters.length && had.every((cp, i) => cp === characters[i])) {
      return glyph;
    }
    const key = `${id}:${characters.join(',')}`;
    let view = views.get(key);
    if (view === undefined) {
      view = Object.create(glyph, {
        codePoints: { value: characters.slice(), enumerable: true }
      });
      views.set(key, view);
    }
    return view;
  };
  Object.defineProperty(fk, '__ntkCharacters', { value: true });
}

/**
 * How far a face's lines reach over and under the baseline, and the gap
 * between them, in its units: `hhea`'s, or `OS/2`'s typographic ones where
 * the face asks for its lines to be made from those (bit 7 of
 * `fsSelection`, USE_TYPO_METRICS), as browsers have it on every platform. A
 * version 0 table may end before it states them.
 */
function lineMetrics(fk) {
  const os2 = fk['OS/2'];
  if (os2?.fsSelection?.useTypoMetrics && os2.typoAscender !== undefined) {
    return { ascent: os2.typoAscender, descent: -os2.typoDescender, lineGap: os2.typoLineGap };
  }
  return { ascent: fk.ascent, descent: -fk.descent, lineGap: fk.lineGap };
}

/**
 * A face's cap height or x-height, as its OS/2 table states it, or else the
 * top of its `H` or `x`. A table older than version 2 has neither field, and
 * a face with no OS/2 table at all — Apple's Courier.ttc — has no table to
 * state them: fontkit answered 0 for one and nothing for the other, and an
 * `ex` in either came out half an em (CSS Values 4, 6.1.1 lets the height
 * of a lowercase glyph stand in, as browsers measure it). NaN where the face
 * has no such glyph either, which is the "half an em" case the spec keeps.
 */
function statedOrGlyph(fk, field, codePoint) {
  const os2 = fk['OS/2'];
  const stated = os2 && os2.version >= 2 ? os2[field] : undefined;
  if (stated > 0) return stated;
  try {
    if (!fk.hasGlyphForCodePoint(codePoint)) return NaN;
    const top = fk.glyphForCodePoint(codePoint).bbox.maxY;
    return top > 0 ? top : NaN;
  } catch {
    return NaN;
  }
}

/**
 * fontkit's TrueType glyph reads its box from the glyph's header without
 * asking whether it has one: `_getCBox` decodes a header where the glyph's
 * data starts, and an empty glyph — a space, or one a subsetter left with
 * no outline — has no data, where `_decode` beside it says so and draws
 * nothing. Mid-table it read the next glyph's box. At the table's end it
 * read past it, and in a WOFF, whose tables are each their own buffer, that
 * threw: a face from fonts.com ends its glyph table on four empty glyphs,
 * the space among them, and every layout in it threw, which left a whole
 * document blank. An empty glyph's box is its empty outline's, as the rest
 * of fontkit has it. Installed once, on the class every TrueType glyph is.
 *
 * Not on a WOFF2's glyphs, where its `glyf` table is transformed: those are
 * decoded whole, with no header to read, and the file's `loca` is empty —
 * fontkit reads the table after it in its place, which is wrong about which
 * glyphs are empty (about 24 of Geist's 975). Asked, it sent a glyph to a
 * header that is not there, and in an instance of a variable face, whose
 * box is needed to make the outline, round and round until the stack ran
 * out.
 */
const MENDED = new WeakSet();

function mendEmptyGlyphBoxes(fk) {
  const glyf = fk.directory?.tables?.glyf;
  if (!glyf || glyf.transformed) return;
  let glyph;
  try {
    glyph = fk.getGlyph(0);
  } catch {
    return;
  }
  const proto = Object.getPrototypeOf(glyph);
  if (!proto || MENDED.has(proto)) return;
  MENDED.add(proto);
  const own = proto._getCBox;
  const outline = Object.getPrototypeOf(proto)?._getCBox;
  if (typeof own !== 'function' || typeof outline !== 'function') return;
  proto._getCBox = function (internal) {
    const offsets = this._font.loca?.offsets;
    if (offsets && offsets[this.id] === offsets[this.id + 1]) return outline.call(this, internal);
    return own.call(this, internal);
  };
}

/**
 * `fk`, or where it is a variable face read out of a WOFF or a WOFF2, the
 * same font read from the sfnt inside the container (./sfnt.js): fontkit
 * cuts an instance out of an uncompressed font only, and a variable web
 * font is nearly always a WOFF2. A static face is left as it came — nothing
 * is asked of it that a container does not answer.
 *
 * A container this cannot take apart is left too, and says so when an
 * instance is asked of it (`_instantiate`).
 */
function instantiable(fk) {
  if (fk.type !== 'WOFF' && fk.type !== 'WOFF2') return fk;
  if (!fk.directory?.tables?.fvar) return fk;
  try {
    const bytes = sfntOf(fk);
    if (!bytes) return fk;
    return fontkit.create(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  } catch {
    return fk;
  }
}

export default class Font {
  constructor(fkFont, path, postscriptName) {
    plainOutlines(fkFont);
    answerWithCharacters(fkFont);
    mendEmptyGlyphBoxes(fkFont);
    this.fk = fkFont;
    this.path = path;
    /** stable cache key for glyph pages and font caches */
    this.key = `${path}#${postscriptName || fkFont.postscriptName || ''}`;
    // What the face's tables say, read once. fontkit's getters walk to the
    // table on every read, and a text layout asks per run and per word: in
    // a long document they were most of a relayout (see `metrics`).
    this._upem = 0;
    this._vertical = null;
    this._space = null;
    // the face's mark lookups while they are stood in for (./marks.js), set
    // at its first shaping; null once the real ones are back, or never were
    // stood in for
    this._marks = undefined;
    this._drawable = undefined;
    // what it shapes otherwise after a space, by features asked for
    this._afterSpace = undefined;
    // whether the face's mark attachment is watched for a NULL anchor
    // (./anchors.js): set at its first shaping, false once one has been met
    this._anchors = false;
    // the glyphs its pairs can move (./pairs.js), read when first asked
    this._pairs = undefined;
    // its colour glyphs' layers and palettes (./colorglyphs.js), read when
    // first drawn
    this._color = undefined;
  }

  static loadSync(path, postscriptName) {
    // what fontkit's openSync does, which the build ntk carries leaves out:
    // it is the one that imports node:fs
    let fk = fontkit.create(builtin('node:fs').readFileSync(path));
    // select the face of a .ttc/.dfont collection (first face by default);
    // don't pass the name to create — for single variable fonts it would
    // be misread as a named variation instance
    if (fk.fonts) {
      fk =
        (postscriptName && fk.fonts.find((f) => f.postscriptName === postscriptName)) ||
        fk.fonts[0];
    }
    return new Font(instantiable(opened(fk, path)), path, postscriptName);
  }

  /**
   * Open a font from in-memory bytes (no filesystem — works in browser
   * bundles). `key` becomes the stable cache key; defaults to a key derived
   * from the font's postscript name.
   *
   * @param {Uint8Array|Buffer} data font file bytes
   * @param {object} [opts] { key, postscriptName (face of a .ttc) }
   */
  static fromData(data, { key, postscriptName } = {}) {
    const buf = Buffer.isBuffer(data)
      ? data
      : Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength ?? data.length);
    let fk = fontkit.create(buf);
    if (fk.fonts) {
      fk =
        (postscriptName && fk.fonts.find((f) => f.postscriptName === postscriptName)) ||
        fk.fonts[0];
    }
    const font = new Font(instantiable(opened(fk)), null, postscriptName);
    font.key = key ?? `mem:#${fk.postscriptName || ''}`;
    return font;
  }

  get familyName() {
    return this.fk.familyName;
  }

  get postscriptName() {
    return this.fk.postscriptName;
  }

  get unitsPerEm() {
    return this.fk.unitsPerEm;
  }

  /**
   * The variation axes this face offers, keyed by OpenType tag:
   * `{ wght: { name, min, default, max } }`. `{}` for a static font, so
   * `Object.keys(font.variationAxes).length` is the "is this variable?"
   * question and needs no other API.
   */
  get variationAxes() {
    return this.fk.variationAxes ?? {};
  }

  /**
   * A static instance of this face at a point in its design space — the
   * thing a variable font is *for*. `font.variation({ wght: 460 })` is the
   * `font-variation-settings: "wght" 460` of CSS.
   *
   * Instances are ordinary `Font`s from here on: they shape, measure and
   * rasterize like any face, and because the key is derived from the
   * coordinates they get their own glyph page and their own server-side
   * glyphset. That is what keeps the axis honest — leave the key alone and
   * every instance of one file collides in the glyph cache, so the whole
   * axis renders as whichever coordinate got there first.
   *
   * Nothing is rasterized here. Instantiating is a table-level operation;
   * glyphs are still rasterized one at a time, on first use, at the size
   * they are drawn at.
   *
   * Settings for axes this font does not have are ignored, values are
   * clamped to each axis's range, and coordinates that land on their own
   * default return **this font** rather than a redundant copy of it.
   *
   * @param {object} settings axis tag -> value, e.g. `{ wght: 460 }`
   * @returns {Font} the instance, or `this` when the settings are a no-op
   */
  variation(settings) {
    const coords = normalizeVariations(settings, this.variationAxes);
    if (!coords) return this;
    const suffix = variationKey(coords);

    if (!this._variations) this._variations = new Map();
    const cached = this._variations.get(suffix);
    if (cached) {
      // Map iterates in insertion order: re-inserting a hit moves it to the
      // tail, so the eviction below drops the least recently asked for
      this._variations.delete(suffix);
      this._variations.set(suffix, cached);
      return cached;
    }

    const instance = new Font(this._instantiate(coords), this.path, this.postscriptName);
    instance.key = `${this.key}|${suffix}`;
    /** the face this was cut from, for callers walking back to the axes */
    instance.variationOf = this;
    instance.variationCoords = coords;

    this._variations.set(suffix, instance);
    if (this._variations.size > MAX_INSTANCES) {
      const oldest = this._variations.keys().next().value;
      this._variations.delete(oldest);
    }
    return instance;
  }

  /**
   * fontkit's instancing, mended (./avar.js), with the one failure it has
   * turned into something that says what happened.
   *
   * `getVariation` rebuilds the face as a plain sfnt from the original
   * stream, which for a WOFF is another directory and for a WOFF2 is still
   * Brotli-compressed: the copy comes back with a directory parsed out of
   * the wrong bytes — no `cmap`, and a `Cannot read properties of undefined
   * (reading 'tables')` from somewhere deep in shaping, at the first
   * character drawn rather than here. A variable face in either container
   * is read from the sfnt inside it for that reason (`instantiable`), so
   * this is a container that could not be taken apart. Checking the
   * instance is well-formed costs one property read and moves the report to
   * the call that caused it.
   */
  _instantiate(coords) {
    const instance = instanceOf(this.fk, coords);
    if (!instance?.directory?.tables?.cmap) {
      throw new Error(
        `ntk: cannot instantiate a variation of ${this.postscriptName || this.key}` +
          (this.fk.type ? ` (${this.fk.type})` : '') +
          '. fontkit instantiates axes from an uncompressed font only, and ' +
          'the sfnt inside this file could not be rebuilt — ship the ' +
          '.ttf/.otf of the font. See docs/fonts.md#variable-fonts'
      );
    }
    return instance;
  }

  scale(size) {
    return size / (this._upem ||= this.fk.unitsPerEm);
  }

  /**
   * Pixel-space metrics for a font size. `ascent`/`capHeight`/`xHeight` are
   * positive (above baseline), `descent` is positive (below baseline).
   *
   * A new object every call, which a caller may keep or change; the numbers
   * behind it are the face's, read from its tables once.
   *
   * They are `hhea`'s, or `OS/2`'s typographic ones where the face asks for
   * those (`USE_TYPO_METRICS`).
   *
   * With `whole`, the ascent, the descent and the line gap are each rounded
   * to a whole pixel first, and the line height is their sum, as Blink
   * rounds a font's line metrics (`SimpleFontData::PlatformInit`): a line of
   * 16px Times is 18px there, where the fractional sum is 18.4.
   */
  metrics(size, whole = false) {
    const v = (this._vertical ??= {
      ...lineMetrics(this.fk),
      capHeight: statedOrGlyph(this.fk, 'capHeight', 0x48),
      xHeight: statedOrGlyph(this.fk, 'xHeight', 0x78)
    });
    const s = this.scale(size);
    let ascent = v.ascent * s;
    let descent = v.descent * s;
    let lineGap = v.lineGap * s;
    if (whole) {
      ascent = Math.round(ascent);
      descent = Math.round(descent);
      lineGap = Math.round(lineGap);
    }
    return {
      ascent,
      descent,
      lineGap,
      lineHeight: ascent + descent + lineGap,
      capHeight: v.capHeight * s,
      xHeight: v.xHeight * s
    };
  }

  /** What the face draws U+0020 as, looked up once. */
  _spaceGlyph() {
    return (this._space ??= this.fk.glyphForCodePoint(0x20));
  }

  /**
   * The advance of U+0020 at `size` — what a run of trailing spaces is
   * worth to a line. Looked up once: it was a cmap lookup for every word a
   * layout ended with a space, which in a paragraph is every word.
   */
  spaceAdvance(size) {
    return this._spaceGlyph().advanceWidth * this.scale(size);
  }

  /**
   * Whether fontkit can make a glyph of this face at all. It makes one from
   * `glyf`, `CFF ` or `CFF2` outlines, or an `sbix` or `COLR`/`CPAL` colour
   * glyph, and answers null for anything else — and its shaper throws on the
   * null. A bitmap-only colour font (`CBDT`/`CBLC`) is that face: Noto Color
   * Emoji and EmojiOne as most Linux desktops ship them, which fontconfig
   * answers first for an emoji. Its cmap says it has the character and
   * nothing can be shaped or drawn from it, so it covers nothing here
   * (`hasGlyph`), and `FontManager` hands it out neither as a match nor as a
   * fallback.
   */
  get drawable() {
    if (this._drawable === undefined) {
      const t = this.fk.directory?.tables ?? {};
      this._drawable = Boolean(
        t.glyf || t['CFF '] || t.CFF2 || t.sbix || (t.COLR && t.CPAL)
      );
    }
    return this._drawable;
  }

  /**
   * The glyphs this face draws in colour: `{ bases, palettes }`, or null
   * for a face with none (./colorglyphs.js). `ctx.drawGlyphs` draws one as
   * its layers; `outline` and `rasterize` answer the plain outline of any
   * glyph, a layer's or one that has layers.
   */
  get colorGlyphs() {
    if (this._color === undefined) this._color = readColorGlyphs(this.fk);
    return this._color;
  }

  /**
   * Whether two glyphs side by side can be set otherwise than apart: the
   * left one moved against what follows it, or the right one against what
   * comes before it (./pairs.js). True where the tables cannot tell.
   */
  mayKern(left, right) {
    if (this._pairs === undefined) this._pairs = pairGlyphs(this.fk);
    const pairs = this._pairs;
    return pairs === null || pairsCover(pairs.left, left) || pairsCover(pairs.right, right);
  }

  hasGlyph(codepoint) {
    return this.drawable && this.fk.hasGlyphForCodePoint(codepoint);
  }

  /**
   * Glyph id for a codepoint, or `null` when this face does not cover it —
   * the lookup twin of `hasGlyph`, for callers that position glyphs
   * themselves (a terminal grid, a tabular column) and hand runs straight
   * to `ctx.drawGlyphs` without shaping. See docs/text.md#glyph-runs.
   *
   * `null` rather than 0: fontkit resolves an uncovered codepoint to the
   * `.notdef` glyph, and a caller building runs wants "not covered" as a
   * branch (pick a fallback face) rather than as a tofu box discovered on
   * screen. This is a cmap lookup only — no shaping, so no ligatures,
   * kerning or contextual forms; text that needs those goes through
   * `shape()`.
   *
   * @param {number} codepoint Unicode codepoint (`str.codePointAt(i)`)
   * @returns {number|null} font glyph id, as `shape()` would report in `glyphs[].id`
   */
  glyphIdFor(codepoint) {
    if (!this.hasGlyph(codepoint)) return null;
    return this.fk.glyphForCodePoint(codepoint).id;
  }

  /**
   * The glyphs this face may shape otherwise after a space for what comes
   * before it, shaped with `features`, and those that may come before it
   * (./spaces.js); null for the most of faces, which have none.
   */
  glyphsAfterSpace(features) {
    const key = features ? JSON.stringify(features) : '';
    let bits = this._afterSpace?.get(key);
    if (bits === undefined) {
      bits = this.hasGlyph(0x20) ? glyphsAfterSpace(this.fk, this._spaceGlyph().id, features) : null;
      (this._afterSpace ??= new Map()).set(key, bits);
    }
    return bits;
  }

  /**
   * Shape a run of text: returns glyphs with pixel-space positioning.
   * RTL runs come back in visual (left-to-right drawing) order.
   *
   * A base and combining marks the face lacks one of are shaped as the one
   * character they are equivalent to, where it has that (./precomposed.js); the
   * glyph's `codePoints` are the text's as written.
   *
   * @param {string} text single-direction, single-font run
   * @param {number} size pixel size
   * @param {object} [opts] { direction: 'ltr'|'rtl', features, script, language }
   * @returns {{font, size, direction, width, glyphs: Array<{id, ax, dx, dy, codePoints}>}}
   *   ax = advance, dx/dy = drawing offset from pen position (y up = positive dy)
   */
  shape(text, size, opts = {}) {
    const composed = composeFor(this, text);
    const run = this._layout(composed ? composed.text : text, opts);
    const s = this.scale(size);
    const count = run.glyphs.length;
    const glyphs = new Array(count);
    // fontkit puts a right-to-left run in visual order in its shaping
    // engines, the OpenType one and the AAT one, and a face with no GSUB,
    // no GPOS and no morx gets neither: its run comes back as it was read
    const backwards = run.direction === 'rtl' && !this._shapedByEngine();
    let width = 0;
    for (let i = 0; i < count; i++) {
      const from = backwards ? count - 1 - i : i;
      const pos = run.positions[from];
      const g = {
        id: run.glyphs[from].id,
        ax: pos.xAdvance * s,
        dx: pos.xOffset * s,
        dy: pos.yOffset * s,
        codePoints: run.glyphs[from].codePoints
      };
      if (g.id === 0 && g.codePoints.length === 1 && this._standsForSpace(g.codePoints[0])) {
        const space = this._spaceGlyph();
        g.id = space.id;
        g.ax = space.advanceWidth * s;
      }
      width += g.ax;
      glyphs[i] = g;
    }
    if (composed) composed.restore(run.direction === 'rtl' ? [...glyphs].reverse() : glyphs);
    return { font: this, size, direction: run.direction, width, glyphs };
  }

  /**
   * Whether the face draws a space for `codePoint`, a space, a no-break space
   * or a tab: with a glyph of its own or, for the last two, with its space.
   */
  hasSpaceFor(codePoint) {
    return this.hasGlyph(codePoint) || this._standsForSpace(codePoint);
  }

  /** Whether `codePoint` is a no-break space or a tab the face has no glyph
   *  for and draws as its space, as HarfBuzz does: many a web font is cut down
   *  to a set that leaves U+00A0 out, and drew its missing glyph for one. */
  _standsForSpace(codePoint) {
    return (
      (codePoint === 0xa0 || codePoint === 0x09) &&
      !this.hasGlyph(codePoint) &&
      this.hasGlyph(0x20)
    );
  }

  /**
   * Whether fontkit shapes this face's runs in an engine of its own: the
   * AAT one for a face with `morx`, the OpenType one for a face with GSUB
   * or GPOS (its `LayoutEngine`), which is where a right-to-left run is
   * turned into visual order. A face with none of the three is laid out
   * glyph for character, in the order of its text.
   */
  _shapedByEngine() {
    if (this._engine === undefined) {
      const tables = this.fk.directory?.tables;
      this._engine = tables
        ? !!(tables.morx || tables.GSUB || tables.GPOS)
        : !!(this.fk.morx || this.fk.GSUB || this.fk.GPOS);
    }
    return this._engine;
  }

  /**
   * fontkit's layout, with the face's mark lookups stood in for until a run
   * holds a glyph they act at.
   *
   * fontkit decodes a feature's lookups the first time a run asks for it,
   * and a face's mark attachment can be most of its tables: 14 ms of Noto
   * Sans' first shaping, in the first frame. Until a run needs them the
   * lookups are empty stand-ins (./marks.js), which a run holding none of
   * their glyphs comes out the same with. A run that holds one puts the
   * real ones back and is shaped again, and so is every run after it.
   */
  _layout(text, opts) {
    const { features, script, language, direction } = opts;
    if (this._marks === undefined) {
      this._marks = standInMarks(this.fk);
      if (this.variationOf) mendPairDevices(this.fk);
      this._anchors = watchAnchors(this.fk);
      heedFeat(this.fk);
    }
    const marks = this._marks;
    // fontkit adds to the features object it is handed: a second shaping
    // gets what the caller asked for, not what the first left there
    const again = marks === null || features == null ? features : Array.isArray(features) ? [...features] : { ...features };
    const run = this._fkLayout(text, features, script, language, direction);
    if (marks === null || !run.glyphs.some((glyph) => marksCover(marks.bits, glyph.id))) return run;
    marks.restore();
    this._marks = null;
    return this._fkLayout(text, again, script, language, direction);
  }

  /**
   * fontkit's layout, shaped once more where a NULL anchor abandoned it: a
   * face's mark attachment is watched for one until its text reaches the
   * first, and takes one as a subtable that did not apply from then on
   * (./anchors.js).
   */
  _fkLayout(text, features, script, language, direction) {
    if (!this._anchors) return this.fk.layout(text, features, script, language, direction);
    const again = features == null ? features : Array.isArray(features) ? [...features] : { ...features };
    try {
      return this.fk.layout(text, features, script, language, direction);
    } catch (err) {
      if (err !== NO_ANCHOR) throw err;
      tolerateAnchors(this.fk);
      this._anchors = false;
      return this.fk.layout(text, again, script, language, direction);
    }
  }

  /** nominal (unshaped) advance of a glyph id, in pixels */
  advanceOf(glyphId, size) {
    return this.fk.getGlyph(glyphId).advanceWidth * this.scale(size);
  }

  /**
   * Glyph bounding box in pixels relative to the baseline origin, y-down: a
   * colour glyph's is what its layers cover between them, whatever the
   * glyph's own outline is, unless `plain` asks for the outline's.
   */
  glyphExtents(glyphId, size, plain = false) {
    const layers = plain ? null : this.colorGlyphs?.bases.get(glyphId);
    if (layers) {
      const all = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      for (const { id } of layers) {
        const e = this.glyphExtents(id, size, true);
        if (!(e.maxX > e.minX)) continue; // a blank layer
        all.minX = Math.min(all.minX, e.minX);
        all.maxX = Math.max(all.maxX, e.maxX);
        all.minY = Math.min(all.minY, e.minY);
        all.maxY = Math.max(all.maxY, e.maxY);
      }
      return all;
    }
    const s = this.scale(size);
    // reaching as far as the raster, which is moved (`gridShift`), and as
    // the outline, which is not
    const k = this.gridShift(size);
    const b = this.fk.getGlyph(glyphId).cbox;
    return {
      minX: b.minX * s,
      maxX: b.maxX * s,
      minY: -b.maxY * s - Math.max(0, k),
      maxY: -b.minY * s - Math.min(0, k)
    };
  }

  /**
   * How far up a glyph's raster is drawn at a size, in pixels, so that the
   * face's ascender lies on a whole pixel above the baseline: the ascent
   * rounded, less the ascent. A raster glyph's origin is a whole device pixel
   * (see positionGlyphs), so an outline that reaches the ascender at 12.8px —
   * Ahem's at 16px — covered a fifth of its top row and nothing of the row
   * a box beside it fills whole. Hinting puts the ascender on the grid in
   * the engines that hint (FreeType's blue zones), and a box's edge drawn
   * against text then meets it; this is that for the one zone every glyph
   * shares, and it moves no glyph more than half a pixel. Ahem's ascent and
   * descent come to a whole number at every whole size, so both its edges
   * land on the grid. The outline a vector glyph is drawn from is not moved:
   * that path places a glyph at its origin unrounded, where the ascender
   * lands wherever the layout put it.
   */
  gridShift(size) {
    const cache = (this._gridShifts ??= new Map());
    let k = cache.get(size);
    if (k === undefined) {
      const ascent = lineMetrics(this.fk).ascent * this.scale(size);
      k = Number.isFinite(ascent) ? Math.round(ascent) - ascent : 0;
      if (cache.size > 64) cache.clear();
      cache.set(size, k);
    }
    return k;
  }

  /**
   * Rasterize a glyph to an 8-bit alpha bitmap (or null for blank glyphs).
   * Converts fontkit's y-up font-unit path to the y-down pixel commands the
   * scanline rasterizer expects.
   */
  rasterize(glyphId, size) {
    return rasterizePath(this._pathCommands(glyphId, size, this.gridShift(size)));
  }

  /**
   * Glyph outline as flattened closed polygons in y-down pixel space
   * relative to the baseline origin — input for the vector (trapezoid)
   * glyph path. Empty array for blank glyphs.
   */
  outline(glyphId, size) {
    return flatten(this._pathCommands(glyphId, size));
  }

  /** fontkit y-up font-unit path -> y-down pixel-space M/L/Q/C/Z commands */
  _pathCommands(glyphId, size, k = 0) {
    const s = this.scale(size);
    const commands = [];
    for (const c of this.fk.getGlyph(glyphId).path.commands) {
      const a = c.args;
      switch (c.command) {
        case 'moveTo':
          commands.push({ type: 'M', x: a[0] * s, y: -a[1] * s - k });
          break;
        case 'lineTo':
          commands.push({ type: 'L', x: a[0] * s, y: -a[1] * s - k });
          break;
        case 'quadraticCurveTo':
          commands.push({ type: 'Q', x1: a[0] * s, y1: -a[1] * s - k, x: a[2] * s, y: -a[3] * s - k });
          break;
        case 'bezierCurveTo':
          commands.push({
            type: 'C',
            x1: a[0] * s,
            y1: -a[1] * s - k,
            x2: a[2] * s,
            y2: -a[3] * s - k,
            x: a[4] * s,
            y: -a[5] * s - k
          });
          break;
        case 'closePath':
          commands.push({ type: 'Z' });
          break;
      }
    }
    return commands;
  }
}
