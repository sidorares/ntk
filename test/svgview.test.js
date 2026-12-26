import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseDocument } from 'htmlparser2';

import { Path2D, flattenPath, matApply, matMultiply, matInvert } from '../lib/path.js';
import SvgView, { parseSvgTransform } from '../lib/widgets/svgview.js';

// A recording 2d-context stand-in with a working transform stack, so the
// widget can be exercised without an X server.
function mockCtx() {
  const calls = [];
  const ctx = {
    calls,
    _m: [1, 0, 0, 1, 0, 0],
    _stack: [],
    fillStyle: null,
    strokeStyle: null,
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    font: '',
    textAlign: 'start',
    save() {
      this._stack.push({ m: this._m.slice(), fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
      calls.push(['save']);
    },
    restore() {
      const s = this._stack.pop();
      if (s) {
        this._m = s.m;
        this.fillStyle = s.fillStyle;
        this.globalAlpha = s.globalAlpha;
      }
      calls.push(['restore']);
    },
    translate(x, y) {
      this._m = matMultiply(this._m, [1, 0, 0, 1, x, y]);
    },
    scale(x, y = x) {
      this._m = matMultiply(this._m, [x, 0, 0, y, 0, 0]);
    },
    transform(a, b, c, d, e, f) {
      this._m = matMultiply(this._m, [a, b, c, d, e, f]);
    },
    getTransform() {
      const [a, b, c, d, e, f] = this._m;
      return { a, b, c, d, e, f };
    },
    globalCompositeOperation: 'source-over',
    setTransform(a, b, c, d, e, f) {
      this._m = [a, b, c, d, e, f];
      calls.push(['setTransform', a, b, c, d, e, f]);
    },
    drawImage(image, x, y) {
      calls.push(['drawImage', image, x, y, this.globalAlpha, this.globalCompositeOperation]);
    },
    fillRect(x, y, w, h) {
      calls.push(['fillRect', x, y, w, h, this.fillStyle]);
    },
    fill(path, rule) {
      calls.push(['fill', path, rule, this.fillStyle, this.globalAlpha, this._m.slice(), this.globalCompositeOperation]);
    },
    stroke(path) {
      calls.push(['stroke', path, this.strokeStyle, this.lineWidth, this.globalAlpha]);
    },
    fillText(text, x, y) {
      calls.push(['fillText', text, x, y, this.font, this.textAlign, this.fillStyle, this.globalAlpha]);
    },
    // every character half an em wide, at the size the font names
    measureText(text) {
      const size = parseFloat(/([\d.]+)px/.exec(this.font)?.[1] ?? '10');
      return { width: [...text].length * size * 0.5 };
    },
    clip(path, rule) {
      calls.push(['clip', path, this._m.slice(), rule]);
    },
    createLinearGradient(x1, y1, x2, y2) {
      const g = { type: 'linear', x1, y1, x2, y2, stops: [], addColorStop(o, c) { this.stops.push([o, c]); return this; } };
      calls.push(['createLinearGradient', x1, y1, x2, y2]);
      return g;
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const g = { type: 'radial', x0, y0, r0, x1, y1, r1, stops: [], addColorStop(o, c) { this.stops.push([o, c]); return this; } };
      calls.push(['createRadialGradient', x0, y0, r0, x1, y1, r1]);
      return g;
    }
  };
  return ctx;
}

const of = (calls, name) => calls.filter((c) => c[0] === name);

test('parseSvgTransform: translate/scale/rotate/matrix compose', () => {
  const ms = parseSvgTransform('translate(10, 20) scale(2) matrix(1 0 0 1 5 5)');
  assert.equal(ms.length, 3);
  let m = [1, 0, 0, 1, 0, 0];
  for (const t of ms) m = matMultiply(m, t);
  assert.deepEqual(matApply(m, 0, 0), [20, 30]);

  const rot = parseSvgTransform('rotate(90 10 10)');
  let r = [1, 0, 0, 1, 0, 0];
  for (const t of rot) r = matMultiply(r, t);
  const [x, y] = matApply(r, 20, 10);
  assert.ok(Math.abs(x - 10) < 1e-9 && Math.abs(y - 20) < 1e-9);
});

test('setSvg reads viewBox and width/height for the natural size', () => {
  const view = new SvgView(null);
  view.setSvg('<svg width="64" height="32" viewBox="0 0 128 64"></svg>');
  assert.equal(view.naturalWidth, 64);
  assert.equal(view.naturalHeight, 32);
  assert.deepEqual(view.viewBox, [0, 0, 128, 64]);

  const vbOnly = new SvgView(null).setSvg('<svg viewBox="0 0 24 24"/>');
  assert.equal(vbOnly.naturalWidth, 24);
});

test('a pattern with no surface to draw on draws each tile where it goes, cut to the tile and to the shape', () => {
  const view = new SvgView(null);
  view.setSvg(
    '<svg width="100" height="100">' +
      '<pattern id="p" x="5" width="10" height="10" patternUnits="userSpaceOnUse">' +
      '<circle cx="2" cy="2" r="2" fill="#00f"/></pattern>' +
      '<rect width="30" height="20" fill="url(#p)"/></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0);
  // x from -5, the tile before the shape that reaches into it, to 25
  const dots = of(ctx.calls, 'fill').map((c) => [c[5][4], c[5][5]]);
  assert.deepEqual(dots, [
    [-5, 0], [5, 0], [15, 0], [25, 0],
    [-5, 10], [5, 10], [15, 10], [25, 10]
  ]);
  assert.ok(of(ctx.calls, 'fill').every((c) => c[3] === '#00f'), 'in its colour');
  // the shape first, then each tile
  assert.equal(of(ctx.calls, 'clip').length, 1 + dots.length);

  // too many tiles to draw one at a time: none
  const many = new SvgView(null).setSvg(
    '<svg width="100" height="100"><pattern id="p" width=".01" height=".01">' +
      '<rect width="1" height="1"/></pattern><rect width="100" height="100" fill="url(#p)"/></svg>'
  );
  const quiet = mockCtx();
  many.draw(quiet, 0, 0);
  assert.equal(of(quiet.calls, 'fill').length, 0);
});

test('rect/circle/path elements fill with inherited styles', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 100 100">
    <g fill="#ff0000">
      <rect x="10" y="10" width="30" height="30"/>
      <circle cx="70" cy="70" r="10" fill="#00ff00"/>
    </g>
    <path d="M0 0 H10 V10 Z" fill="none" stroke="blue" stroke-width="3"/>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);

  const fills = of(ctx.calls, 'fill');
  assert.equal(fills.length, 2);
  assert.equal(fills[0][3], '#ff0000'); // inherited from <g>
  assert.equal(fills[1][3], '#00ff00'); // own attribute wins
  assert.ok(fills[0][1] instanceof Path2D);

  const strokes = of(ctx.calls, 'stroke');
  assert.equal(strokes.length, 1);
  assert.equal(strokes[0][2], 'blue');
  assert.equal(strokes[0][3], 3);
});

test('stroke-dasharray and stroke-dashoffset dash a stroke, are inherited, and leave what is stroked after them solid', () => {
  // a dotted border drawn as a rect (diabrowser.com's privacy card), and
  // the forms the property comes in: commas, an odd count, `none`, a
  // pattern of nothing, and an error, which leaves what is inherited
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 100 100">
    <g stroke="black" stroke-dasharray="1 6" stroke-dashoffset="3.5" fill="none">
      <rect width="10" height="10"/>
      <rect width="10" height="10" style="stroke-dasharray: 4, 2, 1; stroke-dashoffset: -2px"/>
      <rect width="10" height="10" stroke-dasharray="none"/>
      <rect width="10" height="10" stroke-dasharray="0 0"/>
      <rect width="10" height="10" stroke-dasharray="2 -1"/>
    </g>
    <rect width="10" height="10" fill="none" stroke="red"/>
  </svg>`);
  const ctx = mockCtx();
  const calls = [];
  let dash = [];
  ctx.lineDashOffset = 0;
  ctx.setLineDash = (segments) => {
    dash = segments.slice();
  };
  const stroke = ctx.stroke;
  ctx.stroke = function (path) {
    calls.push([dash, this.lineDashOffset]);
    stroke.call(this, path);
  };
  view.draw(ctx, 0, 0, 100, 100);
  assert.deepEqual(calls, [
    [[1, 6], 3.5],
    [[4, 2, 1], -2],
    [[], 0],
    [[], 0],
    [[1, 6], 3.5],
    [[], 0],
  ]);
});

test('viewBox scaling reaches the context transform', () => {
  const view = new SvgView(null);
  view.setSvg('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const fill = of(ctx.calls, 'fill')[0];
  const m = fill[5];
  assert.deepEqual(matApply(m, 10, 10), [100, 100]); // 10x scale
});

test('group transform and opacity apply to children', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 100 100">
    <g transform="translate(50 0)" opacity="0.5">
      <rect width="10" height="10" fill-opacity="0.5" fill="black"/>
    </g>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const fill = of(ctx.calls, 'fill')[0];
  assert.equal(fill[4], 0.25); // 0.5 group * 0.5 fill-opacity
  assert.deepEqual(matApply(fill[5], 0, 0), [50, 0]);
});

test('fill-rule=evenodd is forwarded', () => {
  const view = new SvgView(null);
  view.setSvg('<svg viewBox="0 0 10 10"><path d="M0 0h10v10h-10z M2 2h6v6h-6z" fill-rule="evenodd"/></svg>');
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  assert.equal(of(ctx.calls, 'fill')[0][2], 'evenodd');
});

test('linearGradient paint resolves via url(#id) in user coordinates', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 10 10">
    <defs>
      <linearGradient id="g">
        <stop offset="0%" stop-color="#ff0000"/>
        <stop offset="100%" stop-color="#0000ff" stop-opacity="0.5"/>
      </linearGradient>
    </defs>
    <rect width="10" height="10" fill="url(#g)"/>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const fill = of(ctx.calls, 'fill')[0];
  const gradient = fill[3];
  assert.equal(gradient.type, 'linear');
  // objectBoundingBox 0..1 over a 10x10 shape, in the shape's own units:
  // the 10x viewBox scale is the context's transform to apply, not ours
  assert.deepEqual([gradient.x1, gradient.y1, gradient.x2, gradient.y2], [0, 0, 10, 0]);
  assert.equal(gradient.stops.length, 2);
  assert.equal(gradient.stops[1][1], 'rgba(0, 0, 255, 0.5)');
});

test('an element that is display: none is not drawn, nor anything in it', () => {
  // SVG 1.1, 11.5: `display` is not inherited, and nothing in an element
  // that is `none` is rendered, whatever it says of itself. Illustrator
  // exports a hidden layer as `<g display="none">` around shapes it marks
  // `display="inline"`, and every hidden layer of such a file was drawn
  // over the one that shows
  const view = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10">
      <g><circle cx="5" cy="5" r="4" fill="#fff"/></g>
      <g display="none"><rect display="inline" width="10" height="10" fill="#c157a1"/></g>
      <g style="display: none"><rect width="10" height="10" fill="#00f"/></g>
      <rect display="none" width="10" height="10" fill="#0f0"/>
      <g display="inline"><rect width="2" height="2" fill="#f00"/></g>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  assert.deepEqual(
    of(ctx.calls, 'fill').map((call) => call[3]),
    ['#fff', '#f00'],
    'the layers that show, and none of the hidden ones'
  );
  // and what is not drawn is none of the document's paints
  const icon = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#333"/>
      <g display="none"><rect display="inline" width="10" height="10" fill="#c157a1"/></g></svg>`
  );
  assert.equal(icon.paintKind, 'mono');
  assert.equal(icon.soloPaint, '#333');
});

test('what display: none hides can still be referenced, and a use of it draws nothing', () => {
  // SVG 2, 5.3: a symbol, a gradient and what is in a hidden group are
  // still there for a use or a url() to name; an element that is itself
  // display: none is drawn as nothing through a use too
  const view = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10">
      <defs style="display: none">
        <linearGradient id="g" display="none"><stop offset="0" stop-color="#f00"/></linearGradient>
      </defs>
      <symbol id="s" display="none"><rect width="1" height="1" fill="#100"/></symbol>
      <g display="none"><rect id="in" width="1" height="1" fill="#200"/></g>
      <rect id="off" display="none" width="1" height="1" fill="#300"/>
      <use href="#s"/>
      <use href="#in"/>
      <use href="#off"/>
      <rect width="1" height="1" fill="url(#g)"/>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  const fills = of(ctx.calls, 'fill').map((call) => call[3]);
  assert.deepEqual(fills.slice(0, 2), ['#100', '#200']);
  assert.equal(fills.length, 3);
  assert.equal(fills[2].type, 'linear');
});

test('a shape whose visibility is hidden is not drawn, and one in a hidden group can show again', () => {
  // SVG 1.1, 11.5: `visibility` is inherited, unlike `display`, and hides
  // only what an element paints itself. A group that is hidden still holds
  // what says `visible`
  const view = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10">
      <rect visibility="hidden" width="1" height="1" fill="#100"/>
      <rect style="visibility: collapse" width="1" height="1" fill="#200"/>
      <rect visibility="hidden" style="visibility: visible" width="1" height="1" fill="#300"/>
      <rect visibility="hidden" style="visibility: sideways" width="1" height="1" fill="#400"/>
      <g visibility="hidden">
        <rect width="1" height="1" fill="#500"/>
        <rect visibility="visible" width="1" height="1" fill="#600"/>
        <g><rect width="1" height="1" fill="#700"/></g>
        <text x="0" y="5">hidden</text>
      </g>
      <defs><rect id="plain" width="1" height="1"/></defs>
      <use href="#plain" visibility="hidden" fill="#800"/>
      <use href="#plain" fill="#900"/>
      <text x="0" y="5" style="visibility:hidden">hidden too</text>
      <text x="0" y="5">shown</text>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  assert.deepEqual(
    of(ctx.calls, 'fill').map((call) => call[3]),
    ['#300', '#600', '#900'],
    'inline style over the attribute, a child that shows itself, a use that is not hidden'
  );
  assert.deepEqual(of(ctx.calls, 'fillText').map((call) => call[1]), ['shown']);

  // and a hidden shape paints none of the document's colours
  const icon = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10" fill="currentColor"><rect width="10" height="10"/>
      <rect visibility="hidden" width="4" height="4" fill="#c157a1"/>
      <g style="visibility: hidden"><text fill="#00f">x</text><path d="M0 0h1v1z" stroke="#0f0"/></g></svg>`
  );
  assert.equal(icon.paintKind, 'mono');
  assert.equal(icon.soloPaint, 'currentColor');
  // what shows itself again in a hidden group is counted
  const shown = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10" fill="currentColor"><rect width="10" height="10"/>
      <g visibility="hidden"><rect visibility="visible" width="4" height="4" fill="#c157a1"/></g></svg>`
  );
  assert.equal(shown.paintKind, 'multi');
});

test('opacity in an inline style is read, and wins over the attribute', () => {
  // as fill-opacity and stroke-opacity already were: `style="opacity:.2"`
  // drew an opaque shape
  const view = new SvgView(null).setSvg(
    `<svg viewBox="0 0 10 10">
      <rect style="opacity:.2" width="1" height="1"/>
      <rect opacity="0.9" style="opacity: 0.4" width="1" height="1"/>
      <rect opacity="50%" width="1" height="1"/>
      <rect opacity="0.6" style="opacity: bold" width="1" height="1"/>
      <rect opacity="3" width="1" height="1"/>
      <g style="opacity: .5"><rect width="1" height="1" style="opacity: .5; fill-opacity: 40%"/></g>
      <rect style="opacity: 0" width="1" height="1"/>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  const alphas = of(ctx.calls, 'fill').map((call) => Math.round(call[4] * 1e6) / 1e6);
  // a percentage is of 1, a declaration it cannot read leaves the
  // attribute's, a value past 1 is 1, a group's multiplies down, and what
  // is transparent is not drawn at all
  assert.deepEqual(alphas, [0.2, 0.4, 0.5, 0.6, 1, 0.1]);
});

test('a nested <svg> is a viewport at its x and y, not a group', () => {
  // SVG 2, 8.2: the inner document's origin is its x,y, and what it draws
  // is clipped to its width by height
  const view = new SvgView(null).setSvg(
    `<svg width="40" height="40">
      <svg x="10" y="10" width="20" height="20"><rect width="20" height="20" fill="#cf222e"/></svg>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 40, 40);
  const [fill] = of(ctx.calls, 'fill');
  assert.deepEqual(matApply(fill[5], 0, 0), [10, 10]);
  assert.deepEqual(matApply(fill[5], 20, 20), [30, 30]);
  const [clip] = of(ctx.calls, 'clip');
  assert.ok(clip, 'the viewport is a clip');
  // the clip is the viewport, set in the space around it
  assert.deepEqual(matApply(clip[2], 0, 0), [0, 0]);
  assert.deepEqual(flattenPath(clip[1]._cmds)[0].pts, [10, 10, 30, 10, 30, 30, 10, 30]);
  // and nothing of it outlives it
  const saves = of(ctx.calls, 'save').length;
  assert.equal(of(ctx.calls, 'restore').length, saves);
});

test('a nested <svg> fits its viewBox as preserveAspectRatio says', () => {
  const at = (par) => {
    const view = new SvgView(null).setSvg(
      `<svg width="40" height="40"><svg x="4" y="8" width="32" height="24" viewBox="0 0 10 10"${
        par ? ` preserveAspectRatio="${par}"` : ''
      }><rect width="10" height="10"/></svg></svg>`
    );
    const ctx = mockCtx();
    view.draw(ctx, 0, 0, 40, 40);
    const m = of(ctx.calls, 'fill')[0][5];
    return [...matApply(m, 0, 0), ...matApply(m, 10, 10)].map((v) => Math.round(v * 1e6) / 1e6);
  };
  // xMidYMid meet: 24 square, centred across the 32
  assert.deepEqual(at(null), [8, 8, 32, 32]);
  assert.deepEqual(at('xMidYMid meet'), [8, 8, 32, 32]);
  assert.deepEqual(at('xMinYMax'), [4, 8, 28, 32]);
  assert.deepEqual(at('xMaxYMin meet'), [12, 8, 36, 32]);
  // slice: 32 square, over the 24 and clipped to it
  assert.deepEqual(at('xMinYMin slice'), [4, 8, 36, 40]);
  assert.deepEqual(at('xMidYMid slice'), [4, 4, 36, 36]);
  // none stretches it
  assert.deepEqual(at('none'), [4, 8, 36, 32]);
  // a value it cannot read is the default, all of it
  assert.deepEqual(at('xMidYMad slice'), [8, 8, 32, 32]);
});

test('a nested <svg> takes percentages of the viewport around it, and its viewBox origin', () => {
  const view = new SvgView(null).setSvg(
    `<svg viewBox="0 0 40 40">
      <svg x="25%" y="25%" width="50%" height="50%">
        <rect width="100%" height="100%" fill="#1a7f37"/>
        <svg x="50%" width="50%" height="50%"><rect width="4" height="4" fill="#cf222e"/></svg>
      </svg>
      <svg x="5" y="5" width="30" height="30" viewBox="10 10 20 20"><rect x="10" y="10" width="1" height="1" fill="#000"/></svg>
      <svg><rect width="1" height="1" fill="#fff"/></svg>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 80, 80);
  const [, inner, origin, full] = of(ctx.calls, 'fill');
  // the viewBox's user space is 40 across, drawn at 80: twice what it says
  assert.deepEqual(matApply(inner[5], 0, 0), [40, 20], 'half of the 20 it sits in, from 10,10');
  assert.deepEqual(matApply(origin[5], 10, 10), [10, 10], 'the viewBox origin goes to its x,y');
  assert.deepEqual(matApply(full[5], 0, 0), [0, 0], 'no x, y, width or height is all of it');
  assert.equal(of(ctx.calls, 'clip').length, 4);
});

test('a nested <svg> is not clipped where its overflow is visible, and draws nothing at size zero', () => {
  const view = new SvgView(null).setSvg(
    `<svg width="40" height="40">
      <svg x="10" y="10" width="20" height="20" overflow="visible"><rect width="1" height="1" fill="#100"/></svg>
      <svg x="10" y="10" width="20" height="20" style="overflow: auto"><rect width="1" height="1" fill="#200"/></svg>
      <svg width="0" height="20"><rect width="1" height="1" fill="#300"/></svg>
      <svg width="-5"><rect width="1" height="1" fill="#400"/></svg>
      <svg viewBox="0 0 0 10"><rect width="1" height="1" fill="#500"/></svg>
      <svg viewBox="0 0 -10 10" x="3"><rect width="1" height="1" fill="#600"/></svg>
    </svg>`
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 40, 40);
  const fills = of(ctx.calls, 'fill');
  assert.deepEqual(fills.map((call) => call[3]), ['#100', '#200', '#600']);
  assert.equal(of(ctx.calls, 'clip').length, 1, 'only the one whose overflow is not visible');
  // a negative viewBox is an error, and is ignored rather than the element
  assert.deepEqual(matApply(fills[2][5], 0, 0), [3, 0]);
});

test('a gradient takes what it does not set, and its stops, from the one its href names', () => {
  // SVG 1.1, 13.2.2: an editor writes the stops once and points every
  // gradient that uses them at it. Read without the reference each had no
  // stops, and what it filled was not drawn
  const view = new SvgView(null);
  view.setSvg(`<svg xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 10">
    <defs>
      <linearGradient id="stops" gradientUnits="userSpaceOnUse" x2="7">
        <stop offset="0" stop-color="#ff0000"/>
        <stop offset="1" stop-color="#0000ff"/>
      </linearGradient>
      <linearGradient id="line" xlink:href="#stops" x1="2" y1="3"/>
      <linearGradient id="twice" href="#line" y2="9"/>
      <radialGradient id="round" href="#twice" cx="4" cy="5" r="6"/>
      <linearGradient id="own" href="#stops"><stop offset="0.5" stop-color="#00ff00"/></linearGradient>
      <linearGradient id="self" href="#loop"/><linearGradient id="loop" href="#self"/>
    </defs>
    <rect width="10" height="10" fill="url(#line)"/>
    <rect width="10" height="10" fill="url(#twice)"/>
    <rect width="10" height="10" fill="url(#round)"/>
    <rect width="10" height="10" fill="url(#own)"/>
    <rect width="10" height="10" fill="url(#loop)"/>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 20, 10);
  const [line, twice, round, own, loop] = of(ctx.calls, 'fill').map((fill) => fill[3]);
  const colors = (g) => g.stops.map((stop) => stop[1]);
  // its own x1 and y1, the other's units and x2, and the other's stops
  assert.deepEqual([line.x1, line.y1, line.x2, line.y2], [2, 3, 7, 0]);
  assert.deepEqual(colors(line), ['#ff0000', '#0000ff']);
  // through a gradient that itself takes after one
  assert.deepEqual([twice.x1, twice.y1, twice.x2, twice.y2], [2, 3, 7, 9]);
  assert.deepEqual(colors(twice), ['#ff0000', '#0000ff']);
  // a radial one takes a linear one's stops and units, and none of its line
  assert.equal(round.type, 'radial');
  assert.deepEqual([round.x1, round.y1, round.r1], [4, 5, 6]);
  assert.deepEqual(colors(round), ['#ff0000', '#0000ff']);
  // stops of its own are the ones it has
  assert.deepEqual(colors(own), ['#00ff00']);
  // and two that name each other are read once each
  assert.deepEqual(colors(loop), []);
});

test('a gradient is set through its gradientTransform', () => {
  const view = new SvgView(null);
  const gradient = (attrs) =>
    `<linearGradient ${attrs}><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>`;
  view.setSvg(`<svg viewBox="0 0 10 10">
    <defs>
      ${gradient('id="moved" gradientUnits="userSpaceOnUse" x2="10" gradientTransform="translate(5, 1)"')}
      ${gradient('id="stretched" gradientUnits="userSpaceOnUse" x2="10" y2="10" gradientTransform="scale(2, 1)"')}
      ${gradient('id="turned" gradientTransform="rotate(90)"')}
      <radialGradient id="round" gradientUnits="userSpaceOnUse" cx="5" cy="5" r="5"
        gradientTransform="translate(1, 2) scale(2)"><stop offset="0" stop-color="#f00"/></radialGradient>
    </defs>
    <rect width="10" height="10" fill="url(#moved)"/>
    <rect width="10" height="10" fill="url(#stretched)"/>
    <rect x="10" y="20" width="10" height="40" fill="url(#turned)"/>
    <rect width="10" height="10" fill="url(#round)"/>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  const [moved, stretched, turned, round] = of(ctx.calls, 'fill').map((fill) => fill[3]);
  const line = (g) => [g.x1, g.y1, g.x2, g.y2].map((v) => Math.round(v * 1e6) / 1e6);
  assert.deepEqual(line(moved), [5, 1, 15, 1]);
  // stretched across, its lines of one colour lean, and the gradient's
  // line is the one square to them: not where the matrix takes its end,
  // (20, 10), which would run the colours along a line they do not cross
  assert.deepEqual(line(stretched), [0, 0, 8, 16]);
  // in the box's own space where that is its units: a quarter turn about
  // the box's corner, across a box four times as tall as it is wide
  assert.deepEqual(line(turned), [10, 20, 10, 60]);
  // a circle's centre goes with the matrix, and its radius with its scale
  assert.deepEqual([round.x1, round.y1, round.r1], [11, 12, 10]);
});

test('a <switch> draws its child through its own transform and opacity, as a <g> would', () => {
  // how CSS Zen Garden 219's footer.svg wraps each icon: nothing under a
  // switch was drawn, since it was read as a shape and had no geometry
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 100 100">
    <switch transform="matrix(2,0,0,3,10,20)" opacity="0.5">
      <path d="M0 0h4v4z" fill="#ffffff" fill-opacity="0.5"/>
    </switch>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const fills = of(ctx.calls, 'fill');
  assert.equal(fills.length, 1);
  assert.equal(fills[0][3], '#ffffff');
  assert.equal(fills[0][4], 0.25, 'the switch opacity times the fill-opacity');
  assert.deepEqual(matApply(fills[0][5], 4, 4), [18, 32]);
});

test('a <switch> draws the first child whose conditions hold, and none of the rest', () => {
  const draw = (body, opts) => {
    const view = new SvgView(null, opts).setSvg(`<svg viewBox="0 0 10 10">${body}</svg>`);
    const ctx = mockCtx();
    view.draw(ctx, 0, 0, 10, 10);
    return { fills: of(ctx.calls, 'fill').map((call) => call[3]), texts: of(ctx.calls, 'fillText').map((call) => call[1]) };
  };
  const rect = (attrs) => `<rect width="10" height="10" ${attrs}/>`;

  // a child with no conditions holds, so the one after it is never reached
  assert.deepEqual(draw(`<switch>${rect('fill="#100"')}${rect('fill="#200"')}</switch>`).fills, ['#100']);
  // how Illustrator writes a document: its own data behind an extension
  // nothing else supports, and what everyone else draws after it
  assert.deepEqual(
    draw(`<switch>
      <foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" width="1" height="1"/>
      <g>${rect('fill="#100"')}</g>
    </switch>`).fills,
    ['#100']
  );
  assert.deepEqual(draw(`<switch>${rect('requiredExtensions="" fill="#100"')}${rect('fill="#200"')}</switch>`).fills, ['#200']);
  // how draw.io writes a label: HTML for a renderer with foreignObject, and
  // the text for one without, which this is
  assert.deepEqual(
    draw(`<switch>
      <foreignObject requiredFeatures="http://www.w3.org/TR/SVG11/feature#Extensibility" width="10" height="10"/>
      <text x="1" y="8">label</text>
    </switch>`).texts,
    ['label']
  );
  // a feature it does draw holds, as does one it does not know
  assert.deepEqual(
    draw(`<switch>${rect('requiredFeatures="http://www.w3.org/TR/SVG11/feature#Shape" fill="#100"')}${rect('fill="#200"')}</switch>`).fills,
    ['#100']
  );
  // the one chosen is drawn as it says, so one that is display: none is
  // chosen, and draws nothing in place of the next
  assert.deepEqual(draw(`<switch>${rect('display="none" fill="#100"')}${rect('fill="#200"')}</switch>`).fills, []);
  // and none holding draws nothing
  assert.deepEqual(draw(`<switch>${rect('requiredExtensions="x" fill="#100"')}</switch>`).fills, []);
});

test('systemLanguage holds for the languages the view reads, narrowed or widened by a subtag', () => {
  const view = (languages) =>
    new SvgView(null, { languages }).setSvg(`<svg viewBox="0 0 10 10">
      <switch>
        <rect width="10" height="10" systemLanguage="fr" fill="#100"/>
        <rect width="10" height="10" systemLanguage="en-US, de" fill="#200"/>
        <rect width="10" height="10" systemLanguage="" fill="#300"/>
        <rect width="10" height="10" fill="#400"/>
      </switch>
      <rect width="10" height="10" systemLanguage="fr-CA" fill="#500"/>
    </svg>`);
  const fills = (languages) => {
    const ctx = mockCtx();
    view(languages).draw(ctx, 0, 0, 10, 10);
    return of(ctx.calls, 'fill').map((call) => call[3]);
  };
  // outside a switch too, a shape whose conditions fail is not drawn
  assert.deepEqual(fills(['fr']), ['#100', '#500']);
  assert.deepEqual(fills(['FR-ca']), ['#100', '#500']);
  assert.deepEqual(fills(['en']), ['#200']);
  assert.deepEqual(fills(['de-CH']), ['#200']);
  // an empty one never holds, and the child after it with none is the one
  assert.deepEqual(fills(['en-GB']), ['#400']);
  assert.deepEqual(fills(['ja', 'en-us']), ['#200'], 'any of them');
  // what a view reads by default is a list of lowercase tags
  for (const tag of new SvgView(null).languages) assert.match(tag, /^[a-z0-9-]+$/);
});

test('a <switch> read from an HTML parse, its attribute names lowercased', () => {
  const doc = parseDocument(
    `<svg viewBox="0 0 10 10"><switch>
      <rect width="10" height="10" requiredExtensions="x" fill="#100"/>
      <rect width="10" height="10" systemLanguage="de" fill="#200"/>
      <rect width="10" height="10" fill="#300"/>
    </switch></svg>`
  );
  const ctx = mockCtx();
  new SvgView(null, { languages: ['en'] }).setSvgDom(doc.children[0]).draw(ctx, 0, 0, 10, 10);
  assert.deepEqual(of(ctx.calls, 'fill').map((call) => call[3]), ['#300']);
});

test('paint scan: only the child a <switch> chooses counts', () => {
  const view = new SvgView(null, { languages: ['en'] }).setSvg(`<svg viewBox="0 0 10 10"><switch>
    <rect width="10" height="10" systemLanguage="de" fill="#f00"/>
    <rect width="10" height="10" fill="currentColor"/>
    <rect width="10" height="10" fill="#00f"/>
  </switch></svg>`);
  assert.equal(view.paintKind, 'mono');
  assert.equal(view.soloPaint, 'currentColor');
});

test('use references defs content with x/y offset', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 100 100">
    <defs><rect id="unit" width="10" height="10"/></defs>
    <use href="#unit" x="30" y="40"/>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const fill = of(ctx.calls, 'fill')[0];
  assert.deepEqual(matApply(fill[5], 0, 0), [30, 40]);
});

test('unsupported/non-rendered elements are skipped without errors', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 10 10">
    <title>hi</title><desc>x</desc>
    <filter id="f"/><mask id="m"/><clipPath id="c"/>
    <rect width="5" height="5"/>
  </svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  assert.equal(of(ctx.calls, 'fill').length, 1);
});

test('text is anchored by its measured width, not by textAlign', () => {
  const view = new SvgView(null);
  view.setSvg('<svg viewBox="0 0 100 100"><text x="50" y="50" font-size="10" text-anchor="middle" fill="black">hi</text></svg>');
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const t = of(ctx.calls, 'fillText')[0];
  assert.equal(t[1], 'hi');
  // react-x11's native contexts draw every run from its left, whatever
  // textAlign says, so the run is moved there instead
  assert.equal(t[5], 'left');
  assert.equal(t[2], 45, 'two characters of 5 centred on 50');
  assert.equal(t[4], '10px sans-serif'); // 10 * scale(1) at 100/100
});

// --- text: spans, chunks, white space, fonts ------------------------------

/** The runs a drawing sets, as `{ text, x, y, font, fill }`. */
const runs = (ctx) =>
  of(ctx.calls, 'fillText').map(([, text, x, y, font, , fill]) => ({ text, x, y, font, fill }));

const near = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-6, `${what}: ${got}, want ${want}`);

test("bun.sh's badge: two tspans are two chunks, each centred, in its own size and in capitals", () => {
  const view = new SvgView(null).setSvg(
    '<svg viewBox="0 0 100 100"><text x="50" y="46" text-anchor="middle" fill="#111" font-size="11" ' +
      'font-weight="800" font-family="var(--font-sans)" letter-spacing="0.02em" style="text-transform:uppercase">' +
      '<tspan x="50">replaces</tspan><tspan x="50" dy="1.15em" font-size="14">Node.js</tspan></text></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100);
  const all = runs(ctx);
  const lines = [...new Set(all.map((r) => r.y))];
  assert.equal(lines.length, 2, 'one line a chunk');
  near(lines[0], 46, 'the first chunk at the text y');
  // the second tspan's em is its own 14px
  near(lines[1], 46 + 1.15 * 14, 'the second chunk a line below it');
  const line = (y) => all.filter((r) => r.y === y);
  assert.equal(line(lines[0]).map((r) => r.text).join(''), 'REPLACES');
  assert.equal(line(lines[1]).map((r) => r.text).join(''), 'NODE.JS');
  // a family that leans on a custom property is the one inherited
  assert.equal(line(lines[0])[0].font, '800 11px sans-serif');
  assert.equal(line(lines[1])[0].font, '800 14px sans-serif');
  for (const [y, size, count] of [
    [lines[0], 11, 8],
    [lines[1], 14, 7]
  ]) {
    // spaced, each letter is a run, half an em wide and 0.02em of the
    // text's 11px apart: an em is of the element it is set on, and what a
    // span inherits is the length it came to
    const step = size * 0.5 + 11 * 0.02;
    const first = line(y)[0].x;
    near(first, 50 - (count * step) / 2, `the chunk of ${count} centred on 50`);
    line(y).forEach((r, i) => near(r.x, first + i * step, `letter ${i}`));
  }
  assert.equal(all[0].fill, '#111');
});

test('white space collapses across spans, and goes at either end', () => {
  const view = new SvgView(null).setSvg(
    '<svg width="100" height="20"><text x="0" y="10">  a \n\t <tspan>b</tspan>  c  </text></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 20);
  assert.deepEqual(
    runs(ctx).map((r) => [r.text, r.x]),
    [
      ['a ', 0],
      ['b', 16],
      [' c', 24]
    ]
  );

  const kept = mockCtx();
  new SvgView(null)
    .setSvg('<svg width="100" height="20"><text xml:space="preserve" x="0" y="10"> a\n b </text></svg>')
    .draw(kept, 0, 0, 100, 20);
  assert.deepEqual(runs(kept).map((r) => r.text), [' a  b ']);
});

test('x, y, dx and dy place characters one by one, the innermost list winning', () => {
  const view = new SvgView(null).setSvg(
    '<svg width="100" height="20"><text x="0 10 20" y="5" dy="0 2">ab<tspan x="40">cd</tspan></text></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 20);
  assert.deepEqual(
    runs(ctx).map((r) => [r.text, r.x, r.y]),
    [
      ['a', 0, 5],
      ['b', 10, 7],
      // the tspan's own x for its first character, over the text's third
      ['cd', 40, 7]
    ]
  );
});

test('a run is set in the weight, style and size it inherits or names', () => {
  const ctx = mockCtx();
  new SvgView(null)
    .setSvg(
      '<svg width="100" height="100" font-family="Inter, sans-serif">' +
        '<text y="10" font-style="italic" font-weight="bold" font-size="2em">a</text>' +
        '<g font-weight="bold"><text y="20" font-weight="bolder" font-size="12pt">b</text></g>' +
        '<text y="30" style="font-size: 75%; font-weight: 300">c</text></svg>'
    )
    .draw(ctx, 0, 0, 100, 100);
  assert.deepEqual(runs(ctx).map((r) => r.font), [
    'italic bold 32px Inter, sans-serif',
    '900 16px Inter, sans-serif',
    '300 12px Inter, sans-serif'
  ]);
});

test('a caller gives the text a font to inherit, as a page gives an inline svg', () => {
  const ctx = mockCtx();
  new SvgView(null)
    .setSvg('<svg width="100" height="20"><text y="10">a</text><text y="20" font-family="var(--sans)">b</text></svg>')
    .draw(ctx, 0, 0, 100, 20, { font: { family: '"Geist", sans-serif', size: 12, weight: 600, style: 'italic' } });
  assert.deepEqual(runs(ctx).map((r) => r.font), [
    'italic 600 12px "Geist", sans-serif',
    'italic 600 12px "Geist", sans-serif'
  ]);
});

test('glyphs are set at the size they are drawn, unless the context scales text itself', () => {
  const doc = '<svg viewBox="0 0 50 50"><text x="25" y="10" font-size="10" text-anchor="middle">hi</text></svg>';
  // ntk's own context: the 2x of the viewBox goes into the font size, and
  // what is measured comes back out of it
  const own = mockCtx();
  new SvgView(null).setSvg(doc).draw(own, 0, 0, 100, 100);
  assert.deepEqual(runs(own).map((r) => [r.font, r.x]), [['20px sans-serif', 20]]);

  // a context that draws text through its transform, as CoreText does
  const scaling = mockCtx();
  scaling.scalesText = true;
  new SvgView(null).setSvg(doc).draw(scaling, 0, 0, 100, 100);
  assert.deepEqual(runs(scaling).map((r) => [r.font, r.x]), [['10px sans-serif', 20]]);
});

test('dominant-baseline moves the baseline; a span hidden or shown, and its own paint', () => {
  const ctx = mockCtx();
  new SvgView(null)
    .setSvg(
      '<svg width="100" height="100"><text x="0" y="50" font-size="10" dominant-baseline="central" fill="red" visibility="hidden">' +
        'a<tspan fill="blue" visibility="visible">b</tspan></text></svg>'
    )
    .draw(ctx, 0, 0, 100, 100);
  // central is half way down the font's extent: an em's, 0.8 up and 0.2
  // down, where the context does not say
  assert.deepEqual(runs(ctx).map((r) => [r.text, r.x, r.y, r.fill]), [['b', 5, 53, 'blue']]);
});

test('baseline-shift moves a span, by its own font and on top of the spans around it', () => {
  const at = (inner, attributes = '') => {
    const ctx = mockCtx();
    new SvgView(null)
      .setSvg(`<svg width="100" height="100"><text x="0" y="50" font-size="10" ${attributes}>${inner}</text></svg>`)
      .draw(ctx, 0, 0, 100, 100);
    return Object.fromEntries(runs(ctx).map((r) => [r.text, r.y]));
  };
  // half the font's height, an em's here, up and down; and what comes after
  // the span is on the line
  assert.deepEqual(at('a<tspan baseline-shift="super">b</tspan>c'), { a: 50, b: 45, c: 50 });
  assert.deepEqual(at('a<tspan style="baseline-shift: sub">b</tspan>'), { a: 50, b: 55 });
  // a length, and a percentage of the span's own size
  assert.deepEqual(at('a<tspan baseline-shift="3px">b</tspan><tspan baseline-shift="-2">c</tspan>'), { a: 50, b: 47, c: 52 });
  assert.deepEqual(at('a<tspan baseline-shift="50%" font-size="4">b</tspan>'), { a: 50, b: 48 });
  assert.deepEqual(at('a<tspan baseline-shift="super" font-size="4">b</tspan>'), { a: 50, b: 48 });
  // one in another adds to it, and the text's own moves all of it
  assert.deepEqual(at('a<tspan baseline-shift="super">b<tspan baseline-shift="1">c</tspan>d</tspan>'), { a: 50, b: 45, c: 44, d: 45 });
  assert.deepEqual(at('a<tspan>b</tspan>', 'baseline-shift="4"'), { a: 46, b: 46 });
  // beside `dy`, which moves what comes after as well, and an alignment
  assert.deepEqual(at('a<tspan dy="3" baseline-shift="5">b</tspan>c'), { a: 50, b: 48, c: 53 });
  assert.deepEqual(at('<tspan baseline-shift="5" alignment-baseline="central">b</tspan>'), { b: 48 });
  assert.deepEqual(at('a<tspan baseline-shift="baseline">b</tspan><tspan baseline-shift="x">c</tspan>'), { a: 50, b: 50, c: 50 });
});

test('paint scan: a span in a paint of its own makes the text multi', () => {
  const one = new SvgView(null).setSvg('<svg><text fill="red">a<tspan>b</tspan></text></svg>');
  assert.equal(one.paintKind, 'mono');
  assert.equal(one.soloPaint, 'red');
  const two = new SvgView(null).setSvg('<svg><text fill="red">a<tspan fill="blue">b</tspan></text></svg>');
  assert.equal(two.paintKind, 'multi');
});

// --- masks -------------------------------------------------------------------

const MASKED =
  '<svg viewBox="0 0 100 100"><mask id="m" maskUnits="userSpaceOnUse" x="10" y="10" width="20" height="20">' +
  '<rect width="100" height="100" fill="white"/></mask>' +
  '<rect width="100" height="100" fill="red" opacity="0.5" mask="url(#m)"/></svg>';

test('a masked element is drawn on a surface, cut by its mask on a second, and composited at its opacity', () => {
  const made = [];
  const surface = (w, h) => {
    const s = { w, h, ctx: mockCtx(), getContext: () => s.ctx, destroyed: false, destroy() { this.destroyed = true; } };
    made.push(s);
    return s;
  };
  const ctx = mockCtx();
  new SvgView(null).setSvg(MASKED).draw(ctx, 5, 5, 200, 200, { surface });
  assert.equal(made.length, 2);
  const [content, cover] = made;
  // the region, 10..30 of 100 units at 2x and 5px in: 25..65
  assert.deepEqual([content.w, content.h, cover.w, cover.h], [40, 40, 40, 40]);
  const red = of(content.ctx.calls, 'fill')[0];
  assert.equal(red[3], 'red');
  assert.equal(red[4], 1, 'the content at full strength: its opacity is the group');
  assert.deepEqual(red[5], [2, 0, 0, 2, -20, -20], 'in the surface, where the device pixel 25,25 is 0,0');
  // luminance: white over nothing erases nothing and adds all of itself
  assert.deepEqual(
    of(cover.ctx.calls, 'fill').map((f) => [f[3], f[6]]),
    [
      ['rgba(0, 0, 0, 1)', 'destination-out'],
      ['rgba(0, 0, 0, 1)', 'lighter']
    ]
  );
  assert.deepEqual(of(content.ctx.calls, 'drawImage').map((d) => [d[1], d[2], d[3], d[5]]), [[cover, 0, 0, 'destination-in']]);
  assert.deepEqual(of(ctx.calls, 'drawImage').map((d) => [d[1], d[2], d[3], d[4]]), [[content, 25, 25, 0.5]]);
  assert.equal(of(ctx.calls, 'fill').length, 0, 'nothing drawn straight onto the context');
  assert.ok(made.every((s) => s.destroyed));
});

test('with no surface to draw on, a masked element is drawn cut to the region', () => {
  const ctx = mockCtx();
  new SvgView(null).setSvg(MASKED).draw(ctx, 0, 0, 100, 100);
  const clip = of(ctx.calls, 'clip')[0];
  assert.ok(clip, 'clipped');
  const fills = of(ctx.calls, 'fill');
  assert.equal(fills.length, 1, 'the mask content is not drawn');
  assert.equal(fills[0][3], 'red');
  assert.ok(ctx.calls.indexOf(clip) < ctx.calls.indexOf(fills[0]));
});

test("a luminance mask's content is drawn as the luminance it makes, an alpha one as it is", () => {
  const cover = (type) => {
    const made = [];
    const surface = () => {
      const s = { ctx: mockCtx(), getContext: () => s.ctx, destroy() {} };
      made.push(s);
      return s;
    };
    new SvgView(null)
      .setSvg(
        `<svg width="40" height="40"><mask id="m"${type}><rect width="40" height="40" fill="#808080" fill-opacity="0.5"/></mask>` +
          '<rect width="40" height="40" fill="red" mask="url(#m)"/></svg>'
      )
      .draw(mockCtx(), 0, 0, 40, 40, { surface });
    return of(made[1].ctx.calls, 'fill').map((f) => [f[3], f[4], f[6]]);
  };
  const grey = 0x80 / 255;
  assert.deepEqual(cover(''), [
    ['rgba(0, 0, 0, 1)', 0.5, 'destination-out'],
    [`rgba(0, 0, 0, ${(0.2125 + 0.7154 + 0.0721) * grey})`, 0.5, 'lighter']
  ]);
  assert.deepEqual(cover(' style="mask-type: alpha"'), [['#808080', 0.5, 'source-over']]);
});

test('a mask in objectBoundingBox units is measured against the box of what it masks', () => {
  const made = [];
  const surface = (w, h) => {
    const s = { w, h, ctx: mockCtx(), getContext: () => s.ctx, destroy() {} };
    made.push(s);
    return s;
  };
  const ctx = mockCtx();
  new SvgView(null)
    .setSvg(
      '<svg width="200" height="200"><mask id="m" maskContentUnits="objectBoundingBox">' +
        '<rect width="0.5" height="1" fill="white"/></mask>' +
        '<g mask="url(#m)"><rect x="100" y="50" width="40" height="20" fill="red"/>' +
        '<rect transform="translate(10 0)" x="130" y="50" width="20" height="40" fill="red"/></g></svg>'
    )
    .draw(ctx, 0, 0, 200, 200, { surface });
  // the group's box is 100,50 to 160,90; the region 10% more each way
  assert.deepEqual([made[0].w, made[0].h], [72, 48]);
  assert.deepEqual(of(ctx.calls, 'drawImage').map((d) => [d[2], d[3]]), [[94, 46]]);
  // and the content is set in the box's units
  const fill = of(made[1].ctx.calls, 'fill')[0];
  assert.deepEqual(fill[5], [60, 0, 0, 40, 6, 4]);
});

test('a mask that reaches itself draws what it holds once', () => {
  const ctx = mockCtx();
  const made = [];
  const surface = () => {
    const s = { ctx: mockCtx(), getContext: () => s.ctx, destroy() {} };
    made.push(s);
    return s;
  };
  new SvgView(null)
    .setSvg(
      '<svg width="40" height="40"><mask id="m"><rect width="40" height="40" fill="white" mask="url(#m)"/></mask>' +
        '<rect width="40" height="40" fill="red" mask="url(#m)"/></svg>'
    )
    .draw(ctx, 0, 0, 40, 40, { surface });
  assert.equal(made.length, 2);
});

// --- clip paths --------------------------------------------------------------

/** Where a path lands under a matrix: the box of its points, to 1/100. */
function landed(path, m) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of flattenPath(path._cmds, m, 0.1)) {
    for (let i = 0; i < poly.pts.length; i += 2) {
      minX = Math.min(minX, poly.pts[i]);
      maxX = Math.max(maxX, poly.pts[i]);
      minY = Math.min(minY, poly.pts[i + 1]);
      maxY = Math.max(maxY, poly.pts[i + 1]);
    }
  }
  return [minX, minY, maxX, maxY].map((v) => Math.round(v * 100) / 100 + 0);
}

/** An `opts.surface` that keeps what it makes. */
function surfaces() {
  const made = [];
  const surface = (w, h) => {
    const s = { w, h, ctx: mockCtx(), getContext: () => s.ctx, destroyed: false, destroy() { this.destroyed = true; } };
    made.push(s);
    return s;
  };
  return { made, surface };
}

/** A 100 by 100 drawing of `body`, drawn at `size`, and what it did. */
function clipped(body, size = 100, opts = {}) {
  const ctx = mockCtx();
  new SvgView(null)
    .setSvg(`<svg width="100" height="100" xmlns:xlink="http://www.w3.org/1999/xlink">${body}</svg>`)
    .draw(ctx, 0, 0, size, size, opts);
  return ctx;
}

// how Illustrator exports a clip: the shape in a <defs>, and a <use> of it
// in the clipPath, overflow and all — CSS Zen Garden 215's arm in a circle
const ILLUSTRATOR =
  '<path fill="#ccc" d="M0 0h100v100h-100z"/>' +
  '<g><defs><circle id="SVGID_1_" cx="50" cy="50" r="40"/></defs>' +
  '<clipPath id="SVGID_2_"><use xlink:href="#SVGID_1_" overflow="visible"/></clipPath>' +
  '<g clip-path="url(#SVGID_2_)"><rect width="100" height="100" fill="#0f0"/></g>' +
  '<path clip-path="url(#SVGID_2_)" fill="#00f" d="M0 60h100v40h-100z"/></g>';

test('an element is cut to the clipPath its clip-path names, through a use in it as Illustrator writes one', () => {
  const { made, surface } = surfaces();
  const ctx = clipped(ILLUSTRATOR, 200, { surface });
  const clips = of(ctx.calls, 'clip');
  assert.equal(clips.length, 2, 'one for each element that names it');
  for (const c of clips) assert.deepEqual(landed(c[1], c[2]), [20, 20, 180, 180], 'the circle, at 2x');
  const fills = of(ctx.calls, 'fill');
  assert.deepEqual(
    fills.map((f) => f[3]),
    ['#ccc', '#0f0', '#00f']
  );
  const at = (call) => ctx.calls.indexOf(call);
  assert.ok(at(fills[0]) < at(clips[0]) && at(clips[0]) < at(fills[1]) && at(fills[1]) < at(clips[1]));
  // each cut inside a save of its own, so that it ends with the element
  const restores = ctx.calls.filter((c, i) => c[0] === 'restore' && i > at(fills[1]) && i < at(clips[1]));
  assert.ok(restores.length > 0, 'the first cut is undone before the second');
  assert.equal(of(ctx.calls, 'save').length, of(ctx.calls, 'restore').length);
  assert.equal(made.length, 0, 'one shape is the context’s own clip, and needs no surface');
});

test('a clip-path in a style, or with its url quoted, cuts as the attribute does', () => {
  for (const ref of ['style="clip-path: url(#k)"', `clip-path="url('#k')"`]) {
    const ctx = clipped(`<clipPath id="k"><circle cx="50" cy="50" r="30"/></clipPath><rect width="100" height="100" fill="red" ${ref}/>`);
    assert.deepEqual(of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])), [[20, 20, 80, 80]], ref);
  }
});

test('a clip-path naming nothing, something else, or a clipPath that is display: none itself, cuts nothing', () => {
  // all three browsers draw the element whole, though CSS Masking 1 says a
  // clipPath is there to reference whatever its display
  for (const [defs, ref] of [
    ['', 'url(#nope)'],
    ['<linearGradient id="k"/>', 'url(#k)'],
    ['<clipPath id="k" display="none"><rect width="5" height="5"/></clipPath>', 'url(#k)'],
    ['<clipPath id="k"><rect width="5" height="5"/></clipPath>', 'none']
  ]) {
    const ctx = clipped(`${defs}<rect width="100" height="100" fill="red" clip-path="${ref}"/>`);
    assert.equal(of(ctx.calls, 'clip').length, 0, defs || ref);
    assert.equal(of(ctx.calls, 'fill').length, 1, defs || ref);
  }
  // and one inside something that is display: none cuts as any other
  const ctx = clipped(
    '<g display="none"><clipPath id="k"><rect width="5" height="5"/></clipPath></g>' +
      '<rect width="100" height="100" fill="red" clip-path="url(#k)"/>'
  );
  assert.equal(of(ctx.calls, 'clip').length, 1);
});

test('a clipPath with nothing in it that clips lets nothing show', () => {
  const defs =
    '<defs><g id="g"><rect width="50" height="50"/></g><rect id="r" width="50" height="50"/></defs>' +
    '<symbol id="s"><rect width="50" height="50"/></symbol>';
  for (const inside of [
    '',
    // a group is no part of a clip, nor a use of one: Chrome and WebKit
    '<g><rect width="50" height="50"/></g>',
    '<use href="#g"/>',
    '<use href="#s"/>',
    '<rect width="50" height="50" visibility="hidden"/>',
    '<rect width="50" height="50" display="none"/>',
    '<use href="#r" visibility="hidden"/>',
    '<rect width="50" height="50" stroke="#000" stroke-width="10" fill="none" opacity="0" visibility="collapse"/>'
  ]) {
    const ctx = clipped(`${defs}<clipPath id="k">${inside}</clipPath><rect width="100" height="100" fill="red" clip-path="url(#k)"/>`);
    assert.equal(of(ctx.calls, 'fill').length, 0, inside || 'empty');
  }
  // nor does one with nothing in it whose own clip path is two shapes
  const { made, surface } = surfaces();
  const bare = clipped(
    '<clipPath id="j"><rect width="50" height="50"/><rect x="50" width="50" height="50"/></clipPath>' +
      '<clipPath id="k" clip-path="url(#j)"/><rect width="100" height="100" fill="red" clip-path="url(#k)"/>',
    100,
    { surface }
  );
  assert.equal(of(bare.calls, 'fill').length + made.length, 0);
  // a clipPath that is hidden hides what is in it, which inherits it
  const hidden = clipped('<clipPath id="k" visibility="hidden"><rect width="50" height="50"/></clipPath><rect width="100" height="100" fill="red" clip-path="url(#k)"/>');
  assert.equal(of(hidden.calls, 'fill').length, 0);
  // and in objectBoundingBox units, an element whose box has no area
  const line = clipped(
    '<clipPath id="k" clipPathUnits="objectBoundingBox"><rect width="1" height="1"/></clipPath>' +
      '<line x1="10" y1="50" x2="90" y2="50" stroke="red" stroke-width="20" clip-path="url(#k)"/>'
  );
  assert.equal(of(line.calls, 'stroke').length, 0);
});

test('what is in a clipPath counts as it is filled, whatever its paint, its stroke or its opacity', () => {
  const ctx = clipped(
    '<clipPath id="k"><rect x="20" y="20" width="60" height="60" fill="none" stroke="#000" stroke-width="20" opacity="0"/></clipPath>' +
      '<rect width="100" height="100" fill="red" clip-path="url(#k)"/>'
  );
  assert.deepEqual(of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])), [[20, 20, 80, 80]]);
  assert.equal(of(ctx.calls, 'stroke').length, 0);
});

test('a clipPath in objectBoundingBox units is set in the box of what it cuts, with its transform outside that', () => {
  const ctx = clipped(
    '<clipPath id="k" clipPathUnits="objectBoundingBox" transform="translate(10 10)"><rect width=".5" height=".5"/></clipPath>' +
      '<rect x="20" y="20" width="60" height="60" fill="red" clip-path="url(#k)"/>'
  );
  assert.deepEqual(of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])), [[30, 30, 60, 60]]);
  // the box of a group is what is in it, through their transforms
  const group = clipped(
    '<clipPath id="k" clipPathUnits="objectBoundingBox"><rect width="1" height="1"/></clipPath>' +
      '<g transform="translate(5 5)" clip-path="url(#k)"><rect x="10" y="10" width="20" height="20" fill="red"/>' +
      '<rect transform="translate(40 0)" x="10" y="30" width="20" height="20" fill="red"/></g>'
  );
  const [clip] = of(group.calls, 'clip');
  assert.deepEqual(landed(clip[1], clip[2]), [15, 15, 75, 55]);
});

test('what is in a clipPath is cut by its clip-rule, which it inherits from the clipPath, and not by its fill-rule', () => {
  const rule = (on, own) =>
    of(
      clipped(`<clipPath id="k"${on}><path ${own} d="M10 10h80v80h-80zM30 30h40v40h-40z"/></clipPath><rect width="100" height="100" fill="red" clip-path="url(#k)"/>`)
        .calls,
      'clip'
    )[0][3];
  assert.equal(rule('', 'fill-rule="evenodd"'), 'nonzero');
  assert.equal(rule('', 'clip-rule="evenodd"'), 'evenodd');
  assert.equal(rule(' clip-rule="evenodd"', ''), 'evenodd');
  assert.equal(rule(' clip-rule="evenodd"', 'style="clip-rule: nonzero"'), 'nonzero');
  assert.equal(rule('', 'clip-rule="EvenOdd"'), 'evenodd');
});

test('a use in a clipPath is the shape it names, through its transform, its x and y, and the shape’s own transform', () => {
  const ctx = clipped(
    '<defs><rect id="c" width="30" height="20" transform="scale(2 1)"/></defs>' +
      '<clipPath id="k"><use href="#c" x="10" y="5" transform="translate(20 20)" clip-rule="evenodd"/></clipPath>' +
      '<rect width="100" height="100" fill="red" clip-path="url(#k)"/>'
  );
  const [clip] = of(ctx.calls, 'clip');
  assert.deepEqual(landed(clip[1], clip[2]), [30, 25, 90, 45]);
  assert.equal(clip[3], 'evenodd', 'the shape inherits the use’s clip-rule');
});

test("a clipPath's own clip-path is set where what it cuts is, and one on what is in it where that is", () => {
  // where Chrome and Firefox set them; WebKit sets the first through the
  // clipPath's transform
  const ctx = clipped(
    '<clipPath id="j"><rect width="50" height="100"/></clipPath>' +
      '<clipPath id="k" transform="translate(30 0)" clip-path="url(#j)">' +
      '<rect width="60" height="60" transform="translate(5 0)" clip-path="url(#j)"/></clipPath>' +
      '<rect width="100" height="100" fill="red" clip-path="url(#k)"/>'
  );
  assert.deepEqual(
    of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])),
    [
      [35, 0, 95, 60],
      [35, 0, 85, 100],
      [0, 0, 50, 100]
    ]
  );
  assert.equal(of(ctx.calls, 'fill').length, 1);
});

test('a clip path that reaches itself is left out, and the clip that named it kept', () => {
  // as Chrome and WebKit leave it; Firefox draws nothing
  for (const defs of [
    '<clipPath id="k" clip-path="url(#k)"><circle cx="50" cy="50" r="30"/></clipPath>',
    '<clipPath id="j" clip-path="url(#k)"><rect width="60" height="60"/></clipPath>' +
      '<clipPath id="k" clip-path="url(#j)"><circle cx="50" cy="50" r="30"/></clipPath>',
    '<clipPath id="k"><circle id="c" cx="50" cy="50" r="30" clip-path="url(#k)"/></clipPath>'
  ]) {
    const ctx = clipped(`${defs}<rect width="100" height="100" fill="red" clip-path="url(#k)"/>`);
    assert.deepEqual(of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])), [[20, 20, 80, 80]], defs);
    assert.equal(of(ctx.calls, 'fill').length, 1);
  }
});

test('a clipPath of more than one shape is their union: a coverage on one surface, cutting the element on another', () => {
  const { made, surface } = surfaces();
  const ctx = clipped(
    '<clipPath id="k"><path d="M10 10h50v50h-50z"/><path d="M40 40v50h50v-50z" clip-rule="evenodd"/></clipPath>' +
      '<rect width="100" height="100" fill="red" opacity="0.5" clip-path="url(#k)"/>',
    200,
    { surface }
  );
  assert.equal(made.length, 2);
  const [content, cover] = made;
  // the union's box, 10..90 of 100 at 2x
  assert.deepEqual([content.w, content.h, cover.w, cover.h], [160, 160, 160, 160]);
  const red = of(content.ctx.calls, 'fill');
  assert.deepEqual(red.map((f) => [f[3], f[4]]), [['red', 1]], 'at full strength: its opacity is the group’s');
  // the two paths opposite ways round, which one path of both, nonzero,
  // would leave a hole where they overlap
  assert.deepEqual(
    of(cover.ctx.calls, 'fill').map((f) => [f[2], f[3], f[4], landed(f[1], f[5])]),
    [
      ['nonzero', '#000', 1, [0, 0, 100, 100]],
      ['evenodd', '#000', 1, [60, 60, 160, 160]]
    ]
  );
  assert.deepEqual(of(content.ctx.calls, 'drawImage').map((d) => [d[1], d[2], d[3], d[5]]), [[cover, 0, 0, 'destination-in']]);
  assert.deepEqual(of(ctx.calls, 'drawImage').map((d) => [d[1], d[2], d[3], d[4]]), [[content, 20, 20, 0.5]]);
  assert.equal(of(ctx.calls, 'fill').length, 0, 'nothing drawn straight onto the context');
  assert.ok(made.every((s) => s.destroyed));

  // with no surface, cut to both as one path
  const bare = clipped(
    '<clipPath id="k"><path d="M10 10h50v50h-50z"/><path d="M40 40v50h50v-50z"/></clipPath>' +
      '<rect width="100" height="100" fill="red" clip-path="url(#k)"/>'
  );
  const clips = of(bare.calls, 'clip');
  assert.deepEqual(clips.map((c) => [landed(c[1], c[2]), c[3]]), [[[10, 10, 90, 90], 'nonzero']]);
  assert.equal(of(bare.calls, 'fill').length, 1);
});

test('in a luminance mask, a mark cut by a clip of more than one shape hides what is under it, then adds its luminance', () => {
  // issue #596: drawn on a surface of its own, a black mark hid nothing and
  // added nothing, and the mask was as if it were not there
  const { made, surface } = surfaces();
  clipped(
    '<clipPath id="k"><rect x="10" y="10" width="20" height="20"/><rect x="10" y="60" width="20" height="20"/></clipPath>' +
      '<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">' +
      '<rect width="100" height="100" fill="white"/>' +
      '<rect width="100" height="100" fill="#808080" fill-opacity="0.5" opacity="0.5" clip-path="url(#k)"/></mask>' +
      '<rect width="100" height="100" fill="green" mask="url(#m)"/>',
    100,
    { surface }
  );
  const [, mask, coverage, light, cut] = made;
  assert.equal(made.length, 5);
  const grey = 0x80 / 255;
  // each at the mark's own alpha, on a surface with nothing under it
  assert.deepEqual(of(coverage.ctx.calls, 'fill').map((f) => [f[3], f[4], f[6]]), [['rgba(0, 0, 0, 1)', 0.5, 'source-over']]);
  assert.deepEqual(
    of(light.ctx.calls, 'fill').map((f) => [f[3], f[4], f[6]]),
    [
      ['rgba(0, 0, 0, 1)', 0.5, 'destination-out'],
      [`rgba(0, 0, 0, ${(0.2125 + 0.7154 + 0.0721) * grey})`, 0.5, 'lighter']
    ]
  );
  // both cut to the clip, and composited at the group's opacity
  for (const s of [coverage, light]) {
    assert.deepEqual(of(s.ctx.calls, 'drawImage').map((d) => [d[1], d[5]]), [[cut, 'destination-in']]);
  }
  assert.deepEqual(
    of(mask.ctx.calls, 'drawImage').map((d) => [d[1], d[2], d[3], d[4], d[5]]),
    [
      [coverage, 10, 10, 0.5, 'destination-out'],
      [light, 10, 10, 0.5, 'lighter']
    ]
  );
  assert.ok(made.every((s) => s.destroyed));
});

test('a text in a clipPath cuts by its glyphs, whatever its fill', () => {
  const { made, surface } = surfaces();
  clipped(
    '<clipPath id="k"><text x="5" y="50" font-size="20" fill="none">A<tspan fill="none">B</tspan></text></clipPath>' +
      '<rect width="100" height="100" fill="red" clip-path="url(#k)"/>',
    100,
    { surface }
  );
  assert.equal(made.length, 2);
  assert.deepEqual(
    of(made[1].ctx.calls, 'fillText').map((t) => [t[1], t[6], t[7]]),
    [
      ['A', '#000', 1],
      ['B', '#000', 1]
    ]
  );
  assert.equal(of(made[0].ctx.calls, 'fill')[0][3], 'red');
});

test("a use's x and y move the clip path and the mask on it with what it draws", () => {
  // SVG 1.1 puts them at the end of the transform of the group a use stands
  // for, which carries its clip-path and its mask, as all three browsers do
  const defs = '<defs><rect id="r" width="100" height="100" fill="red"/></defs>';
  const ctx = clipped(`${defs}<clipPath id="k"><rect width="30" height="30"/></clipPath><use href="#r" x="20" y="10" clip-path="url(#k)"/>`);
  assert.deepEqual(of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])), [[20, 10, 50, 40]]);
  const box = clipped(
    `${defs}<clipPath id="k" clipPathUnits="objectBoundingBox"><rect width=".5" height=".5"/></clipPath>` +
      '<use href="#r" x="20" y="10" clip-path="url(#k)"/>'
  );
  assert.deepEqual(of(box.calls, 'clip').map((c) => landed(c[1], c[2])), [[20, 10, 70, 60]]);

  const { made, surface } = surfaces();
  const masked = clipped(
    `${defs}<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="30" height="30"><rect width="30" height="30" fill="white"/></mask>` +
      '<use href="#r" x="20" y="10" mask="url(#m)"/>',
    100,
    { surface }
  );
  assert.deepEqual([made[0].w, made[0].h], [30, 30]);
  assert.deepEqual(of(masked.calls, 'drawImage').map((d) => [d[2], d[3]]), [[20, 10]]);
});

test("a nested svg's clip-path is set inside its viewBox", () => {
  // as Chrome and WebKit set it; Firefox sets it outside the viewBox
  const ctx = clipped(
    '<clipPath id="k"><rect width="20" height="20"/></clipPath>' +
      '<svg x="20" y="20" width="80" height="80" viewBox="0 0 40 40" clip-path="url(#k)">' +
      '<rect width="40" height="40" fill="red"/></svg>'
  );
  assert.deepEqual(
    of(ctx.calls, 'clip').map((c) => landed(c[1], c[2])),
    [
      [20, 20, 100, 100],
      [20, 20, 60, 60]
    ],
    'the viewport, then the clip path in it'
  );
});

test('nested svg documents inside html-ish wrappers still parse', () => {
  const view = new SvgView(null);
  view.setSvg('<?xml version="1.0"?><!-- c --><svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg>');
  assert.equal(view.naturalWidth, 4);
});

// --- external currentColor, and the mono/multi paint scan ------------------

const ICON = (paint) =>
  `<svg viewBox="0 0 24 24"><g fill="none" stroke="${paint}" stroke-width="2">` +
  '<circle cx="12" cy="12" r="9"/><line x1="6" y1="12" x2="18" y2="12"/></g></svg>';

test('currentColor resolves to the colour the caller draws with', () => {
  const view = new SvgView(null).setSvg(ICON('currentColor'));
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 24, 24, { color: '#e17055' });
  assert.equal(of(ctx.calls, 'stroke')[0][2], '#e17055');
});

test('currentColor falls back to the view colour, then to black', () => {
  const ctx = mockCtx();
  new SvgView(null, { color: '#0984e3' })
    .setSvg(ICON('currentColor'))
    .draw(ctx, 0, 0, 24, 24);
  assert.equal(of(ctx.calls, 'stroke')[0][2], '#0984e3');

  const plain = mockCtx();
  new SvgView(null).setSvg(ICON('currentColor')).draw(plain, 0, 0, 24, 24);
  assert.equal(of(plain.calls, 'stroke')[0][2], '#000');
});

test('currentColor and none are keywords in any case, and a colour of currentColor is the parent\'s', () => {
  // CSS Values 4, 2.5: Apple's pages write `fill="currentcolor"`, as CSS
  // Color 4 serializes it, and their arrows painted nothing
  for (const paint of ['currentcolor', 'CURRENTCOLOR', 'currentColor']) {
    const ctx = mockCtx();
    new SvgView(null).setSvg(ICON(paint)).draw(ctx, 0, 0, 24, 24, { color: '#e17055' });
    assert.equal(of(ctx.calls, 'stroke')[0][2], '#e17055', paint);
  }
  const none = mockCtx();
  new SvgView(null)
    .setSvg('<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="NONE" stroke="#123456"/></svg>')
    .draw(none, 0, 0, 10, 10);
  assert.equal(of(none.calls, 'fill').length, 0, 'NONE fills nothing');
  assert.equal(of(none.calls, 'stroke').length, 1);
  const inherit = mockCtx();
  new SvgView(null)
    .setSvg('<svg viewBox="0 0 10 10" color="#00ff00"><g color="currentcolor"><rect width="10" height="10" fill="currentColor"/></g></svg>')
    .draw(inherit, 0, 0, 10, 10);
  assert.equal(of(inherit.calls, 'fill')[0][3], '#00ff00', 'the parent\'s colour');
  const view = new SvgView(null).setSvg(ICON('currentcolor'));
  assert.equal(view.soloPaint, 'currentColor', 'one paint, the caller\'s');
});

test('a per-draw colour overrides the view colour, and does not stick', () => {
  const view = new SvgView(null, { color: '#0984e3' }).setSvg(ICON('currentColor'));
  const once = mockCtx();
  view.draw(once, 0, 0, 24, 24, { color: '#d63031' });
  assert.equal(of(once.calls, 'stroke')[0][2], '#d63031');
  // the same parsed document, drawn again with no options
  const after = mockCtx();
  view.draw(after, 0, 0, 24, 24);
  assert.equal(of(after.calls, 'stroke')[0][2], '#0984e3');
});

test('currentColor reaches text too', () => {
  const view = new SvgView(null).setSvg(
    '<svg viewBox="0 0 100 100"><text x="0" y="10" fill="currentColor">hi</text></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 100, 100, { color: '#00b894' });
  assert.equal(of(ctx.calls, 'fillText')[0][6], '#00b894');
});

test('paint scan: one paint is mono, whatever that paint is', () => {
  const literal = new SvgView(null).setSvg(ICON('#2d3436'));
  assert.equal(literal.paintKind, 'mono');
  assert.equal(literal.soloPaint, '#2d3436');

  const deferred = new SvgView(null).setSvg(ICON('currentColor'));
  assert.equal(deferred.paintKind, 'mono');
  assert.equal(deferred.soloPaint, 'currentColor');

  // nothing specified anywhere: shapes take the initial fill, black
  const bare = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
  );
  assert.equal(bare.paintKind, 'mono');
  assert.equal(bare.soloPaint, '#000');
});

test('paint scan: a second distinct paint is multi', () => {
  const two = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><rect width="4" height="4" fill="#f00"/>' +
      '<rect x="5" width="4" height="4" fill="#0f0"/></svg>'
  );
  assert.equal(two.paintKind, 'multi');

  // a literal alongside currentColor is two colours, not one
  const mixed = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><rect width="4" height="4" fill="currentColor"/>' +
      '<rect x="5" width="4" height="4" fill="#0f0"/></svg>'
  );
  assert.equal(mixed.paintKind, 'multi');
});

test('paint scan: a gradient or pattern reference is multi', () => {
  const grad = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><defs><linearGradient id="g">' +
      '<stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/>' +
      '</linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>'
  );
  assert.equal(grad.paintKind, 'multi');
});

test('paint scan: opacity does not make a document multi-coloured', () => {
  const faded = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><g opacity="0.5" fill="currentColor">' +
      '<rect width="4" height="4" fill-opacity="0.3"/>' +
      '<rect x="5" width="4" height="4"/></g></svg>'
  );
  assert.equal(faded.paintKind, 'mono');
  assert.equal(faded.soloPaint, 'currentColor');
});

test('paint scan: none never counts, and a <line> contributes no fill', () => {
  // fill is inherited black here, but a <line> is stroke-only — counting its
  // fill would call this two-coloured and cost the cache a mask entry
  const line = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><line x1="0" y1="0" x2="10" y2="10" stroke="#333"/></svg>'
  );
  assert.equal(line.paintKind, 'mono');
  assert.equal(line.soloPaint, '#333');
});

test('paint scan: inline style beats the presentation attribute', () => {
  const styled = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00" style="fill: #0f0"/></svg>'
  );
  assert.equal(styled.paintKind, 'mono');
  assert.equal(styled.soloPaint, '#0f0');
});

test('paint scan: <use> paints its target with the use element style', () => {
  const used = new SvgView(null).setSvg(
    '<svg viewBox="0 0 20 10"><defs><circle id="c" cx="5" cy="5" r="4"/></defs>' +
      '<use href="#c" fill="currentColor"/><use href="#c" x="10" fill="currentColor"/></svg>'
  );
  assert.equal(used.paintKind, 'mono');
  assert.equal(used.soloPaint, 'currentColor');
});

test('paint scan: defs that nothing references contribute nothing', () => {
  // the gradient is declared but never used — the drawing is still one colour
  const unused = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10"><defs><linearGradient id="g">' +
      '<stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
      '<rect width="10" height="10" fill="currentColor"/></svg>'
  );
  assert.equal(unused.paintKind, 'mono');
  assert.equal(unused.soloPaint, 'currentColor');
});

test('paint scan: re-adopting a document re-scans it', () => {
  const view = new SvgView(null).setSvg(ICON('currentColor'));
  assert.equal(view.soloPaint, 'currentColor');
  view.setSvg('<svg viewBox="0 0 10 10"><rect width="4" height="4" fill="#f00"/>' +
    '<rect x="5" width="4" height="4" fill="#0f0"/></svg>');
  assert.equal(view.paintKind, 'multi');
  assert.equal(view.soloPaint, null);
});

// --- presentation attributes on the root <svg> (issue #306) ----------------

// how lucide, feather, heroicons, tabler and Material Symbols all ship:
// the paint lives on the root, and the shapes name nothing at all
const LUCIDE_X =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

test('root <svg> paint reaches the shapes: an outline icon strokes, not fills', () => {
  const view = new SvgView(null).setSvg(LUCIDE_X);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 24, 24, { color: '#c8d3e0' });

  // fill="none" on the root must reach both paths, or a closed outline icon
  // renders as a black silhouette
  assert.equal(of(ctx.calls, 'fill').length, 0);
  const strokes = of(ctx.calls, 'stroke');
  assert.equal(strokes.length, 2);
  for (const s of strokes) {
    assert.equal(s[2], '#c8d3e0'); // stroke="currentColor" from the root
    assert.equal(s[3], 2); // stroke-width="2" from the root
  }
});

test('root <svg> presentation attributes still lose to a child that names its own', () => {
  const view = new SvgView(null).setSvg(
    '<svg viewBox="0 0 20 10" fill="#f00" stroke-width="4">' +
      '<rect width="4" height="4"/>' +
      '<rect x="10" width="4" height="4" fill="#0f0" stroke="#00f"/></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 20, 10);
  const fills = of(ctx.calls, 'fill');
  assert.equal(fills[0][3], '#f00'); // inherited from the root
  assert.equal(fills[1][3], '#0f0'); // own attribute wins
  assert.equal(of(ctx.calls, 'stroke')[0][3], 4); // root stroke-width inherits
});

test('inline style="" on the root applies like it does anywhere else', () => {
  const view = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10" fill="#f00" style="fill: #0f0">' +
      '<rect width="10" height="10"/></svg>'
  );
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 10, 10);
  assert.equal(of(ctx.calls, 'fill')[0][3], '#0f0');
});

test('paint scan agrees with what the root actually paints', () => {
  const icon = new SvgView(null).setSvg(LUCIDE_X);
  assert.equal(icon.paintKind, 'mono');
  assert.equal(icon.soloPaint, 'currentColor');

  const red = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10" fill="red"><rect width="10" height="10"/></svg>'
  );
  assert.equal(red.paintKind, 'mono');
  assert.equal(red.soloPaint, 'red');

  // a child overriding the root's paint is still two distinct colours
  const both = new SvgView(null).setSvg(
    '<svg viewBox="0 0 20 10" fill="red"><rect width="4" height="4"/>' +
      '<rect x="10" width="4" height="4" fill="blue"/></svg>'
  );
  assert.equal(both.paintKind, 'multi');
  assert.equal(both.soloPaint, null);

  // fill="none" on the root leaves only the stroke to count
  const strokeOnly = new SvgView(null).setSvg(
    '<svg viewBox="0 0 10 10" fill="none" stroke="#333"><rect width="10" height="10"/></svg>'
  );
  assert.equal(strokeOnly.paintKind, 'mono');
  assert.equal(strokeOnly.soloPaint, '#333');
});

// --- markers -------------------------------------------------------------------

/** samplelib.com's arrow, the marker that found this: a 10-unit triangle
 * in a viewBox, its tip at refX 9, in an 8 by 8 viewport. */
const ARROW = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5"
  markerWidth="8" markerHeight="8" orient="auto-start-reverse">
  <path d="M 0 0 L 10 5 L 0 10 z" fill="#17a2b8"/></marker></defs>`;

/** The matrices the marker's content was filled through, in order. */
function markerFills(svg, fill = '#17a2b8') {
  const view = new SvgView(null);
  view.setSvg(svg);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 200, 200);
  return { ctx, fills: of(ctx.calls, 'fill').filter((c) => c[3] === fill) };
}

const round3 = (n) => Math.round(n * 1000) / 1000 + 0;
const nearly = (actual, expected, message = 'where it lands') =>
  assert.deepEqual(actual.map(round3), expected.map(round3), message);

test('marker-end draws the marker on the last vertex, its reference point there, scaled by the stroke width', () => {
  const { ctx, fills } = markerFills(`<svg viewBox="0 0 200 200">${ARROW}
    <path d="M125 64 L142 64" stroke="#17a2b8" stroke-width="2" marker-end="url(#arrow)"/></svg>`);
  assert.equal(fills.length, 1, 'one arrowhead');
  const m = fills[0][5];
  // the tip, (9, 5) in the viewBox, on the vertex
  nearly(matApply(m, 9, 5), [142, 64], 'the reference point is on the vertex');
  // the viewBox is fitted into 8 units, and those are stroke widths: a unit
  // of the viewBox is 1.6 user units, pointing along the path, so its base,
  // 9 units back from the tip, is 14.4 behind the vertex
  nearly(matApply(m, 0, 5), [127.6, 64], 'scaled by the viewBox and the stroke width');
  nearly(matApply(m, 0, 0), [127.6, 56]);
  // cut to its viewport, 8 by 8 stroke widths
  const clip = of(ctx.calls, 'clip').at(-1);
  nearly(matApply(clip[2], 0, 0), [127.6, 56]);
  nearly(matApply(clip[2], 8, 8), [143.6, 72]);
});

test('orient auto turns a marker to the path, and auto-start-reverse turns the start one back', () => {
  const { fills } = markerFills(`<svg viewBox="0 0 200 200">${ARROW}
    <line x1="50" y1="10" x2="50" y2="60" stroke="#000" stroke-width="1"
      marker-start="url(#arrow)" marker-end="url(#arrow)"/></svg>`);
  assert.equal(fills.length, 2);
  const [start, end] = fills.map((f) => f[5]);
  // going down at the end: the tip points down, its base 7.2 above it
  nearly(matApply(end, 9, 5), [50, 60]);
  nearly(matApply(end, 0, 5), [50, 52.8]);
  // the start, reversed: pointing up, its base below the vertex
  nearly(matApply(start, 9, 5), [50, 10]);
  nearly(matApply(start, 0, 5), [50, 17.2]);
});

test('a non-scaling stroke is stroked in the box draw was given, its path where the transforms put it', () => {
  const strokes = (attrs, inner = '') => {
    const ctx = mockCtx();
    const at = [];
    ctx.stroke = function (path) {
      at.push({ box: landed(path, this._m), m: this._m.slice(), width: this.lineWidth, style: this.strokeStyle });
    };
    ctx.scale(2); // the caller's own, which still scales it
    new SvgView(null)
      .setSvg(
        `<svg viewBox="0 0 10 10">${inner}<g transform="translate(1 1) scale(2 1)">` +
          `<rect width="3" height="4" fill="none" stroke="red" stroke-width="5" ${attrs}/></g></svg>`
      )
      .draw(ctx, 7, 7, 100, 100);
    assert.deepEqual(ctx._m, [2, 0, 0, 2, 0, 0], 'the context as it was');
    return at;
  };
  const [plain] = strokes('');
  const [effect] = strokes('vector-effect="non-scaling-stroke"');
  assert.deepEqual(plain.m, [40, 0, 0, 20, 34, 34]);
  assert.deepEqual(effect.m, [2, 0, 0, 2, 14, 14]);
  assert.equal(effect.width, 5);
  assert.deepEqual(effect.box, plain.box, 'the outline is where it was');
  // in a style, which wins; and not inherited
  assert.deepEqual(strokes('style="vector-effect: non-scaling-stroke"')[0].m, effect.m);
  assert.deepEqual(strokes('vector-effect="non-scaling-stroke" style="vector-effect: none"')[0].m, plain.m);
  const ctx = mockCtx();
  ctx.stroke = function () { assert.deepEqual(this._m, [3, 0, 0, 3, 0, 0]); };
  new SvgView(null)
    .setSvg('<svg width="10" height="10"><g vector-effect="non-scaling-stroke" transform="scale(3)"><path d="M0 0h1" stroke="red"/></g></svg>')
    .draw(ctx, 0, 0);

  // a gradient is laid on the element, whose space is not the stroke's
  const gradient = '<linearGradient id="g"><stop stop-color="red"/></linearGradient>';
  const { style: g } = strokes('vector-effect="non-scaling-stroke" style="stroke:url(#g)"', gradient)[0];
  assert.deepEqual([g.x1, g.x2].map((v) => Math.round(v * 1e6) / 1e6), [10, 70]);

  // flat: nothing to stroke
  const flat = mockCtx();
  new SvgView(null)
    .setSvg('<svg width="10" height="10"><path transform="scale(0 1)" d="M0 0h9" stroke="red" vector-effect="non-scaling-stroke"/></svg>')
    .draw(flat, 0, 0);
  assert.equal(of(flat.calls, 'stroke').length, 0);
});

test('a marker in stroke widths takes the width a non-scaling stroke is drawn at', () => {
  // WPT svg/painting/reftests/marker-units-strokewidth-non-scaling-stroke.svg
  const { fills } = markerFills(
    `<svg width="200" height="200"><marker id="m" refY="5" markerWidth="10" markerHeight="10">
      <path d="M0 0h10v10h-10z" fill="green"/></marker>
      <path d="M0 5h10" vector-effect="non-scaling-stroke" stroke="red" stroke-width="10"
        marker-start="url(#m)" transform="scale(10)"/></svg>`,
    'green'
  );
  assert.equal(fills.length, 1);
  nearly(fills[0][5], [10, 0, 0, 10, 0, 0]);
});

test('marker-mid goes on every vertex between, turned to the bisector of the turn', () => {
  const { fills } = markerFills(`<svg viewBox="0 0 200 200">
    <defs><marker id="dot" markerWidth="4" markerHeight="4" refX="2" refY="2"
      orient="auto" markerUnits="userSpaceOnUse">
      <path d="M2 2 L4 2" fill="#f00"/></marker></defs>
    <polyline points="0,0 10,0 10,10 20,10" fill="none" stroke="#000"
      marker-mid="url(#dot)"/></svg>`, '#f00');
  assert.equal(fills.length, 2, 'the two corners, and not the ends');
  // at (10, 0) the path turns from east to south: the bisector points
  // south-east, and the marker's (2,2)->(4,2) runs that way
  const [first, second] = fills.map((f) => f[5]);
  nearly(matApply(first, 2, 2), [10, 0]);
  const [x, y] = matApply(first, 4, 2);
  nearly([x - 10, y], [Math.SQRT2, Math.SQRT2], 'south-east');
  nearly(matApply(second, 2, 2), [10, 10]);
});

test('a closed polygon ends where it starts, and comes back into its start by its closing side', () => {
  const { fills } = markerFills(`<svg viewBox="0 0 200 200">
    <defs><marker id="m" markerWidth="4" markerHeight="4" refX="0" refY="0"
      orient="auto" markerUnits="userSpaceOnUse">
      <path d="M0 0 L1 0" fill="#f00"/></marker></defs>
    <polygon points="0,0 10,0 10,10" marker-start="url(#m)" marker-mid="url(#m)"
      marker-end="url(#m)"/></svg>`, '#f00');
  // the start, two corners, and the end back on the start
  assert.equal(fills.length, 4);
  const at = fills.map((f) => matApply(f[5], 0, 0).map((n) => Math.round(n)));
  assert.deepEqual(at, [[0, 0], [10, 0], [10, 10], [0, 0]]);
  // in from the closing side, going north-west, and out going east: the
  // start's marker bisects them, pointing north-east
  const [x, y] = matApply(fills[0][5], 1, 0);
  assert.ok(x > 0 && y < 0, `north-east, not (${x}, ${y})`);
});

test('where a path turns straight back its marker is turned a quarter turn before the way it came', () => {
  // WPT's markers-orient-002: four of them make a square, each pointing in
  const { fills } = markerFills(`<svg viewBox="0 0 200 200">
    <defs><marker id="m" markerWidth="4" markerHeight="4" refX="0" refY="0"
      orient="auto" markerUnits="userSpaceOnUse">
      <path d="M0 0 L0 -1" fill="#f00"/></marker></defs>
    <g marker-start="url(#m)"><path d="M50,0v50z"/><path d="M100,50h-50z"/>
    <path d="M50,100v-50z"/><path d="M0,50h50z"/></g></svg>`, '#f00');
  const points = fills.map(({ 5: m }) => {
    const [x0, y0] = matApply(m, 0, 0);
    return matApply(m, 0, -1).map((v, i) => Math.round(v - [x0, y0][i]) + 0);
  });
  assert.deepEqual(points, [[0, 1], [-1, 0], [0, -1], [1, 0]]);
});

test('an arc is one segment: no vertex where it was cut into curves', () => {
  const { fills } = markerFills(`<svg viewBox="0 0 200 200">
    <defs><marker id="m" markerWidth="4" markerHeight="4" markerUnits="userSpaceOnUse">
      <path d="M0 0 L1 0 L1 1 Z" fill="#f00"/></marker></defs>
    <path d="M0 50 A50 50 0 0 1 100 50 L120 50" fill="none" stroke="#000"
      marker-mid="url(#m)"/></svg>`, '#f00');
  assert.equal(fills.length, 1, 'the arc’s end, and nothing inside it');
  nearly(matApply(fills[0][5], 0, 0), [100, 50]);
});

test('what is in a marker inherits from its own ancestors, not from the shape', () => {
  const { fills } = markerFills(`<svg viewBox="0 0 200 200">
    <defs fill="#00f"><marker id="m" markerUnits="userSpaceOnUse">
      <path d="M0 0 L1 0 L1 1 Z"/></marker></defs>
    <path d="M0 0 L10 0" fill="#f00" stroke="#000" marker-end="url(#m)"/></svg>`, '#00f');
  assert.equal(fills.length, 1, 'the marker filled blue, as its <defs> says');
});

test('a marker set by the marker shorthand in a style, one that reaches itself, and an overflow that shows it', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 200 200">
    <defs><marker id="m" overflow="visible" markerUnits="userSpaceOnUse">
      <path d="M0 0 L5 0 L5 5 Z" fill="#f00" marker-end="url(#m)"/></marker></defs>
    <polyline points="0,0 10,0 20,0" fill="none" stroke="#000" style="marker: url(#m)"/></svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 200, 200);
  const fills = of(ctx.calls, 'fill').filter((c) => c[3] === '#f00');
  assert.equal(fills.length, 3, 'start, mid and end, each drawn once');
  assert.equal(of(ctx.calls, 'clip').length, 0, 'overflow visible is not clipped');
});

test('paint scan: a marker of another colour makes a drawing more than one', () => {
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
    <defs><marker id="m"><path d="M0 0 L1 1" fill="#f00"/></marker></defs>
    <path d="M2 2 L20 20" marker-end="url(#m)"/></svg>`);
  assert.equal(view.paintKind, 'multi');
  const plain = new SvgView(null);
  plain.setSvg(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
    <defs><marker id="m"><path d="M0 0 L1 1"/></marker></defs>
    <path d="M2 2 L20 20" marker-end="url(#m)"/></svg>`);
  assert.equal(plain.paintKind, 'mono', 'one inheriting the drawing’s paint is not');
});

test('a marker inside something display: none is drawn nowhere, and one that is display: none itself is drawn', () => {
  // what Chrome, Firefox and WebKit agree on, and where Firefox stands
  // alone, Chrome's and WebKit's: `display` does not apply to a marker
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 200 60">
    <defs style="display:none"><marker id="a" markerUnits="userSpaceOnUse">
      <path d="M0 0 L5 0 L5 5 Z" fill="#f00"/></marker></defs>
    <marker id="b" style="display:none" markerUnits="userSpaceOnUse">
      <path d="M0 0 L5 0 L5 5 Z" fill="#00f"/></marker>
    <path d="M10 20 L90 20" stroke="#000" marker-end="url(#a)"/>
    <path d="M10 45 L90 45" stroke="#000" marker-end="url(#b)"/></svg>`);
  const ctx = mockCtx();
  view.draw(ctx, 0, 0, 200, 60);
  const fills = of(ctx.calls, 'fill');
  assert.equal(fills.filter((c) => c[3] === '#f00').length, 0, 'not the one in the hidden <defs>');
  assert.equal(fills.filter((c) => c[3] === '#00f').length, 1, 'the one hidden itself');
});

// --- context-fill and context-stroke ------------------------------------------

/** A mock context that throws on a colour nothing knows, as ntk's does. */
function strictCtx() {
  const ctx = mockCtx();
  for (const key of ['fillStyle', 'strokeStyle']) {
    let value = null;
    Object.defineProperty(ctx, key, {
      get: () => value,
      set(v) {
        if (typeof v === 'string' && /^context-/i.test(v)) throw new Error(`Not a color: ${JSON.stringify(v)}`);
        value = v;
      }
    });
  }
  return ctx;
}

/** Where a linear gradient filled through a matrix is along its line, at a
 *  point of the device: 0 at its start, 1 at its end. */
function along(fill, x, y) {
  const g = fill[3];
  const [ux, uy] = matApply(matInvert(fill[5]), x, y);
  const dx = g.x2 - g.x1;
  const dy = g.y2 - g.y1;
  return ((ux - g.x1) * dx + (uy - g.y1) * dy) / (dx * dx + dy * dy);
}

test('context-fill and context-stroke in a marker paint the fill and the stroke of the shape it is drawn on', () => {
  const ctx = strictCtx();
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 200 200">
    <defs><marker id="m" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="20" overflow="visible">
      <rect width="10" height="10" fill="context-stroke" stroke="context-fill"/></marker></defs>
    <path d="M10 10 L50 10" fill="#0a0" stroke="#00f" marker-start="url(#m)" marker-end="url(#m)"/>
    <path d="M10 90 L50 90" color="#a0a" fill="none" stroke="currentColor" marker-end="url(#m)"/>
    <g color="#0aa"><marker id="n" markerUnits="userSpaceOnUse" overflow="visible">
      <rect width="10" height="10" fill="context-stroke"/></marker></g>
    <path d="M10 120 L50 120" color="#a0a" fill="none" stroke="currentColor" marker-end="url(#n)"/>
    <rect y="150" width="5" height="5" fill="#123"/></svg>`);
  view.draw(ctx, 0, 0, 200, 200);
  const rects = of(ctx.calls, 'fill').filter((c) => c[3] === '#00f');
  assert.equal(rects.length, 2, 'each marker of the first path fills in its stroke');
  assert.equal(of(ctx.calls, 'stroke').filter((c) => c[2] === '#0a0').length, 2, 'and strokes in its fill');
  // a currentColor is the colour of what paints with it, which a marker's
  // content inherits from what the marker is in (paint-context-003)
  assert.equal(of(ctx.calls, 'fill').filter((c) => c[3] === '#000').length, 1, 'a currentColor stroke is the marker’s colour');
  assert.equal(of(ctx.calls, 'fill').filter((c) => c[3] === '#0aa').length, 1, 'and another marker’s, its own');
  assert.equal(of(ctx.calls, 'fill').filter((c) => c[3] === '#a0a').length, 0, 'not the shape’s');
  // the second path fills nothing, and its marker's stroke is nothing
  assert.equal(of(ctx.calls, 'stroke').length, 5, 'the three paths, and the first path’s two markers');
  assert.equal(of(ctx.calls, 'fill').filter((c) => c[3] === '#123').length, 1, 'and what comes after is drawn');
});

test('a context-fill gradient in a marker is the shape’s, laid on its box in its user space, however the marker turns', () => {
  // Firefox's marker-context-fill-transform: the marker's rects lie inside
  // the path, and are a part of its gradient
  const ctx = strictCtx();
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 1600 900">
    <defs><linearGradient id="lg"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
      <marker id="marker" refX="-10" refY="-10" markerWidth="600" markerHeight="400" orient="30">
        <rect width="200" height="100" fill="context-fill"/></marker></defs>
    <g transform="translate(600 450) scale(1.5 0.5) rotate(-30)">
      <path fill="url(#lg)" d="M 10 10 h 600 v 400 h -600 Z" marker-start="url(#marker)"/></g></svg>`);
  view.draw(ctx, 0, 0, 800, 450);
  const [path, rect] = of(ctx.calls, 'fill');
  assert.equal(rect?.[3]?.type, 'linear', 'the marker fills with a gradient');
  for (const [x, y] of [
    [300, 225],
    [420, 180],
    [500, 300]
  ]) {
    assert.ok(Math.abs(along(path, x, y) - along(rect, x, y)) < 1e-9, `the same colour at ${x},${y}`);
  }
});

test('context-fill in a use paints the use’s fill, with its box, and a nested use or marker the paint it was given', () => {
  // paint-context-001: a use in a marker takes the shape's paints, and the
  // rect it draws takes them from the use
  const ctx = strictCtx();
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 200 200">
    <defs><linearGradient id="lg"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>
      <rect id="r" width="2" height="2" style="fill:context-stroke;stroke:context-fill"/>
      <marker id="m" markerWidth="2" markerHeight="2" overflow="visible">
        <use href="#r" style="fill:context-fill;stroke:context-stroke"/></marker>
      <g id="g" color="#0f0"><rect width="40" height="20" fill="context-fill"/>
        <rect x="40" width="40" height="20" fill="none"/></g></defs>
    <path d="M10 10 L50 10" fill="#00f" stroke="#0f0" marker-start="url(#m)"/>
    <use href="#g" x="100" color="#f00" fill="currentColor"/>
    <use href="#g" y="100" fill="url(#lg)"/></svg>`);
  view.draw(ctx, 0, 0, 200, 200);
  const fills = of(ctx.calls, 'fill');
  assert.equal(fills[1][3], '#0f0', 'the marker’s rect fills in the use’s stroke, the path’s');
  assert.equal(of(ctx.calls, 'stroke')[1][2], '#00f', 'and strokes in its fill');
  assert.equal(fills[2][3], '#0f0', 'a currentColor fill is the group’s colour, not the use’s');
  const gradient = fills[3][3];
  assert.equal(gradient.type, 'linear');
  assert.deepEqual([gradient.x1, gradient.x2], [0, 80], 'across the use’s box, not the rect’s');
});

test('a context-fill pattern is laid as on its context element: by its box, and in its user space', () => {
  // WPT's paint-context-008: a use filled with a pattern drew nothing
  const drawn = (body) => {
    const ctx = strictCtx();
    new SvgView(null)
      .setSvg(
        `<svg width="100" height="100"><defs>
        <pattern id="box" width="0.5" height="1" patternContentUnits="objectBoundingBox"><rect width="0.25" height="1" fill="#00f"/></pattern>
        <pattern id="user" x="3" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#0f0"/></pattern>
        <g id="g"><rect width="20" height="10" fill="context-fill"/><rect x="20" width="20" height="10" fill="context-fill"/></g>
        <marker id="m" markerUnits="userSpaceOnUse" orient="90" overflow="visible">
          <rect width="20" height="10" fill="context-fill"/></marker></defs>${body}</svg>`
      )
      .draw(ctx, 0, 0);
    return of(ctx.calls, 'fill').map((c) => [c[3], ...c[5].map((v) => Math.round(v * 1e6) / 1e6 + 0)]);
  };
  // half of the box of both rects is a tile, 20 across, and each rect a tile
  assert.deepEqual(drawn('<use href="#g" x="10" y="30" fill="url(#box)"/>'), [
    ['#00f', 40, 0, 0, 10, 10, 30],
    ['#00f', 40, 0, 0, 10, 30, 30]
  ]);
  // and a marker's, however it is turned, is level with the line it marks
  const [line, ...marked] = drawn('<path d="M20 20 H60" fill="url(#user)" stroke="#000" marker-start="url(#m)"/>');
  assert.ok(marked.length > 0, 'the marker is filled');
  for (const [colour, a, b, c, d, e, f] of [line, ...marked]) {
    assert.equal(colour, '#0f0');
    assert.deepEqual([a, b, c, d], [1, 0, 0, 1]);
    assert.deepEqual([(e - 3) % 10, f % 10], [0, 0], 'on the pattern’s own grid');
  }
});

test('context-fill and context-stroke with no context element paint nothing, and the rest of the drawing is drawn', () => {
  const ctx = strictCtx();
  const view = new SvgView(null);
  view.setSvg(`<svg viewBox="0 0 100 100">
    <rect width="10" height="10" fill="CONTEXT-FILL" stroke="context-stroke"/>
    <text x="10" y="50" fill="context-stroke">a</text>
    <rect x="50" width="10" height="10" fill="#0a0"/></svg>`);
  view.draw(ctx, 0, 0, 100, 100);
  assert.deepEqual(
    of(ctx.calls, 'fill').map((c) => c[3]),
    ['#0a0']
  );
  assert.equal(of(ctx.calls, 'stroke').length + of(ctx.calls, 'fillText').length, 0);
});

test('paint scan: a context paint is what its context element paints', () => {
  const marked = new SvgView(null);
  marked.setSvg(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
    <defs><marker id="m"><path d="M0 0 L1 1 Z" fill="context-stroke"/></marker></defs>
    <path d="M2 2 L20 20" marker-end="url(#m)"/></svg>`);
  assert.equal(marked.paintKind, 'mono', 'an arrowhead in the line’s colour');
  assert.equal(marked.soloPaint, 'currentColor');
  const used = new SvgView(null);
  used.setSvg(`<svg viewBox="0 0 24 24"><defs><path id="p" d="M0 0 L1 1 Z" fill="context-fill"/></defs>
    <use href="#p" fill="#f00"/><use href="#p" fill="#00f"/></svg>`);
  assert.equal(used.paintKind, 'multi', 'two uses of two colours');
  const alone = new SvgView(null);
  alone.setSvg('<svg viewBox="0 0 24 24"><path d="M0 0 L1 1 Z" fill="context-fill" stroke="#f00"/></svg>');
  assert.equal(alone.paintKind, 'mono', 'one with no context paints nothing');
  assert.equal(alone.soloPaint, '#f00');
});

// --- foreignObject, drawn by the caller -------------------------------------

/** A drawing of `body`, `size` across a 100 by 100 viewBox, with what its
 *  draw handed `opts.foreignObject`: each object as `{ id, box, m, alpha,
 *  at }` — its id, its box, the context's matrix and alpha when handed
 *  over, and how many calls the context had then. */
function foreign(body, { size = 100, hook = true, ...opts } = {}) {
  const ctx = mockCtx();
  const objects = [];
  const view = new SvgView(null).setSvg(`<svg viewBox="0 0 100 100">${body}</svg>`);
  view.draw(ctx, 0, 0, size, size, {
    ...opts,
    ...(hook && {
      foreignObject(element, c, box) {
        assert.equal(c, ctx, 'the context it draws on');
        objects.push({ id: element.attribs.id, box, m: c._m.slice(), alpha: c.globalAlpha, at: ctx.calls.length });
        // the caller's own state, which the drawing does not keep
        c.globalAlpha = 0.25;
        c.transform(3, 0, 0, 3, 0, 0);
      }
    })
  });
  return { ctx, objects, view };
}

test('a foreignObject is handed to the caller where the drawing reaches it, in its user space', () => {
  const { ctx, objects } = foreign(
    '<rect width="100" height="100" fill="#100"/>' +
      '<g transform="translate(10 20)">' +
      '<foreignObject id="a" x="5" y="5" width="40" height="30"><div>html</div></foreignObject></g>' +
      '<rect width="10" height="10" fill="#200"/>',
    { size: 200 }
  );
  assert.equal(objects.length, 1);
  const [object] = objects;
  assert.equal(object.id, 'a');
  assert.deepEqual(object.box, { x: 5, y: 5, width: 40, height: 30, opacity: 1 });
  // its corner in its user space lands through the viewBox and the group
  assert.deepEqual(matApply(object.m, 5, 5), [30, 50]);
  assert.deepEqual(matApply(object.m, 45, 35), [110, 110]);
  // between the rect before it and the one after it
  const fills = of(ctx.calls, 'fill');
  const at = (call) => ctx.calls.indexOf(call);
  assert.ok(at(fills[0]) < object.at && object.at <= at(fills[1]), 'in the drawing’s order');
  // and what it left on the context is gone
  assert.equal(fills[1][4], 1, 'the alpha after it');
  assert.deepEqual(matApply(fills[1][5], 10, 10), [20, 20], 'the matrix after it');
});

test('a foreignObject is handed its opacity, and its size as a percentage of the viewport', () => {
  const { objects } = foreign(
    '<g opacity="0.5"><foreignObject id="a" opacity="0.5" width="50%" height="25%"/></g>' +
      '<svg x="50" width="50" height="50" viewBox="0 0 10 10">' +
      '<foreignObject id="b" x="10%" width="100%" height="100%"/></svg>'
  );
  assert.deepEqual(
    objects.map(({ id, box, alpha }) => [id, box, alpha]),
    [
      ['a', { x: 0, y: 0, width: 50, height: 25, opacity: 0.25 }, 0.25],
      // of the nested viewport, inside its viewBox
      ['b', { x: 1, y: 0, width: 10, height: 10, opacity: 1 }, 1]
    ]
  );
});

test('a foreignObject of no size, hidden, or not displayed is not handed over, and none draws anything without the hook', () => {
  const { objects } = foreign(
    '<foreignObject id="none"/>' +
      '<foreignObject id="auto" width="auto" height="10"/>' +
      '<foreignObject id="negative" width="-10" height="10"/>' +
      '<foreignObject id="hidden" visibility="hidden" width="10" height="10"/>' +
      '<g display="none"><foreignObject id="undisplayed" width="10" height="10"/></g>' +
      '<foreignObject id="shown" width="10" height="10"/>'
  );
  assert.deepEqual(
    objects.map((o) => o.id),
    ['shown']
  );
  const { ctx } = foreign('<foreignObject width="10" height="10" fill="#f00"/>', { hook: false });
  assert.deepEqual(of(ctx.calls, 'fill'), []);
});

test('a foreignObject is cut to a clip-path around it, and its box is what objectBoundingBox units are of', () => {
  const { ctx, objects } = foreign(
    '<clipPath id="half" clipPathUnits="objectBoundingBox"><rect width=".5" height="1"/></clipPath>' +
      '<g clip-path="url(#half)"><foreignObject id="a" x="20" y="10" width="60" height="40"/></g>'
  );
  assert.equal(objects.length, 1);
  const clips = of(ctx.calls, 'clip');
  assert.equal(clips.length, 1);
  assert.deepEqual(landed(clips[0][1], clips[0][2]), [20, 10, 50, 50], 'the left half of its box');
  assert.ok(ctx.calls.indexOf(clips[0]) < objects[0].at, 'cut before it is handed over');
});

test('where a foreignObject is drawn, a switch draws one that asks for Extensibility ahead of its fallback', () => {
  // how draw.io writes a label: HTML for a renderer with foreignObject,
  // and the text for one without
  const body =
    '<switch><g requiredFeatures="http://www.w3.org/TR/SVG11/feature#Extensibility">' +
    '<foreignObject id="label" width="10" height="10"/></g>' +
    '<text x="1" y="8">label</text></switch>';
  const drawn = foreign(body);
  assert.deepEqual(
    drawn.objects.map((o) => o.id),
    ['label']
  );
  assert.deepEqual(of(drawn.ctx.calls, 'fillText'), []);
  const fallback = foreign(body, { hook: false });
  assert.deepEqual(
    of(fallback.ctx.calls, 'fillText').map((call) => call[1]),
    ['label']
  );
});

test('paint scan: a foreignObject commits to no paint of its own', () => {
  const view = new SvgView(null).setSvg(`<svg viewBox="0 0 10 10" fill="currentColor">
    <path d="M0 0h10v10z"/><foreignObject width="10" height="10" fill="#f00"/></svg>`);
  assert.equal(view.paintKind, 'mono');
  assert.equal(view.soloPaint, 'currentColor');
});
