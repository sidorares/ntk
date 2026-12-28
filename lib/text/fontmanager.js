import { weightRank } from '../fontconfig.js';
import Font from './font.js';
import {
  createFontSource,
  defaultFontSource,
  detectStyle,
  numericWeight as numWeight
} from './fontsource.js';
import { hanLanguage, isHanShared } from './language.js';
import { embeddingLevels, isPrivateUse, normalizedLevels, shapeText } from './shape.js';
import { TextLayout } from './layout.js';
import { ParagraphCache } from './paragraphs.js';

// Bound on the resolved-match map. See the sweep in `match()`.
const MAX_MATCHES = 512;

/** Cache-key fragment for a style's `variations`, before any font is known. */
function variationsKeyOf(variations) {
  if (!variations) return '';
  return Object.keys(variations)
    .sort()
    .map((tag) => `${tag}=${variations[tag]}`)
    .join(',');
}

/**
 * The optical size a style is set at, or `undefined` for "leave `opsz`
 * alone" — see `instantiate()`.
 *
 * `opsz` is the one axis whose coordinate is not a design choice but a
 * consequence of the size, so it defaults from `size` and needs an escape
 * hatch for each way that default can be wrong:
 *
 * - `opticalSizing: 'none'` is CSS's `font-optical-sizing: none` — the face
 *   stays at its own default optical size;
 * - `opticalSize` is the typographic size to use when it is not `size`.
 *   `size` on this path is CSS px, and a caller that has already multiplied
 *   by a device scale is holding device pixels: a 13px label on a 2×
 *   display arrives here as 26 and would pick a display cut. Such a caller
 *   passes the unscaled size as `opticalSize` and keeps the scaled one for
 *   the glyphs.
 */
function opticalSizeFor(style) {
  if (!style || style.opticalSizing === 'none') return undefined;
  const size = style.opticalSize ?? style.size;
  return typeof size === 'number' && Number.isFinite(size) ? size : undefined;
}

/**
 * What a feature's value comes to in fontkit: off, on, or which alternate an
 * alternate substitution picks (`salt: 2` is the second). fontkit reads a
 * positive integer as that alternate and anything else truthy as the first,
 * so `true` and `1` are one key, and `2` another.
 */
function featureValue(value) {
  if (!value) return 0;
  return Number.isInteger(value) && value > 0 ? value : 1;
}

/**
 * Cache-key fragment for what shapes a run beyond its face and size: the
 * OpenType features (either form fontkit takes — an array of tags, or an
 * object of tag → on/off or, for an alternate substitution, the 1-based
 * alternate it picks), the language, the letter spacing, and whether
 * private-use characters are kept to the families named. `''` for a style
 * with none of them, which is nearly every style.
 */
function shapingKeyOf(style) {
  const { features, language, letterSpacing } = style;
  const named = style.privateUseFallback === false ? '|named' : '';
  if (!features && !language && !letterSpacing) return named;
  let feats = '';
  if (Array.isArray(features)) feats = [...features].sort().join(',');
  else if (features) {
    feats = Object.keys(features)
      .sort()
      .map((tag) => `${tag}=${featureValue(features[tag])}`)
      .join(',');
  }
  return `${feats}|${language ?? ''}|${letterSpacing || 0}${named}`;
}

/**
 * How many shaped words a generation of the memo holds. Two are kept, so a
 * working set up to twice this survives a relayout; what was asked for in
 * neither generation is dropped when the current one fills.
 */
const SHAPE_GENERATION = 4000;

// The part of a shaping key a style decides, per style object. Built once a
// span rather than once a word: TextLayout asks for every word of a span with
// the same object, and the 2D context builds one object per `font` it is
// given. Neither changes an object after handing it over, so the only field
// checked again is the resolved face, the one a caller sets after building
// the rest.
const shapePrefixes = new WeakMap();

/** The key a style's words are memoized under, with the embedding levels
 *  they were shaped at: one string per style and level, kept, so a lookup
 *  hashes nothing it has not hashed before. */
/** A levels key (`normalizedLevels`) for part of the text it was made for. */
function sliceKey(key, start, end) {
  if (!key.includes(',')) return key;
  const levels = key.split(',').slice(start, end);
  return levels.every((l) => l === levels[0]) ? levels[0] : levels.join(',');
}

function shapeGroupOf(style, levelsKey) {
  const font = style.font;
  let known = shapePrefixes.get(style);
  if (known === undefined || known.font !== font) {
    known = { font, prefix: shapePrefixOf(style), levels: new Map() };
    shapePrefixes.set(style, known);
  }
  // a fragment's levels are one number in the common case, a list only
  // for mixed-direction text; a list is not worth keeping
  if (levelsKey.length > 2) return `${known.prefix}|${levelsKey}`;
  let group = known.levels.get(levelsKey);
  if (group === undefined) {
    group = `${known.prefix}|${levelsKey}`;
    known.levels.set(levelsKey, group);
  }
  return group;
}

function shapePrefixOf(style) {
  const font = style.font;
  // A resolved `font` already carries its coordinates in its key, so the
  // variations and optical-size fragments only earn their keep on the
  // family path — where two points of one axis would otherwise share a
  // shaped run, and the second would be drawn with the first's advances.
  // Features, language and spacing change the glyphs a word shapes to, so
  // they are part of the key on both paths: without them a word shaped once
  // plain answered every later request for it with the plain glyphs, and a
  // `tnum` asked for after that point was silently ignored.
  const shaping = shapingKeyOf(style);
  // The family list too where a face is given, since the letters that face
  // lacks are set in the families after it (`fallbackFor`): a word shaped
  // under `Ahem, Times New Roman` answered the same word under `Ahem,
  // Arial`, in Times.
  return font
    ? `${font.key}|${style.family ?? ''}|${style.size}|${style.weight}|${style.style}|${shaping}`
    : `${style.family}|${style.size}|${style.weight}|${style.style}|${variationsKeyOf(
        style.variations
      )}|${opticalKeyOf(style)}|${shaping}`;
}

/** Cache-key fragment for the optical size, `''` when the axis is left alone. */
function opticalKeyOf(style) {
  return opticalSizeFor(style) ?? '';
}

/**
 * Put a resolved face at the point in its design space the style asked for.
 *
 * Two axes get a coordinate from a style that never names them, because CSS
 * says both are consequences of properties the style does name:
 *
 * - `weight`. `font-weight: 460` on a variable font means the `wght` axis at
 *   460, not "the nearest face", so an app that hands ntk a variable file
 *   gets the weight it asked for without knowing an axis exists.
 * - `size`. `font-optical-sizing: auto` has been the initial value since
 *   optical sizing was specified: `opsz` tracks `font-size` unless the
 *   author says otherwise. Without this a face is drawn at whatever optical
 *   size its file happens to default to — on macOS the only San Francisco
 *   fontconfig can see is a variable file defaulting to `opsz` 28, a
 *   *display* cut, so every 13px menu label was set in display-sized
 *   letterforms. Clamping does the rest: 13 against SF's `17..96` lands on
 *   17, which is exactly Apple's Text end.
 *
 * An explicit `variations.wght` / `variations.opsz` wins in both cases,
 * because a caller naming the axis directly is being more specific than one
 * naming a weight or a size — the same order CSS gives
 * `font-variation-settings` over the properties it overlaps.
 *
 * Everything here is a no-op for a static face: `variation()` returns the
 * font unchanged when the settings do not apply, so this costs one property
 * read on the path every non-variable app is already on.
 */
function instantiate(font, weight, variations, opticalSize) {
  const axes = font.variationAxes;
  if (!axes || (!axes.wght && !axes.opsz && !variations)) return font;
  const settings = { ...variations };
  if (axes.wght && settings.wght === undefined) settings.wght = weight;
  if (axes.opsz && settings.opsz === undefined && opticalSize !== undefined) {
    settings.opsz = opticalSize;
  }
  return font.variation(settings);
}

/**
 * Font lookup, loading and caching — the entry point of the text API,
 * available as `app.fonts` (and constructible standalone for headless
 * measurement/layout: `new FontManager()`).
 *
 * - `match(family, {weight, style})` resolves CSS-ish patterns via the
 *   manager's FontSource (fontconfig/fc-match by default), including
 *   comma-separated family lists.
 * - `load(path)` registers a font file (custom/bundled fonts); a registered
 *   family takes priority over a system one of the same name.
 * - Per-codepoint font fallback uses the source's coverage data, so text a
 *   font can't display automatically borrows glyphs from the best system
 *   font that can.
 * - `shape()` and `layout()` are the shaping/layout front doors; see
 *   docs/text.md.
 *
 * All system lookup goes through a pluggable FontSource (see
 * text/fontsource.js) — pass `{ source }` to use something other than
 * fontconfig, e.g. a StaticFontSource in a browser bundle. `source` also
 * takes a font spec: a path, a directory of faces, or font bytes.
 */
/** Whether a style asks for italics. Anything but a string asks for nothing:
 *  a style of `7` threw from here, out of whatever paint was measuring. */
const italicIn = (style) => typeof style === 'string' && style.includes('italic');

/** A CSS family list's names, unquoted. */
function familiesOf(family) {
  return String(family)
    .split(',')
    .map((f) => f.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

/**
 * The pattern a family and face are matched with — one spelling for both
 * `match` and `fallbackFor`, since a source caches its lists by pattern and
 * the two ask about the same face.
 */
function patternOf(family, weight, italic) {
  return {
    family: familiesOf(family).join(','),
    weight,
    style: italic ? 'italic' : 'normal'
  };
}

/** CSS's generic families, each the name of whatever face stands for it. */
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-[a-z-]+|-apple-system)$/i;

/** Whether a source's candidate is a face of the family `name`: as the source
 *  has it, or by the family names the candidate carries. */
function isOfFamily(source, candidate, name) {
  if (typeof source.isOfFamily === 'function') return source.isOfFamily(candidate, name);
  const folded = (family) => String(family).replace(/\s+/g, '').toLowerCase();
  const names = candidate.families ?? (candidate.family ? [candidate.family] : []);
  return names.some((family) => folded(family) === folded(name));
}

export default class FontManager {
  constructor({ source } = {}) {
    // coerced here rather than in the getter, which is on the match path;
    // null stays null so the process-wide default can still be set late
    this._source = createFontSource(source) ?? null;
    this._fonts = new Map(); // candidate key -> Font
    this._matches = new Map(); // family|weight|style -> Font
    this._lastMatch = null; // the last of them asked for (`match`)
    this._fallbacks = new Map(); // family|weight|style -> Map(codepoint -> Font|null)
    this._registered = []; // { font, family (lowercase), weight: [lo, hi], italic }
    // word-level shaping memo, in two generations (`_shapeCached`): each a
    // map from a style's key to the words shaped in it
    this._shapeCache = new Map();
    this._shapeCacheBefore = new Map();
    this._shapeCount = 0;
    // whether two letters shape otherwise together than apart (`_meets`)
    this._meetings = new Map();
    // how much two letters kern across a break opportunity (`_kernAcross`)
    this._kerns = new Map();
    // a paragraph's layout up to the line fill, for its next width
    // (text/paragraphs.js, TextLayout)
    this._paragraphs = new ParagraphCache();
  }

  /** the FontSource in effect (explicit, else the process-wide default) */
  get source() {
    return this._source ?? defaultFontSource();
  }

  /**
   * Have `family` ready before a layout asks for it: a source that resolves
   * families by asking the system (fontconfig) starts on its faces now, off
   * the event loop, so the first layout in that family takes the answer
   * instead of stalling for it. For a family the caller knows is coming — a
   * code editor's monospace, set before it renders. A source with nothing to
   * look up ignores it, and it never throws.
   *
   * `faces`, each `{ weight, style }`, names the faces to start on instead
   * of the family's regular, bold, italic and bold italic: a face outside
   * those that the caller knows text will be set in, such as a menu's
   * medium. The family is spelled the way `match` spells it, so a list or a
   * quoted name warms the pattern a layout will ask for.
   */
  prewarm(family, faces) {
    const spelled = familiesOf(family).join(',');
    if (!spelled) return;
    this.source.prewarm?.(
      spelled,
      faces?.map(({ weight, style }) => ({
        weight: numWeight(weight),
        style: style?.includes('italic') ? 'italic' : 'normal'
      }))
    );
  }

  /**
   * The best of `candidates` a glyph can be made from (`Font.drawable`):
   * `emoji`, or a stylesheet's `"Noto Color Emoji"`, is a bitmap-only face
   * on most Linux desktops, and a base face nothing can be shaped in threw
   * on the first character of its text. The first candidate still, where
   * none is — there is nothing better to hand out.
   */
  _firstDrawable(candidates) {
    let first = null;
    for (const c of candidates) {
      let font;
      try {
        font = this._open(c);
      } catch {
        continue; // unparseable candidate — try the next one
      }
      if (font.drawable) return font;
      first ??= font;
    }
    return first ?? this._open(candidates[0]);
  }

  /** open (and cache) a match candidate — see fontsource.js for the shape */
  _open(candidate) {
    const key = candidate.key ?? `${candidate.path}#${candidate.postscriptName || ''}`;
    let font = this._fonts.get(key);
    if (!font) {
      if (candidate.font) {
        font = candidate.font;
      } else if (candidate.data) {
        font = Font.fromData(candidate.data, { key, postscriptName: candidate.postscriptName });
      } else {
        font = Font.loadSync(candidate.path, candidate.postscriptName);
      }
      this._fonts.set(key, font);
    }
    return font;
  }

  /**
   * Load and register a font, keyed by its family name (or an alias), under
   * which it wins over a system font of the same name in `match()` and
   * fallback. A system family named before it in a list is still the first.
   *
   * @param {string|Uint8Array|Buffer} source path to a .ttf/.otf/.woff/.ttc
   *   file, or the font file's bytes (environments without a filesystem)
   * @param {object} [opts] { postscriptName (face of a .ttc), family (alias),
   *   weight, style } — weight/style override the values detected from the
   *   file. A `weight` is the face's, as @font-face's descriptor is; without
   *   one a variable face holds every weight on its `wght` axis.
   * @returns {Font}
   */
  load(source, opts = {}) {
    const candidate =
      typeof source === 'string'
        ? { path: source, postscriptName: opts.postscriptName }
        : {
            data: source,
            postscriptName: opts.postscriptName,
            key: `loaded:${this._fonts.size}:${opts.family || opts.postscriptName || ''}`
          };
    const font = this._open(candidate);
    const detected = detectStyle(font);
    const axis = font.variationAxes.wght;
    const weight = opts.weight !== undefined ? numWeight(opts.weight) : detected.weight;
    this._registered.push({
      font,
      family: (opts.family || font.familyName || '').toLowerCase(),
      weight: axis && opts.weight === undefined ? [axis.min, axis.max] : [weight, weight],
      italic: typeof opts.style === 'string' ? opts.style.includes('italic') : detected.italic
    });
    this._matches.clear();
    this._lastMatch = null;
    this._fallbacks.clear();
    // a kept paragraph's spans hold the faces their families matched before
    this._paragraphs.clear();
    this._forgetShaped((opts.family || font.familyName || '').toLowerCase());
    return font;
  }

  /**
   * Drop the words shaped in a list that names `family`, which has a face it
   * had not: a letter that no other family of the list has is in that one.
   * A style's key spells its list (`shapePrefixOf`), and every other style's
   * words are as they were.
   */
  _forgetShaped(family) {
    for (const cache of [this._shapeCache, this._shapeCacheBefore]) {
      for (const [group, words] of cache) {
        if (!group.toLowerCase().includes(family)) continue;
        cache.delete(group);
        if (cache === this._shapeCache) this._shapeCount -= words.size;
      }
    }
    this._meetings.clear();
    this._kerns.clear();
  }

  /**
   * The registered face of the first of `families` to have one, as the
   * sources pick: the style asked for, then the weight CSS's font matching
   * picks (CSS Fonts 4 §5.2) — up to 500 and then lighter for 400 to 500,
   * lighter first below 400, heavier first above 500 — and of faces alike in
   * both, the one loaded first.
   */
  _matchRegistered(families, weight, italic) {
    for (const family of families) {
      let best = null;
      let bestStyle = Infinity;
      let bestWeight = Infinity;
      for (const r of this._registered) {
        if (r.family !== family || !r.font.drawable) continue;
        const style = r.italic !== italic ? 1 : 0;
        const rank = weightRank(weight, r.weight, 400, 500);
        if (style < bestStyle || (style === bestStyle && rank < bestWeight)) {
          best = r.font;
          bestStyle = style;
          bestWeight = rank;
        }
      }
      if (best) return best; // earlier families in the list win
    }
    return null;
  }

  /**
   * The source's face for a list of families, where it is one of theirs and
   * not one the source puts in the place of families it has not got; else
   * null. Asked once for the whole list, which a source answers in order. A
   * generic is whatever it is answered with, unless the source can say.
   */
  _installedOf(families, weight, italic) {
    const { source } = this;
    const pattern = patternOf(families.join(','), weight, italic);
    let candidate;
    try {
      candidate =
        typeof source.matchFirst === 'function' ? source.matchFirst(pattern) : source.matchSorted(pattern)[0];
    } catch (err) {
      if (err.code !== 'ERR_NTK_NO_FONTS') throw err;
      return null; // no system fonts
    }
    if (!candidate) return null;
    const says = typeof source.isOfFamily === 'function';
    if (!families.some((name) => (!says && GENERIC.test(name)) || isOfFamily(source, candidate, name))) return null;
    try {
      const font = this._open(candidate);
      return font.drawable ? font : null;
    } catch {
      return null; // unparseable
    }
  }

  /**
   * Resolve a family (or CSS-style comma-separated family list) to a Font:
   * the first in the list that there is, a registered face or the source's.
   * A name both have is the registered face's.
   *
   * What is cached here is the *face* the pattern resolved to — the
   * expensive half, since it is an fc-match and a file parse — and not the
   * instance `instantiate()` cuts out of it. Two things follow. The map
   * stays one entry per family/weight/style however many points of an axis
   * an app asks for, so a slider animating `wght`, or a tree of labels at a
   * dozen sizes, walks a face's own bounded instance cache rather than
   * evicting other families out of this one. And `size` can drive `opsz`
   * without joining the key: the coordinate is applied per call, so the
   * first size asked for does not become every later one's.
   *
   * @param {string} family e.g. `'Ubuntu Mono', monospace`
   * @param {object} [opts] { weight: 400|'bold'|…, style: 'normal'|'italic',
   *   size, variations, opticalSize, opticalSizing: 'auto'|'none' }
   */
  match(family = 'sans-serif', opts = {}) {
    const weight = numWeight(opts.weight);
    const italic = italicIn(opts.style);
    // The face the last call matched, asked for again — a paragraph's spans,
    // a list's rows of one style — is the most recent in the map already: no
    // key to spell and no move to make, where both were most of the call.
    // Only a miss below changes the map, and it sets this; `load()` clears
    // both.
    const last = this._lastMatch;
    if (last !== null && last.family === family && last.weight === weight && last.italic === italic) {
      return instantiate(last.face, weight, opts.variations, opticalSizeFor(opts));
    }
    const cacheKey = `${family}|${weight}|${italic}`;
    let face = this._matches.get(cacheKey);
    if (face) {
      // insertion order is LRU order; re-inserting a hit moves it to the tail
      this._matches.delete(cacheKey);
      this._matches.set(cacheKey, face);
      this._lastMatch = { family, weight, italic, face };
      return instantiate(face, weight, opts.variations, opticalSizeFor(opts));
    }

    const families = familiesOf(family);

    for (let i = 0; i < families.length && !face && this._registered.length; i++) {
      face = this._matchRegistered([families[i].toLowerCase()], weight, italic);
      if (face && i > 0) face = this._installedOf(families.slice(0, i), weight, italic) ?? face;
    }
    if (!face) {
      // sources understand comma-separated family lists natively; one that
      // can answer the best face alone saves reading the fallback chain the
      // face may never need — unless no glyph can be made from that face
      const pattern = patternOf(family, weight, italic);
      const source = this.source;
      let head = null;
      if (typeof source.matchFirst === 'function') {
        const candidate = source.matchFirst(pattern);
        try {
          head = this._open(candidate);
        } catch {
          // unparseable: the chain has the next candidate
        }
      }
      face = head?.drawable ? head : this._firstDrawable(source.matchSorted(pattern));
    }
    this._matches.set(cacheKey, face);
    this._lastMatch = { family, weight, italic, face };
    // A long-lived app can name a lot of families. Same sweep as the shaping
    // memo: drop the stale half in one pass rather than one entry per insert.
    if (this._matches.size > MAX_MATCHES) {
      let drop = this._matches.size >> 1;
      for (const key of this._matches.keys()) {
        if (drop-- <= 0) break;
        this._matches.delete(key);
      }
    }
    return instantiate(face, weight, opts.variations, opticalSizeFor(opts));
  }

  /**
   * Find a font that has a glyph for `codepoint`, for use when the primary
   * font doesn't. The registered faces of the families the style names
   * first, in the order it names them, then the source's fallback chain
   * (filtered by the source's coverage data — font files are only opened to
   * confirm). Returns null when nothing on the system covers the codepoint.
   *
   * The families first because that is what a list of them is for: CSS's
   * `font-family: Icons, Arial` sets a letter the icon face lacks in Arial,
   * as a browser does. Walking every registered face instead gave it to
   * whichever was registered first — an app's serif — however far down the
   * list, or off it, that face was. Nor does a registered face the list does
   * not name stand in for the source's: a face one document registers (a web
   * font) would otherwise supply glyphs to every later document's text, and
   * to text in no family of the app's at all.
   *
   * "Nothing covers it" includes "this environment has no system fonts at
   * all". An app that loaded its own faces still reaches here for the first
   * character they lack — a bullet, a curly quote — and before this returned
   * null there, a fontconfig-less box crashed mid-shape on that character,
   * arbitrarily far from anything about fonts. `shapeText` renders .notdef
   * for a null, which is the right answer to "no font has this glyph".
   *
   * With `opts.privateUseFallback` false, a private-use character is looked
   * for in the families named and nowhere else: what another font has at its
   * code point means something else (CSS Fonts 4, 5.3).
   *
   * With `opts.language` one that writes Han — a BCP 47 tag, or the OpenType
   * language system shaping takes — a letter those languages share is looked
   * for in the fonts of that language before the rest of the chain, though
   * after the families named (`./language.js`).
   */
  fallbackFor(codepoint, family = 'sans-serif', opts = {}) {
    // a style that keeps private-use characters to the families it names
    const named = opts.privateUseFallback === false && isPrivateUse(codepoint);
    const lang = opts.language && isHanShared(codepoint) ? hanLanguage(opts.language) : null;
    const cacheKey = `${family}|${numWeight(opts.weight)}|${opts.style || ''}${named ? '|named' : ''}${lang ? `|${lang}` : ''}`;
    let perCp = this._fallbacks.get(cacheKey);
    if (!perCp) {
      perCp = new Map();
      this._fallbacks.set(cacheKey, perCp);
    }
    if (perCp.has(codepoint)) return perCp.get(codepoint);

    let found = null;
    if (this._registered.length) {
      const weight = numWeight(opts.weight);
      const italic = italicIn(opts.style);
      for (const name of familiesOf(family)) {
        const font = this._matchRegistered([name.toLowerCase()], weight, italic);
        if (font && font.hasGlyph(codepoint)) {
          found = font;
          break;
        }
      }
    }
    if (!found && named) {
      found = this._namedWith(codepoint, family, opts);
    } else if (!found) {
      const source = this.source;
      const pattern = patternOf(family, numWeight(opts.weight), italicIn(opts.style));
      if (lang && typeof source.matchLanguage === 'function') {
        const names = familiesOf(family).filter((name) => !GENERIC.test(name));
        if (names.length) {
          const own = this._chainOf(pattern).filter((c) => names.some((name) => isOfFamily(source, c, name)));
          found = this._firstCovering(own, codepoint);
        }
        found ??= this._firstCovering(source.matchLanguage(pattern, lang), codepoint);
      }
      // The pattern `match` asks for this family and face, so the list the
      // match or a prewarm already fetched answers: asked with the span's
      // raw weight — undefined for regular text — it was another pattern,
      // and the first character to need a fallback waited on a fc-match
      // of its own.
      found ??= this._firstCovering(this._chainOf(pattern), codepoint);
    }
    perCp.set(codepoint, found);
    return found;
  }

  /**
   * The first of the source's faces of the families the style names, in its
   * order, to have a glyph for `codepoint`; null where none has. A source
   * answers a family it has not got with another, which is not one of them;
   * a generic (`monospace`) is the one face it is answered with first.
   */
  _namedWith(codepoint, family, opts) {
    const { source } = this;
    const weight = numWeight(opts.weight);
    const italic = italicIn(opts.style);
    for (const name of familiesOf(family)) {
      let candidates;
      try {
        candidates = source.matchSorted(patternOf(name, weight, italic));
      } catch (err) {
        if (err.code !== 'ERR_NTK_NO_FONTS') throw err;
        return null; // no system fonts
      }
      if (GENERIC.test(name)) candidates = candidates.slice(0, 1);
      else candidates = candidates.filter((c) => isOfFamily(source, c, name));
      const font = this._firstCovering(candidates, codepoint);
      if (font) return font;
    }
    return null;
  }

  /** The source's fallback chain for a pattern. No system fonts to fall back
   *  to is an answer, not a crash; a source that failed for any other reason
   *  is a real bug and still propagates. */
  _chainOf(pattern) {
    try {
      return this.source.matchSorted(pattern);
    } catch (err) {
      if (err.code !== 'ERR_NTK_NO_FONTS') throw err;
      return [];
    }
  }

  /** The first of a source's candidates with a glyph for `codepoint`, or null. */
  _firstCovering(candidates, codepoint) {
    const { source } = this;
    for (const c of candidates) {
      if (source.covers && !source.covers(c, codepoint)) continue;
      try {
        const font = this._open(c);
        if (font.hasGlyph(codepoint)) return font;
      } catch {
        // unparseable candidate — try the next one
      }
    }
    return null;
  }

  /**
   * Shape text through the full pipeline (bidi → font fallback → OpenType
   * shaping). See shape.js for the run format.
   *
   * @param {string} text
   * @param {object} style { font | family/weight/style, size, features,
   *   language, direction }
   */
  shape(text, style) {
    return shapeText(this, text, style);
  }

  /**
   * Lay text out into lines for a target container width.
   *
   * @param {string|Array} content plain string or spans
   *   [{ text, ...style overrides, color }]
   * @param {object} style base style ({ family, size, weight, … })
   * @param {object} options { maxWidth, align, lineHeight, direction }
   * @returns {TextLayout}
   */
  layout(content, style, options) {
    return new TextLayout(this, content, style, options);
  }

  /**
   * Whether `layout` takes `justify`, and fills a line with its word
   * separators itself. True; a caller that asks before it passes the option
   * keeps its own way of justifying for an engine without it.
   */
  get justifies() {
    return true;
  }

  /** Whether it shares a line's room out between Chinese and Japanese
   *  letters too, which have no word separators: true. */
  get justifiesIdeographs() {
    return true;
  }

  /**
   * Memoized shaping used by TextLayout and the canvas text path, bounded at
   * two generations of `SHAPE_GENERATION` words. `levelsKey` is a compact
   * embedding-levels encoding: a single number when uniform for the whole
   * fragment (the common case), else comma-separated per-char levels.
   */
  /**
   * Whether the two letters of `pair`, cut at `cut`, shape otherwise
   * together than apart in this style: their glyphs or their advances
   * change — a kerning pair, a ligature, a joining script, a mark on the
   * letter before. Compared as a set and a sum, so a right-to-left pair,
   * whose glyphs come in visual order, is read as a left-to-right one is.
   * Kept, since the pairs a paragraph's spans meet at are few and repeat.
   */
  _meets(pair, cut, style, levelsKey = '0') {
    const key = `${shapeGroupOf(style, levelsKey)}|${cut}|${pair}`;
    let meets = this._meetings.get(key);
    if (meets !== undefined) return meets;
    const whole = this._shapeCached(pair, style, levelsKey);
    const left = this._shapeCached(pair.slice(0, cut), style, sliceKey(levelsKey, 0, cut));
    const right = this._shapeCached(pair.slice(cut), style, sliceKey(levelsKey, cut, pair.length));
    const ids = (...shaped) =>
      shaped
        .flatMap((s) => s.runs.flatMap((r) => r.glyphs.map((g) => g.id)))
        .sort((a, b) => a - b)
        .join(',');
    meets = Math.abs(whole.width - left.width - right.width) > 1e-6 || ids(whole) !== ids(left, right);
    if (this._meetings.size >= SHAPE_GENERATION) this._meetings.clear();
    this._meetings.set(key, meets);
    return meets;
  }

  /**
   * How much wider the two letters of `pair`, cut at `cut`, are set
   * together than apart in this style: their kerning, negative for a pair
   * set closer. 0 where they do not kern, and where shaping them together
   * changes a glyph — a ligature, a contextual form — which no offset
   * between the two stands for. Kept, as `_meets` keeps its answers.
   */
  _kernAcross(pair, cut, style, levelsKey = '0') {
    const key = `${shapeGroupOf(style, levelsKey)}|${cut}|${pair}`;
    let kern = this._kerns.get(key);
    if (kern !== undefined) return kern;
    const whole = this._shapeCached(pair, style, levelsKey);
    const left = this._shapeCached(pair.slice(0, cut), style, sliceKey(levelsKey, 0, cut));
    const right = this._shapeCached(pair.slice(cut), style, sliceKey(levelsKey, cut, pair.length));
    const ids = (...shaped) => shaped.flatMap((s) => s.runs.flatMap((r) => r.glyphs.map((g) => g.id))).join(',');
    kern = whole.width - left.width - right.width;
    if (Math.abs(kern) <= 1e-6 || ids(whole) !== ids(left, right)) kern = 0;
    if (this._kerns.size >= SHAPE_GENERATION) this._kerns.clear();
    this._kerns.set(key, kern);
    return kern;
  }

  _shapeCached(text, style, levelsKey = '0') {
    // A hit in this generation is the whole cost of a word a paragraph has
    // shaped before — a relayout at a new width asks for every word again,
    // a hundred thousand of them in a long document — so it is two lookups
    // and nothing built: the style's key is the same string every time
    // (`shapeGroupOf`), and the word is the only thing hashed. What the
    // generation before holds is carried over when asked for; what neither
    // was asked for goes when the generation turns.
    const group = shapeGroupOf(style, levelsKey);
    let words = this._shapeCache.get(group);
    let shaped = words?.get(text);
    if (shaped) return shaped;
    shaped = this._shapeCacheBefore.get(group)?.get(text);
    if (!shaped) {
      let levels;
      if (levelsKey.includes(',')) {
        levels = levelsKey.split(',').map(Number);
      } else {
        levels = new Uint8Array(text.length).fill(Number(levelsKey));
      }
      shaped = shapeText(this, text, style, levels);
    }
    if (this._shapeCount >= SHAPE_GENERATION) {
      this._shapeCacheBefore = this._shapeCache;
      this._shapeCache = new Map();
      this._shapeCount = 0;
      words = undefined;
    }
    if (!words) {
      words = new Map();
      this._shapeCache.set(group, words);
    }
    words.set(text, shaped);
    this._shapeCount++;
    return shaped;
  }

  /**
   * Memoized whole-string shaping — what `ctx.fillText` draws through, so
   * repainting the same label hits the same entries TextLayout populates
   * instead of re-running bidi + OpenType shaping every frame.
   *
   * Bidi is resolved here because the memo key needs the embedding levels;
   * the paragraph level rides back on the result separately, since per-char
   * levels cannot recover it (RTL text in an RTL paragraph carries level 1,
   * which reads as an even base) and start/end alignment depends on it.
   *
   * `features`, `language` and `letterSpacing` are part of the memo key, so
   * a style with any of them has entries of its own.
   */
  _shapeCachedWhole(text, style) {
    const emb = embeddingLevels(text, style.direction);
    const baseLevel = emb.paragraphs[0].level;
    const shaped = this._shapeCached(text, style, normalizedLevels(emb.levels, 0, text.length));
    return shaped.baseLevel === baseLevel ? shaped : { ...shaped, baseLevel };
  }
}
