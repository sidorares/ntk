// What can be turned on and off in a face shaped through AAT's `morx` is what
// its `feat` table lists (lib/text/aat.js, issue #614).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { heedFeat } from '../lib/text/aat.js';
import FontManager from '../lib/text/fontmanager.js';
import { StaticFontSource } from '../lib/text/fontsource.js';

// a face as fontkit opens one, as far as `heedFeat` reads it: what its `morx`
// is asked for is kept
function faceWith(feat) {
  const asked = [];
  class Processor {
    process(glyphs, features) {
      asked.push(features);
      return glyphs;
    }
  }
  const morxProcessor = new Processor();
  return { fk: { _layoutEngine: { engine: { morxProcessor } }, feat }, morxProcessor, asked };
}
const LIGATURES = 1;
const ALTERNATES = 36;
const features = { [LIGATURES]: { 2: false, 18: false }, [ALTERNATES]: { 0: true } };

test('a morx is asked for the features the face lists in feat, and no other', () => {
  const some = faceWith({ featureNames: [{ feature: 0 }, { feature: LIGATURES }] });
  heedFeat(some.fk);
  heedFeat(some.fk);
  some.morxProcessor.process([], features);
  assert.deepEqual(some.asked, [{ [LIGATURES]: { 2: false, 18: false } }]);
  // none is listed where there is no such table
  const none = faceWith(undefined);
  heedFeat(none.fk);
  none.morxProcessor.process([], features);
  none.morxProcessor.process([]);
  assert.deepEqual(none.asked, [{}, {}]);
});

test('a face with no morx, and a feat that does not read, are left as they are', () => {
  heedFeat({});
  heedFeat({ _layoutEngine: { engine: {} } });
  const broken = faceWith(undefined);
  Object.defineProperty(broken.fk, 'feat', {
    get() {
      throw new RangeError('out of bounds');
    }
  });
  heedFeat(broken.fk);
  broken.morxProcessor.process([], features);
  assert.deepEqual(broken.asked, [features]);
});

const KOKONOR = '/System/Library/Fonts/Supplemental/Kokonor.ttf';
test('a Tibetan stack stays one glyph where letters are spaced', { skip: !existsSync(KOKONOR) && 'no Kokonor' }, () => {
  const source = new StaticFontSource();
  source.add(readFileSync(KOKONOR), { family: 'Kokonor' });
  const fonts = new FontManager({ source });
  const glyphs = (style) =>
    fonts
      .layout([{ text: '\u0f62\u0f92\u0fb1\u0f74' }], { family: 'Kokonor', size: 16, ...style })
      .lines[0].runs.flatMap((r) => r.run.glyphs.map((g) => g.id));
  const stack = glyphs({});
  assert.equal(stack.length, 1);
  assert.deepEqual(glyphs({ letterSpacing: 0.2 }), stack);
  assert.deepEqual(glyphs({ features: { liga: 0 } }), stack);
});
