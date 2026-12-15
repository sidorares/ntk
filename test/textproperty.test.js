// The legacy text property encoding behind setTitle's WM_NAME, as pure
// functions; test/window-title.test.js checks the same bytes on the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decodeCompoundText, encodeTextProperty, isLatin1 } from '../lib/textproperty.js';

const ESC = '\x1b';
const bytes = (...parts) =>
  Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p, 'latin1'))));

test('isLatin1 is true up to U+00FF and false past it', () => {
  assert.equal(isLatin1(''), true);
  assert.equal(isLatin1('ÿ plain'), true);
  assert.equal(isLatin1('Ā'), false);
  assert.equal(isLatin1('—'), false);
});

test('Latin-1 text is STRING', () => {
  assert.deepEqual(encodeTextProperty('naïve'), {
    type: 'STRING',
    data: Buffer.from('naïve', 'latin1')
  });
  assert.deepEqual(encodeTextProperty(''), { type: 'STRING', data: Buffer.alloc(0) });
  assert.deepEqual(encodeTextProperty(undefined), { type: 'STRING', data: Buffer.alloc(0) });
});

test('controls but tab and newline become ?, in both types', () => {
  assert.deepEqual(encodeTextProperty('\x00\t\n\r\x1b\x7f\x9f').data, bytes('?\t\n????'));
  assert.deepEqual(
    encodeTextProperty('\x1b—').data,
    bytes(`?${ESC}%G`, Buffer.from('—', 'utf8'), `${ESC}%@`)
  );
});

test('runs past Latin-1 are UTF-8 segments, one escape pair a run', () => {
  const { type, data } = encodeTextProperty('a—–b');
  assert.equal(type, 'COMPOUND_TEXT');
  assert.deepEqual(data, bytes(`a${ESC}%G`, Buffer.from('—–', 'utf8'), `${ESC}%@b`));
});

test('a surrogate pair is one character, a lone surrogate U+FFFD', () => {
  assert.deepEqual(
    encodeTextProperty('😀').data,
    bytes(`${ESC}%G`, Buffer.from([0xf0, 0x9f, 0x98, 0x80]), `${ESC}%@`)
  );
  assert.deepEqual(
    encodeTextProperty('x\ud800').data,
    bytes(`x${ESC}%G`, Buffer.from([0xef, 0xbf, 0xbd]), `${ESC}%@`)
  );
});

test('decodeCompoundText reverses encodeTextProperty', () => {
  for (const s of ['Counter.tsx — error', 'é✓ü 標題', '😀 ok', '—', 'Ünïcödé — 2']) {
    assert.equal(decodeCompoundText(encodeTextProperty(s).data), s);
  }
});

test('decodeCompoundText skips other escapes and reads Latin-1 after them', () => {
  // ESC ( B designates ASCII to GL and ESC - A Latin-1 to GR: no change here
  assert.equal(decodeCompoundText(bytes(`a${ESC}(Bb${ESC}-A\xe9`)), 'abé');
  // an unterminated UTF-8 segment runs to the end
  assert.equal(decodeCompoundText(bytes(`x${ESC}%G`, Buffer.from('✓', 'utf8'))), 'x✓');
  // a truncated escape at the end is dropped
  assert.equal(decodeCompoundText(bytes(`ok${ESC}`)), 'ok');
  assert.equal(decodeCompoundText(bytes(`ok${ESC}%`)), 'ok');
});
