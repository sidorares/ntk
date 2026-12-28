// Chinese, Japanese and Korean share the Han letters and draw them each their
// own way, so a fallback for one asks for a font of the text's language
// (issue #687).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import FontManager from '../lib/text/fontmanager.js';
import { hanLanguage, isHanShared } from '../lib/text/language.js';
import { withCharacters } from './helpers/cmap-fixture.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BONE = 0x9aa8; // 骨
const ARROW = 0x2192;
const LANGUAGES = ['zh-cn', 'zh-tw', 'zh-hk', 'ja', 'ko'];

test('a language is read from a BCP 47 tag and from an OpenType language system', () => {
  const read = {
    'zh-cn': ['zh', 'ZH-CN', 'zh-Hans', 'zh-Hans-HK', 'zh-SG', 'cmn', 'ZHS ', 'ZHS'],
    'zh-tw': ['zh-TW', 'zh-Hant', 'zh_TW', 'zh-Hant-TW', 'ZHT '],
    'zh-hk': ['zh-HK', 'zh-Hant-HK', 'zh-MO', 'yue', 'ZHH ', 'ZHTM'],
    ja: ['ja', 'ja-JP', 'JAN '],
    ko: ['ko', 'ko-KR', 'KOR ']
  };
  for (const [lang, tags] of Object.entries(read)) {
    for (const tag of tags) assert.equal(hanLanguage(tag), lang, tag);
  }
  for (const tag of [undefined, null, '', 'en', 'TRK ', 'vi', 'constructor']) assert.equal(hanLanguage(tag), null);
});

test('the letters asked for by language are those the languages share', () => {
  for (const ch of '骨、。「あア한ㄅ（Ａ') assert.equal(isHanShared(ch.codePointAt(0)), true, ch);
  for (const ch of 'aéя→…“ا') assert.equal(isHanShared(ch.codePointAt(0)), false, ch);
});

/** A manager whose text is in a face of `a` alone, falling back to a plain
 *  font first, and to one a language where the source is asked for it. */
function manager({ named = [] } = {}) {
  const face = (name, glyphs) => ({ key: name, family: name, families: [name], data: withCharacters(glyphs) });
  const base = face('Base', { 0x61: 5 });
  const plain = face('Plain', { [BONE]: 6, [ARROW]: 7 });
  const own = Object.fromEntries(LANGUAGES.map((lang) => [lang, face(lang, { [BONE]: 6 })]));
  const asked = [];
  const source = {
    matchSorted: () => [base, ...named.map((name) => own[name]), plain],
    matchLanguage: (pattern, lang) => {
      asked.push(lang);
      return [own[lang]];
    }
  };
  const fonts = new FontManager({ source });
  const nameOf = (font) => [...fonts._fonts].find(([, f]) => f === font)?.[0];
  const set = (text, language, family = 'Base') =>
    fonts.shape(text, { family, size: 16, language }).runs.map((run) => `${run.text}:${nameOf(run.font)}`);
  return { fonts, asked, set };
}

for (const lang of LANGUAGES) {
  test(`a letter falls back to a font of its language, ${lang}`, () => {
    const { set } = manager();
    assert.deepEqual(set('a骨', lang), ['a:Base', `骨:${lang}`]);
    // also after a character that has put the run in another fallback
    assert.deepEqual(set('→骨', lang), ['→:Plain', `骨:${lang}`]);
    // and what one language is answered is not another's, nor no language's
    assert.deepEqual(set('a骨'), ['a:Base', '骨:Plain']);
    const other = lang === 'ja' ? 'ko' : 'ja';
    assert.deepEqual(set('a骨', other), ['a:Base', `骨:${other}`]);
  });
}

test('text with no language, or one that writes no Han, falls back as it did', () => {
  const { set, asked } = manager();
  for (const language of [undefined, 'en', 'TRK ']) assert.deepEqual(set('a→骨', language), ['a:Base', '→骨:Plain']);
  assert.deepEqual(set('a→', 'zh'), ['a:Base', '→:Plain']);
  assert.deepEqual(asked, []);
});

test('a language is asked for once a style, not once a letter', () => {
  const { set, asked } = manager();
  set('骨a骨', 'zh');
  set('a骨', 'ZHS ');
  assert.deepEqual(asked, ['zh-cn']);
});

test('a font the style names is before one of the language', () => {
  const { set } = manager({ named: ['ja'] });
  assert.deepEqual(set('a骨', 'zh', 'Base, ja'), ['a:Base', '骨:ja']);
  assert.deepEqual(set('a骨', 'zh', 'Base'), ['a:Base', '骨:zh-cn']);
});

test('a language with no font for the letter takes the chain', () => {
  const { fonts, set } = manager();
  fonts.source.matchLanguage = () => [];
  assert.deepEqual(set('a骨', 'ko'), ['a:Base', '骨:Plain']);
  delete fonts.source.matchLanguage;
  assert.deepEqual(set('a骨', 'ja'), ['a:Base', '骨:Plain']);
});

test('fontconfig is asked for the faces of a language, and the name says which', () => {
  const all = 'ja|ko|zh-cn|zh-hk|zh-tw';
  const faces = [
    ['Box.ttf', 'LastResort', all],
    ['Latin.ttf', 'Latin', 'en|fr'],
    ['Song.ttf', 'Song', 'zh-cn|zh-hk|zh-tw'],
    ['Cut.pcf', 'Bitmap SC', 'zh-cn'],
    ...['JP', 'KR', 'SC', 'TC', 'HK'].map((r) => [`Noto${r}.ttf`, `Noto Sans CJK ${r},Noto Sans CJK ${r} Regular`, all])
  ];
  const dir = mkdtempSync(join(tmpdir(), 'ntk-language-'));
  writeFileSync(join(dir, 'out'), faces.map(([f, n, l]) => `/f/${f}\t${f}\t${n}\t80\t0\t100\t${l}\n`).join(''));
  const stub = `#!/bin/sh\nfor last; do :; done\necho "$last" >> "$0.asked"\nwhile IFS= read -r l; do printf '%s\\n' "$l"; done < "${dir}/out"\n`;
  writeFileSync(join(dir, 'fc-match'), stub);
  chmodSync(join(dir, 'fc-match'), 0o755);
  const probe =
    `import { matchLanguageSync } from ${JSON.stringify(join(HERE, '../lib/fontconfig.js'))};\n` +
    "const P = { family: 'Some-Family', weight: 400, style: 'normal' };\n" +
    `const names = (lang) => matchLanguageSync(P, lang).map((c) => c.postscriptName);\n` +
    `const out = Object.fromEntries(${JSON.stringify(LANGUAGES)}.map((l) => [l, names(l)]));\n` +
    "names('ja');\nconsole.log(JSON.stringify(out));\n";
  const run = (PATH) =>
    JSON.parse(
      spawnSync(process.execPath, ['--input-type=module', '-e', probe], { env: { PATH }, encoding: 'utf8' }).stdout
    );
  assert.deepEqual(run(dir), {
    'zh-cn': ['Song.ttf', 'NotoSC.ttf'],
    'zh-tw': ['NotoTC.ttf', 'NotoHK.ttf', 'Song.ttf'],
    'zh-hk': ['NotoHK.ttf', 'NotoTC.ttf', 'Song.ttf'],
    ja: ['NotoJP.ttf'],
    ko: ['NotoKR.ttf']
  });
  const asked = readFileSync(join(dir, 'fc-match.asked'), 'utf8').trim().split('\n');
  assert.deepEqual(asked, LANGUAGES.map((l) => `Some\\-Family:weight=80:lang=${l}`), 'once a language');
  // and none there is no crash: the chain is what reports it
  assert.deepEqual(run('/nowhere').ja, []);
});
