# Window shape, moving, resizing and maximizing

Code: [`ui/honeycomb.js`](../../ui/honeycomb.js),
[`electron/main.js`](../../electron/main.js),
[`ui/renderer.js`](../../ui/renderer.js).

## Grid

- Pointy-top hexagons, `HEX_WIDTH` = 40px, radius 40/√3, rows 34.64px apart,
  every other row shifted by 20px.
- `hexCells` returns the whole cells that fit in an area, or with `partial` all
  that reach into it.
- The anchor is where the grid starts relative to the area. Changing it together
  with the area keeps existing cells still on screen.
- The same module is used by the main process (shape, blur) and the page
  (outlines), so they cannot drift apart.
- Grid/screen conversion and axial rounding helpers are also shared from
  `ui/honeycomb.js`, re-exported by `electron/hex-grid.js`. Owned tools use
  module-local axial positions rather than host-window coordinates.

## Shape

`setShape` takes rectangles only, so `hexShape` makes one-pixel-high strips.

| Problem | Cause | Fix |
| --- | --- | --- |
| Holes in the shape | Neighbouring rows overlap, and spans were merged in the order found | Sort the spans of a strip before merging |
| Outer half of the outline cut off, visible as a blink when the shape was opened and closed | Shape exactly as large as the cells | 1px to spare on every side |

The shape limits clicks, what the page shows, and the composition blur.

### Other applications stopped painting

Report: while a HexP window was dragged, the picture of a video in a browser
stood still, with the sound going on. Mostly when dragging the toolbox first.

Cause: Chromium stops painting windows it believes are covered. Its check
(`IsWindowVisibleAndFullyOpaque` in `ui/gfx/win/hwnd_util.cc`) cannot see that a
window is see-through; it skips windows whose region is not a single rectangle.
HexP's region is the whole work area while dragging and while maximized, so a
browser behind it counted as hidden. At rest the hexagon outline saved it. The
check runs again when windows or the focus change, which fits the toolbox
showing it first.

Fix: `notched` removes the bottom right pixel from every region.

Measured with a second Electron process behind HexP logging its own
`document.visibilityState`:

| State | Before | After |
| --- | --- | --- |
| At rest | visible | visible |
| Dragging main | **hidden** | visible |
| Dragging the toolbox | not measured | visible |
| Maximized | not measured | visible |

The user confirmed on 2027-01-01 that videos no longer freeze.

## Moving and resizing

### Current solution

The window always covers the display's work area and never changes bounds during
a drag. Only the honeycomb's rectangle (`area`) inside it changes. Outside the
shape the window is invisible and click-through.

- During ordinary dragging, the shape is the whole window, so a honeycomb the
  page has not redrawn yet is not clipped.
- Live toolbox previews do not own capture; their shape stays honeycomb-shaped
  and updates with the drawn cells. See
  [preview clipping](./controls.md#keeping-the-preview-off-the-rest-of-the-screen).
- Owned button tools move inside their module with right-button input in build
  mode; they do not move the formation or change native bounds, shape or blur.
  A stationary right-click opens a menu instead. Button palette previews appear
  on existing destination cells and create no preview window.
- At rest, the shape is the honeycomb.
- The tint is the fill of the cell paths, not the page background.
- The page reports pointer events; the main process reads
  `screen.getCursorScreenPoint()` and applies the difference to the area.
- The cursor is clamped to the work area, so the grabbed spot stays on screen.
- Resizing adds/removes fixed-size cells; joined edges use whole-grid steps.
  Ordinary module minimum size is 200 x 150. Placeholders can shrink to
  40 x 47 (one cell), then grow again from any edge.

### Flicker

This took three attempts.

| # | Approach | Measured result |
| --- | --- | --- |
| 1 | `setBounds` on every pointer move | Resizing from the top or bottom flickered: the old picture appears at the new position until the page repaints. A top-edge drag showed over 20 direction reversals; left was the same but less visible; right and bottom were fine. |
| 2 | Enlarge the window when the drag starts, shrink it when it ends | No reversals during the drag, but one hard blink (1–2 frames) at press and at release, mainly from the top and left. |
| 3 | Window always covers the work area | Pressing and releasing without moving changes no pixels. No jumps from top, left or bottom-right (simulated drags). |

Attempt 3 also needed the 1px spare in the shape (above).

Side effect: taskbar and Alt+Tab pictures showed a mostly empty screen, see
[preview-and-state.md](./preview-and-state.md#taskbar-thumbnail).

Native resizing is not an option: Electron does not support it for transparent
windows.
The user quickly checked current dragging for visible flicker, grey fill and
lost blur on 2027-01-02 and reported it working. This is visual smoke-test
acceptance, not a new frame-sequence measurement.

## Maximizing

Windows' own maximize does nothing useful, as the window already covers the work
area.

1. First version: as many whole tiles as fit. The zigzag edge left gaps.
2. Changed on request: the area becomes the work area and cells that only partly
   reach into it are included (`partial`), so it is a full rectangle without the
   taskbar.

- `cornerAnchor` puts a whole cell exactly in the top-right corner for the
  default close button. Moved tools keep saved module-local positions, and
  default controls use whole visible cells rather than clipped edge cells.
- The earlier area and anchor are kept in `restore` and saved, so a window
  closed while maximized opens maximized and can still be restored.
- Dragging a maximized window restores the old size with the grabbed spot under
  the cursor. Dragging an edge resizes from the maximized size. Pressing without
  moving keeps it maximized.
- A `display-metrics-changed` event fills the display again.

Limits:

- The close button is still a hexagon, so the very corner pixel of the screen
  misses it and starts a resize.
- About 3,300 tiles are drawn; speed has not been measured.
