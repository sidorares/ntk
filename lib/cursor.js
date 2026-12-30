import { safeRelease } from './cleanup.js';
import { fromStraightRgba, pixelLayout } from './imagedata.js';

// Friendly name -> glyph index in the standard X11 'cursor' font
// (X11/cursorfont.h). Each cursor occupies two glyphs: the shape at the even
// index and its mask at index + 1, which is why every value here is even.
//
// Every keyword CSS has for `cursor` is here but `auto` and the `url()` form,
// so that a name from a stylesheet never throws. The font is older than the
// list: where it has no glyph for an idea, the nearest one it has stands in.
export const cursorShapes = {
  default: 68, // XC_left_ptr
  arrow: 68, // XC_left_ptr
  auto: 68, // XC_left_ptr
  text: 152, // XC_xterm
  'vertical-text': 152, // XC_xterm: no sideways I-beam
  pointer: 60, // XC_hand2
  hand: 60, // XC_hand2
  wait: 150, // XC_watch
  progress: 150, // XC_watch: no arrow with a watch
  move: 52, // XC_fleur
  'all-scroll': 52, // XC_fleur
  crosshair: 34, // XC_crosshair
  cell: 90, // XC_plus
  copy: 90, // XC_plus
  'zoom-in': 90, // XC_plus: no magnifying glass
  'zoom-out': 34, // XC_crosshair: nor one with a minus
  alias: 68, // XC_left_ptr
  'context-menu': 68, // XC_left_ptr
  'ew-resize': 108, // XC_sb_h_double_arrow
  'ns-resize': 116, // XC_sb_v_double_arrow
  'nwse-resize': 14, // XC_bottom_right_corner
  'nesw-resize': 12, // XC_bottom_left_corner
  'col-resize': 108, // XC_sb_h_double_arrow
  'row-resize': 116, // XC_sb_v_double_arrow
  'n-resize': 138, // XC_top_side
  'e-resize': 96, // XC_right_side
  's-resize': 16, // XC_bottom_side
  'w-resize': 70, // XC_left_side
  'ne-resize': 136, // XC_top_right_corner
  'nw-resize': 134, // XC_top_left_corner
  'se-resize': 14, // XC_bottom_right_corner
  'sw-resize': 12, // XC_bottom_left_corner
  grab: 58, // XC_hand1
  grabbing: 52, // XC_fleur: no closed hand
  help: 92, // XC_question_arrow
  'not-allowed': 0, // XC_X_cursor
  'no-drop': 0 // XC_X_cursor
};

/**
 * The invisible cursor, spelled as CSS spells it. It is a name but not a
 * shape: the 'cursor' font has no glyph meaning "no cursor", so this one is
 * built from an empty bitmap instead of looked up. Kept out of
 * `cursorShapes` for exactly that reason — every value in there is a glyph
 * index, and this has none.
 */
export const BLANK_CURSOR = 'none';

/** How many image cursors a connection keeps on the server at once. */
const IMAGE_CURSORS = 64;

/** The largest side an image cursor may have, in pixels. */
export const CURSOR_IMAGE_MAX = 256;

/**
 * Whether `value` is a cursor made of a picture: `{ width, height, data }`,
 * `data` being straight-alpha RGBA, with `hotX`/`hotY` in the picture's
 * pixels and `fallback`, the name shown where a picture cannot be.
 */
export function isCursorImage(value) {
  return value !== null && typeof value === 'object' && value.data !== undefined;
}

function checkCursorImage({ width, height, data }) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > CURSOR_IMAGE_MAX ||
    height > CURSOR_IMAGE_MAX
  ) {
    throw new Error(`invalid cursor image size ${width}x${height}: each side is 1 to ${CURSOR_IMAGE_MAX} pixels`);
  }
  if (data.length !== width * height * 4) {
    throw new Error(`invalid cursor image: ${width}x${height} RGBA is ${width * height * 4} bytes, got ${data.length}`);
  }
}

/** Every name `setCursor` accepts, for the error message and for docs. */
export const cursorNames = [...Object.keys(cursorShapes), BLANK_CURSOR];

/**
 * Resolve a friendly cursor name (see `cursorShapes`) or a raw cursor-font
 * glyph index to the glyph index. Throws on unknown names so typos surface
 * immediately instead of silently keeping the old cursor. `'none'` is a
 * valid cursor name but not a glyph, so it never reaches here — see
 * `CursorCache.get`.
 */
export function resolveCursorShape(nameOrShape) {
  if (typeof nameOrShape === 'number') {
    if (!Number.isInteger(nameOrShape) || nameOrShape < 0) {
      throw new Error(`invalid cursor shape id: ${nameOrShape}`);
    }
    return nameOrShape;
  }
  const shape = cursorShapes[nameOrShape];
  if (shape === undefined) {
    throw new Error(
      `unknown cursor name '${nameOrShape}' — valid names: ${cursorNames.join(', ')}`
    );
  }
  return shape;
}

/**
 * Per-App cache of cursors created from the standard X11 'cursor' font.
 * Cursors are server-side resources, so one is created per shape and reused
 * for every window of the connection; `app.close()` disposes the cache.
 * Accessed via `app.cursors` (lazily created) — user code normally never
 * touches this directly, `wnd.setCursor(name)` goes through it.
 */
export class CursorCache {
  constructor(app) {
    this.app = app;
    this.X = app.X;
    this._byImage = new Map(); // image object -> cursor xid, oldest first
    this._font = 0; // the 'cursor' font, opened on first use
    this._byShape = new Map(); // glyph index -> cursor xid
    this._blank = 0; // the invisible cursor, built on first use
  }

  /** cursor xid for a friendly name, a raw glyph index or a cursor image,
   * creating it on first use */
  get(nameOrShape) {
    if (nameOrShape === BLANK_CURSOR) return this.blank();
    if (isCursorImage(nameOrShape)) return this.image(nameOrShape);
    const shape = resolveCursorShape(nameOrShape);
    const cached = this._byShape.get(shape);
    if (cached) return cached;

    const X = this.X;
    if (!this._font) {
      this._font = X.AllocID();
      X.OpenFont(this._font, 'cursor');
    }
    const cid = X.AllocID();
    // per X convention the mask glyph follows the shape glyph in the cursor
    // font; black foreground on white background (RGB is 16 bit per channel)
    const black = { R: 0, G: 0, B: 0 };
    const white = { R: 0xffff, G: 0xffff, B: 0xffff };
    X.CreateGlyphCursor(cid, this._font, this._font, shape, shape + 1, black, white);
    this._byShape.set(shape, cid);
    return cid;
  }

  /**
   * The cursor of a picture (RENDER CreateCursor), cached by the object: a
   * new picture is a new object, and the pixels of one handed over are not
   * read again. On a server without RENDER it is the image's `fallback`.
   */
  image(image) {
    const cached = this._byImage.get(image);
    if (cached) {
      // moved to the young end, so the ones in use are the last to go
      this._byImage.delete(image);
      this._byImage.set(image, cached);
      return cached;
    }
    checkCursorImage(image);
    const Render = this.app.display.Render;
    if (!Render || typeof Render.CreateCursor !== 'function') {
      return this.get(image.fallback ?? 'default');
    }

    const X = this.X;
    const { width, height, data } = image;
    const pid = X.AllocID();
    X.CreatePixmap(pid, X.display.screen[0].root, 32, width, height);
    const gc = X.AllocID();
    X.CreateGC(gc, pid);
    const pixels = fromStraightRgba(data, pixelLayout(this.app.display, 32), width, height);
    const bytes = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    // banded, to stay under the server's maximum request size
    const stride = width * 4;
    const maxBytes = ((this.app.display.max_request_length ?? 65535) - 8) * 4;
    const rows = Math.max(1, Math.floor(maxBytes / stride));
    for (let y = 0; y < height; y += rows) {
      const n = Math.min(rows, height - y);
      X.PutImage(2, pid, gc, width, n, 0, y, 0, 32, bytes.subarray(y * stride, (y + n) * stride));
    }
    const picture = X.AllocID();
    Render.CreatePicture(picture, pid, Render.rgba32);
    const cid = X.AllocID();
    // a hot spot outside the picture is a BadMatch
    const hot = (v, side) => Math.min(side - 1, Math.max(0, Math.round(v ?? 0)));
    Render.CreateCursor(cid, picture, hot(image.hotX, width), hot(image.hotY, height));
    // the cursor keeps its own copy, so what it was made from goes now
    Render.FreePicture(picture);
    X.ReleaseID(picture);
    X.FreeGC(gc);
    X.ReleaseID(gc);
    X.FreePixmap(pid);
    X.ReleaseID(pid);

    this._byImage.set(image, cid);
    if (this._byImage.size > IMAGE_CURSORS) {
      const [oldest, old] = this._byImage.entries().next().value;
      this._byImage.delete(oldest);
      // a window showing it keeps it until it shows another. Its id is not
      // handed back for reuse: a window remembers the id it set, and a new
      // cursor under the same one would look already set
      X.FreeCursor(old);
    }
    return cid;
  }

  /**
   * The invisible cursor, created once per connection. Hiding the pointer is
   * not the same thing as X's cursor None, which means *inherit the parent's*
   * — for a top-level window that is the root's cursor, so the pointer stays
   * on screen. A cursor whose mask is empty is the way to hide it: mask bits
   * that are 0 are not drawn, so a 1x1 all-zero mask draws nothing at all.
   */
  blank() {
    if (this._blank) return this._blank;
    const X = this.X;
    const pid = X.AllocID();
    // depth 1 — CreateCursor takes bitmaps, not pixmaps of the window depth
    X.CreatePixmap(pid, X.display.screen[0].root, 1, 1, 1);
    // a freshly created pixmap's contents are *undefined* per the protocol,
    // so it has to be cleared. Skipping this is how the recipe ends up
    // hiding the cursor on one server and drawing a stray pixel on another
    const gc = X.AllocID();
    X.CreateGC(gc, pid, { foreground: 0 });
    X.PolyFillRectangle(pid, gc, [0, 0, 1, 1]);
    X.FreeGC(gc);
    X.ReleaseID(gc);

    const cid = X.AllocID();
    const black = { R: 0, G: 0, B: 0 };
    // source and mask are the same empty bitmap; the colours are immaterial
    // when nothing is drawn, but the request needs them
    X.CreateCursor(cid, pid, pid, black, black, 0, 0);
    // the cursor keeps its own copy of the bitmaps, so the pixmap goes now
    // rather than living as long as the connection
    X.FreePixmap(pid);
    X.ReleaseID(pid);
    this._blank = cid;
    return cid;
  }

  /** free the server-side cursors (and the font); safe to call repeatedly */
  dispose() {
    const X = this.X;
    for (const cid of this._byShape.values()) {
      safeRelease(X, () => {
        X.FreeCursor(cid);
        X.ReleaseID(cid);
      });
    }
    this._byShape.clear();
    for (const cid of this._byImage.values()) {
      safeRelease(X, () => {
        X.FreeCursor(cid);
        X.ReleaseID(cid);
      });
    }
    this._byImage.clear();
    if (this._blank) {
      const cid = this._blank;
      this._blank = 0;
      safeRelease(X, () => {
        X.FreeCursor(cid);
        X.ReleaseID(cid);
      });
    }
    if (this._font) {
      const fid = this._font;
      this._font = 0;
      safeRelease(X, () => {
        X.CloseFont(fid);
        X.ReleaseID(fid);
      });
    }
  }
}
