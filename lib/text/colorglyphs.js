/**
 * A colour font's glyphs as its `COLR` table layers them (version 0) and
 * its `CPAL` table colours them: each glyph a stack of the face's own
 * outlines, each filled with an entry of a palette, or with the text's
 * colour where the table says 0xFFFF (issue #593).
 *
 * Read here rather than through fontkit's `COLRGlyph`, which answers the
 * layers in the first palette alone and gives the glyph itself no outline
 * and no box: every glyph of such a face, the ones with no layers among
 * them, drew nothing (`plainOutlines`).
 *
 * Version 1's paint graphs (gradients, transforms, composite modes) are not
 * read. A face that has only those has no layers here.
 */

/** A layer's palette index that stands for the text's own colour. */
const FOREGROUND = 0xffff;

/** CPAL version 1's palette types: which background a palette is for. */
const FOR_LIGHT = 1;
const FOR_DARK = 2;

/**
 * Have fontkit answer a glyph of a `COLR` face as its outline. It makes a
 * `COLRGlyph` of every glyph of such a face, whose path is empty and whose
 * box is worked out from its layers, where a layer of a glyph with none is
 * the glyph itself: asked for that box, it called itself until the stack
 * ran out. The advances are the same, both read from `hmtx`. On the
 * instance, and before anything else is put there.
 */
export function plainOutlines(fk) {
  const tables = fk.directory?.tables;
  if (!tables?.COLR || !tables.CPAL || tables.sbix) return;
  if (!tables.glyf && !tables['CFF '] && !tables.CFF2) return;
  fk.getGlyph = function (id, characters = []) {
    return this._getBaseGlyph(id, characters);
  };
}

/**
 * The colour glyphs of a face, or null for a face with none:
 * `{ bases, palettes }`, `bases` the layers of each by glyph id, bottom to
 * top. A table that is not what it says it is, a font
 * cut short, is a face with none, and is drawn in its outlines.
 */
export function readColorGlyphs(fk) {
  const tables = fk.directory?.tables;
  if (!tables?.COLR || !tables.CPAL || tables.sbix) return null;
  try {
    const { COLR: colr, CPAL: cpal } = fk;
    const count = colr?.baseGlyphRecord?.length ?? 0;
    const palettes = readPalettes(cpal);
    if (count === 0 || palettes.length === 0) return null;
    const layers = colr.layerRecords ?? [];
    const bases = new Map();
    for (let i = 0; i < count; i++) {
      const { gid, firstLayerIndex, numLayers } = colr.baseGlyphRecord[i];
      const own = [];
      for (let n = firstLayerIndex; n < firstLayerIndex + numLayers; n++) {
        const layer = layers[n];
        if (layer) own.push({ id: layer.gid, entry: layer.paletteIndex });
      }
      if (own.length > 0) bases.set(gid, own);
    }
    return bases.size > 0 ? { bases, palettes } : null;
  } catch {
    return null;
  }
}

/** Each palette of a `CPAL` table: its colours as `[r, g, b, a]` in 0..1,
 *  premultiplied as every colour of a picture is, and which backgrounds it
 *  says it is for. */
function readPalettes(cpal) {
  const types = cpal.offsetPaletteTypeArray;
  const entries = cpal.numPaletteEntries;
  return Array.from(cpal.colorRecordIndices, (first, i) => {
    const colors = [];
    for (let n = 0; n < entries; n++) {
      const c = cpal.colorRecords[first + n];
      if (!c) break;
      const a = c.alpha / 255;
      colors.push([(c.red / 255) * a, (c.green / 255) * a, (c.blue / 255) * a, a]);
    }
    const type = types?.[i] ?? 0;
    return { colors, light: (type & FOR_LIGHT) !== 0, dark: (type & FOR_DARK) !== 0 };
  });
}

/**
 * The colours a run's `palette` paints a face's layers in, an entry each.
 *
 * `palette` is `{ base, colors }`: `base` a palette's index, or `'light'`
 * or `'dark'` for the first the face says is for such a background, and the
 * first of all where it has none by that; `colors` an object of entry →
 * colour to put in place of the palette's, a CSS colour or a premultiplied
 * `[r, g, b, a]`. Both may be left out, as `palette` may. Kept by the
 * object, which a caller therefore does not change once it has drawn with
 * it.
 */
export function paletteColors(glyphs, palette) {
  if (!palette) return glyphs.palettes[0].colors;
  const kept = (glyphs.kept ??= new WeakMap());
  let colors = kept.get(palette);
  if (colors) return colors;
  colors = basePalette(glyphs.palettes, palette.base).colors;
  if (palette.colors) {
    colors = colors.map((color, entry) => palette.colors[entry] ?? color);
  }
  kept.set(palette, colors);
  return colors;
}

function basePalette(palettes, base) {
  const named =
    base === 'light' || base === 'dark' ? palettes.find((p) => p[base]) : palettes[base ?? 0];
  return named ?? palettes[0];
}

/** Whether any of these runs is set in a face with colour glyphs, and so
 *  goes through `colorBatches`. A run that is one of its answers says so
 *  (`plain`): its glyphs are the layers, which may be colour glyphs of the
 *  face themselves. */
export function drawsColor(positioned) {
  for (const { run } of positioned) {
    if (run.font.colorGlyphs && !run.plain) return true;
  }
  return false;
}

/**
 * Positioned runs as what is drawn for them, bottom to top:
 * `[{ color, positioned }]`, the colour null for the text's own. A glyph
 * with layers is drawn as each of them in turn, all at its own origin, and
 * neighbours of one colour are one batch, so a line of text around one
 * colour glyph is the draw before it, its layers, and the draw after.
 *
 * Each layer keeps its run's origin and has the pen in its `dx`, so that
 * `positionGlyphs` rounds it as it rounds the glyph (issue #350).
 */
export function colorBatches(positioned) {
  const out = [];
  let last = null;
  const add = (color, item) => {
    if (!last || last.color !== color) out.push((last = { color, positioned: [] }));
    last.positioned.push(item);
  };
  for (const item of positioned) {
    const { run, palette } = item;
    const glyphs = run.font.colorGlyphs;
    if (!glyphs || run.plain) {
      add(null, item);
      continue;
    }
    const colors = paletteColors(glyphs, palette);
    let pen = 0;
    let plain = [];
    const flush = () => {
      if (plain.length) add(null, { ...item, run: layerRun(run, plain) });
      plain = [];
    };
    for (const g of run.glyphs) {
      const at = { ax: 0, dx: pen + g.dx, dy: g.dy };
      pen += g.ax;
      const layers = glyphs.bases.get(g.id);
      if (!layers) {
        plain.push({ id: g.id, ...at });
        continue;
      }
      flush();
      for (const { id, entry } of layers) {
        const color = entry === FOREGROUND ? null : (colors[entry] ?? null);
        add(color, { ...item, run: layerRun(run, [{ id, ...at }]) });
      }
    }
    flush();
  }
  return out;
}

const layerRun = ({ font, size }, glyphs) => ({ font, size, glyphs, plain: true });
