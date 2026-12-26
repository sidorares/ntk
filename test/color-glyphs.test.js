// Colour glyphs: a `COLR` font's glyphs drawn as their layers, each in its
// `CPAL` palette's colour (issue #593). fontkit gives a glyph of such a
// face no outline and no box, so every letter of one drew nothing, those
// with no layers among them.
//
// A layer is another glyph of the face, so what each should have drawn is
// that glyph drawn alone, in that colour, at that place: the reference of
// every pixel test here.
//
// Hermetic: node-x11's in-process pure-JS X server + the fixture font.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';

import xserver from 'x11/lib/xserver/index.js';

import { createClient, StaticFontSource } from '../lib/index.js';
import Font from '../lib/text/font.js';
import { colorFixture, FOREGROUND } from './helpers/color-fixture.js';

const VF = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'MonelogicsSubset[wght].ttf');

const W = 160;
const H = 64;
const SIZE = 40;
const X = 8;
const Y = 48;
const TEXT_COLOUR = '#336699';

const RED = [255, 0, 0];
const LIME = [0, 255, 0];
const BLUE = [0, 0, 255];
const GOLD = [255, 215, 0];
const css = ([r, g, b]) => `rgb(${r}, ${g}, ${b})`;

const PALETTES = [
  { colors: [RED, LIME] },
  { colors: [BLUE, GOLD], type: 2 },
  { colors: [GOLD, RED], type: 1 }
];

let app = null;
let plain = null; // the fixture as it is
let font = null; // with colour glyphs
const id = {};

before(async () => {
  plain = Font.fromData(readFileSync(VF), { key: 'mem:plain' });
  for (const ch of 'HAOL') id[ch] = plain.glyphIdFor(ch.codePointAt(0));
  const bytes = colorFixture(
    [
      // an O in the first colour under an H in the second and an L in the
      // text's
      [id.A, [[id.O, 0], [id.H, 1], [id.L, FOREGROUND]]],
      // a layer that is a colour glyph itself is its outline
      [id.O, [[id.A, 1]]]
    ],
    PALETTES
  );
  const server = xserver.createServer({ width: 320, height: 480 });
  const [serverEnd, clientEnd] = xserver.createStreamPair();
  server.addClientStream(serverEnd);
  const fontSource = new StaticFontSource();
  fontSource.add(bytes, { family: 'Colour' });
  fontSource.add(readFileSync(VF), { family: 'Plain' });
  app = await createClient({ stream: clientEnd, fontSource });
  font = app.fonts.match('Colour');
  plain = app.fonts.match('Plain');
});

after(async () => {
  if (app) await app.close();
});

async function paint(draw, { background = 'white' } = {}) {
  const pixmap = app.createPixmap({ width: W, height: H, depth: 32 });
  const ctx = pixmap.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.fillStyle = TEXT_COLOUR;
  draw(ctx);
  const image = await ctx.getImageData(0, 0, W, H);
  pixmap.destroy();
  return Buffer.from(image.data);
}

/** Glyphs of the plain face, each in a colour of its own, at one origin. */
const layered = (ctx, layers, { x = X, y = Y, size = SIZE } = {}) => {
  for (const [ch, colour] of layers) {
    ctx.drawGlyphs(ctx.Render.PictOp.Over, colour, [
      { run: { font: plain, size, glyphs: [{ id: id[ch], ax: 0, dx: 0, dy: 0 }] }, x, y }
    ]);
  }
};

const layout = (text, span = {}) =>
  app.fonts.layout([{ text, ...span }], { family: 'Colour', size: SIZE, color: TEXT_COLOUR });

const A = (palette) => [
  ['O', css(palette.colors[0])],
  ['H', css(palette.colors[1])],
  ['L', TEXT_COLOUR]
];

describe('colour glyphs', () => {
  test("a glyph is drawn as its layers, in the first palette and the text's colour", async () => {
    const want = await paint((ctx) => layered(ctx, A(PALETTES[0])));
    const got = await paint((ctx) => {
      ctx.font = `${SIZE}px Colour`;
      ctx.fillText('A', X, Y);
    });
    assert.ok(got.equals(want), 'fillText');
    const laid = layout('A');
    const same = await paint((ctx) => laid.draw(ctx, X, Y - laid.lines[0].baseline));
    assert.ok(same.equals(want), 'a layout');
  });

  test('a glyph with no layers is its outline, in the colour of the text', async () => {
    const want = await paint((ctx) => {
      ctx.font = `${SIZE}px Plain`;
      ctx.fillText('HLH', X, Y);
    });
    const got = await paint((ctx) => {
      ctx.font = `${SIZE}px Colour`;
      ctx.fillText('HLH', X, Y);
    });
    assert.ok(want.some((v, i) => v !== 255 && i % 4 !== 3), 'the reference has ink');
    assert.ok(got.equals(want));
  });

  test("a line's glyphs keep their places and their order around a colour one", async () => {
    const [h, a] = plain.shape('HA', SIZE).glyphs.map((g) => g.ax);
    const want = await paint((ctx) => {
      layered(ctx, [['H', TEXT_COLOUR]]);
      layered(ctx, A(PALETTES[0]), { x: X + h });
      layered(ctx, [['H', TEXT_COLOUR]], { x: X + h + a });
    });
    const got = await paint((ctx) => {
      ctx.font = `${SIZE}px Colour`;
      ctx.fillText('HAH', X, Y);
    });
    assert.ok(got.equals(want));
  });

  for (const [name, palette, drawn] of [
    ['an index', { base: 1 }, PALETTES[1]],
    ['light', { base: 'light' }, PALETTES[2]],
    ['dark', { base: 'dark' }, PALETTES[1]],
    ['an index the face has none at', { base: 9 }, PALETTES[0]],
    ['colours of its own', { colors: { 1: css(BLUE) } }, { colors: [RED, BLUE] }],
    ['both', { base: 1, colors: { 0: css(LIME), 7: css(RED) } }, { colors: [LIME, GOLD] }]
  ]) {
    test(`a span's palette: ${name}`, async () => {
      const want = await paint((ctx) => layered(ctx, A(drawn)));
      const laid = layout('A', { palette });
      const got = await paint((ctx) => laid.draw(ctx, X, Y - laid.lines[0].baseline));
      assert.ok(got.equals(want));
    });
  }

  test('a layer that is a colour glyph is its own outline', async () => {
    const want = await paint((ctx) => layered(ctx, [['A', css(LIME)]]));
    const got = await paint((ctx) => {
      ctx.font = `${SIZE}px Colour`;
      ctx.fillText('O', X, Y);
    });
    assert.ok(got.equals(want));
  });

  test('drawn at a size the outlines are trapezoids at', async () => {
    const size = 60.5;
    const run = (face, ch) => ({ font: face, size, glyphs: [{ id: id[ch], ax: 0, dx: 0, dy: 0 }] });
    const over = (ctx, colour, r) =>
      ctx.drawGlyphs(ctx.Render.PictOp.Over, colour, [
        { run: r, x: X, y: Y, textRendering: 'geometricPrecision' }
      ]);
    const want = await paint((ctx) => {
      for (const [ch, colour] of A(PALETTES[0])) over(ctx, colour, run(plain, ch));
    });
    const got = await paint((ctx) => over(ctx, null, run(font, 'A')));
    assert.ok(got.equals(want));
  });

  test('faded, it is one group: what is under a layer stays under it', async () => {
    const whole = await paint((ctx) => layered(ctx, A(PALETTES[0])), { background: null });
    const got = await paint(
      (ctx) => {
        ctx.globalAlpha = 0.5;
        ctx.font = `${SIZE}px Colour`;
        ctx.fillText('A', X, Y);
      },
      { background: null }
    );
    let most = 0;
    for (let i = 0; i < whole.length; i += 4) {
      most = Math.max(most, Math.abs(got[i + 3] - whole[i + 3] / 2));
      if (whole[i + 3] !== 255) continue;
      // straight colours: the group's own, half as opaque
      for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(got[i + c] - whole[i + c]) - 1);
    }
    assert.ok(most <= 1.5, `off by ${most}`);
  });

  test('an op that takes away takes away once, inside a clip that is no rectangle too', async () => {
    const clip = (ctx) => {
      ctx.beginPath();
      ctx.arc(X + 12, Y - 14, 13, 0, Math.PI * 2);
      ctx.clip();
    };
    for (const cut of [() => {}, clip]) {
      const want = await paint((ctx) => {
        cut(ctx);
        ctx.globalCompositeOperation = 'destination-out';
        const pixmap = app.createPixmap({ width: W, height: H, depth: 32 });
        const own = pixmap.getContext('2d');
        layered(own, A(PALETTES[0]));
        ctx.drawImage(own, 0, 0);
      });
      const got = await paint((ctx) => {
        cut(ctx);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.font = `${SIZE}px Colour`;
        ctx.fillText('A', X, Y);
      });
      let most = 0;
      for (let i = 0; i < want.length; i++) most = Math.max(most, Math.abs(want[i] - got[i]));
      assert.ok(most <= 1, `off by ${most}`);
      assert.ok(got.includes(0), 'something was taken away');
    }
  });

  test('its shadow is the shape of all its layers', async () => {
    const shadow = (draw) =>
      paint((ctx) => {
        ctx.shadowColor = 'black';
        ctx.shadowOffsetX = 60;
        draw(ctx);
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 60, H);
      });
    const want = await shadow((ctx) => {
      ctx.shadowColor = 'transparent';
      layered(ctx, [['O', 'black'], ['H', 'black'], ['L', 'black']], { x: X + 60 });
    });
    const got = await shadow((ctx) => {
      ctx.font = `${SIZE}px Colour`;
      ctx.fillText('A', X, Y);
    });
    assert.ok(got.equals(want));
  });

  test("its box and its coverage are its layers'", () => {
    const boxes = ['O', 'H', 'L'].map((ch) => plain.glyphExtents(id[ch], SIZE));
    const box = font.glyphExtents(id.A, SIZE);
    assert.equal(box.minX, Math.min(...boxes.map((b) => b.minX)));
    assert.equal(box.maxX, Math.max(...boxes.map((b) => b.maxX)));
    assert.equal(box.minY, Math.min(...boxes.map((b) => b.minY)));
    assert.equal(box.maxY, Math.max(...boxes.map((b) => b.maxY)));
    assert.deepEqual(font.glyphExtents(id.A, SIZE, true), plain.glyphExtents(id.A, SIZE));

    const of = (family, text) =>
      app.fonts.layout([{ text }], { family, size: SIZE }).coverage({ pad: 2 });
    // each raster is as wide as its own letter
    const at = ({ width, height, data }, x, y) => (x < width && y < height ? data[y * width + x] : 0);
    const layers = ['O', 'H', 'L'].map((ch) => of('Plain', ch));
    const got = of('Colour', 'A');
    let inked = 0;
    for (let y = 0; y < got.height; y++) {
      for (let x = 0; x < got.width; x++) {
        const v = at(got, x, y);
        const each = layers.map((layer) => at(layer, x, y));
        const all = each.reduce((a, b) => a + b, 0);
        assert.ok(v >= Math.max(...each) - 1 && v <= Math.min(255, all) + 1, `${x},${y}: ${v}`);
        inked += v;
      }
    }
    assert.ok(inked > 0);
  });

  test('advances, shaping and metrics are the face’s, colour or no', () => {
    const a = plain.shape('HAO', SIZE);
    const b = font.shape('HAO', SIZE);
    assert.deepEqual(
      b.glyphs.map(({ id, ax }) => [id, ax]),
      a.glyphs.map(({ id, ax }) => [id, ax])
    );
    assert.deepEqual(font.metrics(SIZE), plain.metrics(SIZE));
    assert.equal(plain.colorGlyphs, null);
  });

  test('a table cut short is no colour, and the text its outlines', () => {
    const bytes = colorFixture([[id.A, [[id.O, 0]]]], PALETTES);
    const count = bytes.readUInt16BE(4);
    for (let i = 0; i < count; i++) {
      const rec = 12 + i * 16;
      if (bytes.toString('latin1', rec, rec + 4) === 'COLR') {
        // its records past the end of the file
        bytes.writeUInt32BE(0x7fffffff, bytes.readUInt32BE(rec + 8) + 4);
      }
    }
    const face = Font.fromData(bytes, { key: 'mem:short' });
    assert.equal(face.colorGlyphs, null);
    assert.ok(face.outline(id.A, SIZE).length > 0);
  });
});
