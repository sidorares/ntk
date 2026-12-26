// Instances of a variable face that fontkit cuts at the wrong point, or not
// at all (issue #613).
//
// - An `avar` table of version 2 has, after the maps along each axis that
//   version 1 has, a set of deltas over the coordinates those give, by which
//   one axis drives others. fontkit reads the maps and stops there.
// - A face may vary its kerning or its metrics and no outline, with `fvar`
//   and no `gvar`. fontkit cuts instances only of one with outlines to vary.

import { table } from './marks.js';

/**
 * `fk` at a point of its design space, as `fk.getVariation` has it.
 *
 * @param {object} fk a fontkit font with an `fvar`
 * @param {object} settings axis tag -> value, within the axis's range
 */
export function instanceOf(fk, settings) {
  const { fvar, gvar, glyf, CFF2 } = fk.directory.tables;
  let instance;
  if (fvar && !(gvar && glyf) && !CFF2) {
    // what `getVariation` does past its check
    instance = fk._createVariation(fk.fvar.axis.map((axis) => settings[axis.axisTag.trim()] ?? axis.defaultValue));
    instance._tables = fk._tables;
  } else {
    instance = fk.getVariation(settings);
  }
  if (instance?.directory?.tables?.avar) {
    // read before anything is made from the coordinates, which is lazy
    const processor = instance._variationProcessor;
    if (processor) processor.normalizedCoords = driven(table(instance, 'avar'), processor.normalizedCoords);
  }
  return instance;
}

/** Normalized coordinates with an `avar`'s version 2 deltas added: the same
 *  ones where it is of version 1, or has none. */
export function driven(t, coords) {
  if (t.u16(0) !== 2) return coords;
  let at = 8;
  for (let i = 0, n = t.u16(6); i < n; i++) at += 2 + t.u16(at) * 4;
  const map = t.u32(at);
  const store = t.u32(at + 4);
  if (store === 0) return coords;
  // in the 16384ths the format counts in: a face may place its regions so
  // close that a coordinate between two of those is in none of them
  const steps = coords.map((coord) => Math.round(coord * 16384));
  return steps.map((step, axis) => {
    const [outer, inner] = map === 0 ? [0, axis] : deltaIndex(t, map, axis);
    const moved = step + Math.round(delta(t, store, outer, inner, steps));
    return Math.max(-16384, Math.min(16384, moved)) / 16384;
  });
}

const u8 = (t, pos) => t.u16(pos - 1) & 255;
const signed = (n, bits) => (n >= 2 ** (bits - 1) ? n - 2 ** bits : n);

/** An entry of a DeltaSetIndexMap; one past its end is its last. */
function deltaIndex(t, map, i) {
  const wide = u8(t, map) === 1;
  const format = u8(t, map + 1);
  const count = wide ? t.u32(map + 2) : t.u16(map + 2);
  if (count === 0) return [0, i];
  const size = ((format >> 4) & 3) + 1;
  const innerSpan = 2 ** ((format & 15) + 1);
  const at = map + (wide ? 6 : 4) + Math.min(i, count - 1) * size;
  let entry = 0;
  for (let k = 0; k < size; k++) entry = entry * 256 + u8(t, at + k);
  return [Math.floor(entry / innerSpan), entry % innerSpan];
}

/** What an item of an ItemVariationStore varies by at `coords`, in 16384ths. */
function delta(t, store, outer, inner, coords) {
  // 0xffff, 0xffff says that the axis does not vary
  if (outer >= t.u16(store + 6)) return 0;
  const data = store + t.u32(store + 8 + outer * 4);
  if (inner >= t.u16(data)) return 0;
  const words = t.u16(data + 2);
  const regions = t.u16(data + 4);
  // the first `long` of a row's deltas take twice what the rest do
  const size = words & 0x8000 ? 2 : 1;
  const long = words & 0x7fff;
  let at = data + 6 + regions * 2 + inner * (regions + long) * size;
  let sum = 0;
  for (let r = 0; r < regions; r++) {
    const bytes = r < long ? size * 2 : size;
    const value = bytes === 4 ? t.u32(at) : bytes === 2 ? t.u16(at) : u8(t, at);
    at += bytes;
    sum += signed(value, bytes * 8) * reach(t, store + t.u32(store + 2), t.u16(data + 6 + r * 2), coords);
  }
  return sum;
}

/** How far into a region of the design space `coords` are, 0 to 1. */
function reach(t, list, region, coords) {
  const axes = t.u16(list);
  let scalar = 1;
  for (let a = 0; a < axes; a++) {
    const at = list + 4 + (region * axes + a) * 6;
    const [start, peak, end] = [0, 2, 4].map((k) => signed(t.u16(at + k), 16));
    // no range, or one across the default, is one this axis has no part in
    if (peak === 0 || start > peak || peak > end || (start < 0 && end > 0)) continue;
    const coord = coords[a] ?? 0;
    if (coord === peak) continue;
    if (coord <= start || coord >= end) return 0;
    scalar *= coord < peak ? (coord - start) / (peak - start) : (end - coord) / (end - peak);
  }
  return scalar;
}
