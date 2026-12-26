// ntk end-to-end against node-x11's pure-JS X server (RENDER included since
// x11 3.1.0): fully hermetic — no $DISPLAY, no fontconfig. An ntk client
// connects over an in-process stream pair and every assertion reads pixels
// back through GetImage.
//
// Tolerances are deliberately loose where antialiasing/filtering is
// involved: the JS rasterizer is not (and does not try to be) pixel-exact
// with Xorg — see test/smoke*.test.js for the real-server runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';

import xserver from 'x11/lib/xserver/index.js';

import { createClient, Image, StaticFontSource, SvgView } from '../lib/index.js';

const { createServer, createStreamPair } = xserver;

const require = createRequire(import.meta.url);
const fontDir = join(dirname(require.resolve('katex/package.json')), 'dist', 'fonts');

let server = null;
let app = null;

before(async () => {
  server = createServer({ width: 320, height: 240 });
  const [serverEnd, clientEnd] = createStreamPair();
  server.addClientStream(serverEnd);

  const fontSource = new StaticFontSource();
  fontSource.add(readFileSync(join(fontDir, 'KaTeX_Main-Regular.ttf')), { family: 'Test Main' });
  fontSource.alias('sans-serif', 'Test Main');

  app = await createClient({ stream: clientEnd, fontSource });
});

after(async () => {
  if (app) await app.close();
});

const readPixels = (ctx, w, h) => ctx.getImageData(0, 0, w, h);

const px = (image, w, x, y) => {
  const i = (y * w + x) * 4;
  return [image.data[i], image.data[i + 1], image.data[i + 2]];
};

const near = (got, want, tol, what) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: expected ~${want}±${tol}, got ${got}`);

function freshWindow(width = 160, height = 120) {
  const wnd = app.createWindow({ width, height });
  wnd.map();
  const ctx = wnd.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  return { wnd, ctx };
}

test('handshake: RENDER formats resolve and QueryVersion replies 0.11', async () => {
  const Render = app.display.Render;
  const ids = [Render.rgba32, Render.rgb24, Render.a8, Render.mono1];
  for (const id of ids) assert.ok(id, 'format id derived from QueryPictFormats');
  assert.equal(new Set(ids).size, 4, 'format ids are distinct');
  const [major, minor] = await new Promise((resolve, reject) =>
    Render.QueryVersion(0, 11, (err, res) => (err ? reject(err) : resolve(res)))
  );
  assert.equal(major, 0);
  assert.equal(minor, 11);
});

test('fillRect: solid colors land exactly', async () => {
  const { wnd, ctx } = freshWindow();

  ctx.fillStyle = 'red';
  ctx.fillRect(10, 10, 40, 30);
  ctx.fillStyle = '#0080ff';
  ctx.fillRect(80, 40, 20, 20);

  const image = await readPixels(ctx, 160, 120);
  assert.deepEqual(px(image, 160, 20, 20), [255, 0, 0], 'inside red rect');
  assert.deepEqual(px(image, 160, 49, 39), [255, 0, 0], 'red rect bottom-right corner');
  assert.deepEqual(px(image, 160, 90, 50), [0, 128, 255], 'inside blue rect');
  assert.deepEqual(px(image, 160, 5, 5), [255, 255, 255], 'background untouched');
  assert.deepEqual(px(image, 160, 51, 20), [255, 255, 255], 'right of red rect');
  wnd.destroy();
});

test('path fill: triangle interior exact, sloped edge antialiased', async () => {
  const { wnd, ctx } = freshWindow();

  // right triangle: vertical edge x=20, horizontal edge y=20, hypotenuse
  // from (100,20) to (20,100)
  ctx.fillStyle = 'black';
  ctx.beginPath();
  ctx.moveTo(20, 20);
  ctx.lineTo(100, 20);
  ctx.lineTo(20, 100);
  ctx.closePath();
  ctx.fill();

  const image = await readPixels(ctx, 160, 120);
  assert.deepEqual(px(image, 160, 40, 40), [0, 0, 0], 'interior is exactly black');
  assert.deepEqual(px(image, 160, 25, 90), [0, 0, 0], 'near the lower corner');
  assert.deepEqual(px(image, 160, 110, 30), [255, 255, 255], 'outside stays white');
  // (59,60) straddles the hypotenuse (x + y = 120): expect partial coverage
  const [er, eg, eb] = px(image, 160, 59, 60);
  assert.ok(er > 30 && er < 225, `edge pixel is a blend, got ${er}`);
  assert.equal(er, eg, 'edge blend is neutral gray');
  assert.equal(eg, eb, 'edge blend is neutral gray');
  wnd.destroy();
});

test('linear gradient: endpoints and midpoint interpolate, pad beyond stops', async () => {
  const { wnd, ctx } = freshWindow(200, 60);

  const gradient = ctx.createLinearGradient(20, 0, 180, 0);
  gradient.addColorStop(0, 'black');
  gradient.addColorStop(1, 'white');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 200, 60);

  const image = await readPixels(ctx, 200, 60);
  const level = (x) => px(image, 200, x, 30)[0];
  near(level(21), 0, 12, 'start stop');
  near(level(100), 128, 14, 'midpoint');
  near(level(178), 255, 12, 'end stop');
  // pad behavior: outside the stop range clamps to the edge colors
  near(level(2), 0, 6, 'before first stop clamps to black');
  near(level(197), 255, 6, 'after last stop clamps to white');
  // monotonic left-to-right ramp
  assert.ok(level(60) < level(100) && level(100) < level(140), 'ramp is monotonic');
  wnd.destroy();
});

test('fillText: glyphs ink the baseline region and advance', async () => {
  const { wnd, ctx } = freshWindow(200, 60);

  ctx.font = '24px sans-serif';
  ctx.fillStyle = 'black';
  ctx.fillText('Hello', 10, 40);
  const width = ctx.measureText('Hello').width;
  assert.ok(width > 30, `measured advance ${width}`);

  const image = await readPixels(ctx, 200, 60);
  const darkIn = (x0, x1, y0, y1) => {
    let n = 0;
    for (let y = Math.floor(y0); y < y1; y++) {
      for (let x = Math.floor(x0); x < x1; x++) {
        if (px(image, 200, x, y)[0] < 128) n++;
      }
    }
    return n;
  };
  // ink lives between ascender top and baseline, within the advance
  assert.ok(darkIn(10, 10 + Math.ceil(width), 16, 41) > 40, 'glyph ink present');
  // the last letter inked pixels well past the first ones (text advanced)
  assert.ok(darkIn(10 + width * 0.6, 10 + width, 16, 41) > 5, 'ink near the end of the run');
  assert.equal(darkIn(10, 200, 0, 10), 0, 'no ink far above the ascender');
  assert.equal(darkIn(120, 200, 0, 60), 0, 'no ink past the advance');
  wnd.destroy();
});

test('drawImage: half-transparent pixels blend over the background', async () => {
  const { wnd, ctx } = freshWindow(64, 64);

  // 8x8 red at alpha 128 (non-premultiplied RGBA input)
  const data = Buffer.alloc(8 * 8 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 3] = 128;
  }
  const img = new Image({ width: 8, height: 8, data });
  ctx.drawImage(img, 4, 4);

  const image = await readPixels(ctx, 64, 64);
  const [r, g, b] = px(image, 64, 8, 8);
  // premultiplied upload + Over onto white: r = 128 + 127 = 255, g/b = 127.
  // If PutImage had dropped the alpha byte this would be pure white (src
  // treated as fully transparent) or pure red (treated as opaque).
  near(r, 255, 6, 'red channel');
  near(g, 127, 8, 'green channel blended');
  near(b, 127, 8, 'blue channel blended');
  assert.deepEqual(px(image, 64, 20, 20), [255, 255, 255], 'outside the image');
  img.destroy();
  wnd.destroy();
});

test('drawImage: server-side scaling with the picture transform', async () => {
  const { wnd, ctx } = freshWindow(64, 64);

  // 2x2 checker: red/blue over blue/red, scaled x16
  const data = Buffer.alloc(2 * 2 * 4);
  const set = (i, r, g, b) => {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  };
  set(0, 255, 0, 0);
  set(1, 0, 0, 255);
  set(2, 0, 0, 255);
  set(3, 255, 0, 0);
  const img = new Image({ width: 2, height: 2, data });
  ctx.drawImage(img, 0, 0, 32, 32);

  // sample inside each quadrant, away from the outer edges (repeat None
  // means bilinear taps outside the 2x2 source read transparent black)
  const image = await readPixels(ctx, 64, 64);
  const tl = px(image, 64, 8, 8);
  const tr = px(image, 64, 23, 8);
  assert.ok(tl[0] > 200 && tl[2] < 60, `top-left is red, got ${tl}`);
  assert.ok(tr[2] > 200 && tr[0] < 60, `top-right is blue, got ${tr}`);
  // bilinear filtering blends the center seam
  const c = px(image, 64, 16, 16);
  assert.ok(c[0] > 40 && c[0] < 215 && c[2] > 40 && c[2] < 215, `center blends, got ${c}`);
  img.destroy();
  wnd.destroy();
});

/**
 * A 2000x1200 photograph stand-in: one colour per quadrant, so where each
 * lands tells the rotation apart from a mirror or a shift.
 */
function quadrantImage() {
  const w = 2000;
  const h = 1200;
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const left = x < w / 2;
      const top = y < h / 2;
      data[i] = left ? 255 : 0;
      data[i + 1] = top ? 0 : 255;
      data[i + 2] = left ? 0 : 255;
      data[i + 3] = 255;
    }
  }
  return new Image({ width: w, height: h, data });
}

/** An unhandled X error is reported through console.error, not thrown. */
async function xErrorsDuring(fn) {
  const errors = [];
  const report = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    await fn();
  } finally {
    console.error = report;
  }
  return errors.filter((e) => /X error/.test(e));
}

test('drawImage: a thumbnail under a rotation far from the origin lands where the matrix puts it', async () => {
  const W = 2300;
  const H = 100;
  const pixmap = app.createPixmap({ width: W, height: H, depth: 24 });
  const ctx = pixmap.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, W, H);
  const img = quadrantImage();

  // A fortieth of the image, turned a quarter about its own centre, at
  // x 2,200: the picture transform's translation was that position times
  // the downscale, 88,000, and the request encoder threw on it.
  const errors = await xErrorsDuring(async () => {
    ctx.save();
    ctx.translate(2225, 55);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-2225, -55);
    ctx.drawImage(img, 2200, 40, 50, 30);
    ctx.restore();
    await ctx.getImageData(0, 0, 1, 1);
  });
  assert.deepEqual(errors, []);

  // The 50x30 rectangle at (2200, 40) turned about its centre is 30x50 at
  // (2210, 30). The image's left half is its top, and its top half is its
  // right.
  const image = await ctx.getImageData(0, 0, W, H);
  const RED = [255, 0, 0];
  const BLUE = [0, 0, 255];
  const YELLOW = [255, 255, 0];
  const CYAN = [0, 255, 255];
  const WHITE = [255, 255, 255];
  assert.deepEqual(px(image, W, 2232, 38), RED, 'top-left of the image, top-right on screen');
  assert.deepEqual(px(image, W, 2232, 72), BLUE, 'top-right of the image, bottom-right');
  assert.deepEqual(px(image, W, 2217, 38), YELLOW, 'bottom-left of the image, top-left');
  assert.deepEqual(px(image, W, 2217, 72), CYAN, 'bottom-right of the image, bottom-left');
  assert.deepEqual(px(image, W, 2212, 32), YELLOW, 'a corner, two pixels in');
  assert.deepEqual(px(image, W, 2237, 77), BLUE, 'the opposite corner');
  for (const [x, y, what] of [
    [2207, 55, 'left of it'],
    [2242, 55, 'right of it'],
    [2225, 27, 'above it'],
    [2225, 82, 'below it'],
    [2203, 43, 'where the rectangle was before the turn'],
  ]) {
    assert.deepEqual(px(image, W, x, y), WHITE, what);
  }

  // the upload's transform is put back: an unscaled draw samples it as is
  ctx.drawImage(img, 0, 0);
  const plain = await ctx.getImageData(0, 0, W, H);
  assert.deepEqual(px(plain, W, 2, 2), RED);
  assert.deepEqual(px(plain, W, 1998, 50), BLUE);
  assert.deepEqual(px(plain, W, 2100, 50), WHITE);
  img.destroy();
  pixmap.destroy();
});

test('drawImage: an image drawn past what 16.16 fixed point carries draws nothing, rather than throwing', async () => {
  const W = 2300;
  const H = 100;
  const pixmap = app.createPixmap({ width: W, height: H, depth: 24 });
  const ctx = pixmap.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, W, H);
  const data = Buffer.alloc(8 * 8 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([255, 0, 0, 255], i);
  const img = new Image({ width: 8, height: 8, data });

  // 1/40,000 of its size: one device pixel steps across 40,000 source
  // pixels, which the transform's linear part cannot say whatever the
  // position. It is less than a pixel across, and nothing to see.
  const errors = await xErrorsDuring(async () => {
    ctx.save();
    ctx.translate(2225, 55);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-2225, -55);
    ctx.drawImage(img, 2200, 40, 0.0002, 0.0002);
    ctx.restore();
    await ctx.getImageData(0, 0, 1, 1);
  });
  assert.deepEqual(errors, []);

  const image = await ctx.getImageData(0, 0, W, H);
  const inked = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = px(image, W, x, y);
      if (r !== 255 || g !== 255 || b !== 255) inked.push([x, y]);
    }
  }
  assert.deepEqual(inked, [], 'no pixel changed');
  img.destroy();
  pixmap.destroy();
});

test("composite ops: 'source-over' blends, 'copy' replaces", async () => {
  const { wnd, ctx } = freshWindow(64, 64);

  ctx.fillStyle = 'rgba(0, 0, 255, 0.5)';
  ctx.fillRect(2, 2, 20, 20); // source-over onto white

  ctx.globalCompositeOperation = 'copy';
  ctx.fillRect(30, 2, 20, 20); // Src: replaces, no blend with white
  ctx.globalCompositeOperation = 'source-over';

  const image = await readPixels(ctx, 64, 64);
  const over = px(image, 64, 10, 10);
  const copy = px(image, 64, 40, 10);
  near(over[0], 127, 10, 'source-over red channel keeps half the white');
  near(copy[0], 0, 10, 'copy red channel discards the destination');
  assert.ok(over[2] > 200, 'source-over blue channel high');
  assert.ok(copy[2] > 120, 'copy blue channel present');
  assert.ok(over[0] - copy[0] > 80, 'the two ops differ');
  wnd.destroy();
});

test('SvgView: a mask cuts what it masks, by alpha or by luminance, on the surfaces of the context it draws on', async () => {
  const { wnd, ctx } = freshWindow(96, 32);
  const red = '<rect width="32" height="32" fill="#ff0000" mask="url(#m)"/>';
  // alpha: a disc, whatever its colour — the heart of Lovable's logo
  new SvgView(null)
    .setSvg(`<svg width="32" height="32"><mask id="m" style="mask-type:alpha"><circle cx="16" cy="16" r="10" fill="#0000ff"/></mask>${red}</svg>`)
    .draw(ctx, 0, 0);
  // luminance: white shows, and black over it hides again
  new SvgView(null)
    .setSvg(
      '<svg width="32" height="32"><mask id="m"><rect width="32" height="32" fill="#fff"/>' +
        `<rect width="16" height="32" fill="#000"/></mask>${red}</svg>`
    )
    .draw(ctx, 32, 0);
  // and a grey half of the way
  new SvgView(null)
    .setSvg(`<svg width="32" height="32"><mask id="m"><rect width="32" height="32" fill="#808080"/></mask>${red}</svg>`)
    .draw(ctx, 64, 0);

  const image = await readPixels(ctx, 96, 32);
  assert.deepEqual(px(image, 96, 16, 16), [255, 0, 0], 'inside the disc');
  assert.deepEqual(px(image, 96, 2, 2), [255, 255, 255], 'outside it');
  assert.deepEqual(px(image, 96, 32 + 8, 16), [255, 255, 255], 'under the black');
  assert.deepEqual(px(image, 96, 32 + 24, 16), [255, 0, 0], 'under the white');
  const grey = px(image, 96, 64 + 16, 16);
  near(grey[0], 255, 4, 'half red: red');
  near(grey[1], 128, 12, 'half red: green from the white under it');
  wnd.destroy();
});

test('SvgView: a mark in a luminance mask cut by a clip of several shapes hides what is under it (#596)', async () => {
  const { wnd, ctx } = freshWindow(96, 32);
  const masked = (mark) =>
    '<svg width="32" height="32"><clipPath id="c" clipPathUnits="objectBoundingBox">' +
    '<rect x="0.125" y="0.125" width="0.25" height="0.25"/><rect x="0.125" y="0.625" width="0.25" height="0.25"/></clipPath>' +
    `<mask id="m"><rect width="32" height="32" fill="#fff"/>${mark}</mask>` +
    '<rect width="32" height="32" fill="#ff0000" mask="url(#m)"/></svg>';
  const cut = 'width="32" height="32" clip-path="url(#c)"';
  new SvgView(null).setSvg(masked(`<rect ${cut} fill="#000"/>`)).draw(ctx, 0, 0);
  // half of it: half of the white is left
  new SvgView(null).setSvg(masked(`<rect ${cut} fill="#000" opacity="0.5"/>`)).draw(ctx, 32, 0);
  // a group of a black mark and a white one over half of it
  new SvgView(null)
    .setSvg(masked('<g clip-path="url(#c)"><rect width="32" height="32"/><rect width="8" height="32" fill="#fff"/></g>'))
    .draw(ctx, 64, 0);

  const image = await readPixels(ctx, 96, 32);
  for (const y of [8, 24]) {
    assert.deepEqual(px(image, 96, 8, y), [255, 255, 255], 'under the black');
    const half = px(image, 96, 32 + 8, y);
    near(half[1], 128, 4, 'half of it lets half through');
    assert.deepEqual(px(image, 96, 64 + 6, y), [255, 0, 0], 'under the white over the black');
    assert.deepEqual(px(image, 96, 64 + 10, y), [255, 255, 255], 'under the black beside it');
  }
  for (const x of [24, 32 + 24, 64 + 24]) assert.deepEqual(px(image, 96, x, 8), [255, 0, 0], 'outside the clip');
  assert.deepEqual(px(image, 96, 8, 16), [255, 0, 0], 'between its shapes');
  wnd.destroy();
});

test('SvgView: a pattern fills with its tile, from its corner, moved by its transform, in either units', async () => {
  // SVG 2, 14.3: a red square in the corner of each tile; the tile's
  // content is set from its corner, x, and repeats across the plane
  const W = 128;
  const { wnd, ctx } = freshWindow(W, 64);
  const square = '<rect width="4" height="4" fill="#ff0000"/>';
  const fill = (id, attrs) =>
    `<svg width="32" height="32"><pattern id="${id}" ${attrs}>${square}</pattern>` +
    `<rect width="32" height="32" fill="url(#${id})"/></svg>`;
  new SvgView(null).setSvg(fill('a', 'x="2" width="8" height="8" patternUnits="userSpaceOnUse"')).draw(ctx, 0, 0);
  // moved by its transform
  new SvgView(null)
    .setSvg(fill('b', 'width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="translate(1,3)"'))
    .draw(ctx, 32, 0);
  // a quarter of the bounding box a side, from its corner; and the tile of
  // one it takes after
  new SvgView(null)
    .setSvg(
      `<svg width="32" height="32"><pattern id="t">${square}</pattern>` +
        '<pattern id="c" href="#t" width=".25" height=".25"/>' +
        '<rect x="4" y="4" width="24" height="24" fill="url(#c)"/></svg>'
    )
    .draw(ctx, 64, 0);
  // drawn at twice the size: the tile with it
  new SvgView(null)
    .setSvg(fill('d', 'width="8" height="8" patternUnits="userSpaceOnUse"'))
    .draw(ctx, 0, 32, 64, 64);
  // a pattern of nothing paints nothing, and one that names itself in its
  // content draws the rest of it
  new SvgView(null)
    .setSvg(
      '<svg width="32" height="32"><pattern id="e" width="8" height="8" patternUnits="userSpaceOnUse"/>' +
        '<pattern id="f" width="8" height="8" patternUnits="userSpaceOnUse">' +
        `${square}<rect x="4" y="4" width="4" height="4" fill="url(#f)"/></pattern>` +
        '<rect width="32" height="16" fill="url(#e)"/><rect y="16" width="32" height="16" fill="url(#f)"/></svg>'
    )
    .draw(ctx, 96, 0);
  // a shape past the box the drawing is drawn into, as a caller that
  // shows what overflows it draws one: filled all the way
  new SvgView(null)
    .setSvg(
      '<svg width="8" height="8"><pattern id="g" width="8" height="8" patternUnits="userSpaceOnUse">' +
        `${square}</pattern><rect width="64" height="32" fill="url(#g)"/></svg>`
    )
    .draw(ctx, 64, 32);

  const image = await readPixels(ctx, W, 64);
  const red = [255, 0, 0];
  const white = [255, 255, 255];
  const at = (x, y) => px(image, W, x, y);
  assert.deepEqual(at(3, 1), red, 'a tile from x');
  assert.deepEqual(at(1, 1), white, 'and not before it');
  assert.deepEqual(at(7, 1), white, 'the rest of the tile');
  assert.deepEqual(at(11, 1), red, 'the next tile across');
  assert.deepEqual(at(3, 9), red, 'and down');
  assert.deepEqual(at(3, 5), white, 'between them');
  assert.deepEqual(at(32 + 2, 4), red, 'moved by its transform');
  assert.deepEqual(at(32 + 0, 4), white, 'from where it moved it');
  assert.deepEqual(at(32 + 2, 1), white, 'and down');
  assert.deepEqual(at(64 + 5, 5), red, "from the box's corner");
  assert.deepEqual(at(64 + 9, 5), white, 'its tile a quarter of the box');
  assert.deepEqual(at(64 + 11, 5), red, 'the next');
  assert.deepEqual(at(64 + 2, 2), white, 'nothing outside what it fills');
  assert.deepEqual(at(7, 32 + 7), red, 'twice the size');
  assert.deepEqual(at(9, 32 + 7), white, 'and the tile twice as wide');
  assert.deepEqual(at(17, 32 + 1), red, 'the next');
  assert.deepEqual(at(96 + 1, 1), white, 'a pattern of nothing');
  assert.deepEqual(at(96 + 1, 17), red, 'one that names itself');
  assert.deepEqual(at(96 + 5, 21), white, 'in its own content, nothing');
  assert.deepEqual(at(64 + 41, 32 + 9), red, 'past the box it is drawn into');
  wnd.destroy();
});

test('SvgView: vector-effect non-scaling-stroke draws a stroke at its own width, on a surface as on the window (#595)', async () => {
  const { wnd, ctx } = freshWindow(160, 40);
  // a 2px line down the middle of 40, stretched four times across
  const line = '<path d="M5 0v10" stroke="#ff0000" stroke-width="2" vector-effect="non-scaling-stroke"/>';
  const widths = [];
  const draw = (body, x) => new SvgView(null).setSvg(`<svg viewBox="0 0 10 10">${body}</svg>`).draw(ctx, x, 0, 40, 40);
  draw(line, 0);
  // on a mask's surface, on a clip's and on a pattern's tile
  draw(`<mask id="m"><rect width="10" height="10" fill="#fff"/></mask><g mask="url(#m)">${line}<path d="M0 0h10v10"  fill="none"/></g>`, 40);
  draw(`<clipPath id="c"><rect width="10" height="5"/><rect y="5" width="10" height="5"/></clipPath><g clip-path="url(#c)">${line}</g>`, 80);
  draw(`<pattern id="p" patternUnits="userSpaceOnUse" width="10" height="10">${line}</pattern><rect width="10" height="10" fill="url(#p)"/>`, 120);

  const image = await readPixels(ctx, 160, 40);
  for (let at = 0; at < 4; at++) {
    const red = [];
    for (let x = 0; x < 40; x++) if (px(image, 160, at * 40 + x, 13)[1] < 128) red.push(x);
    widths.push(red);
  }
  assert.deepEqual(widths, [[19, 20], [19, 20], [19, 20], [19, 20]]);
  wnd.destroy();
});

test('SvgView: a clip-path cuts to its clipPath, through a use as Illustrator writes one, and to the union of several shapes', async () => {
  const { wnd, ctx } = freshWindow(128, 64);
  // CSS Zen Garden 215's arm in its circle, in small: the circle in a
  // <defs>, and a <use> of it in the clipPath
  new SvgView(null)
    .setSvg(
      '<svg width="64" height="64" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><circle id="c" cx="32" cy="32" r="24"/></defs>' +
        '<clipPath id="k"><use xlink:href="#c" overflow="visible"/></clipPath>' +
        '<rect width="64" height="64" fill="#ff0000" clip-path="url(#k)"/></svg>'
    )
    .draw(ctx, 0, 0);
  // two squares opposite ways round, whose overlap one path of both, filled
  // nonzero, would leave out: drawn on the context's surfaces
  new SvgView(null)
    .setSvg(
      '<svg width="64" height="64"><clipPath id="k"><path d="M8 8h32v32h-32z"/><path d="M24 24v32h32v-32z"/></clipPath>' +
        '<rect width="64" height="64" fill="#0000ff" clip-path="url(#k)"/></svg>'
    )
    .draw(ctx, 64, 0);
  const image = await readPixels(ctx, 128, 64);
  assert.deepEqual(px(image, 128, 32, 32), [255, 0, 0], 'inside the circle');
  assert.deepEqual(px(image, 128, 32, 4), [255, 255, 255], 'above it');
  assert.deepEqual(px(image, 128, 12, 12), [255, 255, 255], 'in the corner it leaves out');
  assert.deepEqual(px(image, 128, 64 + 12, 12), [0, 0, 255], 'the first square');
  assert.deepEqual(px(image, 128, 64 + 32, 32), [0, 0, 255], 'where the two overlap');
  assert.deepEqual(px(image, 128, 64 + 52, 52), [0, 0, 255], 'the second square');
  assert.deepEqual(px(image, 128, 64 + 52, 12), [255, 255, 255], 'outside both');
  wnd.destroy();
});

test("SvgView: a text's chunks are anchored where their text ends up", async () => {
  const { wnd, ctx } = freshWindow(100, 100);
  new SvgView(null)
    .setSvg(
      '<svg viewBox="0 0 100 100" width="100" height="100"><text x="50" y="40" text-anchor="middle" font-size="16" fill="#000">' +
        '<tspan x="50">mmmm</tspan><tspan x="50" dy="30" font-size="24">ii</tspan></text></svg>'
    )
    .draw(ctx, 0, 0);
  const image = await readPixels(ctx, 100, 100);
  // the columns each line has ink in
  const inked = (top, bottom) => {
    let left = 100;
    let right = -1;
    for (let y = top; y < bottom; y++) {
      for (let x = 0; x < 100; x++) {
        if (px(image, 100, x, y)[0] < 128) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
    }
    return [left, right];
  };
  const [l1, r1] = inked(25, 45);
  const [l2, r2] = inked(50, 75);
  assert.ok(r1 > l1 && r2 > l2, 'both lines drew');
  near((l1 + r1) / 2, 50, 3, 'the first line centred');
  near((l2 + r2) / 2, 50, 3, 'the second line centred, a line below');
  assert.ok(r1 - l1 > 2 * (r2 - l2), 'four m are wider than two i');
  wnd.destroy();
});

test('clip + globalAlpha through the a8 mask pipeline', async () => {
  const { wnd, ctx } = freshWindow(64, 64);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 32, 64);
  ctx.clip();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = 'red';
  ctx.fillRect(0, 0, 64, 64);
  ctx.restore();

  const image = await readPixels(ctx, 64, 64);
  const inside = px(image, 64, 16, 32);
  assert.ok(inside[0] > 200, 'red high inside the clip');
  near(inside[1], 127, 12, 'half-alpha blend toward white inside the clip');
  assert.deepEqual(px(image, 64, 48, 32), [255, 255, 255], 'outside the clip untouched');
  wnd.destroy();
});

test('line dash API: normalization, validation and save/restore', async () => {
  const { wnd, ctx } = freshWindow(32, 32);

  assert.deepEqual(ctx.getLineDash(), [], 'default is solid');
  assert.equal(ctx.lineDashOffset, 0, 'default offset');

  ctx.setLineDash([4, 2, 1]);
  assert.deepEqual(ctx.getLineDash(), [4, 2, 1, 4, 2, 1], 'odd-length list doubles');
  const copy = ctx.getLineDash();
  copy.push(99);
  assert.deepEqual(ctx.getLineDash(), [4, 2, 1, 4, 2, 1], 'getLineDash returns a copy');

  ctx.setLineDash([5, -1]);
  assert.deepEqual(ctx.getLineDash(), [4, 2, 1, 4, 2, 1], 'negative value invalidates the call');
  ctx.setLineDash([5, NaN]);
  assert.deepEqual(ctx.getLineDash(), [4, 2, 1, 4, 2, 1], 'non-finite value invalidates the call');

  ctx.lineDashOffset = 3;
  ctx.lineDashOffset = NaN;
  assert.equal(ctx.lineDashOffset, 3, 'non-finite offset assignment ignored');

  ctx.save();
  ctx.setLineDash([10, 10]);
  ctx.lineDashOffset = 7;
  ctx.restore();
  assert.deepEqual(ctx.getLineDash(), [4, 2, 1, 4, 2, 1], 'restore() brings the dash list back');
  assert.equal(ctx.lineDashOffset, 3, 'restore() brings the offset back');

  ctx.setLineDash([]);
  assert.deepEqual(ctx.getLineDash(), [], 'empty list resets to solid');
  wnd.destroy();
});

test('stroke: dashed line alternates on/gap and lineDashOffset shifts it', async () => {
  const { wnd, ctx } = freshWindow();

  ctx.strokeStyle = 'black';
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 10]);

  // pattern anchored at x=10: on [10,20), gap [20,30), on [30,40), ...
  ctx.beginPath();
  ctx.moveTo(10, 20);
  ctx.lineTo(150, 20);
  ctx.stroke();

  // offset 10 starts inside the gap: gap [10,20), on [20,30), ...
  ctx.lineDashOffset = 10;
  ctx.beginPath();
  ctx.moveTo(10, 60);
  ctx.lineTo(150, 60);
  ctx.stroke();

  const image = await readPixels(ctx, 160, 120);
  const ink = (x, y) => px(image, 160, x, y)[0] < 100;
  for (const x of [14, 34, 54]) assert.ok(ink(x, 20), `dash ink at x=${x}`);
  for (const x of [24, 44, 64]) assert.ok(!ink(x, 20), `gap at x=${x}`);
  // offset by 10: the pattern is inverted
  for (const x of [14, 34, 54]) assert.ok(!ink(x, 60), `offset line gap at x=${x}`);
  for (const x of [24, 44, 64]) assert.ok(ink(x, 60), `offset line ink at x=${x}`);
  // gaps do not leak outside the stroke width
  assert.ok(!ink(14, 30), 'no ink between the two lines');
  wnd.destroy();
});

test("stroke: lineCap 'round' inks beyond the endpoint where butt does not", async () => {
  const { wnd, ctx } = freshWindow();

  ctx.strokeStyle = 'black';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 30);
  ctx.lineTo(80, 30);
  ctx.stroke();

  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(30, 80);
  ctx.lineTo(80, 80);
  ctx.stroke();

  const image = await readPixels(ctx, 160, 120);
  const ink = (x, y) => px(image, 160, x, y)[0] < 100;
  // (82, 32): ~3.5px diagonally past the endpoint, well inside the r=5 cap
  assert.ok(ink(82, 32), 'round cap ink at ~45 degrees past the endpoint');
  assert.ok(ink(83, 30), 'round cap ink straight past the endpoint');
  assert.ok(!ink(86, 30), 'no ink beyond the cap radius');
  assert.ok(ink(79, 30), 'stroke body inked');
  // butt cap: same probes past the endpoint stay white
  assert.ok(!ink(82, 82), 'butt cap has no ink past the endpoint');
  assert.ok(!ink(83, 80), 'butt cap ends at the endpoint');
  assert.ok(ink(79, 80), 'butt stroke body inked');
  wnd.destroy();
});

test("stroke: lineJoin 'round' fills the outer corner arc, unlike bevel/miter", async () => {
  const probe = async (join) => {
    const { wnd, ctx } = freshWindow();
    ctx.strokeStyle = 'black';
    ctx.lineWidth = 20;
    ctx.lineJoin = join;
    ctx.beginPath();
    ctx.moveTo(30, 80);
    ctx.lineTo(80, 80);
    ctx.lineTo(80, 105);
    ctx.stroke();
    const image = await readPixels(ctx, 160, 120);
    wnd.destroy();
    const ink = (x, y) => px(image, 160, x, y)[0] < 100;
    return {
      body: ink(60, 80) && ink(80, 95),
      // (86, 74): inside the r=10 arc at the outer corner, but outside the
      // bevel chord (from (80,70) to (90,80)) — where round and bevel differ
      arc: ink(86, 74),
      // (89, 71): inside the square miter tip, outside the arc
      tip: ink(89, 71)
    };
  };

  const round = await probe('round');
  assert.ok(round.body, 'round: stroke body inked');
  assert.ok(round.arc, 'round: arc region at the outer corner is inked');
  assert.ok(!round.tip, 'round: square miter tip stays empty');

  const bevel = await probe('bevel');
  assert.ok(bevel.body, 'bevel: stroke body inked');
  assert.ok(!bevel.arc, 'bevel: arc region beyond the chord stays empty');

  const miter = await probe('miter');
  assert.ok(miter.arc && miter.tip, 'miter: fills the full square corner');
});

test('stroke: dash pattern continues around a closed rect with no seam cap', async () => {
  const { wnd, ctx } = freshWindow();

  ctx.strokeStyle = 'black';
  ctx.lineWidth = 4;
  ctx.setLineDash([8, 8]);
  // perimeter 256 is a whole number of patterns; offset 4 makes the last
  // dash straddle the seam: it runs up the left edge from (20, 24), around
  // the (20, 20) corner and along the top edge to (24, 20)
  ctx.lineDashOffset = 4;
  ctx.beginPath();
  ctx.rect(20, 20, 64, 64);
  ctx.stroke();

  const image = await readPixels(ctx, 160, 120);
  const ink = (x, y) => px(image, 160, x, y)[0] < 100;
  // top edge: on [20,24), gap [24,32), on [32,40), gap [40,48), ...
  assert.ok(!ink(26, 20), 'first gap on the top edge');
  assert.ok(ink(34, 20), 'first full dash on the top edge');
  assert.ok(!ink(42, 20), 'second gap on the top edge');
  assert.ok(ink(50, 20), 'second full dash on the top edge');
  // the merged seam-straddling run covers both sides of the corner
  assert.ok(ink(20, 22), 'seam corner covered on the left edge');
  assert.ok(ink(22, 20), 'seam corner covered on the top edge');
  assert.ok(!ink(52, 52), 'interior of the rect untouched');
  wnd.destroy();
});

test('stroke: round caps with globalAlpha < 1 do not double-darken the overlap', async () => {
  const { wnd, ctx } = freshWindow();

  ctx.strokeStyle = 'black';
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 60);
  ctx.lineTo(90, 60);
  ctx.stroke();

  const image = await readPixels(ctx, 160, 120);
  // the cap disk overlaps the stroke body around (85..90, 60); coverage is
  // accumulated in a clamped a8 mask, so the result is a single 50% blend
  const body = px(image, 160, 60, 60)[0];
  const overlap = px(image, 160, 87, 60)[0];
  near(body, 127, 12, 'stroke body at 50% alpha');
  near(overlap, 127, 12, 'cap/body overlap stays at 50% alpha');
  wnd.destroy();
});

test('protocol: FillRectangles Src/In on an a8 picture, verified via GetImage', async () => {
  const X = app.X;
  const Render = app.display.Render;

  const pid = X.AllocID();
  X.CreatePixmap(pid, app.display.screen[0].root, 8, 16, 16);
  const picId = X.AllocID();
  Render.CreatePicture(picId, pid, Render.a8);

  // Src fills coverage 0.5 everywhere, then In scales the left half by 0.5
  Render.FillRectangles(Render.PictOp.Src, picId, [0, 0, 0, 0.5], [0, 0, 16, 16]);
  Render.FillRectangles(Render.PictOp.In, picId, [0, 0, 0, 0.5], [0, 0, 8, 16]);

  // depth-8 GetImage packs one byte per pixel, rows padded to 4 bytes
  // (width 16 is already aligned)
  const img = await new Promise((resolve, reject) =>
    X.GetImage(2, pid, 0, 0, 16, 16, 0xffffffff, (err, res) => (err ? reject(err) : resolve(res)))
  );
  const alphaAt = (x, y) => img.data[y * 16 + x];
  near(alphaAt(12, 8), 128, 2, 'Src wrote coverage 0.5');
  near(alphaAt(3, 8), 64, 2, 'In multiplied coverage down to 0.25');

  Render.FreePicture(picId);
  X.FreePixmap(pid);
  X.ReleaseID(picId);
  X.ReleaseID(pid);
});

test('protocol: AddTraps accumulates antialiased coverage', async () => {
  const X = app.X;
  const Render = app.display.Render;

  const pid = X.AllocID();
  X.CreatePixmap(pid, app.display.screen[0].root, 8, 8, 8);
  const picId = X.AllocID();
  Render.CreatePicture(picId, pid, Render.a8);
  Render.FillRectangles(Render.PictOp.Src, picId, [0, 0, 0, 0], [0, 0, 8, 8]);

  // half-pixel-tall full-width span: about half coverage on row 2, and two
  // more adds on the same span must accumulate to full coverage
  const span = [0, 8, 2, 0, 8, 2.5]; // top l/r/y, bottom l/r/y
  Render.AddTraps(picId, 0, 0, span);
  const one = await new Promise((resolve, reject) =>
    X.GetImage(2, pid, 0, 0, 8, 8, 0xffffffff, (err, res) => (err ? reject(err) : resolve(res)))
  );
  // depth-8 GetImage: one byte per pixel, rows padded to 4 (8 is aligned)
  const alphaAt = (img, x, y) => img.data[y * 8 + x];
  // RENDER's Precise grid for a8 is 17 samples by 15 rows, the rows at
  // 1/30 + k/15 of the pixel; the top half holds 7 of them, and 7 × 17 =
  // 119. pixman servers give exactly this, as node-x11's has since 4.3.0.
  assert.equal(alphaAt(one, 4, 2), 119, 'half-covered row');
  assert.equal(alphaAt(one, 4, 3), 0, 'row below untouched');

  Render.AddTraps(picId, 0, 0, span);
  Render.AddTraps(picId, 0, 0, span);
  const three = await new Promise((resolve, reject) =>
    X.GetImage(2, pid, 0, 0, 8, 8, 0xffffffff, (err, res) => (err ? reject(err) : resolve(res)))
  );
  near(alphaAt(three, 4, 2), 255, 8, 'ADD accumulation clamps at full coverage');

  Render.FreePicture(picId);
  X.FreePixmap(pid);
  X.ReleaseID(picId);
  X.ReleaseID(pid);
});
