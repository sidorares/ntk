// The fixture face with a cmap of the test's own: characters nothing in the
// tree has a face for, set as glyphs it does have.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'MonelogicsSubset[wght].ttf');

/** The fixture's bytes, its cmap mapping just the code points of `glyphs`,
 *  each to its glyph id; or those of another face made from it. */
export function withCharacters(glyphs, from = readFileSync(FIXTURE)) {
  const map = Object.entries(glyphs).map(([cp, id]) => [Number(cp), id]);
  map.sort((a, b) => a[0] - b[0]);
  // one format 12 subtable, a group a character
  const cmap = Buffer.alloc(12 + 16 + map.length * 12);
  cmap.writeUInt16BE(1, 2);
  cmap.writeUInt16BE(3, 4);
  cmap.writeUInt16BE(10, 6);
  cmap.writeUInt32BE(12, 8);
  cmap.writeUInt16BE(12, 12);
  cmap.writeUInt32BE(16 + map.length * 12, 16);
  cmap.writeUInt32BE(map.length, 24);
  map.forEach(([cp, id], i) => {
    cmap.writeUInt32BE(cp, 28 + i * 12);
    cmap.writeUInt32BE(cp, 32 + i * 12);
    cmap.writeUInt32BE(id, 36 + i * 12);
  });
  // put after the rest of the file, and the table record pointed at it
  const at = (from.length + 3) & ~3;
  const out = Buffer.alloc(at + cmap.length);
  from.copy(out);
  cmap.copy(out, at);
  for (let i = 0, n = out.readUInt16BE(4); i < n; i++) {
    const rec = 12 + i * 16;
    if (out.toString('latin1', rec, rec + 4) !== 'cmap') continue;
    out.writeUInt32BE(at, rec + 8);
    out.writeUInt32BE(cmap.length, rec + 12);
  }
  return out;
}
