# Test fixtures

## `MonelogicsSubset[wght].ttf`, `.woff`, `.woff2`

A variable font, for the variable-font tests — nothing else in the tree has
an axis. The `.woff` and the `.woff2` are the same font in the containers a
web page serves one in, made from the `.ttf` with fontTools
(`TTFont(path)`, `font.flavor = 'woff2'`, `font.save(...)`): an instance has
to come out of each the same, and the sfnt ntk makes of each has to be the
`.ttf` again (see `docs/fonts.md#variable-fonts`).

It is [monelogics](https://github.com/sklinkert/monelogics-font) 3.002
(itself a derivative of Libre Franklin), subset to the glyphs the tests set —
`Handgloves HANDGLOVES 0123456789 .,` — with the `wght` axis kept intact:
100–900, default 400, and the nine named instances. Subsetting takes it from
187 KB to 23 KB; the axis, the `fvar`/`gvar` tables and the named instances
are unchanged, which is all the tests look at.

Licensed under the SIL Open Font License 1.1 — see `OFL.txt`.

## `NotoSansCJKjp-Regular-subset.otf`

A CID-keyed CFF font of four glyphs, for `test/cff.test.js`: its top DICT has
`FDSelect` before `CharStrings` (issue #648). It is
the windowkit fork of fontkit's `test/data/NotoSansCJK/` file of the name, a
subset of [Noto Sans CJK JP](https://github.com/notofonts/noto-cjk).

Licensed under the SIL Open Font License 1.1 — see `OFL-NotoSansCJK.txt`.

## `jpeg/`

One 35 by 21 picture of coloured blocks, whose colours change inside a stored
chroma sample, encoded with libjpeg-turbo 3.2.0's `cjpeg -quality 85` at the
`-sample` each is named for (`2x2-narrow` is 4 by 5 pixels of it). Beside each
is what `djpeg -ppm` makes of it, which `test/image.test.js` holds
`decodeImage` to, pixel for pixel.
