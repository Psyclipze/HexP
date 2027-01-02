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
window during ordinary dragging and the honeycomb at rest. Live toolbox
previews keep a honeycomb shape, updated with the drawn cells, because capture
belongs to the toolbox.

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

## Joining modules

Details: [experiments/shared-host.md](./experiments/shared-host.md), and for the
removed version with one window per module,
[experiments/grouping.md](./experiments/grouping.md).

**Works:**

- Attached modules share one native window; cells, shape, blur, controls and hit
  regions come from one layout. A detached module gets its own window.
- Keep the shape open during ordinary host dragging and move the blur on
  `honeycomb-drawn`. Live palette previews instead keep a cell-shaped region.
- `disable-features=CalculateNativeWinOcclusion`, set before Electron is ready.
  While a window is dragged its shape is the whole work area, so Chromium
  thought the window under it was hidden and stopped painting it.
- Snapping on the hex grid (`findHexSnap` in `electron/hex-grid.js`), any side
  and any position, in build mode. It triggers if the windows can touch within 40px. Candidate
  selection balances distance against seam gaps and limits extra travel to
  half a tile; the feel still needs user review.
- Put the placeholder tool in an available cell of the toolbox grid, not in a
  separate palette row; use the hover tooltip for its label. The drawn grid cell
  is the tool's hit area.
- Treat placeholders as edit-only standalone modules: they have no
  minimize/maximize controls, Split detaches them and Close deletes them when
  standalone in build mode. Build-mode exit is blocked until they are attached
  or deleted. Pulse each blocker red three times, including when an open standalone
  placeholder is restored at startup. Animate only the fills with pure red
  with a translucent opacity boost at the peak (10% to 28% by default), not
  opaque fills, red outlines or shadows. Fade back to the configured tint.
  Stagger cells outward from the module centre by up to 240ms to add a ripple
  (automated checks and user quick test pass); see
  [controls](./experiments/controls.md#build-mode).
- An attached placeholder can itself be the formation anchor. Splitting it
  must restore its saved size when maximized and mark a remaining lone
  placeholder standalone; see [controls](./experiments/controls.md#group-controls-and-flipping).
- Keep the 240 x 240 creation size, but use a one-cell resize minimum (40 x 47).
  This makes a tiny placeholder possible without changing the live drag host.
  Validate saved standalone placeholders against this minimum, and cap the
  screen-visibility threshold by the saved size; the usual 64px threshold
  otherwise treats the 40 x 47 cell as off-screen.
- A minimum-sized rectangle alone can still fall between grid cells. Preserve
  an existing visible cell when shrinking, and do not select opposing resize
  edges on a single control cell. Controls start movement after a small drag,
  without activating on release; see [controls](./experiments/controls.md#build-mode).
- Render the toolbox tool's green base tint through tile-hover animation; an
  inline hover fill otherwise overrides its CSS class and removes the green.
- Store button tools with their module, including stable Close/Split identity
  and local grid positions. Right-drag edits inside the owner in build mode.
  Keep native regions unchanged for new button drags; expanding the source region
  caused capture loss in simulated input. Show previews on destination cells
  instead; see [owned tools](./experiments/controls.md#owned-button-tools).
- Reserve saved text-tool cells when laying out the toolbox palette. Detaching
  the toolbox adds controls and can otherwise move palette cells over an input,
  hiding it. Compare grid coordinates, not cell-object identity; see
  [text tools](./experiments/controls.md#text-tools).
- Inset input borders within the flat-sided middle of their cells and keep the
  focus outline inside the input; fixed 24px height and the default outer focus
  outline protruded slightly. See [text tools](./experiments/controls.md#text-tools).
- Mask only grid outlines under input surfaces, not cell fills or native blur;
  synchronize the cutout with resizing and the input's hover movement. A
  mask element must not reuse tool selector attributes. See
  [text tools](./experiments/controls.md#text-tools).
- Input-only compression could leave the moving grid. Merging all tools with
  shared corners then pressed every adjacent input. Keep labeled pairs together
  but attenuate separate tools, limiting their depth difference to preserve the
  input's inset. Pin native-outline groups and reset hover during resize; see
  [text tools](./experiments/controls.md#text-tools).
- Wait for 4px of right-button movement before dragging a tool. A simple click
  opens its context menu instead; custom tools can be removed in build mode,
  while predefined tools are protected. Revalidate on menu selection, not just
  when opening it; see [owned tools](./experiments/controls.md#owned-button-tools).
  The menu is a separate six-cell overlay with Remove at top-right. Include its
  cells in the native region and blur while open; otherwise it is clipped at
  grid edges. New mesh corners have no hover depth, so missing depth must be
  treated as zero to avoid invalid SVG paths. Clip the separate ring shadow
  to the lower grid and cut out the upper cells, so translucent ring cells
  cannot receive one another's shadows. Ring hover presses shared two-cell
  corners, while its outer corners stay fixed. Retain the native menu region
  across redraws until the reverse exit animation finishes. See
  [controls](./experiments/controls.md#owned-button-tools).
- Keeping the fraction of a pixel in the anchor after a snap (rows are 34.64px
  apart), with half a pixel of slack in `hexCells`.
- Searching other eligible hosts, rather than only the main/toolbox pair, lets
  placeholder windows snap to other formations. Keep the main host when it is
  involved; move only the released formation.

**Did not work:**

- One window per module, moved together: one followed the other and a gap opened
  while dragging. Their blurs did not blend, which needed one window to draw the
  others' cells and be kept below them, and maximizing left them overlapping.
- Updating the shape and blur before the page had drawn opened a gap while
  dragging, and answering `honeycomb-drawn` with a new layout redrew without end.
- Snapping the areas' rectangles edge to edge. Whole cells do not fill an area,
  so grids ended up offset, overlapping or apart.
- Preferring the most shared cell sides: it can slide a window along a side.
- Preferring the nearest place: zigzag edges can touch and still leave holes.
- Always preferring the fewest seam gaps: it could move the released module
  nearly two rows even when a touching position was much closer.
- Finding the join by comparing rectangles: snapped grids rarely have rectangles
  that touch. Look at the other module's cells.
- Stopping `backgroundThrottling` and setting `paintWhenInitiallyHidden` for the
  video freeze: the frozen windows belonged to other applications.
- Looking up only the main and toolbox during snap ignored detached placeholder
  hosts, and a drag from an unrelated host could select the wrong pair.
- A stale Split action on the last module tried to calculate an empty group's
  centre and could crash. Check actual membership before splitting and show
  Split only on attached secondary modules or attached placeholder anchors.
- Redrawing the honeycomb during a control flip removed its animated tile
  paths; replacement paths now continue from the same elapsed time.
- Starting a detached host's flip before the host was shown could hide the
  animation; send the transition after showing the host.
- Five main controls did not always fit the minimum-width top row. Wrap
  Toolbox to the next row and preserve the exposed resize strip on Build;
  see [controls](./experiments/controls.md#build-mode).
- Creating a module only on palette release gave nothing to drag. Create its
  real host on press and show it inactive; the toolbox's pointer capture retains
  drag input. See [live palette drag](./experiments/controls.md#live-palette-drag).
- The live palette preview inherited a screen-sized drag region despite not
  owning capture. Keep only this preview cell-shaped and update its shape with
  `honeycomb-drawn`; native region and outside-screen pixel checks pass. The
  first screen test used always-on-top windows and missed the actual coloring; see
  [preview clipping](./experiments/controls.md#keeping-the-preview-off-the-rest-of-the-screen).
- `setIgnoreMouseEvents(true)` on the transparent preview caused grey screen
  fill with normal window stacking. Remove it; toolbox pointer capture already
  routes input. Held-button palette input now reproduces the failure before
  removal and verifies unchanged outside pixels afterward; see
  [preview clipping](./experiments/controls.md#keeping-the-preview-off-the-rest-of-the-screen).
- A queued `honeycomb-drawn` after preview closure used an invalid native handle.
  Detach the listener on `close` and guard closing/destroyed windows; see
  [late draw notifications](./experiments/controls.md#draw-notifications-after-closing).
- Cancelling before the renderer loaded caused an expected `ERR_FAILED`.
  Track intentional cancellation explicitly; keep logging genuine load errors
  and remove unfinished model/native hosts.

**Not built or verified:** splitting off a multi-module subgroup, preserving
focus or richer live content through host transitions, rendering/persisting
tile holes and overlap, cross-display hosting, and taskbar/Alt+Tab behavior.
Current text/placeholder contents and secondary groups are saved and reopened;
do not confuse that with richer browser-state preservation.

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
to go back to (`maximize` in `electron/main.js`). Also include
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

Saving only main's group, or replacing all saved groups with currently open
hosts, lost closed toolbox attachments. Save a host before removing its modules,
retain closed groups, and replace membership for live modules. Details:
[saved formations](./experiments/preview-and-state.md#saved-formations).

Remembered groups alone do not distinguish open windows from previously closed
ones. A separate open-host snapshot at main close/normal quit restores just the
active session, without reopening every historical group.

## Testing the window

Details: [experiments/testing.md](./experiments/testing.md).

On 2027-01-02 the user accepted the latest placeholder, warning, owned-button,
context-menu and saved-tool checklist in a quick manual test. No visible drag
artifacts were reported. This closes basic visual/physical checks, not exhaustive
directions, focus, frame sequences, taskbar, multi-display or packaging checks.

A temporary Electron script can import `electron/main.js`, replace
`screen.getCursorScreenPoint` inside `app.whenReady`, and drive drags with
`webContents.sendInputEvent`. To see flicker, record the screen with
`desktopCapturer` and `getUserMedia` and compare frames; a single screenshot
misses it.

- Put a topmost test window behind the app and keep only that area of each
  capture, so nothing private is saved. Ignore its border when comparing.
- The real mouse can disturb a run. Log the received events and rerun before
  believing an odd result.
- A later native hit-test run returned the test backdrop at every sampled cell
  even though the host region contained a sampled centre. The host reported
  focused but not always-on-top after the test requested topmost stacking;
  the cause is unconfirmed. See [testing](./experiments/testing.md).
- Do not call `setBounds` on the app's window from the script: the app is not told
  and draws in the wrong place until the next update.
- A striped test page needs `min-height: 100vh` on the body, or it renders white.
- Blur cannot be judged over a plain colour. Over stripes it sometimes kept the
  previous background after a swap, with a small window as well.
- Thin outlines are unreliable to detect in captured video. Counting changed
  pixels between frames worked better.
