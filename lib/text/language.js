// The languages that share the Han letters and draw them each its own way.
//
// Unicode has one code point for a letter Chinese, Japanese and Korean write
// differently, so the text says nothing of which form it is to have: its
// language does, by the font it is set in. A fallback that did not ask set
// Chinese in the first font fontconfig has the letter in, which on most
// machines is a Japanese one (issue #687).

/** OpenType's language systems, as `language` hands them to the shaping. */
const SYSTEMS = { ZHS: 'zh-cn', ZHT: 'zh-tw', ZHH: 'zh-hk', ZHTM: 'zh-hk', JAN: 'ja', KOR: 'ko' };

const known = new Map();

/** The language fontconfig has a font's forms by (`zh-cn`, `zh-tw`, `zh-hk`,
 *  `ja`, `ko`), for a BCP 47 tag or an OpenType language system; null for a
 *  language that writes no Han. */
export function hanLanguage(language) {
  if (!language) return null;
  let found = known.get(language);
  if (found === undefined) {
    found = readLanguage(String(language).trim());
    if (known.size >= 256) known.clear(); // a page may make them up
    known.set(language, found);
  }
  return found;
}

function readLanguage(tag) {
  if (Object.hasOwn(SYSTEMS, tag)) return SYSTEMS[tag];
  const [language, ...rest] = tag.toLowerCase().split(/[-_]/);
  if (language === 'ja' || language === 'ko') return language;
  if (language === 'yue') return rest.includes('hans') || rest.includes('cn') ? 'zh-cn' : 'zh-hk';
  if (language !== 'zh' && language !== 'cmn') return null;
  // the script says more than the region: `zh-Hans-HK` is simplified
  if (rest.includes('hans')) return 'zh-cn';
  if (rest.includes('hk') || rest.includes('mo')) return 'zh-hk';
  return rest.includes('hant') || rest.includes('tw') ? 'zh-tw' : 'zh-cn';
}

const SHARED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Bopo}\uff00-\uffef]/u;

/** Whether those languages may each have a character in a form of their own:
 *  the letters they write, and the punctuation and full-width forms set
 *  among them. */
export function isHanShared(cp) {
  return cp >= 0x1100 && SHARED.test(String.fromCodePoint(cp));
}
