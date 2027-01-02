# Buttons, icons, tile hover and the toolbox window

Code: [`ui/renderer.js`](../../ui/renderer.js),
[`ui/index.html`](../../ui/index.html), [`ui/styles.css`](../../ui/styles.css),
[`ui/honeycomb.js`](../../ui/honeycomb.js).

## Window buttons

The main or anchor module has minimize, maximize and close in the last cells
of its top row, with Toolbox and Build to their left on main. Toolbox and
attached modules' Split controls are visible only in build mode; hidden controls
leave plain hexagons in the same positions, with no click or keyboard target.
Other attached modules have no duplicate window controls.
Standalone modules have their own window controls and no Split button.

Hit testing is done by the page from the pointer position (`buttonAt`), not by
CSS: the button's cell is a hexagon, and part of it may be a resize strip. The
hover state is a class set by the page, because CSS `:hover` would include the
strip and the buttons move from under a still pointer.

### Resizing next to the buttons

The position of the close button changed several times:

| Step | Design | Why it changed |
| --- | --- | --- |
| 1 | Close in the top-right corner cell | The corner could not be used to resize. |
| 2 | One cell in from the corner | User wanted it back in the corner. |
| 3 | In the corner, about 7px of its whole border resizes | Only the outside edges should resize. |
| 4 | 7px strip (`BUTTON_BORDER`) only on sides without a neighbouring cell | Current. |

The other buttons use the same test. The strip resizes upwards; on close also to
the right; on the leftmost button, when its left side is exposed in a narrow
window, also to the left.

Elsewhere on the outline, the grab zones are 28px at the sides (they are
zigzags), 20px at top and bottom and 48px at corners.

### Hover colours

Close turns red, the others light up faintly. An opaque red hid the blur, so the
red is translucent.

## Icons

SVG symbols named `name-style` in `index.html`; `ICON_STYLE` picks the style.

| Style | Look | Note |
| --- | --- | --- |
| 1 | Glitch: cyan and magenta offset | First choice |
| 2 | Neon blades | Close icon only |
| 3 | Targeting display | Close icon only |
| 4 | Sliced bands | Readable at real size |
| 5 | Circuit traces with square nodes | **In use** (user's choice); finest detail is hard to see at real size |
| 6 | Slash blades, cyan to magenta | Readable at real size |

Circuit-style icons also exist for options (cog), back, forward, refresh,
toolbox, search and separator. Toolbox, separator (Split) and the circular
Build icon are connected; the other additional tools remain unimplemented.

To compare styles, temporarily place them in extra tiles of the running window;
large preview images alone did not show how they read at real size.

## Tile hover

Requirement: the side of a tile under the cursor is pressed down, like Metro
tiles, and touching tiles go with it. Tiles should later be movable.

Steps taken:

1. Tiles were one SVG path; each became its own element with an identity.
2. `hexMesh` gives adjacent tiles the same corner objects, so moving a corner
   moves every tile touching it and no gaps appear.
3. `hexHoverDepth` presses corners within 60px of the pointer, up to 4px, with a
   cosine falloff. The page eases towards that depth and darkens the fill.

Rules:

- Corners with fewer than three tiles (the outline) stay fixed, so the window
  shape and blur still match.
- The effect does not change hit areas. The blur does not tilt.
- The icon of a button moves down with its tile.

| Problem | Cause | Fix |
| --- | --- | --- |
| The tilt vanished on mouse press | Drag start redraws the layout and creates new corners | Keep corner depths keyed by their position relative to the grid origin across redraws |

## Toolbox window

- The toolbox button opens the toolbox in a second window (400 × 350 by
  default), including its saved attachments and restore layouts; clicking
  again restores and focuses the existing host. It is visible in build mode.
- All windows load the same page, so each gets the same style, buttons and blur.
- A secondary attached toolbox has Split in its corner in build mode; an anchor
  or standalone toolbox has the group's window controls. Drag in build mode to
  join another host.
- The toolbox includes a one-hexagon placeholder tool. It currently creates a
  240 x 240 module; single-cell creation remains open. Its live drag uses the
  real module host and the existing snap path.

## Live palette drag

Pressing the placeholder tool in build mode immediately creates an independent
host centered on the cursor. The toolbox keeps pointer capture and forwards
move/release/cancel events to that host's normal drag lifecycle. The new window
is shown inactive without enabling native mouse passthrough. Pointer capture
in the toolbox routes drag input there; the preview does not take focus.
Its native shape stays confined to its cells, with
shape and blur updated on `honeycomb-drawn`. On release it returns to the normal
host drag policy.

On release, the existing 40px-trigger snap search runs; the new module either
joins an eligible formation or stays where it was dropped as a separate window.
No second module is created at release. Dropping over another module's interior
does not enable overlap placement. The older target-based `placePlaceholder`
API remains for programmatic uses, but is not used by toolbox pointer drags.

Moves and release are accepted while the new renderer is loading. A quick
release completes once the host is ready to show. Pointer cancellation, capture
loss, toolbox-host destruction or leaving build mode removes the unfinished
host. Intentional cancellation during loading is distinguished from a genuine
load failure, which is still logged and cleaned up.

Renderer tests cover start/move/end forwarding, capture loss, cancellation and
build-mode gating. An isolated Electron palette run checks initial position,
cursor following, a free drop, direct snap to main, attached/standalone toolbox
sources, early release/cancellation and build-mode exit. It uses simulated held
mouse input, not physical-mouse interaction or frame capture.

### Keeping the preview off the rest of the screen

The user reported screen-wide coloring when the new module appeared. The
preview inherited ordinary dragging's full-window native region even though
the toolbox, not the preview, owned pointer capture. `GetWindowRgn` confirmed a
1600 x 1000 region in the test area, both at creation and after movement.

Only live palette previews now keep a cell-shaped native region. Apply it on
`honeycomb-drawn`, alongside blur, rather than clipping ahead of the page's
redraw. Native bounds remain fixed; ordinary dragging keeps its existing open
shape. The region returns to normal host handling on release.

The first native screen test did not reproduce the user's coloring, but did
fail the region-size check. After clipping, both checks passed: the region
fits within the 240 x 240 module plus outline allowance, more than 50 samples
outside the module/existing formation change by at most 3 green levels, and
more than five cell centres change by over 6 levels, proving the preview is
visible. However, the user confirmed the grey background persisted.

The first test started the drag through IPC and made the windows always-on-top,
which masked the actual problem. Normal window stacking and held-button input
on the palette reproduce the grey fill: outside samples change by up to 188
green levels, at creation and after movement, despite the correct native region.
Removing `setIgnoreMouseEvents(true)` from preview creation makes both pixel
checks pass. The toolbox already owns pointer capture, so native mouse
passthrough is unnecessary. Keep `showInactive()` and the cell-shaped region.
The regression now uses that normal stacking and pointer path, checking that
the preview does not take focus and the toolbox retains capture.

### Draw notifications after closing

A test run exposed an uncaught "The handle is invalid" in the blur update.
The `honeycomb-drawn` listener could outlive its native window. Detach it when
closing starts and guard against closing/destroyed windows before updating
shape or blur. Palette cancellation and explicit preview closure tests inject
a late draw notification to check that it does not update a destroyed handle.

## Group controls and flipping

On joining, the secondary module's minimize and maximize cells become plain
hexagons and its close cell becomes Split in build mode, otherwise a plain cell.
On splitting, the standalone module
gets its three window controls back. The tile paths and old/new icons animate
through a 360ms flip without changing native hit regions; reduced-motion
settings shorten the animation.

The window regression test checked the single set of group controls, edge
resize, minimize, maximize, close and split with simulated input. The focused
placeholder test checked the running flip animations and that closing a
secondary group leaves main open. The animation's visible appearance and
physical-mouse interaction were subsequently tried by the user, who reported
that the behavior works as intended.

A redraw during host startup initially removed the animated tile paths before
the flip finished. The renderer now carries the elapsed animation time into
replacement paths, without restarting the icon animation. A detached host
receives its transition after it is shown, so the flip does not run while the
window is still hidden.

## Build mode

Build mode is application-wide and starts off on every launch; it is not saved
with the formation. Only main has its toggle, between Toolbox and Minimize.
The circular circuit-style build icon remains visible on both sides of the
flip; the hexagon gains a light green tint when active. Toolbox and Split flip between
plain cells and controls. Hidden controls do not intercept dragging or keyboard
focus. Existing toolbox windows stay open, but their placeholder tool is disabled.

The main process gates snapping, Toolbox opening, placeholder placement, Split
and the programmatic Join API, so stale renderer requests cannot build while
the mode is off. Ordinary movement, resizing, close, minimize and maximize
remain unchanged. New hosts inherit the current mode; switching main updates
all hosts. Native shape and blur geometry are unchanged by the flips.

At minimum width there may be fewer than five cells in main's top row.
Toolbox wraps to the next row instead of losing a control or placing it outside
the shape; Build and the three window controls remain in the top row. The
exposed edge of the leftmost top-row control remains a resize strip.

Renderer tests cover default-hidden controls, ordering, toggling, tint, flip
classes, hidden Split hit testing and narrow layouts. The focused Electron test
checks global mode propagation, blocked build requests and snapping while off,
and successful snapping and separation while on. These checks and all 59 unit
tests pass. The full Electron regression also passes for movement, sizing,
blur, frame stability, close and reopen (with build mode off after restart).
The user reviewed the initial build-mode behavior positively. Retaining the
icon on its active side is checked by renderer and Electron tests; visual review
of that adjustment remains open.
