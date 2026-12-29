# Buttons, icons, tile hover and the toolbox window

Code: [`ui/renderer.js`](../../ui/renderer.js),
[`ui/index.html`](../../ui/index.html), [`ui/styles.css`](../../ui/styles.css),
[`ui/honeycomb.js`](../../ui/honeycomb.js).

## Window buttons

The last cells of the top row hold, from left to right: toolbox (main window) or
separator (other windows), minimize, maximize, close.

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
toolbox, search and separator. Only toolbox and separator are connected.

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

- The toolbox button opens a second honeycomb window (400 × 350 by default)
  named `toolbox`; clicking again restores and focuses the existing one.
- Both windows load the same page with `?window=<name>`, so any new window gets
  the same style, buttons, saving and blur.
- Secondary windows show the separator icon where the main window has the
  toolbox button ([grouping.md](./grouping.md#separating)).
- The toolbox has no content yet.
