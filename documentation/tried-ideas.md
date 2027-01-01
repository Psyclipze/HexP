# Tried ideas

Problems met while building the window: what failed and what works. Read the
matching section before changing the window, blur, dragging or hit areas. This
is the short version; measurements and causes are in
[experiments/](./experiments/), and the requirements in
[README.md](./README.md).

## Blur behind a window that is not a rectangle

Details: [experiments/blur.md](./experiments/blur.md).

**Works:** a native module (`native/hex_blur.cpp`) that puts a
Windows.UI.Composition host backdrop brush behind the page and clips it with a
path geometry. It needs a `transparent: true` window and
`DWMWA_USE_HOSTBACKDROPBRUSH`. It also stays on when the window loses focus.
Building it needs Visual Studio Build Tools and a Windows SDK.

**Did not work for hexagons:**

- Electron `backgroundMaterial: "acrylic"`. Fine for a rectangle, and needs no
  SDK, but it fills the whole rectangle. Keeping it on without focus also needed
  an extra `WM_NCACTIVATE` call through `koffi`.
- `window.setShape` to cut the acrylic. It clips the page and clicks, not the
  acrylic. (It does cut the native module's blur.)
- `SetWindowCompositionAttribute` blur (accent states 3 and 4). It ignores the
  window region too.

## Window shape

Details: [experiments/window.md](./experiments/window.md).

- `setShape` takes rectangles, so the shape is one-pixel-high strips.
- Neighbouring rows of hexagons overlap. Sort the spans in a strip before merging
  them, or the shape gets holes.
- Keep 1px to spare around the cells. An exact shape cuts off the outer half of
  the outline, which shows as a blink when the shape is opened and closed again.
- The region must never be a plain rectangle (`notched` leaves out one pixel).
  Chrome, Edge and Firefox take such a window as opaque, even though it is
  see-through, and stop painting what is under it: videos froze while HexP was
  dragged or maximized. Regions with a more complex outline are ignored by them.
  [Details](./experiments/window.md#other-applications-stopped-painting).

## Moving and resizing

**Works:** the window always covers the display's work area and never changes
bounds during a drag. Only the honeycomb's rectangle inside it changes. The tint
is the fill of the cell path, not the page background. `setShape` is the full
window while dragging and the honeycomb at rest.

**Did not work:**

- Native resizing: not available for transparent Electron windows. Dragging is
  done with pointer events and IPC, using `screen.getCursorScreenPoint()`.
- `setBounds` on every pointer move: resizing from the top or bottom flickered,
  because the old contents are shown at the new window position until the page
  repaints.
- Enlarging the window when a drag starts and shrinking it when it ends: smooth
  during the drag, but one hard blink at each end.

**Also needed:** the blur is updated when the page sends `honeycomb-drawn`, so it
is not ahead of the outlines. Resizing moves the grid's anchor so existing cells
stay put on screen.

## Grouping windows (in progress)

Details: [experiments/grouping.md](./experiments/grouping.md).

The current implementation uses one window per member, each covering the work
area; a group moves their honeycombs together. A separate shared-host prototype
now hosts a main area and toolbox together; it is not integrated into the
current app. See [shared-host experiments](./experiments/shared-host.md) and the
[roadmap](./hybrid-hosting-roadmap.md). Results below are for separate windows,
not proof of attach/detach between hosts.

**Works:**

- `disable-features=CalculateNativeWinOcclusion`. While a window is dragged its
  shape is the whole work area, so Chromium thought the window under it was
  hidden and stopped painting it: its shape moved but its picture stayed.
- Snapping on the hex grid (`findHexSnap` in `electron/window-group.js`), any
  side and any position. It triggers if the windows can touch within 40px, then
  may go a tile further to leave no holes in the seam.
- Keeping the fraction of a pixel in the anchor after a snap (rows are 34.64px
  apart), with half a pixel of slack in `hexCells`.
- Raising the whole group when one member gets focus.
- One blur for the group (`electron/group-blur.js`). A window's blur only takes
  in what is behind its own shape, so two blurs do not blend where they meet.
  The lowest member (carrier) adds the others' drawn cells to its blur and
  shape, and `keepBelow` in the native module keeps it under them while Windows
  raises it. Compare with a large dark circle behind one side of the seam; a
  straight colour edge or stripes hide the difference.
- Resizing a formation: an edge with a member beyond it moves in whole grid
  steps (40px, or two rows) and the member moves by the same, worked out from
  where the drag started.

**Not solved:** maximizing a formation. The other member is docked at its side
of the screen, on the main window's grid, and the main window leaves its cells
out. The user still sees the toolbox overlapping the main window.
[What is known](./experiments/grouping.md#not-solved-overlap-when-maximized).

**Did not work:**

- Moving the other member by the pixels the edge was dragged: cells only come and
  go in whole steps, so the join drifted.
- Finding the join by comparing the windows' rectangles: snapped grids rarely
  have rectangles that touch. Look at the other member's cells.
- Stopping `backgroundThrottling` and setting `paintWhenInitiallyHidden` for
  the video freeze: the frozen windows belonged to other applications.
- Floating the other member over the maximized main window: tiles overlapped.

- Giving only the blur's clip the other window's cells: the window shape from
  `setShape` also cuts the blur, so it needs them too.
- Snapping the areas' rectangles edge to edge. Whole cells do not fill an area,
  so grids ended up offset, overlapping or apart.
- Preferring the most shared cell sides: it can slide a window along a side.
- Preferring the nearest place: zigzag edges can touch and still leave holes.

**Not checked yet:** flicker in frame sequences, several displays and display
scaling.

## Shared-host prototype (in progress)

Details: [experiments/shared-host.md](./experiments/shared-host.md).

**Works in the separate prototype:** the main area and toolbox share one native
host; their cells, shape, blur, controls, and hit regions use a common layout.
Input on either side, exposed resize edges, split/rejoin with live text
preserved, movement, resizing, maximize and restore, patterned blur, and the
outline at the join passed automated Windows/Electron checks, as did the
recorded transition frames. See [shared-host experiments](./experiments/shared-host.md).

**Failed:** updating the shape and blur before the page had drawn opened a gap
while dragging, and answering `honeycomb-drawn` with a new layout redrew
without end. Keep the shape open while dragging and move the blur on
`honeycomb-drawn`, as the separate-window app does.

**Not built or verified:** detaching a multi-module formation, preserving focus
through host transitions, saving module contents, cross-display hosting, and
taskbar/Alt+Tab behavior with multiple modules. The normal app is still the
separate-window implementation.

Dragging keeps the cursor inside the work area, so a test's simulated cursor
has to start inside its test region, or moves come out wrong.

## Close button in the corner cell

Details: [experiments/controls.md](./experiments/controls.md).

**Works:** the page decides between pressing and resizing from the pointer position
(`buttonAt` in `ui/renderer.js`, used by the window buttons). Only a strip
along the sides with no neighbouring cell resizes. The hover colour is a class set
by the page, because CSS `:hover` would include the resize strip.

The toolbox and separator buttons use the same hit testing. When the leftmost
button reaches the edge of a narrow window, its exposed left side also starts a
left-edge resize.

**Changed on request:**

- Button one cell in from the corner, leaving the corner free for resizing.
- A resize border all around the cell. Only the outside edges should resize.

## Tile hover

The tile paths share corner positions for the hover animation, so touching edges
stay together. Outside corners remain fixed to keep the window shape and native
blur aligned; the animation does not change hit areas. The individual outline
paths use opacity on their group, so shared edges do not become brighter.
Keep corner depths relative to the grid origin across layout redraws, including
drag-start, or the tilt disappears when a drag begins.

## Maximizing

Windows' own maximize does nothing useful here, since the window already covers the
work area. **Works:** grow the honeycomb to the work area and keep the earlier area and anchor
to go back to (`toggle-maximize` in `electron/honeycomb-window.js`). Also include
the cells that only partly reach into the area, so it becomes a full rectangle.

## Taskbar thumbnail

Details: [experiments/preview-and-state.md](./experiments/preview-and-state.md).

Because the window covers the work area, its thumbnail was mostly grey with a small
honeycomb in it.

- `window.setThumbnailClip` (built into Electron): the call succeeded, but the user
  still saw a lot of empty space.
- **Works:** iconic bitmaps. Set `DWMWA_FORCE_ICONIC_REPRESENTATION` and
  `DWMWA_HAS_ICONIC_BITMAP`, then answer `WM_DWMSENDICONICTHUMBNAIL` and
  `WM_DWMSENDICONICLIVEPREVIEWBITMAP` (`electron/window-preview.js`). The pictures
  come from `capturePage`, kept from the last redraw for when the window is minimized.
- A thumbnail larger than Windows allows fails with "The parameter is incorrect".
  This can be tested without hovering by posting `0x0323` to the window, with
  lParam = width * 65536 + height (a small size such as 100 x 60).

## Remembering position and size

**Works:** save the honeycomb's rectangle and grid anchor (not the window bounds,
which are just the work area) when a drag ends, keyed by window name.

Saving only on window `close`, as Zenigma does, misses runs stopped from VS Code.
In test scripts, point `app.setPath("userData", ...)` at a temporary folder so the
real saved state is not overwritten.

## Testing the window

Details: [experiments/testing.md](./experiments/testing.md).

A temporary Electron script can import `electron/main.js`, replace
`screen.getCursorScreenPoint` inside `app.whenReady`, and drive drags with
`webContents.sendInputEvent`. To see flicker, record the screen with
`desktopCapturer` and `getUserMedia` and compare frames; a single screenshot
misses it.

- Put a topmost test window behind the app and keep only that area of each
  capture, so nothing private is saved. Ignore its border when comparing.
- The real mouse can disturb a run. Log the received events and rerun before
  believing an odd result.
- Do not call `setBounds` on the app's window from the script: the app is not told
  and draws in the wrong place until the next update.
- A striped test page needs `min-height: 100vh` on the body, or it renders white.
- Blur cannot be judged over a plain colour. Over stripes it sometimes kept the
  previous background after a swap, with a small window as well.
- Thin outlines are unreliable to detect in captured video. Counting changed
  pixels between frames worked better.
