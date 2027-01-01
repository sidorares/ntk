# Window

Windows are created via `app.createWindow(args)` or `window.createWindow(args)`
(child windows). `Window` extends `EventEmitter` (via `Drawable`).

```js
const wnd = app.createWindow({
  width: 500,
  height: 300,
  x: 10,
  y: 10,
  title: 'Hello',
  parent: otherWindow,          // optional, defaults to the root window
  onMouseDown: (ev) => { ... }  // any onXxx event handler, see below
});
wnd.map();
```

Constructing a window with an existing X window id (`{ id }`) returns a
(cached) wrapper around that foreign window; its geometry is populated
asynchronously — see [Adopted windows](#adopted-windows).

Creation options beyond geometry/`title`/`parent`/`onXxx` handlers:

- window manager hints, either grouped under `hints: { ... }` or by name at
  the top level — `transientFor`, `maxWidth`, `urgent`, `icon`, `protocols`
  and the rest of [Window manager hints](#window-manager-hints). `x`, `y`,
  `width` and `height` are the exception: at the top level they are the
  window's geometry, and only inside `hints`/`sizeHints` do they mean the
  `WM_NORMAL_HINTS` fields of the same name
- `pid: false` — do not declare the process and host (below)
- `backingStore: false` — opt out of double buffering (below); `backingStore:
  true` opts an *adopted* window back **in** (see
  [Painting an adopted window](#painting-an-adopted-window))
- X window attributes, forwarded into the `CreateWindow` value list under
  their node-x11 names: `backgroundPixmap`, `backgroundPixel`,
  `borderPixmap`, `borderPixel`, `bitGravity`, `winGravity`,
  `backingPlanes`, `backingPixel`, `overrideRedirect`, `saveUnder`,
  `doNotPropagateMask`, `colormap`, `cursor`. Defaults stay in effect
  unless overridden: NorthWest `bitGravity` (`1`) and the event mask
  computed from the `onXxx` handlers (an explicit `eventMask` is OR-ed into
  the computed mask). Note the X *backing-store* attribute is **not**
  forwarded: the `backingStore` option name is taken by ntk's double
  buffering opt-out above, which is an unrelated client-side concept.
- `visual`, `depth`, `windowClass`, `borderWidth` — `CreateWindow` header
  fields rather than attributes. They default to `0`, i.e. CopyFromParent /
  InputOutput. `windowClass: 2` is InputOnly — an invisible window that only
  receives events (a focus proxy, a hit-testing overlay); it takes no
  `bitGravity`, so ntk leaves that attribute off rather than earning a
  `BadMatch`. A window on a non-default visual (a GLX drawable, an ARGB
  visual) needs all of `visual` + `depth` **and** a colormap for that visual:
  ntk creates one with `app.createColormap(visual)` and frees it in
  `destroy()` unless you pass your own `colormap`, and sets `borderPixel: 0`
  because inheriting a border pixmap across depths is a `BadMatch`. See
  [context-opengl.md](context-opengl.md) for choosing a GLX visual:
  ```js
  const glx = await app.chooseGLXConfig({ DEPTH_SIZE: 24 });
  const wnd = app.createWindow({ width: 400, height: 300, visual: glx.visual, depth: glx.depth });
  ```
- `coalesceEvents: false` — deliver every noisy event individually (see
  [Frames, coalescing and slow connections](#frames-coalescing-and-slow-connections))
- `frameSync: false` — don't pace frames on the server at all: no round-trip
  fence, and no waiting for the display either
- `maxFramesInFlight: n` — how many frames the server may owe the window at
  once on the fence clock before the next one waits for a reply. Defaults to
  `2`; `1` is a frame per round trip. A window whose blits go through Present
  keeps one whatever this says (see
  [Frames in flight](#frames-in-flight)). Also writable later as
  `wnd.maxFramesInFlight`
- `present: false` — blit with `CopyArea` instead of the Present extension,
  and keep the frame clock off the display
  (see [Blitting with Present](#blitting-with-present)). `present: true` sets
  Present up before the first paint, and on an *adopted* window it is also an
  ownership claim (see
  [Painting an adopted window](#painting-an-adopted-window))
- `frameClock: 'fence'` — keep the round-trip clock on a window that presents
  (see [What ends a frame](#what-ends-a-frame)); `frameClock: 'present'` keeps
  Present's clock even on a server whose vertical blanks are made up (see
  [When no display is behind Present](#when-no-display-is-behind-present))
- `frameInterval: ms` — minimum time between paced frames, and the minimum
  time between blits. Defaults to the display's own period where the
  connection could find it out — `app.refreshRate`, see [app.md](app.md) — and
  to `16` until it has; `0` disables both gates. Under the vblank clock this
  is a *cap* on top of the display's rate and the default does not apply —
  see [What ends a frame](#what-ends-a-frame). Also writable later as
  `wnd.frameInterval`.
- `syncRequest: true` — let the window manager pace interactive resizes to
  this window's repaint rate (see
  [Resize synchronization](#resize-synchronization--syncrequest--enablesyncrequest))
- `xi2: true`, or a list of XI2 event type names — take this window's input
  from XInput 2 instead of the core protocol: fractional scroll deltas
  instead of wheel notches, per-device ids, touch (see
  [Wheel and smooth scrolling](#wheel-and-smooth-scrolling))

## Adopted windows

`app.createWindow({ id })` wraps a window this client did not create — what
`ev.window` carries on a window manager's substructure events, what a
compositor gets for the Composite overlay window and for every client on the
screen. Nothing about such a window is known locally, so ntk asks: the
constructor sends a `GetGeometry` and a `GetWindowAttributes` — the second
for the **visual**, which is what names the picture format its pixels can be
read through. Until the replies land, `width`, `height`, `x` and `y` read
`undefined`, `depth` reads `0` and `visualId` reads `0`. Both requests go out
in the same batch, so the pair costs one round trip.

```js
const wnd = app.createWindow({ id: ev.wid });
await wnd.ready;                    // the replies the constructor is waiting for
const ctx = wnd.getContext('2d');   // now binds the right picture format
```

- `wnd.ready` — a promise resolving **with the window** once the constructor's
  questions have been answered. A window ntk created resolves immediately,
  having asked none, so awaiting unconditionally is safe: code handed a
  window need not know where it came from. It never rejects — a window
  destroyed before the replies arrive resolves all the same, with `width`
  still `undefined`, and the next request sent to it is what reports that it
  is gone. A window adopted while the connection is closing resolves the same
  way, having asked nothing: adopting is what a substructure event does, and
  those keep arriving for a moment after `app.close()`.
- `wnd.getGeometry()` → `Promise<{ x, y, width, height, depth, borderWidth,
  root }>` — ask the server where the window is *now*, rather than take what
  the event stream last said. `x`/`y` are relative to the parent, as X
  reports them, and `root` is the root window of the screen it is on. The
  answer is written back to `wnd.x`/`y`/`width`/`height`/`depth`, and
  settles `ready` if it was still pending.

Wrapping a window selects nothing on the server. X event masks are absolute
per client — a `ChangeWindowAttributes` replaces this connection's whole
selection on a window rather than adding to it — and what another client's
window already had selected on it is not something ntk can know. So adoption
asks the two questions above and writes nothing at all, and the events an
adopted window emits are the ones you ask for, with `.on(...)` or
[`selectInput`](#claiming-the-role). Ask through ntk rather than around it
once you have: a raw absolute write of your own on the same window would
overwrite the mask ntk has accumulated, and ntk's next selection would
overwrite yours.

Size and position also arrive on their own, as `resize`
([ConfigureNotify](#resize-fires-for-moves)) — the **depth and the visual** do
not, and they are the ones nothing recovers from. `getContext('2d')` picks its
picture format when the context is created, so a context taken on a depth-32
window before the replies land would bind `rgb24` and quietly drop the alpha
channel — and one on a 5:6:5 or BGR window would read every channel from the
wrong bits. ntk re-binds the picture if the replies turn out to change the
format, but a context that has already drawn has already drawn into the wrong
one; `createPattern(wnd)` has nothing to re-bind and refuses outright.

A window ntk created has no reply pending, and still does not know its depth:
`depth: 0` is CopyFromParent, which only the server ever resolves. That is
what `getGeometry()` is for on this side — until something asks, `wnd.depth`
reads `0`. Its visual is not in doubt, though: CopyFromParent is the parent's
visual, so `wnd.visualId` is right from the start.

- `wnd.visualId` — the id of the visual this window's pixels are in, which
  is what the picture format comes from (see
  [Picture formats](app.md#picture-formats)). Not the same as the `visual`
  constructor argument, which is a `CreateWindow` field where `0` means
  CopyFromParent: `visualId` is always a real visual, resolved from the
  parent (or the root) for a window ntk created and read from the server for
  an adopted one. `0` only while an adopted window has yet to answer.
- `wnd.getAttributes()` also writes the visual back to `visualId`, so a
  window manager that asks for `mapState` has paid for it already.

### Painting an adopted window

By default ntk touches an adopted window's pixels as little as it can: no
[backing store](#double-buffering-backing-store), no
[Present](#blitting-with-present), and `setBackgroundPixel` changes only what
a backing store would clear to, not the window attribute. That is the safe
reading of `{ id }` — the window belongs to another client, which is painting
it.

It is not always true. **Adopting a window is not the same as another client
owning its pixels**, and two cases are ours completely:

- the **Composite overlay window**, which `GetOverlayWindow` hands back as a
  bare id (see [Extensions](app.md#extensions)). The compositor draws the
  whole screen into it and is the only client that ever will — it is exactly
  the window that most wants an unflickering double buffer and a
  vblank-paced blit
- a window handed over by an **embedding host** — XEmbed's plug side
  ([xembed.md](xembed.md)), or an `--wid` style handoff — where the client is
  the sole painter

Say so, and such a window behaves like any other window ntk owns:

```js
const composite = await app.composite();
const root = app.display.screen[0].root;
const overlayId = await new Promise((resolve, reject) => {
  composite.GetOverlayWindow(root, (err, wid) => (err ? reject(err) : resolve(wid)));
});

const overlay = app.createWindow({ id: overlayId, backingStore: true, present: true });
await overlay.ready;                     // its geometry, depth and visual
const ctx = overlay.getContext('2d');    // draws into the backing pixmap
```

- `backingStore: true` and `present: true` are each an ownership claim on
  their own, and either one enables both halves — presenting needs a pixmap
  to present from. `present: false` still opts out of Present alone, and
  `backingStore: false` still opts out of everything.
- **The buffer waits for `ready`.** A backing pixmap needs a width, a height,
  a depth and a visual, and an adopted window knows none of them until its
  constructor's replies land — so the allocation is scheduled at
  construction and happens when they do. A 2d context taken in the meantime
  draws straight to the window and re-binds itself to the pixmap when it
  appears, the same way it does across a resize; `await wnd.ready` before the
  first drawing is what keeps a frame out of the gap. A window destroyed
  before the replies arrive gets no pixmap at all.
- `setBackgroundPixel` now writes the window attribute too, so the colour the
  server paints into exposed area and the colour the backing store clears to
  agree — see [Double buffering](#double-buffering-backing-store).

## Transparent windows

`app.findArgbVisual([screen])` looks for a 32-bit TrueColor visual and
returns `{ visual, depth: 32 }`, or `null` where the server has none
(XQuartz). Spread it into `createWindow` with a transparent background and
the window has a real alpha channel: whatever it does not paint is blended
away by the compositor.

```js
const argb = app.findArgbVisual();
const wnd = app.createWindow({ ...argb, backgroundPixel: 0, width: 320, height: 180 });
const ctx = wnd.getContext('2d');
wnd.on('draw', () => {
  ctx.clearRect(0, 0, 320, 180);        // transparent, not white — the window has alpha
  ctx.fillStyle = 'rgba(32, 32, 36, 0.92)';
  ctx.beginPath();
  ctx.roundRect(0, 0, 320, 180, 16);    // the corners it skips stay empty
  ctx.fill();
});
```

That is a rounded window with **antialiased** edges, and no Shape extension
anywhere: the corners are alpha, not a 1-bit mask. `backgroundPixel: 0` is
transparent black rather than the server's white, so nothing flashes before
the first paint — and the backing store clears to the same.

The client does nothing else. No Composite extension calls, no EWMH
property: a compositing manager blends any ARGB window automatically.
Without one running, X shows the raw pixels and the transparent regions come
out **black**. See `examples/transparent-popup.js`.

## Double buffering (backing store)

Requesting a 2d context on a window you created enables double buffering
automatically (opt out with `createWindow({ backingStore: false })`):

- All 2d drawing lands in an offscreen **backing pixmap**; the window is
  updated with single `CopyArea` blits — after your event handlers return,
  or coalesced once per event-loop tick for drawing done elsewhere. No
  clear-then-draw flicker, no partially drawn frames.
- **Expose events are served from the backing pixmap** by the library (a
  blit of just the damaged rect); your `expose` handler is *not* called.
  When a real repaint is needed — first paint, or the window was resized —
  the window emits `draw` and `expose` (once per tick, with full-window
  geometry and `ev.synthetic = true`). Existing `wnd.on('expose', draw)`
  code keeps working, it just runs far less often.
- The backing pixmap grows monotonically with the window, and what is
  already drawn is **copied across** a grow — only the area the grow adds is
  cleared. `ctx.getImageData` reads it directly, so results are valid even
  where the window is occluded on screen.
- **What that area is cleared to follows the window's `backgroundPixel`**,
  which is also what the server paints into exposed area on a window with no
  backing store. Without one it is the screen's white, or transparent on a
  depth-32 ARGB window. This matters more than it sounds: the pixmap is
  rounded up to a 128px granularity, so a window dragged a little larger
  grows into area that was cleared when the pixmap was created and is never
  reallocated — a window that draws itself dark and left this at white shows
  a white strip until something damages it.

  ```js
  const wnd = app.createWindow({ width: 400, height: 300, backgroundPixel: 0x1e2228 });
  wnd.setBackgroundPixel(0xffffff);   // later — both the attribute and the clear
  ```

  `setBackgroundPixel` also recolours the pixmap's headroom, which holds no
  content yet, so a later grow does not expose the previous colour.
- Windows are created with NorthWest `bit-gravity`, so the server keeps old
  content anchored during a resize instead of clearing to background.

Windows drawing via the `'opengl'` or `'x11'` contexts are not
double-buffered, and neither is a window adopted by id — until it says the
pixels are its own, with `createWindow({ id, backingStore: true })`. See
[Painting an adopted window](#painting-an-adopted-window).

### Blitting with Present

A double-buffered window blits through the Present extension: a frame's dirty
rectangles become a single `PresentPixmap` carrying an update region. The
alternative — and the fallback wherever Present is unavailable — is one
`CopyArea` per rectangle, where because each rectangle costs a request,
scattered damage is collapsed into the box around it when the split stops
paying for itself (see `scrollRegion` above and the note on blit lists).

This is set up when the window gets its backing store, so a window drawing
through the `'opengl'` or `'x11'` contexts never pays for it. Nothing is
required of the caller:

```js
const wnd = app.createWindow({ width: 800, height: 600 });
wnd.getContext('2d'); // presents from here on

// to know whether it took effect, or to have it up before the first paint:
await wnd.enablePresent();

// to stay on CopyArea:
const plain = app.createWindow({ width: 800, height: 600, present: false });

// an adopted window presents once it says the pixels are its own:
const overlay = app.createWindow({ id: overlayId, present: true });
```

Two things follow. A frame is a fixed two requests however fragmented the
damage is — measured here, eight scattered rectangles went from 8 requests to
2 — and the exact rectangles are sent, so the bounding-box collapse is no
longer needed and pixels outside the damage are never touched. Presents are
also scheduled by the server against the display's refresh rather than run on
arrival, so a burst cannot produce more updates than the output can show; the
server drops superseded frames itself.

Worth being precise about what this does **not** do: under a compositing
window manager the window is redirected, so this schedules the server's copy
into the redirect pixmap — the compositor still composites on its own
schedule. Aligning with *that* is what the extended counters of
[`_NET_WM_SYNC_REQUEST`](#resize-synchronization--syncrequest--enablesyncrequest)
are for, and ntk implements the basic form only.

Opt-in, and inert unless both Present and XFixes are available — blits fall
back to `CopyArea`, which stays correct at all times, so the two paths can
even alternate. A server whose Present has no display behind it (XQuartz,
Xvfb) is left for `CopyArea` too, a quarter of a second in — see
[When no display is behind Present](#when-no-display-is-behind-present).

Presenting also changes what ends a frame: the server reports each present
back when it has executed it, and that report becomes this window's frame
clock. See [What ends a frame](#what-ends-a-frame).

### `wnd.scrollRegion(rect, dx, dy)` → boolean

Scroll the pixels of `rect` (`{x, y, width, height}`, window coordinates)
by `(dx, dy)` **within the backing store**, server-side — one `CopyArea` of
the band that survives the shift, instead of the caller re-drawing content
that merely moved. This is the fast half of a scrolling viewport: blit the
surviving band, then draw only the strip the shift exposed (plus chrome
that moved with the content, e.g. a scrollbar thumb). The whole `rect` is
marked dirty, so the next present shows the scrolled band on the window
through the normal fence-aware path.

Returns `false` — having done nothing, so the caller just repaints `rect`
as it would have anyway — when the window has no valid backing store, when
`dx`/`dy` are fractional (a sub-pixel shift changes every pixel) or both
zero, or when nothing of `rect` survives the shift after clamping to
window ∩ backing.

Overlap is safe (the server fetches the source region before storing), the
copy cannot generate `GraphicsExpose` (pixmap contents are never occluded —
the reason this operates on the backing store, not the window), and the
copy is issued in-order with whatever the caller draws next on the same
connection.

The same operation for a retained offscreen surface is
[`surface.copyWithin`](surface.md#scrolling-and-panning-copywithin).

## Frames, coalescing and slow connections

Some X events are noisy by nature: an interactive resize is a stream of
`ConfigureNotify`, the pointer reports `MotionNotify` at device rate, damage
arrives as bursts of `Expose` rectangles. Reacting to each one queues more
drawing than the connection can drain, and the window plays back a trail of
stale intermediate states — most visibly over ssh-forwarded / networked
displays. ntk therefore delivers noisy events and repaints in **paced
frames**, gated by three independent mechanisms:

- **the end of the frames already sent** — either the display reporting that
  it showed one, or a server round-trip confirming it was consumed. Which one
  is [below](#what-ends-a-frame). The frames outstanding are bounded: one on
  the display's clock, two on the round-trip clock, so that the next frame
  can be drawn while the server works through the last (see
  [Frames in flight](#frames-in-flight)). On a slow link frames
  automatically degrade to two per round-trip — the latest state is always
  the next thing drawn, and no backlog builds up. Disable with
  `frameSync: false`.
- **a timer** — at most one paced frame per `frameInterval` ms, which defaults
  to the display's own period (`app.refreshRate`, `16` until that is known),
  so a local server isn't asked to redraw at input-device rate. The interval
  runs from one frame's start to the next one's, so a frame's own work is
  inside it rather than added to it: 3 ms frames under a 16.7 ms interval
  run at 60 fps, not 52. Under the
  vblank clock the display sets the rate instead, and this is only what runs
  the next frame when one drew nothing at all (there is no present to report
  back), or a cap you asked for explicitly.
- **a minimum inter-blit interval** — also `frameInterval`. Blits that are
  *not* part of a paced frame (the one at the end of a discrete event's
  handler, below) skip the timer for latency, and used to be bounded only by
  the fence: on a local server that answers in a few hundred microseconds, a
  stream of discrete events blitted several hundred times a second, and under
  a compositor every blit is a texture-from-pixmap recomposite. The first blit
  after a quiet moment is still immediate; any that follow within
  `frameInterval` are held back and coalesce into one. `frameInterval: 0`
  turns this off with the timer gate. The vblank clock needs no such interval
  and does not apply the default one — a frame the display has not shown yet
  is a truer statement of "too soon" than any number of milliseconds, and it
  does not make a click wait 16 ms on a 165 Hz screen.

### What ends a frame

A window that presents — which is every double-buffered window unless it
opted out — takes its frame clock from the display, where the server has one
behind Present ([not all do](#when-no-display-is-behind-present)). Every
frame goes out as a `PresentPixmap`, and the server sends back a
`CompleteNotify` when it has *executed* that copy, at a vertical blank — so
that event, rather than a timer or a socket round-trip, is what starts the
next frame:

```js
const wnd = app.createWindow({ width: 800, height: 600 });
wnd.getContext('2d');
// wnd.frameClock === 'present' once the extension has answered
```

Frames then run at the output's own rate, phase-locked to it, whatever that
rate is — 60 fps on a 60 Hz panel and 165 on a 165 Hz one, with nothing to
configure and no rate written down anywhere. A fixed `frameInterval` cannot
do this: 16 ms is 62.5 fps on any display, and even set to 5.5 ms it would
free-run against a 180 Hz output rather than lock to it, because Node's
timers have millisecond granularity and no knowledge of when a vertical blank
actually is.

Everything else follows from the display being honest about what it showed:

- **the refresh period is measured, not queried.** Completions carry the time
  and frame count of the presentation, so consecutive ones give the period
  directly. `wnd.refreshInterval` reports it in ms (`null` until known), and
  it follows the window to another monitor or through a mode change on its
  own.
- **a window nobody can see stops rendering.** A Wayland compositor answers
  an occluded window about once a second, so its animation loop runs about
  once a second — measured at ~1 fps under Mutter, against the ~56 fps the
  same loop burns on the fence clock. Nothing is dropped: the frame that was
  drawn is still the one shown when the window comes back.
- **frames the display went through without you are counted.**
  `wnd.droppedFrames` grows when the frame counter skips, on servers whose
  counter tracks vertical blanks. Where it counts presents instead
  (Xwayland), a miss is not observable and it stays at 0 rather than guessing.
- **the backing store is not redrawn under a copy in progress.** A present
  with `Option.Copy` owns the pixmap until the copy executes; waiting for the
  completion is also waiting for it to be handed back.

The fence — a cheap request with a reply (`GetInputFocus`), whose in-order
answer confirms the server consumed the frame — is what ends a frame
everywhere else: no Present extension, `frameClock: 'fence'`, a server with
[no display behind Present](#when-no-display-is-behind-present), or a blit
that fell back to `CopyArea`. It is also the fallback when completions stop
arriving: a present the server never executes would otherwise leave the window
permanently stale, so one that goes unanswered for two seconds hands the clock
back to the fence, and the next completion to arrive takes it again.
`wnd.frameClock` reads `'present'` or `'fence'` accordingly, and is assignable
(`'auto'`, `'present'` or `'fence'`) if you want to pin it. Where the fence
ends frames, two may be unanswered at once — see
[Frames in flight](#frames-in-flight).

`frameInterval` still applies as a cap when you set one explicitly, which is
how you ask for less than the display offers:

```js
const wnd = app.createWindow({ frameInterval: 33 }); // ~30 fps on any display
wnd.frameInterval = 0; // back to the display's rate
```

#### When no display is behind Present

Present waits for vertical blanks, and a server whose driver has none to
offer makes them up: XQuartz, Xvfb, Xephyr, Xnest, the VNC servers, Xorg on
`vesa` or `fbdev`. There the `msc` is the server's own clock divided into
60 Hz ticks, and a present completes when a timer set for the next tick
fires. That clock paces nothing on the screen — XQuartz's windows reach it
through the macOS compositor, on the compositor's clock — and it is slow. A
present that arrives past the middle of a tick is aimed at the tick after
next, so a frame that takes more than half a period to turn round waits for
two.

A window recognises such a server from its own completions, whose `msc` is
exactly `ust` rounded to the nearest tick — something no display's counter
keeps to for long — and a quarter of a second in it leaves Present
altogether: the fence ends its frames and `CopyArea` does its blits. The
blit goes with the clock because the copy waits for the same timer. On the
fence alone a window draws faster but still changes at most 60 times a
second, and a copy can read a frame half drawn, since a fence reply means the
server has read the present, not run it.

Measured on XQuartz 2.8.6 (M1 Pro, 120 Hz panel), an animation loop ran at
46–60 fps on Present's clock drawing next to nothing, and at 30 fps with
9 ms of work a frame. Leaving it, the same loop runs at 90–97 and 51 fps. The
fence is still rate-limited by `frameInterval`, the panel's 120 Hz there
(`app.refreshRate`, see [app.md](app.md)) and the default 16 ms where the
connection cannot find the rate out.

After the switch `wnd.frameClock` reads `'fence'`, and `refreshInterval` and
`droppedFrames` are back to `null` and `0`, because what they measured was a
timer. `frameClock: 'present'` keeps the made-up clock, which is what a
benchmark wants of Xvfb's when it stands in for a display. So does a server
started with `-fakescreenfps` at some rate other than 60: it is not
recognised, and paces to the rate it was told to fake.

#### Under a compositor

Under a compositing manager a window leaves Present to the compositor: the
fence ends its frames and its blits are CopyArea, the configuration a
server with no display behind Present already gets. The compositor puts the
screen together at the vertical blank itself, so a present synced to it
buys no tearing a copy would cause, and its clock costs what issue #402
measured on NVIDIA's driver under Cinnamon: a completion whose phase drifts
across the whole period, so a frame chained on it misses its vblank 8–16%
of the time with nothing drawn, and up to a frame of latency on every
change. Across the sweep there, typing's key-to-paint went from 12 ms to 2,
and a table's wheel and a scatter chart from 35–41 frames a second to 60,
with the frames watcher's bad samples at 0 either way.

"Under a compositor" is the EWMH's `_NET_WM_CM_S0` selection having an owner
(`app.compositing`), followed for the life of the connection: a compositor
started or stopped while the app runs moves every window to the clock that
fits at its next frame, and a present still in flight is waited out first.
Two exceptions keep Present:

- **Xwayland** (`app.xwayland`), whose Present clock is the Wayland
  compositor's frame callback — what stops an occluded window from rendering.
- **`frameClock: 'present'`**, which asks for Present's clock by name.

A top-level window on this path sets `_NET_WM_BYPASS_COMPOSITOR` to 2, "do
not unredirect me": Mutter, Muffin and KWin unredirect a window that covers
the screen, and its copies would then reach the scanout directly, where they
can tear.

`NTK_FRAME_CLOCK=auto|present|fence` sets the default for every window that
does not name one, for trying a machine both ways without touching the app.

#### Frames in flight

On the round-trip clock the server may owe a window **two frames**. The next
frame is drawn while the server is still answering the last one, and the one
after that waits for the reply to the one before last. With one, every frame
waited for the reply to its predecessor, so a frame cost the client's work
and the server's answer back to back, with neither side working while the
other did.

Where the answer is slow for reasons of the server's own, most of that frame
was waiting. XQuartz replies to a fence only once the frame has reached the
macOS window server: 13 ms at the median while a card is dragged, where an
idle round trip takes about a tenth of a millisecond. Dragging a card under a
120 Hz pointer on XQuartz 2.8.6 (M1 Pro, 120 Hz panel, so `frameInterval` is
8.33 ms), one frame drawn per pointer step, five runs of 3 s each with
`scripts/bench-frames-in-flight.mjs`:

| frames in flight | fps | frame interval p50 / p95 |
| --- | --- | --- |
| one | 75–78 | 12.8–13.3 / 16.0–17.3 ms |
| two | 107–118 | 8.4–9.0 / 9.4–12.6 ms |

The spread is the part you see. At one frame in flight it is what made a drag
on XQuartz feel rougher than a native app on the same panel.

A slow link gets the same overlap, and more of it. Through a proxy adding
latency in front of Xvfb, the same drag went from 69–71 to 99–100 fps at a
10 ms round trip, and from 22–23 to 44–47 fps at 40 ms: a frame per round
trip became two, and no reply took longer for it, because nothing queues on a
link with bandwidth to spare. Capped at 100 KB/s the 40 ms link still
doubled, from 17 to 34 fps. What does queue is a link too narrow for the
frames it carries. At 30 KB/s and a 10 ms round trip, where a frame takes
five times the round trip just to send, the drag went from 15 to 19 fps, and
a reply came back after 105 ms at the median instead of 64: the second frame
waits behind the first on the wire.

`maxFramesInFlight` sets the number. `1` puts back a frame per round trip, for
a window that would rather have that latency; a larger number lets a very
slow link keep more of its round trip busy. Two is the default because past
it the wait is already overlapped, and every further frame is one more that
can queue behind a busy server or a full link.

A window whose blits go through Present keeps **one**, whatever
`maxFramesInFlight` says — that is `frameClock: 'fence'` on a window that
presents, or the fallback after its completions stopped. A present owns the
backing store until its copy runs at a vertical blank, and a fence reply
means only that the server has read the present, so a second frame drawn
behind it could put half of itself on the screen. A `CopyArea` runs in
request order, and so does drawing straight into a window with no backing
store; those are the windows that run two. On the display's clock the gate
is the present outstanding, and there is only ever one of those.

#### What the display's clock costs

A present holds the backing store until the server executes the copy, so a
repaint raised *part-way* through a frame — a click during a scroll, a
keystroke while something is moving — cannot go out until the completion
arrives. On the fence clock it went out immediately and reached the same
vertical blank; here it can miss that blank and land on the next one.

Measured end to end on a ~15 ms refresh, with an animation running so there
is always a frame in flight to be caught behind, that is worth **2–4 ms at
the median** — a fraction of a period rather than a whole one, because a
repaint raised early in a frame still catches the same blank. It scales with
the period, so it shrinks on a faster display. `scripts/bench-present-latency.mjs`
measures it per machine; the numbers move by ~1.5 ms between runs, so read
the difference between the two clocks rather than either column.

Worth knowing about rather than worth avoiding: `frameClock: 'fence'` buys
those milliseconds back and gives up rate-matching, phase-locking and the
throttling of windows nobody can see. If the latency matters more than any of
that — a drawing surface tracking a stylus, say — it is the escape hatch.

While a frame is pending, noisy events **coalesce** instead of queueing:

- `resize`, `mousemove` — the newest event wins. Every merged raw event is
  kept in `ev.coalesced` (oldest first, like the DOM's
  `getCoalescedEvents()`), for e.g. freehand drawing that wants the full
  pointer trail. `wnd.width/height/x/y` always track the newest
  `ConfigureNotify` immediately, even before the event is delivered. A
  delivered `resize` also says what the merged burst actually changed —
  see [`resize` fires for moves](#resize-fires-for-moves).
- `expose` — damage accumulates: `ev.x/y/width/height` is the bounding box
  of all merged rectangles and `ev.rects` lists each one.
- `wheel` — scroll distance accumulates: `ev.deltaX`/`ev.deltaY` is the sum
  of the frame's deltas, reported where the pointer ended up. Keeping the
  last one instead would throw away everything but the final step of a fast
  scroll, and a frame's worth of a touchpad's sub-notch deltas is exactly
  what [smooth scrolling](#wheel-and-smooth-scrolling) exists to deliver.

Discrete events (`mousedown`, `keydown`, …) are never coalesced and are
delivered immediately — any buffered noisy events are flushed first so
handlers observe them in the order they happened. Blits of an already-drawn
backing store skip the frame timer for latency, so the response to a discrete
input goes out with the handler's own requests; they are still bounded by the
fence and by the minimum inter-blit interval above. A discrete input arriving
out of the blue is always more than `frameInterval` after the last blit, so
the interval never taxes the case that latency matters for — it only stops a
*burst* (a spun wheel sends a press and a release per notch) from blitting
faster than the display can show.

A toolkit that schedules its own painting can go one better and draw a
discrete input's response *inside* the handler, so the pixels leave with the
handler's own requests rather than on the next paced frame — a click's
`:active` flip is one paint of a few hundred microseconds, and waiting a
frame interval for it buys nothing. `wnd.frameInFlight()` is the gate to
make that decision with: `false` means no blit is queued and drawing now
costs nothing extra, `true` means one already is — because the frames already
sent are unanswered (as many fences unreplied as
[`maxFramesInFlight`](#frames-in-flight) allows, or a present not yet on the
display) or because the minimum inter-blit interval is still running — and a
paint now would only coalesce into it. It reads `false` with one frame out
when a second may follow it: a blit drawn then goes out at once, which is the
question it answers. Every gate is reported, since which one bites
depends on the connection: the fence on a slow one, the inter-blit interval
on a fast local server, where the fence for one wheel notch is answered
before the next notch is even read. Gating on it saves the
*painting* work in a burst — the blit itself is bounded either way, since the
minimum inter-blit interval already folds a burst's followers into one
catch-up frame (the first wheel notch still paints immediately).

```js
wnd.on('mousedown', (ev) => {
  applyPressedState(ev);
  if (!wnd.frameInFlight()) paint(); // else leave it to the frame clock
});
```

The same gate is what keeps drawing off a backing store the server is busy
with. A present owns the pixmap until the copy executes (see
[What the display's clock costs](#what-the-displays-clock-costs)), and ntk
holds back the blits it controls — the one after an event handler, the one
ending a frame — until it is handed back. Drawing raised from neither place,
a bare `setTimeout` that paints, is outside that and can land in a pixmap
mid-copy. Paint from an event handler or a `requestAnimationFrame` callback
and this never arises; if you must paint from a timer, gate it on
`frameInFlight()` the same way.

Escape hatches, from mildest to rawest:

- `frameClock: 'fence'` — the round-trip clock on a window that presents
- `frameInterval = 0` — no timer gate and no inter-blit interval (fastest
  delivery that cannot fall behind the server)
- `frameSync: false` — timer-only pacing, for frames and for blits: no fence,
  and no waiting on the display either
- `coalesceEvents: false` — per-event delivery, no merging at all
- `wnd.on('event', ev => ...)` — the raw X event stream for this window,
  before any name mapping or coalescing

`wnd.frameLatency` reports how long the last frame took to be answered, in
milliseconds (`null` until the first one) — useful for adapting rendering
quality or animation rates. On the fence clock that is a round-trip, a live
estimate of connection + server latency, including any wait behind the frame
sent before it; on the vblank clock it is the time
from the frame's requests going out to the server reporting it on the
display, which *includes* the wait for the next vertical blank and so reads
around one refresh period even on an idle local connection. Note also that
with request buffering on (the default, see [app.md](app.md)) the fence reply
waits for the server to work through the frame it flushed, so this reads
higher than it did when every request was written on its own — the frame
*period* is what did not change.

A frame is emitted in one synchronous run, and the fence is a request with a
reply, which is exactly what makes node-x11 flush: **one socket write per
frame**, with no explicit flush call anywhere. A 200-rectangle frame is 203
requests and 1 write; unbuffered it was 203 writes. `frameSync: false` gives
up the fence, and so does the vblank clock (a completion is an event, not a
reply); the flush then happens when the event loop is about to poll — still
one write per frame.

### Hinted motion — `setMouseHintOnly(isOn)`

Coalescing decides how much motion your handlers *see*; it does nothing about
how much of it crosses the wire. Every `MotionNotify` is 32 bytes the server
sends whether or not the frame it lands in wants it, and a window on XI2 pays
around 136 bytes per pointer move — some 8 KB/s at 60 Hz. On a local socket
that is free. Over ssh, a tunnel or a slow network it is not.

`setMouseHintOnly(true)` selects X's `PointerMotionHint`, which changes the
deal with the server: it reports the pointer moving **once**, with a
`MotionNotify` whose detail is `NotifyHint`, and then says nothing more about
it until the client asks where the pointer went. ntk does the asking — the
frame that delivers a hinted move sends the `QueryPointer` that lets the
server speak again, one poll per frame and one in flight at a time, which is
the same rate coalescing already reduces motion to. The reply is delivered as
a `mousemove` too when it lands somewhere no event reported (`synthetic:
true`), which is how the last position of a gesture that ends mid-flight
still arrives.

What you buy and what you pay are the same thing: motion stops being paced by
the input device and starts being paced by the connection.

- **bandwidth** falls, a lot. Measured on XQuartz, 600 pointer moves: 21.9 KB
  from the server without the hint, 8.4 KB with it, for the same number of
  events delivered to the handler. On a link where bytes are the constraint
  the saving grows with the round-trip time, because that is what now sets
  the sampling rate.
- **latency** rises. A handler acts on a position up to one round trip old,
  and no amount of pointer movement produces a sample faster than the
  connection answers.

So: reach for it when bandwidth is the problem, leave it alone when latency
is — which is the opposite of what "reduces motion events" usually suggests.
`setMouseHintOnly(false)` puts the stream back.

Two things it is not. It does not *select* motion — the hint modifies
`PointerMotion`, so a window with no `mousemove` listener still receives
nothing — and it is not an XI2 control: a window that called
`selectXI2(['Motion'])` is off the core motion stream altogether (see
[Wheel and smooth scrolling](#wheel-and-smooth-scrolling)), and the core
hint has nothing left to thin.

### requestAnimationFrame

For animation and manual render scheduling, windows offer the DOM-style

```js
const id = wnd.requestAnimationFrame((now) => { /* draw one frame */ });
wnd.cancelAnimationFrame(id);
```

The callback runs on the window's next paced frame (`now` is a
`performance.now()` timestamp). A re-registering animation loop renders one
frame per vertical blank on a window that presents, at ~`1000/frameInterval`
fps otherwise, and self-throttles to two frames per round-trip on slow
connections (`maxFramesInFlight`) — write the loop once, it behaves
everywhere.

A loop whose callback draws nothing at all still runs: there is no present
for the display to report back, so those frames fall back to the timer, at
`refreshInterval` where one has been measured.

```js
const wnd = app.createWindow({ width: 800, height: 600 });
const ctx = wnd.getContext('2d');
const step = () => {
  draw(); // your painting; the blit goes out with the frame
  wnd.requestAnimationFrame(step);
};
wnd.requestAnimationFrame(step); // now runs at the display's rate
```

## Properties

- `wnd.id` — X window id
- `wnd.width`, `wnd.height`, `wnd.x`, `wnd.y` — geometry, kept in sync on `resize`
- `wnd.depth` — bits per pixel, and so which picture format a 2d context
  binds. `0` means "not resolved" rather than a real depth — see
  [Adopted windows](#adopted-windows)
- `wnd.ready` — a promise resolving with the window once its geometry is
  known; immediate for a window ntk created (see
  [Adopted windows](#adopted-windows))
- `wnd.frameLatency` — how long the last frame took to be answered, ms
  (`null` before the first frame; see above for what it measures on each clock)
- `wnd.frameInterval` — minimum ms between paced frames, and between blits;
  a cap on top of the display's rate under the vblank clock (writable)
- `wnd.maxFramesInFlight` — how many frames the server may owe the window at
  once on the fence clock, `2` unless set; one where blits go through
  Present, whatever it says (writable, see
  [Frames in flight](#frames-in-flight))
- `wnd.frameClock` — which clock is ending this window's frames, `'present'`
  or `'fence'`; assignable as `'auto'` / `'present'` / `'fence'`
- `wnd.refreshInterval` — measured display refresh period in ms; `null` on the
  fence clock, and until two frames have landed one vertical blank apart —
  so a window capped below the display's rate never measures it
- `wnd.droppedFrames` — vertical blanks the display went through without a
  frame from this window, where the server's counter can tell
- `wnd.eventMask` — the X event mask this connection has selected on the
  window. Raised by `.on(...)`, the `onXxx` creation arguments and
  `selectInput`; lowered only by
  [`deselectInput`](#lowering-a-selection--deselectinputmask)
- `wnd.heldEventMask` — the bits of it something in this process still
  needs: every event name with a live listener, plus what ntk's own
  machinery requires. `mask & wnd.heldEventMask` is what `deselectInput`
  would refuse to clear
- `wnd.app`, `wnd.X`, `wnd.display` — owning app / raw client shortcuts

## Methods

All return `this` unless noted.

- `map()` / `unmap()` — show / hide
- `move(x, y)`, `resize(w, h)`, `moveResize(x, y, w, h)`
- `setState({ visible, x, y, width, height })` — declarative variant; only
  sends requests for properties that changed, except that a size goes out
  with both axes when either changed: Muffin (Cinnamon) reads a width-only
  request's height as its frame's and grows the window by its title bar
- `setTitle(title)` — sets both the EWMH UTF-8 `_NET_WM_NAME`, which modern
  window managers show, and the legacy `WM_NAME` that `xprop`, `xdotool
  search --name`, `wmctrl -l` and older window managers read. `WM_NAME` is
  `STRING` when the title is Latin-1 and `COMPOUND_TEXT` otherwise, with each
  run of characters past U+00FF in a UTF-8 segment, which is how Xlib's
  `Xutf8TextListToTextProperty` and GTK write it. Control characters other
  than tab and newline are written as `?` in `WM_NAME`
- `getContext(name)` — `'2d'`, `'opengl'` or `'x11'`; see the context docs
- `requestAnimationFrame(cb)` — returns an id, does not return `this`;
  `cancelAnimationFrame(id)` (see above)
- `frameInFlight()` — returns a boolean, not `this`: whether a blit this
  window owes is still waiting to go out, because the frames already sent are
  unanswered (as many as `maxFramesInFlight` allows, or a present not yet on
  the display) or a present is deferred behind the inter-blit interval. The gate
  for painting a discrete input's response from its own handler instead of on
  the next paced frame (see
  [above](#frames-coalescing-and-slow-connections))
- `createWindow(params)` — child window (`parent` preset to this window)
- `createPixmap(params)` — pixmap defaulting to this window's size, depth 32
- `setCursor(nameOrShapeId)` — mouse cursor shown over the window (see
  [Cursor](#cursor) below); `setCursor('none')` hides the pointer, while
  `setCursor(null)` restores the parent's cursor — not the same thing
- `focus(revertTo = 2)` — take the keyboard focus (X `SetInputFocus`);
  `revertTo` is 0 None / 1 PointerRoot / 2 Parent. A window manager may take
  focus back, so the authority is the `focus`/`blur` events, not the request
- `queryFocus(cb)` — `cb(err, { focus, revertTo })`: which window the server
  currently sends key events to
- `grabPointer(options, cb)` / `ungrabPointer(time)` — a pointer grab is how
  menus work on X: while it is held, presses anywhere on the screen are
  reported to this window instead of the window under the pointer — the
  window manager's frames included — so a click outside can dismiss the
  menu. `options`: `{ ownerEvents = true, events = ButtonPress|
  ButtonRelease|PointerMotion, pointerMode, keyboardMode, confineTo,
  cursor, time }`; `cb(err, status)` where 0 is Success and 1
  AlreadyGrabbed. With `ownerEvents` the client's own windows still get
  their events normally, so a submenu keeps working
- `grabKeyboard(options, cb)` / `ungrabKeyboard(time)` — the same for keys
- `queryPointer(cb)` — `cb(err, { root, child, rootX, rootY, childX, childY,
  keyMask, sameScreen })`: where the pointer is right now
- `setMouseHintOnly(isOn)` — trade motion events for round trips on a
  bandwidth-constrained connection, see
  [Hinted motion](#hinted-motion--setmousehintonlyison)
- `deselectInput(mask)` — stop selecting `mask`; a promise for the bits it
  kept because a listener still needs them, `0` when it cleared everything
  asked for. The inverse of `selectInput`, and the only way the mask goes
  down — see
  [Lowering a selection](#lowering-a-selection--deselectinputmask)
- `selectXI2(types, options)` — take this window's input from XInput 2:
  smooth scrolling, per-device ids, touch. Returns a promise for whether the
  server has XI2, not `this` — see
  [Wheel and smooth scrolling](#wheel-and-smooth-scrolling)
- `getGeometry()` — a promise, not `this`: `{ x, y, width, height, depth,
  borderWidth, root }` asked of the server and written back to the window
  (see [Adopted windows](#adopted-windows))
- `queryTree(cb)` — `cb(err, { parent, root, children })`, all as `Window`s
- `reparentTo(newParent, x, y)`, `raise()`, `lower()`
- `setHints(hints)`, `setSizeHints(hints)`, `setWmHints(hints)`,
  `setTransientFor(owner)`, `setClass(instance, class)`,
  `setWindowType(type)`, `setAlwaysOnTop(on)`, `setPid(pid, hostname)`,
  `setIcon(images)` / `getIcon()` — see
  [Window manager hints](#window-manager-hints) below
- `setWmState(names, action)` / `addWmState(names)` /
  `removeWmState(names)` / `getWmStates()` — EWMH `_NET_WM_STATE`:
  fullscreen, maximized, skip-taskbar and the rest. Promises
- `addProtocol(name)` / `removeProtocol(name)` / `setProtocols(names)` /
  `getProtocols()` — WM_PROTOCOLS, returning promises. For
  `WM_DELETE_WINDOW`, `on('close')` opts in for you; `setActions()` is the
  older spelling of `addProtocol('WM_DELETE_WINDOW')`
- `getProperty(name, options)`, `setProperty(name, value, options)`,
  `deleteProperty(name)`, `getTitle()`, `getSizeHints()`, `getWmHints()`,
  `getTransientFor()`, `getAttributes()`, `atom(name)`, `selectInput(mask)`,
  `deselectInput(mask)`,
  `addToSaveSet()`, `sendConfigureNotify(geometry)`, `close()`,
  `grabButton(options)` — the window manager side, see
  [Being the window manager](#being-the-window-manager)
- `sendClientMessage(type, data, options)` — see
  [Client messages](#client-messages)
- `destroy()` — destroy the window server-side (also `Symbol.dispose`)

## Client messages

### `wnd.sendClientMessage(type, data, options)` → `Promise<Window>`

Almost every convention layered over the core protocol is carried by a
ClientMessage: EWMH state changes, `WM_PROTOCOLS`, XEmbed, XDND, the system
tray. They differ only in the atom that names the message and the five 32-bit
words inside it.

```js
await wnd.sendClientMessage('WM_PROTOCOLS', [deleteAtom, time]);
```

- `type` — the message type as an atom name, or an id already interned with
  `atom()`
- `data` — up to five 32-bit words (ten at `format: 16`, twenty at
  `format: 8`). Missing words are sent as zero; too many is a `RangeError`
  rather than a silent truncation, because the wire event is 32 bytes and
  no more
- `options.target` — where the message is **delivered**, which is not always
  the window it is **about**. `wnd.id` by default. An EWMH message is about a
  client window and delivered to the root, where the window manager is
  listening
- `options.mask` — who on the target receives it. `0`, the default, delivers
  to the client that owns the target window whatever it selected, which is
  what a message addressed to another client needs (`WM_PROTOCOLS`, XEmbed,
  XDND, SelectionNotify). Root-window EWMH messages instead pass
  `SubstructureRedirect | SubstructureNotify`
- `options.format` — 32 (the default), 16 or 8

Incoming ones arrive as the [`message`](#events) event.

```js
// EWMH: about this window, delivered to the root
const { SubstructureRedirect, SubstructureNotify } = x11.eventMask;
await wnd.sendClientMessage('_NET_ACTIVE_WINDOW', [1, time, 0], {
  target: app.display.screen[0].root,
  mask: SubstructureRedirect | SubstructureNotify
});
```

## Window manager hints

Properties the window manager reads to decide how to treat the window.
Each has a method and a matching creation argument.

**A hint that sets no flag does nothing, and nothing reports it.** These
properties are structs whose first word is a bitmask saying which of the
fields that follow are meaningful. `WM_NORMAL_HINTS` with `flags = 0` is a
perfectly legal property that declares nothing — the X server stores it
without complaint, and only a window manager could ever tell. So ntk writes
no property at all rather than an empty one, and warns once when a call
would have produced one.

### Everything at once — `setHints(hints)` / creation arguments

```js
wnd.setHints({ transientFor: main, maxWidth: 900, urgent: true });

app.createWindow({
  width: 360, height: 170,
  transientFor: owner,       // hint names work as creation arguments
  maxWidth: 800,
  hints: { minWidth: 200, position: 'user' }   // or grouped under `hints`
});
```

`setHints` takes every key `setSizeHints` and `setWmHints` understand, plus
`transientFor` and `protocols`, and routes each to the property it belongs
to. Unlike those two it **accumulates**: each call rewrites the affected
properties from everything set on the window so far, so
`setHints({ urgent: true })` after `setHints({ input: true })` keeps the
input hint. The individual setters write their struct whole, which is the
right primitive but the wrong default. A key neither one understands is
named in a warning rather than dropped.

Everything except `protocols` is on the wire when `setHints` returns, so a
`map()` on the next line cannot overtake it — `WM_PROTOCOLS` needs its atom
interned first, so `await setProtocols(...)` if that ordering matters.

### Size limits and placement — `setSizeHints(hints)` / `sizeHints`, `resizable`

Writes ICCCM `WM_NORMAL_HINTS`. Without it a window manager lets the user
resize a window to any size at all, so fixed-size dialogs need this.

```js
wnd.setSizeHints({ minWidth: 320, minHeight: 200, maxWidth: 1280 });
wnd.setSizeHints({ widthInc: 8, heightInc: 16 }); // terminal-style steps
wnd.setSizeHints({ minAspect: [4, 3], maxAspect: [16, 9] });
wnd.setSizeHints({ resizable: false }); // pin min and max to the current size
wnd.setSizeHints({ position: 'user' }); // the user asked to be here

app.createWindow({ width: 400, height: 300, resizable: false });
```

Keys: `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `widthInc`,
`heightInc`, `baseWidth`, `baseHeight`, `minAspect: [num, den]`,
`maxAspect: [num, den]`, `gravity`, `resizable`, `position`, `size`, and
`x`/`y`/`width`/`height`. Only the groups you pass set their flag, so
partial hints stay partial.

`position` and `size` are `'user'` or `'program'` and say **who chose the
geometry**. A window manager that sees neither is free to place the window
by its own policy, whatever x/y it was created with — which is why a window
that opens "in the wrong place" usually has nothing wrong with its
geometry. `'user'` is the stronger claim, and window managers that override
their own placement for anything override it for that. Passing `x`/`y` or
`width`/`height` here implies `'program'`.

### Window manager protocols — `addProtocol(name)` / `protocols`

Writes ICCCM `WM_PROTOCOLS`: the messages this window is willing to
receive, each arriving as a `message` event.

```js
await wnd.addProtocol('WM_TAKE_FOCUS');

app.createWindow({ protocols: ['WM_DELETE_WINDOW'] });
```

For `WM_DELETE_WINDOW` specifically there is no need to do this by hand:
listening for [`close`](#closing--onclose-ev--evpreventdefault) advertises
it for you. `_NET_WM_SYNC_REQUEST` has its own opt-in too, below — adding
that atom here on its own advertises a protocol the window cannot answer,
which is worse than staying quiet, because the counter a window manager
then looks for is not there.

### Resize synchronization — `syncRequest` / `enableSyncRequest()`

Without this, a window manager driving an interactive resize has no idea
when the client has actually repainted: it sends `ConfigureNotify` as fast
as the pointer moves and the window lags behind the frame being dragged.
`_NET_WM_SYNC_REQUEST` (EWMH §6.2) closes that loop — the WM sends a serial
before each resize and waits for the window to echo it back once the new
size is on screen, so the resize runs at the rate the client can paint.

```js
const wnd = app.createWindow({ width: 800, height: 600, syncRequest: true });
wnd.map();

// or, when map() follows immediately and the ordering matters:
await wnd.enableSyncRequest();
wnd.map();
```

The counter and its `_NET_WM_SYNC_REQUEST_COUNTER` property must exist
before the window leaves the withdrawn state, because that is when the
window manager reads them — hence the awaitable form. Everything after that
is automatic: the acknowledgement is queued behind the requests that
repaint, so the WM hears about a frame only once the server has drawn it,
and a request that needs no repaint (a move, or a resize to the size the
window already is) is answered by a watchdog rather than left hanging.

Opt-in, and silently inert when the server has no SYNC extension or the
window manager does not use the protocol. Only basic (single-counter)
synchronization is implemented; the extended two-counter form is about
frame-timing feedback rather than resize pacing, and a compositor that
supports it falls back to basic mode on its own.

The property is a **set**, so these are read-modify-write and return
promises: `addProtocol`, `removeProtocol`, `setProtocols(names)` to replace
the list outright, and `getProtocols()` to read the names back. Concurrent
adds are serialized, so two in the same tick both land.

`setActions()` is the older spelling of `addProtocol('WM_DELETE_WINDOW')`.
It used to write the property as a list of exactly one atom, so the next
protocol added by any means erased it and the close button quietly stopped
working — that is the bug the set-based API exists to prevent.

### Closing — `on('close', ev => ev.preventDefault())`

When the user hits the close button, a window manager does not close the
window: it asks the client to, with a `WM_DELETE_WINDOW` message, and only
kills the connection outright if the client never said it wanted to be
asked. `close` is that question.

```js
wnd.on('close', (ev) => {
  if (unsaved) {
    ev.preventDefault();  // stay open
    showSaveDialog();
  }
});
```

Listening is the opt-in — the handler is registered and `WM_PROTOCOLS` gains
`WM_DELETE_WINDOW` in the same act, so there is nothing else to call and
nothing to get wrong. Other protocols already on the window are kept.

If no handler calls `preventDefault()`, the default action runs and the
window is destroyed, which is what an application that just wants to save
some state on the way out should want. `preventDefault()` has to be called
**synchronously** — there is no point at which the answer could be awaited,
so a handler that needs to ask the user declines first and closes later, by
calling `destroy()` itself.

The web parallel is close enough to be worth naming, and so is the
difference: `beforeunload` can no longer really be cancelled by script,
whereas declining `WM_DELETE_WINDOW` is completely normal — an
unsaved-changes dialog is exactly this.

A window with no `close` listener behaves as it always did: the request
arrives as a raw `message` event and nothing happens to the window unless
the application acts. When both are listened for, `message` fires first.

Note the deliberate symmetry with the window-manager side: a frame calls
[`client.close()`](#closing-and-focusing) to ask, and the application on the
other end gets this event.

### Input model, urgency, icon — `setWmHints(hints)`

Writes ICCCM `WM_HINTS`.

```js
wnd.setWmHints({ input: true });           // I expect the WM to focus me
wnd.setWmHints({ urgent: true });          // flash in the taskbar
wnd.setWmHints({ initialState: 'iconic' }); // start minimised
wnd.setWmHints({ icon: pixmap, windowGroup: main });
```

Keys: `input`, `initialState` (`'normal'` / `'iconic'`), `urgent`, `icon`
(alias `iconPixmap`), `iconMask`, `iconWindow`, `iconX`, `iconY`,
`windowGroup`. A `Window` or `Pixmap` is accepted anywhere an XID is.
`getWmHints()` reads them back.

`input` is the ICCCM 4.1.7 input model: set it before relying on the
keyboard focus at all, since a window manager reading no input hint is
entitled to assume the window takes focus for itself. `urgent: false` is the
one call that legitimately writes an all-zero flags word — clearing
attention means rewriting the struct without the bit — so it is written
rather than warned about.

`icon` is the old ICCCM pixmap mechanism — 1-bit or depth-matched, with no
alpha. Modern desktops prefer EWMH `_NET_WM_ICON`; see
[Icons](#icons--seticonimages--icon) below.

### Dialogs — `setTransientFor(owner)` / `transientFor`

Writes ICCCM `WM_TRANSIENT_FOR`, which is what makes a second top-level
window a *dialog* rather than an unrelated application window: the window
manager stacks it above its owner, keeps it out of the taskbar and pager,
iconifies it alongside, places it relative to the owner, and gives it a
dialog's reduced frame.

```js
const dialog = app.createWindow({ width: 360, height: 170, transientFor: main });
dialog.setWindowType('dialog'); // set both — see below
dialog.map();

dialog.setTransientFor(null);   // clear
```

Accepts a `Window`, an XID, `'root'` (transient for the whole window group —
see `setWmHints({ windowGroup })`) or `null`. `getTransientFor()` reads the
XID back.

Both atoms involved are predefined, so the write needs no round trip and is
on the wire before a `map()` on the next line. That matters: ICCCM 4.1.2.6
describes this as a property the window manager consults when the transient
is mapped, and one that reads it on `MapRequest` sees whatever is there at
that moment.

Set `_NET_WM_WINDOW_TYPE_DIALOG` as well. The two are not equivalent and
neither is redundant: this property names *which* window is the owner, the
type says *what kind* of window this is. EWMH does treat a managed window
with `WM_TRANSIENT_FOR` and no `_NET_WM_WINDOW_TYPE` as a dialog — but
setting the type to anything at all turns that fallback off, so real
toolkits set both.

On an override-redirect window the property is inert, because the window
manager never manages the window; ntk warns if you set it there.

### Icons — `setIcon(images)` / `icon`

Writes EWMH `_NET_WM_ICON`, the icon a taskbar, alt-tab switcher or titlebar
draws for the window.

```js
wnd.setIcon(await loadImage('icon-48.png'));
wnd.setIcon([icon16, icon32, icon48]);
wnd.setIcon(await ctx.getImageData(0, 0, 64, 64)); // draw your own
wnd.setIcon(null);                                  // remove it
app.createWindow({ icon: icon48 });
```

An image is an ntk [`Image`](images.md), an `ImageData` from
[`getImageData`](context-2d.md), or anything with `{ width, height, data }`
where `data` is straight (non-premultiplied) RGBA. That is the same contract
as the rest of ntk, so whatever `loadImage()` or `getImageData()` returns
goes in unchanged — the byte order, channel packing and premultiplication
that `_NET_WM_ICON` actually wants are ntk's problem, not yours.

Passing several sizes is the useful case: the window manager picks whichever
suits the slot it is filling rather than scaling one of them badly. No
particular sizes are required; 16, 32 and 48 cover most desktops. Writing
again replaces the whole set, and `setIcon(null)` (or `[]`) deletes the
property outright rather than writing an empty one.

`getIcon()` reads it back as an array of `ImageData`, or `null` when the
window has none. That is mostly for the window-manager side — a frame
drawing its own titlebars reads this off each client it manages — so it
treats the bytes as untrusted: a truncated or nonsensical run yields the
images that parsed cleanly instead of throwing.

`examples/wm-icon.js` is a working demonstration: draw in the window with
the mouse and the drawing becomes the window's own icon.

### Process identity — `setPid(pid, hostname)` / `pid: false`

Writes EWMH `_NET_WM_PID` and ICCCM `WM_CLIENT_MACHINE`. Together they are
how a desktop offers to force-quit an unresponsive application and how
`xkill`-style tools name what they are about to kill; EWMH requires the
machine name for the pid to mean anything, so ntk writes both or neither.

Top-level windows get this automatically at creation. Pass `pid: false` to
opt out, or a number to declare a different process. In a browser bundle
there is no pid and no hostname, so nothing is written.

### Application identity — `setClass(instance, class)` / `wmClass`

Writes ICCCM `WM_CLASS`, the instance/class pair taskbars and window
managers use to group windows, match icons and apply per-application
rules. The class name defaults to the instance name.

```js
wnd.setClass('ntk-demo', 'Ntk-Demo');
app.createWindow({ wmClass: ['ntk-demo', 'Ntk-Demo'] });
```

### Window kind — `setWindowType(type)` / `windowType`

Writes EWMH `_NET_WM_WINDOW_TYPE`. Short names are expanded, so `'dialog'`
becomes `_NET_WM_WINDOW_TYPE_DIALOG`. Pass an array for fallbacks, most
preferred first.

```js
wnd.setWindowType('dialog');
wnd.setWindowType(['dropdown_menu', 'menu']);
```

This is the window-manager-cooperative alternative to override-redirect: a
menu marked `dropdown_menu` still gets shadows and correct stacking, while
an override-redirect window bypasses the window manager entirely.

### Window states — `setWmState(names, action)`

Writes EWMH `_NET_WM_STATE`: fullscreen, maximized, sticky, shaded, modal,
skip-taskbar, skip-pager, demands-attention, above, below.

```js
await wnd.setWmState('fullscreen');           // 'add' is the default
await wnd.setWmState('maximized');            // both axes in one message
await wnd.setWmState(['skip_taskbar', 'skip_pager'], 'add');
await wnd.setWmState('fullscreen', 'toggle');
await wnd.removeWmState('above');

await wnd.getWmStates();   // ['fullscreen', 'focused'] — what the WM did
wnd.on('statechange', (states) => { ... });
```

Names are the EWMH atoms without their `_NET_WM_STATE_` prefix, in lower
case; full atom names work too. `'maximized'` expands to the
`MAXIMIZED_VERT` + `MAXIMIZED_HORZ` pair, which is what the message's two
state slots are for. More than two at once throws rather than being
truncated — send several messages.

**Mapped and unmapped windows change state differently, and the two are not
interchangeable** (EWMH 7.7). A mapped window *asks* the window manager with
a ClientMessage to the root; an unmapped one *declares* its initial state by
writing the property, which is how you open a window fullscreen. ntk asks
the server which the window is rather than trusting the last `map`/`unmap`
event, so this is right even on the line after `map()`.

The promise resolves to whether the window manager advertises every state
asked for in `_NET_SUPPORTED`. The request is made either way — an unmapped
window may legitimately declare a state before any window manager is
running — so `false` means "nothing is listening", not "nothing happened".

`getWmStates()` is what the window manager actually put on the window, so it
is the answer to *am I fullscreen*, where `setWmState` is only the request.
`statechange` fires when that property changes: the user hitting a maximize
button or a fullscreen hotkey changes the state behind the application's
back, and an app mirroring it in its own UI goes stale without this.

### Always on top — `setAlwaysOnTop(on)` / `alwaysOnTop`

A wrapper for `setWmState('above')`, kept because it carries a fallback.

quartz-wm (XQuartz) does not advertise `_NET_WM_STATE_ABOVE`, so on macOS
this falls back to the Apple-WM extension's window levels, which are the
only always-on-top mechanism there. The fallback addresses the frame the
window manager created rather than our own window id — Apple-WM answers
`BadWindow` for a reparented client.

The EWMH request is made either way, so where neither mechanism exists the
window is left declaring a state nothing acts on — harmless, and what a
window manager starting later would read.

## Being the window manager

Everything above is the application's side: hints a window *writes* about
itself for whichever window manager happens to be running. This section is
the other side — the API for being that window manager, which on X11 is an
ordinary client with one special privilege.

### Claiming the role

A window manager is the client holding `SubstructureRedirect` on the root.
Only one client may hold it, so claiming it is also how you discover that
another window manager is already running:

```js
import x11 from 'x11';

const root = app.rootWindow();
try {
  await root.selectInput(
    x11.eventMask.SubstructureRedirect | x11.eventMask.SubstructureNotify
  );
} catch (err) {
  throw new Error('another window manager is already running'); // BadAccess
}
```

`selectInput(mask)` ORs `mask` into whatever handlers already asked for and
resolves once the server accepts it — or immediately, without a request, when
this connection holds every bit already. Handler-driven selection
(`root.on('map_request', ...)`, or the `onMapRequest` creation argument)
still works and covers the ordinary case; `selectInput` exists for the mask
that can be refused, because a rejected selection is the answer rather than
an error to log.

### The requests you now answer

With the redirect held, these never take effect on their own — they arrive
as events instead, and nothing happens until you make it happen:

| event | what the client asked for |
| --- | --- |
| `map_request` | to be shown. Frame it, then `map()` both |
| `configure_request` | to move or resize. Honour, adjust, or refuse it |
| `circulate_request` | to be raised or lowered |
| `create` | a window appeared (SubstructureNotify, not a request) |

Each carries the full X event — `ev.window` and `ev.parent` as `Window`
objects, plus the raw fields. For `configure_request` those fields are the
point:

```js
root.on('configure_request', (ev) => {
  // ev.mask says which of x/y/width/height the client actually set; the
  // rest hold the window's current values and mean nothing
  const width = ev.mask & 0x0004 ? ev.width : ev.window.width;
  const height = ev.mask & 0x0008 ? ev.height : ev.window.height;
  ev.window.resize(width, height);
});
```

### Framing a client

Reparenting a client into a frame you own is what lets you draw
decorations around it:

```js
root.on('map_request', async (ev) => {
  const client = ev.window;
  const title = (await client.getTitle()) ?? 'untitled';
  const { minWidth = 1, minHeight = 1 } = await client.getSizeHints();

  const frame = app.createWindow({
    x: 40, y: 40,
    width: client.width + 2 * BORDER,
    height: client.height + TITLEBAR + 2 * BORDER
  });
  client.addToSaveSet();          // survive us exiting
  client.reparentTo(frame, BORDER, TITLEBAR);
  frame.map();
  client.map();
});
```

`addToSaveSet()` matters: the client is now a child of a window you own, so
without it your frames would take every client with them if the window
manager exits. With it the server reparents them back to the root.

After moving a framed client, tell it where it really is —
its own `ConfigureNotify` carries frame-relative coordinates, and a
`configure_request` you refused produces no notification at all, which
hangs clients that wait for one:

```js
client.sendConfigureNotify({ x: frameX + BORDER, y: frameY + TITLEBAR });
```

### Reading what clients declare

The counterparts of the hint setters, for reading other clients' windows:

- `getTitle()` — `_NET_WM_NAME` if set, else `WM_NAME`; `null` for neither
- `getSizeHints()` — `WM_NORMAL_HINTS` shaped like `setSizeHints`' argument,
  `{}` when unset, each key present only if the client set its flag
- `getWmHints()` — `WM_HINTS` the same way: the client's input model,
  requested initial state, icon and urgency
- `getTransientFor()` — the XID this window is a dialog for, or `null`
- `getProtocols()` — the atom names in `WM_PROTOCOLS`, so `close()` can ask
  politely rather than kill
- `getAttributes()` — `{ mapState, overrideRedirect, ... }`. Both matter
  when adopting the windows that already existed at startup: skip
  override-redirect ones, frame only the mapped ones
- `getGeometry()` — `{ x, y, width, height, depth, borderWidth, root }`,
  where the window is now. `await client.ready` is the cheaper answer for a
  window just adopted, since ntk has already asked; see
  [Adopted windows](#adopted-windows)
- `getProperty(name, { as })` — any property. `as` is `'buffer'` (default,
  `{ type, data }`), `'string'`, or `'numbers'` for 32-bit lists. Resolves
  to `null` when the property is not set. `'string'` reads `STRING` as
  Latin-1, `COMPOUND_TEXT` as Latin-1 with its UTF-8 segments decoded, and
  anything else as UTF-8; a compound text segment in another ISO 2022
  charset comes back as Latin-1 bytes
- `setProperty(name, value, { type, format })` — the write side, and the
  general form of `setTitle`/`setClass`. Strings go out as `UTF8_STRING`,
  arrays of numbers as 32-bit lists; `type` names the property type atom,
  which is what EWMH readers check:

  ```js
  root.setProperty('_NET_CLIENT_LIST', ids, { type: 'WINDOW' });
  root.setProperty('_NET_SUPPORTED', atoms, { type: 'ATOM' });
  ```

- `deleteProperty(name)` — remove a property outright, which for most of
  them is not the same as writing zero
- `atom(name)` — intern an atom id, cached per connection

Title changes arrive as `property` events (`PropertyChange`), so a frame
that redraws its titlebar on those stays in sync.

### Closing and focusing

```js
await client.close();   // true if asked politely, false if killed
```

`close()` sends `WM_DELETE_WINDOW` when the client advertised it in
`WM_PROTOCOLS` — the protocol `setActions()` opts a window into — so it can
confirm or save first. A client that never advertised it has no such path
and is killed outright, which is what `xkill` does.

Click-to-focus needs to see presses that belong to the client. Grab the
button synchronously, then release the pointer once you have raised and
focused the window, so the click still reaches the application:

```js
client.grabButton({ button: 1, pointerMode: 0 /* synchronous */ });

client.on('mousedown', () => {
  frame.raise();
  client.focus();
  app.allowEvents('replay'); // hand the click back to the client
});
```

`app.allowEvents(mode)` takes `'replay'`, `'async'`, `'sync'`, the
`*_keyboard` variants, or a raw X mode number.

## Cursor

`wnd.setCursor(name)` sets the mouse cursor shown while the pointer is over
the window:

```js
input.setCursor('text'); // I-beam over a text input
button.setCursor('pointer'); // hand over a button or link
kiosk.setCursor('none'); // pointer invisible over this window
wnd.setCursor(null); // back to inheriting the parent's cursor
```

Named cursors come from the standard X11 `cursor` font. Every keyword CSS has
for `cursor` is a name, the nearest glyph standing in where the font has none,
and they resolve to cursorfont.h glyph indices; a raw glyph index (any `XC_*`
constant) is accepted too. Unknown names throw synchronously, listing the
valid names. Created cursors are server-side resources, cached per
connection on `app.cursors` and freed on `app.close()`.

`setCursor` remembers what it last set (and what `createWindow({ cursor })`
started the window with), so setting the cursor the window already has sends
nothing — a hover handler that calls `setCursor` on every motion event costs
one request per boundary crossing, not one per frame. Aliases resolve first,
so `'pointer'` after `'hand'` is the same cursor and is free too. The name is
still validated on every call.

**`'none'` and `null` are not the same thing**, and the difference is the
one people get wrong. `setCursor('none')` hides the pointer.
`setCursor(null)` sets X cursor `None`, which means *inherit the parent's
cursor* — for a top-level window that is the root window's, so the pointer
stays on screen and merely stops being whatever this window asked for.

`'none'` is the only name that is not a glyph: the cursor font has no glyph
meaning "no cursor", so it is built from a 1×1 bitmap used as both source
and mask. Mask bits that are 0 are not drawn, so an empty mask draws
nothing. It is created once per connection and freed with the rest.

| name | cursor font glyph |
|---|---|
| `default`, `arrow`, `auto`, `alias`, `context-menu` | `XC_left_ptr` (68) |
| `text`, `vertical-text` | `XC_xterm` (152) |
| `pointer`, `hand` | `XC_hand2` (60) |
| `wait`, `progress` | `XC_watch` (150) |
| `move`, `all-scroll`, `grabbing` | `XC_fleur` (52) |
| `crosshair`, `zoom-out` | `XC_crosshair` (34) |
| `cell`, `copy`, `zoom-in` | `XC_plus` (90) |
| `ew-resize`, `col-resize` | `XC_sb_h_double_arrow` (108) |
| `ns-resize`, `row-resize` | `XC_sb_v_double_arrow` (116) |
| `nwse-resize`, `se-resize` | `XC_bottom_right_corner` (14) |
| `nesw-resize`, `sw-resize` | `XC_bottom_left_corner` (12) |
| `ne-resize`, `nw-resize` | `XC_top_right_corner` (136), `XC_top_left_corner` (134) |
| `n-resize`, `e-resize`, `s-resize`, `w-resize` | `XC_top_side` (138), `XC_right_side` (96), `XC_bottom_side` (16), `XC_left_side` (70) |
| `grab` | `XC_hand1` (58) |
| `help` | `XC_question_arrow` (92) |
| `not-allowed`, `no-drop` | `XC_X_cursor` (0) |
| `none` | *no glyph* — an empty 1×1 mask, see above |

### A cursor made of a picture

`setCursor` also takes an image, drawn by the server (RENDER `CreateCursor`):

```js
const stamp = {
  width: 32,
  height: 32,
  data: rgba, // straight-alpha RGBA, width * height * 4 bytes
  hotX: 16, // the pixel of the picture that is the pointer's position
  hotY: 16,
  fallback: 'crosshair', // on a server without RENDER
};
wnd.setCursor(stamp);
```

The pixels are screen pixels, so scale them for a dense display before handing
them over. Each side is at most 256. The cursor is made once for the **object**
and cached: change the picture by handing over a new object, not by writing into
`data`. A connection keeps the 64 used last.

`createWindow({ cursor })` still accepts a raw X cursor id at creation time;
`app.cursors.get(name)` supplies one if you need it there:

```js
const wnd = app.createWindow({ width: 300, height: 200, cursor: app.cursors.get('crosshair') });
```

## Events

DOM-inspired names. Selecting an event via `.on(...)` (or an `onXxx`
constructor arg) automatically extends the window's X event mask;
[`deselectInput`](#lowering-a-selection--deselectinputmask) is what narrows
it again, since `off()` only drops the listener.

| event | X event | notes |
|---|---|---|
| `mousedown` / `mouseup` | ButtonPress/Release | `ev.x`, `ev.y`, `ev.keycode` (button) |
| `mousemove` | MotionNotify | coalesced per frame; full trail in `ev.coalesced`. Under [hinted motion](#hinted-motion--setmousehintonlyison) one per frame may be `synthetic`, built from a `QueryPointer` reply |
| `wheel` | ButtonPress 4-7, or an XI2 scroll valuator | derived: `ev.deltaX`/`ev.deltaY` in notches, positive down and right. Coalesced per frame, and a frame's deltas **add up**. See [Wheel and smooth scrolling](#wheel-and-smooth-scrolling) |
| `touchstart` / `touchmove` / `touchend` | XI2 TouchBegin/Update/End | only with `selectXI2(['TouchBegin', …])`; `ev.touchId` identifies the finger |
| `mouseover` / `mouseout` | Enter/LeaveNotify | |
| `keydown` / `keyup` | KeyPress/Release | `keydown` carries `ev.codepoint` (unicode) — see [Keyboard input](#keyboard-input) |
| `focus` / `blur` | FocusIn/FocusOut | keyboard focus arrived at or left this window — usually because the window manager moved it. `ev.detail`/`ev.mode` carry the X notify detail and mode |
| `expose` | Expose | `ev.x/y/width/height` of the damaged area, coalesced per frame (bounding box; rect list in `ev.rects`); on double-buffered windows only emitted when a real repaint is needed (see above) |
| `draw` | — | synthetic repaint request on double-buffered windows (same payload as the accompanying `expose`) |
| `resize` | ConfigureNotify | **fires for moves too** — check `ev.resized` / `ev.moved`, see [below](#resize-fires-for-moves). Coalesced per frame (last state wins); updates `wnd.width/height/x/y` first |
| `map` / `unmap` | Map/UnmapNotify | |
| `destroy` | DestroyNotify | wrapper is removed from the cache |
| `map_request`, `configure_request` | SubstructureRedirect | for window managers |
| `statechange` | PropertyNotify | derived, not an X event: the window manager changed `_NET_WM_STATE`. The handler gets the state names, not an event object — see [Window states](#window-states--setwmstatenames-action) |
| `close` | ClientMessage | the window manager asking this window to close. `ev.preventDefault()` declines; see [Closing](#closing--onclose-ev--evpreventdefault) |
| `property`, `reparent`, `message`, `selection*` | | |
| `damage` | DAMAGE DamageNotify | coalesced per frame like `expose` (bounding box in `ev.x/y/width/height`, rect list in `ev.rects`); needs a DAMAGE object created on the window first — see [Extension events](app.md#extension-events) |
| `shape`, `selection_owner`, `cursor` | SHAPE / XFIXES notifies | selected through the extension, delivered here — see [Extension events](app.md#extension-events) |

Every event object gets `ev.window` and `ev.target` set to the `Window`.

### `resize` fires for moves

`resize` is X's `ConfigureNotify`, and X reports *any* geometry change with
it: a pure move, a reparent by the window manager, or a restatement of
geometry that did not change at all. Under an opaque-move window manager
(Compiz, KWin, Mutter, …) dragging a window by its title bar delivers one
per pointer step, all of them the same size.

So a handler that re-lays-out or reallocates on every `resize` does that
work per step of a drag. The event says which change it was:

| | |
|---|---|
| `ev.resized` | the size differs from the last delivered `resize` |
| `ev.moved` | the position does |
| `ev.previous` | that event's `{x, y, width, height}` — `null` on an adopted window whose geometry is not known yet, where both flags read `true` because nothing can be ruled out |

```js
wnd.on('resize', (ev) => {
  if (ev.resized) relayout(ev.width, ev.height); // not on a drag
  if (ev.moved) repositionPopups();
});
```

The flags compare against the last **delivered** event, not the last raw
one, so coalescing cannot hide a change: a frame that merges two moves and a
resize reports both. For the same reason the merged raw events in
`ev.coalesced` are not tagged — the flags describe the delivery.

Position is compared as reported. A reparenting window manager sends real
`ConfigureNotify` in frame coordinates and synthetic ones in root
coordinates (ICCCM 4.2.3), so the frame's own offset can read as a move on
the first event after the switch — spurious work, never missed work. The
alternative is a `TranslateCoordinates` round trip per event, which is the
cost these flags exist to avoid; ask for one explicitly if you need the true
screen origin.

### Lowering a selection — `deselectInput(mask)`

`.on(name, fn)` raises the window's X event mask as a side effect. `off()`
does not lower it again — it drops the JS listener and leaves the selection,
so the server goes on sending events nobody reads. `deselectInput` is the
inverse, and the only thing that takes a bit back out:

```js
import x11 from 'x11';

wnd.off('mousemove', onHover);
const kept = await wnd.deselectInput(x11.eventMask.PointerMotion);
if (kept) {
  // something in this process is still listening for it
}
```

For most masks the difference is invisible: their events are occasional, and
selecting one nobody reads costs nothing measurable. Motion is the exception,
because it arrives at frame rate for as long as the pointer is over the
window — around 2 KB/s of core `MotionNotify` at 60 Hz, and 8 KB/s where the
motion is XI2's. A viewer that hides its chrome, a toolbar that unmounts, a
window that goes to a background tab: they know when hover stopped mattering,
and this is how they say so.

**It refuses to break a live listener.** Several event names share one bit —
`map`, `unmap`, `resize`, `reparent`, `gravity`, `circulate` and `destroy`
are all `StructureNotify` — so losing the last `map` listener does not make
the bit free, and clearing `PointerMotion` out from under an `on('mousemove')`
is the one bug this API could have. Bits a listener still needs are kept, and
the promise resolves with them rather than throwing, so "clear everything I
can" is a single call. `wnd.heldEventMask` answers the same question without
making the request.

Two selections are therefore never cleared through it: `StructureNotify`,
which ntk's own map/unmap/destroy bookkeeping listens for on every window,
and `Exposure` on a [double-buffered](#double-buffering-backing-store) one,
whose redraw cycle is driven by intercepting it.

A mask that is not selected, or one that is entirely spoken for, resolves
without a request. XI2 selections are separate and have their own inverse —
`selectXI2([])`, [below](#wheel-and-smooth-scrolling).

## Wheel and smooth scrolling

`wheel` reports scrolling in the units the device measures it in:

```js
wnd.on('wheel', (ev) => {
  scrollBy(ev.deltaX * lineHeight, ev.deltaY * lineHeight);
});
```

| | |
|---|---|
| `ev.deltaX` / `ev.deltaY` | distance, positive **down** and **right** (the direction the DOM calls positive) |
| `ev.deltaMode` | `'line'` — the unit is one notch of the wheel, whatever pixels that is worth in your content |
| `ev.smooth` | `true` when the delta came from a device that measures fractions of a notch, `false` when it is one whole notch of a wheel |
| `ev.source` | `'valuator'` (XI2 scroll axis) or `'button'` (core button 4-7) |
| `ev.deviceId` / `ev.sourceId` | XI2 only: the master device, and the physical one behind it |

plus the pointer fields (`x`, `y`, `rootx`, `rooty`, `buttons`, `time`) of
the event it came from.

Deltas are in **notches, not pixels**: a notch is the only unit the device
itself agrees on — X calls it the axis' `increment` — and how many pixels one
scrolls is your content's line height, not something a toolkit can know.
`smooth` is what tells the two granularities apart, which is what a consumer
deciding whether to animate a scroll actually wants to know.

Without XI2 that is all there is: the core protocol reports a wheel as a
click of button 4 (up), 5 (down), 6 (left) or 7 (right), so `wheel` fires
once per notch with `deltaY: ±1` and the matching `mousedown` fires too.
A touchpad's two-finger scroll arrives the same way — the server counts the
gesture into whole notches and throws the rest away.

### Smooth scrolling — `selectXI2()` / `xi2: true`

XI2 carries the same gesture as a *scroll valuator*, and ntk turns it into
fractional deltas:

```js
const wnd = app.createWindow({ width: 400, height: 300, xi2: true });
// or later, when you want to know whether the server has XI2:
const smooth = await wnd.selectXI2();
```

`selectXI2(types = ['Motion', 'ButtonPress', 'ButtonRelease'], { deviceId })`
resolves to `true` once XI2 events are selected, and `false` on a server
without XI2 — where nothing changed and the window keeps its core events,
`wheel` included, at notch granularity. `selectXI2([])` deselects. The
selection is per device (`deviceId` defaults to every master device — the
virtual pointer and keyboard the user is actually driving), and each call
*replaces* this window's selection for that device rather than adding to it.

Selectable types: `Motion`, `ButtonPress`, `ButtonRelease`, `KeyPress`,
`KeyRelease`, `TouchBegin`, `TouchUpdate`, `TouchEnd` — the ones node-x11
decodes into fields. Anything else throws, naming these.

Three consequences worth knowing before opting in:

- **XI2 replaces the core events of the types you select.** The server
  delivers an event to a client once, and an XI2 selection wins, so a window
  that selects `Motion` builds its `mousemove` from `XIMotion` from then on.
  Handlers do not change: a translated event carries the same fields a core
  one does (`x`, `y`, `keycode`, `buttons` with the modifier and group bits
  in their core positions), plus `ev.xi2 === true`, `ev.deviceId`,
  `ev.sourceId`, the raw `ev.valuators`, and `ev.preciseX`/`ev.preciseY` —
  the sub-pixel coordinates XI2 has and core X does not (`ev.x`/`ev.y` stay
  integers). Types you did not select stay on the core path, which is why
  `mouseover`/`mouseout` and `focus`/`blur` keep working.
- **The emulated wheel clicks disappear.** For a smooth scroll the server
  sends both halves — the valuator *and* a button 4-7 click flagged
  `PointerEmulated`, for clients that cannot read valuators — and delivering
  both would count every notch twice. So a window that has opted in reads
  `wheel`, not `mousedown` on button 4. A wheel with no smooth-scroll axis
  behind it is not emulating anything, and still arrives as both.
- **It is opt-in per window** because selecting it changes what the server
  sends; a window that has not asked costs exactly what it did before.

Scroll valuators are absolute accumulators — the delta is the change since
the last event — so the first event from a device seeds and reports no
distance, and `XIDeviceChanged` (the user moving from the touchpad to the
mouse, which renumbers the master's axes) drops the accumulators and reseeds.
Both are handled here rather than by every consumer: getting either wrong is
a jump of hundreds of notches on the first scroll.

## Keyboard input

`keydown` and `keyup` carry the raw X `ev.keycode` plus:

- `ev.codepoint` — the Unicode codepoint the key types
- `ev.keysym` — the keysym it resolved to
- `ev.baseKeysym` — the same key's group-1, level-1 keysym, for shortcuts
- `ev.group` — the active XKB layout group, 0–3

resolved against the keyboard mapping ntk fetches at connect and refreshes when
the server says it changed.

**`codepoint` is absent when the key types nothing** — arrows, function keys,
modifiers, `Pause`, and dead keys (ntk has no compose support yet, and emitting
a bare combining accent would attach it to the previous character). Test for
presence rather than comparing against `0`:

```js
wnd.on('keydown', (ev) => {
  if (ev.codepoint === 8) text = text.slice(0, -1); // BackSpace
  else if (ev.codepoint) text += String.fromCodePoint(ev.codepoint);
});
```

Keys that do produce a character include the ones whose codepoint is a control
character: `BackSpace` (8), `Tab` (9), `Return` (13), `Escape` (27) and
`Delete` (127) — filter those out if you are appending to a text buffer. The
keypad produces the character on the key (`KP_5` → `'5'`, `KP_Enter` → 13).

Both legacy keysyms and the direct-Unicode form modern non-Latin layouts emit
(`0x01000000 | codepoint`) resolve, from a table built into ntk — nothing on the
keypress path reads the filesystem, so this works the same in an esbuild bundle,
a single-executable build and the browser.

### Layout groups and shortcuts

A layout switch on Linux does not change the keymap. Both layouts are loaded
at once — the map holds `[g1l1, g1l2, g2l1, g2l2, …]` for each key — and
switching moves the *active group*, which arrives in every key event's own
state bits. Nothing is refetched on a switch.

The server puts those bits there only for a client that has used XKB, so
`createClient` does (`XkbUseExtension`). Such a client no longer gets the core
`MappingNotify` when the keyboard is replaced, as when a layout is added or
removed, so ntk selects `XkbNewKeyboardNotify` and `XkbMapNotify` and fetches
the map again on either. With three or four layouts the core map does not
say where the later ones are, so ntk reads those from XKB's own map
(`XkbGetMap`).

The AltGr row (level 3) is not decoded.

Shortcuts should match `ev.baseKeysym`, not `ev.keysym`:

```js
wnd.on('keydown', (ev) => {
  if (ev.buttons & 4 && ev.baseKeysym === 0x7a) undo(); // Ctrl+Z, any layout
});
```

`baseKeysym` stays on group 1 whatever the user is typing, which is how GTK,
Qt and browsers keep `Ctrl+Z` working while a Cyrillic layout is active. Match
on `ev.keysym` instead and the shortcut disappears the moment the user
switches layout.

CapsLock applies only to keys that have a case, so it does not turn the number
row into its shifted symbols — the rule XKB's key types encode, reproduced
here from Unicode case mapping, which covers Cyrillic and Greek as well as
Latin.

> **Not yet: `AltGr` (level 3).** The core keyboard map is ambiguous about it —
> four keysyms on a key are two groups of two levels under `us,ru` and one
> group of four under `us(intl)`, and nothing in the core protocol tells them
> apart. The request that resolves it, `XkbGetMap`, is not implemented in
> node-x11, and guessing would break multi-layout users to half-serve AltGr
> users. Tracked in [#116](https://github.com/sidorares/ntk/issues/116).
