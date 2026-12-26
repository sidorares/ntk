# SVG widget

`SvgView` renders static SVG documents through the [2d context](context-2d.md):
geometry becomes `Path2D` objects, `<g transform="…">` becomes context
transforms, paint servers become canvas gradients — so everything is
composited server-side by XRender like any other 2d drawing.

```js
import { createClient, SvgView } from 'ntk';

const app = await createClient();
const wnd = app.createWindow({ width: 480, height: 360, title: 'svg' });
const view = new SvgView(wnd);
view.setSvg(await readFile('drawing.svg', 'utf8'));
wnd.map();
```

Standalone (windowless) use draws into
any 2d context (a window, a [pixmap](pixmap.md)):

```js
const view = new SvgView(null);
view.setSvg(svgText);
view.draw(ctx, x, y, width, height);
```

See `examples/svg-viewer.js` for a small viewer
(`node svg-viewer.js file.svg`).

A document renderer built on ntk uses this widget for the SVG inside its
documents — react-x11's `<svg>` element is the worked example, feeding it
either a parsed DOM or a markup string.

## API

- `new SvgView(window[, opts])` — `window` may be `null` for standalone use.
  Options:
  - `theme.background` — window-mode background fill (default `'white'`)
  - `fit` — window-mode fitting: `'contain'` (default; fitted + centered,
    preserving aspect ratio) or `'fill'` (stretch)
  - `color` — what `currentColor` resolves to (default `'#000'`); see
    [Taking colour from the caller](#taking-colour-from-the-caller)
  - `languages` — the languages `systemLanguage` is matched against, most
    preferred first, like `navigator.languages`; see
    [Conditional processing](#conditional-processing)
- `view.setSvg(svgText)` — parse and adopt a document (a string containing
  an `<svg>` element). Re-renders in window mode
- `view.setSvgDom(element)` — adopt an already-parsed htmlparser2 `<svg>`
  element. For inline SVG inside a host document; tolerates HTML-mode
  parses (lowercased tag/attribute names like `viewbox`, `lineargradient`)
- `view.draw(ctx, x, y[, w, h][, opts])` — draw into any 2d context; `w`/`h`
  default to the natural size. The `viewBox` (when present) is scaled to the
  target box. Options, each for this draw only:
  - `color` — what `currentColor` resolves to, overriding the view's own
    `color`
  - `font` — `{ family, size, weight, style }`, any of them, the size in
    user units: what the document's text inherits where it names no font of
    its own. A host document hands an inline `<svg>` its font this way, as a
    browser does; without it text starts from 16px `sans-serif`
  - `surface(width, height)` — makes the offscreen surface a
    [masked](#masks) element is drawn on: something with
    `getContext('2d')` and `destroy()` that `ctx.drawImage` takes, or null.
    A context of ntk's own needs none — it uses `app.createSurface` on its
    app — but one that is not ntk's, react-x11's macOS context, has to be
    handed one
  - `foreignObject(element, ctx, box)` — draws what a `<foreignObject>`
    holds, where the drawing reaches it; see
    [Foreign objects](#foreign-objects)
- `view.paintKind` / `view.soloPaint` — how many colours the document commits
  to, from the parse; see [Taking colour from the caller](#taking-colour-from-the-caller)
- `view.render()` — window mode: clear the background and draw fitted;
  called automatically on `expose`
- `view.naturalWidth` / `view.naturalHeight` — from the `width`/`height`
  attributes, falling back to the `viewBox` size
- `view.viewBox` — `[minX, minY, width, height]` or `null`
- `view.languages` — the `languages` option, lowercased, or the default
  worked out from the runtime. Read when a document is adopted, for
  `paintKind`, and on every draw

The widget is static and safe by construction: no
scripting, no network or filesystem access — documents are strings and
nothing external is ever fetched.

## Supported SVG subset

Elements:

- shapes: `path` (full path-data grammar, arcs included), `rect`
  (+`rx`/`ry`), `circle`, `ellipse`, `line`, `polyline`, `polygon`
- structure: `svg` (`viewBox`, `width`/`height`, presentation attributes),
  `g`, `defs`, `use` (`href`/`xlink:href` to a local `#id`, `x`/`y` offset
  — the last of its transforms, so its `clip-path` and its `mask` move with
  it — `symbol` targets), `a` (rendered, not clickable), `switch` (draws its
  first child whose [conditions](#conditional-processing) hold, through its
  own `transform` and `opacity` as a `g` would)
- a nested `svg` is a new viewport, not a group: `width` by `height` at
  `x`,`y`, each a length or a percentage of the viewport around it, and all
  of that viewport where unset. Its `viewBox` is fitted in as
  `preserveAspectRatio` says — any alignment, `meet` (the default), `slice`
  or `none` — and what it draws is clipped to the viewport unless its
  `overflow` is `visible` or `auto`. A zero or negative `width` or `height`,
  or a zero-sized `viewBox`, draws nothing
- paint servers: `linearGradient`, `radialGradient` with `stop`
  (`offset`, `stop-color`, `stop-opacity`), `gradientUnits` of
  `objectBoundingBox` (default) or `userSpaceOnUse`, `gradientTransform`,
  and `href`/`xlink:href` to another gradient, whose attributes it takes
  where it sets none and whose stops it takes where it has none, through
  any number of them. A radial gradient under a `gradientTransform` that
  stretches it stays a circle, of the same area
- `pattern` as a fill — see [Patterns](#patterns)
- `text`, with `tspan` (and `a` and `textPath`, read as a `tspan`) — see
  [Text](#text)
- `mask` — see [Masks](#masks)
- `clipPath` — see [Clip paths](#clip-paths)
- `foreignObject` — what it holds is drawn by the caller; see
  [Foreign objects](#foreign-objects)

Presentation attributes (also inside inline `style="…"`, which wins):

- `fill`, `stroke` — colors, `none`, `currentColor`, `url(#gradient)`,
  `context-fill` and `context-stroke` — see [Context paint](#context-paint);
  `fill` also `url(#pattern)`
- `fill-rule` (`nonzero`/`evenodd`), `fill-opacity`, `stroke-opacity`,
  `opacity` (multiplies down the tree) — each a number or a percentage
- `display: none`: the element and everything in it are left out, whatever
  `display` a child names — which is how an editor exports a hidden layer.
  What is only ever drawn by reference (a gradient, a `symbol`) is still
  there to reference, and a `use` of an element that is `display: none`
  draws nothing
- `visibility: hidden` or `collapse`: the shapes and text it reaches are not
  drawn. It is inherited, and a shape inside a hidden group that says
  `visibility="visible"` is drawn again
- `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-miterlimit`
- `stroke-dasharray` and `stroke-dashoffset`, inherited, in user units: a
  list of lengths split on commas or white space, an odd count repeated as
  `setLineDash` repeats it. A negative length, or one that is a percentage
  or in another unit than `px`, makes the declaration an error, which
  leaves what is inherited; lengths that come to nothing draw the stroke
  solid, as `none` does
- `vector-effect: non-scaling-stroke`, not inherited: the outline is
  transformed as ever, and its stroke is as wide, and its dashes as long, as
  they say in the box `draw` was given, whatever the `viewBox` and the
  transforms around the element scale by. The transform `draw` was called
  under still scales it. A marker sized in stroke widths takes that width.
  The context has to have `getTransform`; without it the stroke scales
- `transform` — `matrix`, `translate`, `scale`, `rotate` (incl. the
  3-argument center form), `skewX`, `skewY`, in any list combination
- `color` (for `currentColor`)

These apply on the root `<svg>` too, and inherit from there like they do
from a `<g>` — which is how every mainstream icon set is written:

```xml
<!-- lucide, feather, heroicons, tabler, Material Symbols all look like this -->
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
</svg>
```

Nothing on the shapes names a paint, so dropping the root's attributes would
leave them at SVG's initial values — `fill: #000`, `stroke: none` — and an
outline icon would fill black, or paint nothing at all if its strokes enclose
no area.

Not supported (skipped silently): CSS stylesheets/`<style>`, a
`clip-path` that is a CSS shape rather than a `url()`, `filter`, a `pattern` as a
stroke or on text, animation/SMIL,
external references, `preserveAspectRatio` on the root `svg` (whose
`viewBox` is stretched to the box `draw` is given), a `symbol`'s `viewBox`,
a dash length that is a percentage, and of text: a path to set it along, `rotate`,
`textLength`, `baseline-shift`, decorations, and stroked text.

## Text

A `<text>` is laid out as SVG 2's text layout has it, short of what a
browser does for vertical and right-to-left writing:

- **Spans.** `tspan`s nest, and each sets its own paint, `opacity`, font and
  spacing for what it holds. A `tspan` that is `display: none` takes its text
  out; one that is `visibility: hidden` keeps its place and draws nothing,
  and one that says `visible` inside a hidden `text` is drawn.
- **White space** collapses as CSS's `white-space: normal` collapses it: a
  line break and a tab are a space, a run of spaces is one, across span
  boundaries, and none is left at either end of the `text`. `xml:space=
  "preserve"`, or a `white-space` of `pre`, `pre-wrap` or `break-spaces`,
  keeps each.
- **Positions.** `x`, `y`, `dx` and `dy` are lists, one value a character,
  in user units, `em`, `ex`, the absolute units or a percentage of the
  viewport; a character takes each from the innermost element that gives it
  one. A `dy` of `1.15em` on a `tspan` is of that span's own font size.
- **Chunks and anchoring.** A character with an absolute `x` or `y` starts
  a text chunk, and each chunk is moved as its first character's
  `text-anchor` says — measured, so the two `tspan`s of a badge are each
  centred on their own `x`, whatever size each is set at. Nothing is left to
  the context's `textAlign`, which a context that draws through CoreText or
  DirectWrite does not have.
- **Fonts.** `font-family`, `font-size` (lengths, percentages and keywords),
  `font-weight` (`bolder` and `lighter` included) and `font-style`. A family
  that leans on a custom property, `var(--sans)`, is the one inherited: there
  are no custom properties here.
- **Spacing and case.** `letter-spacing` and `word-spacing`, a length in
  `em` coming to the element's own size and inherited as that length, and
  `text-transform`.
- **Baselines.** `dominant-baseline`, inherited, and `alignment-baseline` on
  a span: `central`, `middle`, `hanging`, `mathematical` and the text edges,
  from the font's ascent and descent where the context's `measureText` says
  them and from an em's proportions where it does not. `baseline-shift` moves
  a span besides, on top of the spans around it: `super` and `sub` by half its
  font's height, a length, or a percentage of its font size.
- **Size.** Glyphs are set at the size they are drawn. On ntk's own context,
  whose glyphs are rasterized at the size they are shaped at and do not
  scale with the transform, the transform's scale goes into the font size;
  on a context with `scalesText`, the font is the size the document says and
  the context scales it.

## Masks

An element with a `mask` (attribute or `style`) naming a `<mask>` is drawn
as CSS Masking 1 has it:

- the element on an offscreen surface, and the mask's content on a second,
  through the same transform — device pixels, the part of the mask's region
  the drawing can show
- the second cuts the first with `destination-in`, and the first is
  composited in the element's place at its `opacity`, which applies to what
  the mask leaves of it as one group
- `mask-type: alpha` takes the mask's alpha as it is; the default,
  `luminance`, its luminance times its alpha. The content of a luminance mask
  is drawn as the value it makes: each mark first erases its alpha from what
  is under it (`destination-out`) and then adds its luminance times its alpha
  (`lighter`), so a black shape over a white one hides what is under it, as
  the colours composited would. A context with neither op adds the value
  alone
- `maskUnits` (`objectBoundingBox`, the default, or `userSpaceOnUse`) and
  the region's `x`, `y`, `width` and `height` (-10%, -10%, 120% and 120%
  where unset); `maskContentUnits`. An element whose bounding box has no
  area is not drawn where either is `objectBoundingBox`, and a region of no
  area shows nothing
- what is in the mask inherits from the mask's ancestors, not from what it
  masks, and a mask that reaches itself draws what it holds once

The surfaces come from `opts.surface`, or from `app.createSurface` on a
context of ntk's own. Where there is none, or the context cannot
`destination-in`, the element is drawn as it is, cut to the mask's region.
A mask that is not there, or that names something else, is no mask.

## Clip paths

An element with a `clip-path` (attribute or `style`) naming a `<clipPath>`
is cut to it as CSS Masking 1, 6 has it, in the user space the element
draws in — after its `transform`, a `use`'s `x` and `y`, and for a nested
`svg` its `viewBox`:

- what cuts is the union of the clipPath's shapes and texts, and of the
  shape or text each `use` in it names, through their transforms, each as
  it is filled, whatever its fill, stroke or opacity: by its `clip-rule`
  (`nonzero` or `evenodd`), which is inherited from the clipPath and what
  it is in, and not by its `fill-rule`. A text cuts by its glyphs
- anything else in it — a group, a `use` of a group or of a `symbol` —
  counts for nothing, as in Chrome and WebKit; and so does what is
  `display: none`, not visible, or whose conditions do not hold. A clipPath
  with nothing in it that counts lets nothing show
- `clipPathUnits`: `userSpaceOnUse`, the default, or `objectBoundingBox`, in
  the bounding box of what it cuts. An element whose box has no area is not
  drawn in the second. The clipPath's `transform` goes outside that
- a `clip-path` on what is in the clipPath cuts that, in its own user space,
  and one on the clipPath cuts the whole, in the user space of what it cuts
  — as Chrome and Firefox set it. A clip path that leads back to itself is
  left out, as Chrome and WebKit leave it, and the clip that named it kept

A clip that is one shape, and what cuts it one shape at a time, is the
context's own `clip()`, on any context. More than one is drawn as a mask is
drawn: the element on a surface, and the clip's coverage on a second, from
`opts.surface` or `app.createSurface` — see [Masks](#masks). Where there is
none, the element is cut to the outlines of all its shapes as one path,
which is their union wherever they do not overlap, and to a text's box.
In a luminance mask such an element is drawn twice, its alpha and then its
luminance, each on a surface cut to the clip, so that a black one hides what
is under it there too.

A `clip-path` naming something that is not there, or not a clipPath, cuts
nothing, and so does one naming a clipPath that is `display: none` itself,
as Chrome, Firefox and WebKit all have it; one inside something that is
`display: none` cuts as any other. The root `svg`'s own `clip-path` is the
caller's, as its `opacity` and `mask` are.

## Patterns

A shape whose `fill` names a `<pattern>` is filled with its tile, repeated
across the plane, as SVG 2, 14.3 has it:

- the tile is `width` by `height` at `x`,`y` — fractions of the shape's
  bounding box from its corner where `patternUnits` is `objectBoundingBox`,
  the default, and lengths of the user space, a percentage of the viewport,
  for `userSpaceOnUse` — and the tiles go on from it both ways, moved, turned
  and scaled by the `patternTransform`
- what the pattern holds is drawn in each tile from the tile's corner, cut to
  it: in the user space for `patternContentUnits` of `userSpaceOnUse`, the
  default, in the bounding box's for `objectBoundingBox`, or with its
  `viewBox` fitted into the tile as `preserveAspectRatio` says
- what a pattern does not set itself it takes from the one its
  `href`/`xlink:href` names, and so on, and its content from the first of
  them that has any, as a gradient does. A pattern of nothing paints
  nothing, and one that its own content names is not drawn inside itself
- what is in it inherits from the pattern's ancestors, not from the shape it
  fills

The tile is drawn once on a surface — `opts.surface`, or the app's, as a
[mask](#masks)'s is — at about the size the context draws it, a whole number
of pixels a side so that tiles side by side meet exactly; then a row of
tiles and a block of rows, some 256 pixels a side, and the block across the
shape. A grid of dots a window across is a few dozen draws. Where there is
no surface, or in a luminance mask, each tile is drawn where it goes. A shape
that would take more than 4096 blocks, or tiles, is tiled as far as the box
the drawing is drawn into, and not at all where that is too many as well.

## Markers

A `path`, `line`, `polyline` or `polygon` draws the `<marker>`s its
`marker-start`, `marker-mid` and `marker-end` name — attributes, or in its
`style`, where the `marker` shorthand sets all three — as SVG 2, 11.6 has
them, over its fill and its stroke:

- at its vertices: the first vertex of the path takes `marker-start`, the
  last `marker-end`, and every one between `marker-mid` — where each
  subpath starts, where each of its segments ends, and where a closed one
  comes back to its start. An arc is one segment, so the curves it is drawn
  as make no vertices inside it
- each in a viewport of its own, `markerWidth` by `markerHeight` (3 by 3
  where unset), in stroke widths unless `markerUnits` is `userSpaceOnUse`,
  with the marker's `viewBox` fitted in as its `preserveAspectRatio` says
  and the point `refX`,`refY` of it — a number, or `left`/`center`/`right`
  and `top`/`center`/`bottom` of the box — on the vertex
- turned by `orient`: an angle (degrees unless it names `rad`, `grad` or
  `turn`), or the direction the path runs at the vertex for `auto` — the
  bisector of the way it comes in and the way it goes out, at a vertex with
  both, and a closed subpath comes into its start by its closing side — and
  for `auto-start-reverse` the start's turned the other way, which is how
  an arrow is put on both ends of a line with one marker
- clipped to the viewport unless the marker's `overflow` is `visible` or
  `auto`

What is in a marker inherits from the marker's ancestors, not from the
shape it is on, and is faded by the shape's `opacity`. A marker inside
something that is `display: none` is not drawn, as Chrome, Firefox and
WebKit all leave it; its own `display` is not asked, since the property
does not apply to a marker, and Chrome and WebKit draw one that says
`none`. A marker that
reaches itself draws what it holds once. Markers count for
[`paintKind`](#paintkind-which-documents-can-be-recoloured): a marker of
another colour makes a drawing more than one.

## Context paint

`context-fill` and `context-stroke` are the fill and the stroke of an
element's *context element* (SVG 2, 13.3), in either property: a marker's
content takes them from the shape that draws the marker, and what a `use`
draws from the `use`. An arrowhead in its line's colour is
`<path fill="context-stroke"/>` in the marker.

- **Nested contexts hand on what they were given**: a `use` in a marker
  whose fill is `context-fill` paints the shape's fill, and so does a
  `context-fill` in what that `use` draws.
- **A gradient is the context element's**, laid against its bounding box
  and in its user space, whatever the marker turns and scales in between:
  a marker's rect inside a shape filled with a gradient is that part of
  the gradient, and cannot be told from it. The space is worked out from
  the context's `getTransform()`, so a context without one paints the
  gradient as though the two spaces were the same.
- **A pattern is not handed on yet**: a `context-fill` whose context is
  filled with a `url(#pattern)` paints nothing, and the drawing goes on.
- **A `currentColor` handed through a context is the painted element's
  colour**, not the context element's, as Chrome and Safari have it
  (`paint-context-003` in WPT): a `use` with `fill="currentColor"` of a
  group with `color="green"` paints what is in it green.
- **With no context element, they paint nothing**, and the rest of the
  drawing is drawn. The context throws on a colour it does not know, so a
  keyword handed to it as one gave the whole drawing up.

A context paint counts for
[`paintKind`](#paintkind-which-documents-can-be-recoloured) as the paint it
comes to: an arrowhead of `context-stroke` on a `currentColor` line keeps a
drawing `mono`.

## Conditional processing

An element whose `requiredExtensions`, `requiredFeatures` or
`systemLanguage` does not hold is not drawn, nor anything in it; one that
carries none of them holds. A `switch` draws the first of its child elements
that holds and none of the rest — that one as it says, so one that is
`display: none` is chosen and draws nothing.

- `requiredExtensions` never holds: `SvgView` supports no extension. That is
  how an Illustrator export draws here, its own data first in a
  `foreignObject` behind Adobe's extension and the drawing after it.
- `requiredFeatures` holds unless it names an SVG 1.1 feature `SvgView`
  draws nothing of — `#Extensibility` (`foreignObject`), `#Image`, `#Clip`,
  `#Filter`, `#Pattern`, `#Marker`, `#Font`, `#Script`,
  `#Animation` and the like. SVG 2 dropped the attribute and browsers hold
  every one; here a feature it lacks picks the author's fallback, which is
  how a draw.io export's labels draw: as the `text` it writes after each
  `foreignObject` for renderers without one. A draw handed
  `opts.foreignObject` draws one, and `#Extensibility` holds in it: the
  object is drawn, and the fallback is not.
- `systemLanguage` holds where one of its comma-separated tags is one of the
  view's `languages`, or one of them narrowed or widened by a subtag — `en`
  matches `en-AU` and `en-AU` matches `en`. An empty one never holds. By
  default those are `navigator.languages`, or else the runtime's locale,
  each followed by its language alone: `['en-au', 'en']`. A host that knows
  its UI's language passes it:

```js
const view = new SvgView(null, { languages: ['de-CH', 'de'] });
```

## Foreign objects

What a `<foreignObject>` holds is another language — HTML, in a host
document's inline `<svg>`, where Mermaid sets its labels and draw.io its
text — and `SvgView` draws none of it. A caller that can draw it hands
`draw` an `opts.foreignObject(element, ctx, box)`, which is called for each
object where the drawing reaches it in its order, over what is drawn
before it and under what is drawn after:

```js
view.draw(ctx, x, y, w, h, {
  foreignObject(element, ctx, { x, y, width, height, opacity }) {
    // ctx is in the object's user space: lay out and draw what `element`
    // holds in the rectangle `x`, `y`, `width` by `height`
  }
});
```

- `element` is the object as the view holds it — the element of the tree
  it was handed (`setSvgDom`), or a `<use>`'s target, once for each
  `<use>` of it.
- `ctx` is the context the drawing draws on, in the object's user space:
  its own `transform` and every one around it in force, the `viewBox`
  among them, and cut to a `clip-path` on it or on a group around it,
  which it draws through as the drawing does — on a surface, for a clip
  of more than one shape or a mask. Its `globalAlpha` is what the
  `opacity`s down to it come to. The context is restored after the call,
  whatever it set.
- `box` is the object's rectangle: its `x` and `y`, 0 where unset, and its
  `width` and `height`, each a length or a percentage of the viewport,
  and `opacity`, the alpha above. It is the object's bounding box too,
  which a clip path or a mask in `objectBoundingBox` units is of, whether
  or not the draw was handed the hook.

An object with no `width` or `height`, or `auto` for either, draws
nothing, and so does one that is hidden (`visibility`) or not displayed;
it is not handed over. Where no hook is given an object draws nothing, as
before, and `#Extensibility` does not hold in a `requiredFeatures` (see
[Conditional processing](#conditional-processing)). What the hook draws is
the caller's, so an object commits to no paint in `paintKind`.

## Taking colour from the caller

An icon set is written without colours: every shape says
`fill="currentColor"` or `stroke="currentColor"`, and the surrounding UI
decides what that means. One parsed document then serves a normal row, a
hovered row and a disabled row.

```js
const icon = new SvgView(null).setSvg(iconMarkup);

icon.draw(ctx, x, y, 20, 20, { color: theme.fg });
icon.draw(ctx, x, y + 24, 20, 20, { color: theme.accent }); // same document
```

`opts.color` applies to that draw only. A default for every draw goes on the
view, and window mode uses it too, since `render()` takes no options:

```js
const view = new SvgView(wnd, { color: '#0984e3' });
```

Both fall back to the CSS initial value, black. Note that only `currentColor`
follows this: the initial `fill` is black, not `currentColor`, so a document
that names no paint at all still fills black — as it does in a browser.

### paintKind: which documents can be recoloured

Parsing also records how many distinct paints the drawing actually commits
to, which is what a caller caching rendered output needs in order to decide
whether the colour belongs in its cache key:

- `view.paintKind === 'mono'` — every fill and stroke that reaches a shape is
  `none` or the *same* paint. The drawing is a coverage mask plus a colour,
  so one rendered copy can be recoloured for every use. `view.soloPaint` is
  that paint: a colour, or the literal `'currentColor'` when the document
  defers to its caller.
- `view.paintKind === 'multi'` — a second distinct paint, or a
  gradient/pattern reference. Those colours belong to the drawing rather than
  to the UI, so a rendered copy is only good for the colours baked into it,
  and `soloPaint` is `null`.

Opacity does not enter into it: `opacity`, `fill-opacity` and
`stroke-opacity` scale coverage, which a mask carries perfectly well. What
is not drawn at all — under `display: none`, a shape whose `visibility` is
`hidden`, a `switch` child it does not choose — commits to no colour.

## SVG path data elsewhere

The path-data parser is shared with `Path2D` and exported directly:

```js
import { Path2D, parseSvgPath } from 'ntk';

ctx.fill(new Path2D('M10 10 A 20 20 0 0 1 50 10 Z'));
const commands = parseSvgPath('M0 0 Q 5 5 10 0'); // [{type:'M',…}, {type:'Q',…}]
```

`parseSvgPath` returns normalized `M/L/C/Q/Z` commands (arcs are converted
to cubics) — the same shape consumed by `lib/rasterize.js` and the TeX
widget.
