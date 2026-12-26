// A colour face, for the colour glyph tests: the variable fixture with a
// `COLR` table (version 0) and a `CPAL` (version 1) put in, whose glyphs'
// layers are other glyphs of the face.
//
// Nothing in the tree ships one, and a table of a few records is not worth
// a file: the outlines are the fixture's own, so what a layer should have
// drawn is what drawing its glyph alone does.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VF = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'MonelogicsSubset[wght].ttf');

/** The palette index that stands for the text's own colour. */
export const FOREGROUND = 0xffff;

/** `buf`, an sfnt, with `tables` (`{ tag: Buffer }`) added. */
function withTables(buf, tables) {
  const count = buf.readUInt16BE(4);
  const all = [];
  for (let i = 0; i < count; i++) {
    const rec = 12 + i * 16;
    const at = buf.readUInt32BE(rec + 8);
    all.push([buf.toString('latin1', rec, rec + 4), buf.subarray(at, at + buf.readUInt32BE(rec + 12))]);
  }
  all.push(...Object.entries(tables));
  all.sort(([a], [b]) => (a < b ? -1 : 1));
  const head = Buffer.alloc(12 + all.length * 16);
  buf.copy(head, 0, 0, 12);
  head.writeUInt16BE(all.length, 4);
  const parts = [head];
  let at = head.length;
  all.forEach(([tag, data], i) => {
    const rec = 12 + i * 16;
    head.write(tag, rec, 'latin1');
    head.writeUInt32BE(at, rec + 8);
    head.writeUInt32BE(data.length, rec + 12);
    const padded = Buffer.alloc((data.length + 3) & ~3);
    data.copy(padded);
    parts.push(padded);
    at += padded.length;
  });
  return Buffer.concat(parts);
}

/** `glyphs` is `[[base id, [[layer id, palette entry], …]], …]`. */
function colr(glyphs) {
  const layers = glyphs.flatMap(([, own]) => own);
  const out = Buffer.alloc(14 + glyphs.length * 6 + layers.length * 4);
  out.writeUInt16BE(0, 0);
  out.writeUInt16BE(glyphs.length, 2);
  out.writeUInt32BE(14, 4);
  out.writeUInt32BE(14 + glyphs.length * 6, 8);
  out.writeUInt16BE(layers.length, 12);
  let first = 0;
  glyphs.forEach(([id, own], i) => {
    out.writeUInt16BE(id, 14 + i * 6);
    out.writeUInt16BE(first, 16 + i * 6);
    out.writeUInt16BE(own.length, 18 + i * 6);
    first += own.length;
  });
  layers.forEach(([id, entry], i) => {
    out.writeUInt16BE(id, 14 + glyphs.length * 6 + i * 4);
    out.writeUInt16BE(entry, 16 + glyphs.length * 6 + i * 4);
  });
  return out;
}

/** `palettes` is `[{ colors: [[r, g, b, a], …], type }]`, in bytes. */
function cpal(palettes) {
  const entries = palettes[0].colors.length;
  const head = 12 + palettes.length * 2 + 12;
  const types = head + palettes.length * entries * 4;
  const out = Buffer.alloc(types + palettes.length * 4);
  out.writeUInt16BE(1, 0);
  out.writeUInt16BE(entries, 2);
  out.writeUInt16BE(palettes.length, 4);
  out.writeUInt16BE(palettes.length * entries, 6);
  out.writeUInt32BE(head, 8);
  out.writeUInt32BE(types, 12 + palettes.length * 2);
  palettes.forEach(({ colors, type = 0 }, i) => {
    out.writeUInt16BE(i * entries, 12 + i * 2);
    colors.forEach(([r, g, b, a = 255], n) => {
      out.set([b, g, r, a], head + (i * entries + n) * 4);
    });
    out.writeUInt32BE(type, types + i * 4);
  });
  return out;
}

/** The fixture's bytes with these colour glyphs and palettes in. */
export function colorFixture(glyphs, palettes) {
  const sorted = [...glyphs].sort(([a], [b]) => a - b);
  return withTables(readFileSync(VF), { COLR: colr(sorted), CPAL: cpal(palettes) });
}
