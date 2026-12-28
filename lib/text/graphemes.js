// What a reader takes for a letter: a base and the marks on it, an emoji
// sequence, a conjunct.

// Grapheme clusters (UAX#29), for cut points that never land inside one.
// Intl.Segmenter is in node >= 16 and every current browser; where it is
// somehow absent, code points are the old behaviour and still safe for the
// scripts that reach a force-break most often.
let segmenter;
function graphemeSegmenter() {
  if (segmenter === undefined) {
    segmenter =
      typeof Intl !== 'undefined' && Intl.Segmenter
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null;
  }
  return segmenter;
}

// A character that never joins the ones beside it into a cluster (UAX#29):
// whatever extends a cluster or joins into one — marks, joiners, spacing
// marks, prepends — sits at U+0300 or above, and the general punctuation
// block has two of them, the zero-width joiner and non-joiner. Checked pair
// by pair against Intl.Segmenter, all 770,884 pairs of these: every one is
// two clusters but a CR before a LF (GB3). The stateful rules — emoji
// sequences, flags, Indic conjuncts — are about characters outside it.
const standsAlone = (c) =>
  c < 0x300 || (c >= 0x2000 && c <= 0x206f && c !== 0x200c && c !== 0x200d);

// So text of nothing else, which is most of what a document cuts — Latin
// letters, accented or not, and the dashes, quotes and ellipses around them
// — needs no segmenter. One costs a microsecond a call, and the width floors
// ask once a word; and the first one made costs 10 ms, loading ICU's break
// rules, which a first frame of any text with a curly quote in it paid.
function standsApart(text) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (!standsAlone(c) || (c === 13 && text.charCodeAt(i + 1) === 10)) return false;
  }
  return true;
}

/**
 * Whether `next` is the ya of a Bengali ya-phala, whose virama `cluster` ends
 * in. UAX#29 joins the letters of a conjunct after a consonant alone (GB9c),
 * and Bengali writes the vowel of "accident" as the letter a with a ya-phala,
 * which is one letter: HarfBuzz has it as one cluster, and
 * Chrome and Firefox space it as one.
 */
const isYaphala = (cluster, next) => next.charCodeAt(0) === 0x09af && cluster !== undefined && cluster.endsWith('\u09cd');

/** The grapheme clusters of `text`. */
export function graphemes(text) {
  if (standsApart(text)) return text.split('');
  const segments = graphemeSegmenter();
  if (!segments) return Array.from(text);
  const out = [];
  for (const { segment } of segments.segment(text)) {
    if (isYaphala(out[out.length - 1], segment)) out[out.length - 1] += segment;
    else out.push(segment);
  }
  return out;
}

/** The first grapheme cluster of `text`, without segmenting the rest. */
export function firstGrapheme(text) {
  const c0 = text.charCodeAt(0);
  if (c0 !== 13 && standsAlone(c0) && (text.length === 1 || standsAlone(text.charCodeAt(1)))) {
    return text.slice(0, 1);
  }
  const segments = graphemeSegmenter();
  if (!segments) return String.fromCodePoint(text.codePointAt(0));
  let first = '';
  for (const { segment } of segments.segment(text)) {
    if (first && !isYaphala(first, segment)) break;
    first += segment;
  }
  return first;
}
