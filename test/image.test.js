// Pure client-side image decoding tests (no X server needed).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

import { Image, decodeImage, loadImage } from '../lib/image.js';

function encodePng(width, height, paint) {
  const png = new PNG({ width, height });
  paint(png.data);
  return PNG.sync.write(png);
}

test('decodeImage: PNG round-trips pixels', () => {
  const buf = encodePng(2, 1, (d) => {
    d.set([255, 0, 0, 255, 0, 0, 255, 128]); // red, half-transparent blue
  });
  const img = decodeImage(buf);
  assert.ok(img instanceof Image);
  assert.equal(img.width, 2);
  assert.equal(img.height, 1);
  assert.deepEqual([...img.data.subarray(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...img.data.subarray(4, 8)], [0, 0, 255, 128]);
});

test('decodeImage: JPEG decodes to full-alpha RGBA', () => {
  const raw = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < raw.length; i += 4) raw.set([200, 100, 50, 255], i);
  const enc = jpeg.encode({ width: 4, height: 4, data: raw }, 100);
  const img = decodeImage(enc.data);
  assert.equal(img.width, 4);
  assert.equal(img.height, 4);
  // lossy: just require the channel ordering to survive
  assert.ok(img.data[0] > 150, `r ${img.data[0]}`);
  assert.ok(img.data[2] < 120, `b ${img.data[2]}`);
  assert.equal(img.data[3], 255);
});

/** An 8 by 8 JPEG of one colour, all but losslessly encoded. */
function flatJpeg(colour) {
  const raw = Buffer.alloc(8 * 8 * 4);
  for (let i = 0; i < raw.length; i += 4) raw.set([...colour, 255], i);
  return Buffer.from(jpeg.encode({ width: 8, height: 8, data: raw }, 100).data);
}

test("decodeImage: a JPEG's colours are rounded to the nearest, not down", () => {
  const colours = [
    [128, 128, 255],
    [255, 128, 128],
    [128, 255, 128],
    [0, 0, 255],
    [255, 0, 0],
    [250, 240, 230],
  ];
  for (const colour of colours) {
    const [r, g, b] = decodeImage(flatJpeg(colour)).data;
    colour.forEach((c, i) =>
      assert.ok(Math.abs([r, g, b][i] - c) <= 1, `${colour} came out ${[r, g, b]}`)
    );
  }
  // and grey is what was stored
  assert.deepEqual([...decodeImage(flatJpeg([90, 90, 90])).data.subarray(0, 4)], [90, 90, 90, 255]);
});

test('decodeImage: an Adobe segment says how the colours are stored', () => {
  const stored = flatJpeg([128, 128, 255]);
  const adobe = (transform) => {
    const segment = Buffer.from([0xff, 0xee, 0, 14, ...Buffer.from('Adobe'), 0, 100, 0, 0, 0, 0, transform]);
    return Buffer.concat([stored.subarray(0, 2), segment, stored.subarray(2)]);
  };
  const plain = [...decodeImage(stored).data.subarray(0, 4)];
  const file = adobe(1);
  const before = Buffer.from(file);
  assert.deepEqual([...decodeImage(file).data.subarray(0, 4)], plain);
  assert.deepEqual(file, before, 'the bytes handed over are as they were');
  // as RGB, the luma and the two chromas are what is shown
  const [y, cb, cr] = decodeImage(adobe(0)).data;
  assert.ok(Math.abs(y - 142) <= 1 && Math.abs(cb - 191) <= 1 && Math.abs(cr - 118) <= 1, `${[y, cb, cr]}`);
});

test('decodeImage: rejects unknown formats', () => {
  assert.throws(() => decodeImage(Buffer.from('GIF89a not supported here')), /unsupported image format/);
});

test('loadImage: accepts buffers and rejects bad paths', async () => {
  const img = await loadImage(encodePng(1, 1, (d) => d.set([1, 2, 3, 255])));
  assert.equal(img.width, 1);
  await assert.rejects(loadImage('/nonexistent/na.png'));
});

test('Image: validates dimensions against data length', () => {
  assert.throws(() => new Image({ width: 2, height: 2, data: Buffer.alloc(4) }), /RGBA/);
  assert.throws(() => new Image({ width: 0, height: 2, data: Buffer.alloc(0) }), /positive/);
  const ok = new Image({ width: 1, height: 2, data: Buffer.alloc(8) });
  assert.equal(ok.height, 2);
});

// Each fixture is one small picture stored one way, beside the pixels
// libjpeg-turbo's djpeg makes of it (test/fixtures/README.md).
const JPEGS = {
  '1x1': 'chroma at full size: the inverse DCT alone',
  '2x1': 'chroma at half the width',
  '1x2': 'chroma at half the height',
  '2x2': 'chroma at half of both, as most photographs are',
  '2x2-progressive': 'the same in several scans',
  '2x2-narrow': 'too narrow for libjpeg to interpolate',
  '4x1': 'a quarter of the width, which libjpeg repeats'
};
for (const [name, what] of Object.entries(JPEGS)) {
  test(`decodeImage: a JPEG has libjpeg's pixels, ${what}`, () => {
    const file = (ext) => readFileSync(new URL(`fixtures/jpeg/${name}.${ext}`, import.meta.url));
    const ppm = file('ppm');
    const [header, width, height] = /^P6\n(\d+) (\d+)\n255\n/.exec(ppm.toString('latin1'));
    const img = decodeImage(file('jpg'));
    assert.deepEqual([img.width, img.height], [+width, +height]);
    const theirs = ppm.subarray(header.length);
    let off = 0;
    let worst = 0;
    for (let i = 0; i < theirs.length; i += 3) {
      let most = 0;
      for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(img.data[(i / 3) * 4 + c] - theirs[i + c]));
      if (most) off++;
      worst = Math.max(worst, most);
    }
    assert.equal(off, 0, `${off} of ${width * height} pixels differ, by up to ${worst}`);
  });
}

/** 8 by 8, Adobe's CMYK, from ImageMagick. */
const CMYK =
  '/9j/7gAOQWRvYmUAZAAAAAAC/9sAQwADAgIDAgIDAwMDBAMDBAUIBQUEBAUKBwcGCAwKDAwLCgsLDQ4SEA0OEQ4LCxAWEBETFBUV' +
  'FQwPFxgWFBgSFBUU/9sAQwEDBAQFBAUJBQUJFA0LDRQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU' +
  'FBQUFBQU/8AAFAgACAAIBAERAAIRAQMRAQQRAP/EABQAAQAAAAAAAAAAAAAAAAAAAAf/xAAgEAACAgICAgMAAAAAAAAAAAABAgME' +
  'BREGEwcxEiEj/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAiEQACAQQBBAMAAAAAAAAAAAABAgMEBREhEgATFUEGFDT/2gAOBAEA' +
  'AhEDEQQAAD8AFYORPhIX8vcwa9YvWou7CNjVrFVqvBIsbTxH4gMNLsAk/XonYKJlgu9V4ex/nhf7zdzTc1nC1IB3kZB7S61jLjqc' +
  'ejo/kzCxkt4a3EU8nqfg7F4OB2rNy3IcAesdJHjridqzloeNY9Z5clblFy+8vQEWWGZutkY6AX8wSApJ162SD//Z';

test('decodeImage: a JPEG in CMYK, or of more pixels than are decoded, is as it was', () => {
  // the frame's header says 65500 by 65500
  const huge = Buffer.from(flatJpeg([1, 2, 3]));
  const at = huge.indexOf(Buffer.from([0xff, 0xc0])) + 5;
  huge.writeUInt16BE(65500, at);
  huge.writeUInt16BE(65500, at + 2);
  assert.throws(() => decodeImage(huge), /65500x65500 is \d+MP over the 100MP decoded at most/);

  const cmyk = Buffer.from(CMYK, 'base64');
  const theirs = jpeg.decode(cmyk, { useTArray: true });
  const ours = decodeImage(cmyk);
  assert.deepEqual([ours.width, ours.height], [theirs.width, theirs.height]);
  for (let i = 0; i < theirs.data.length; i++) {
    assert.ok(Math.abs(ours.data[i] - theirs.data[i]) <= 3, `byte ${i}: ${ours.data[i]}, jpeg-js ${theirs.data[i]}`);
  }
});
