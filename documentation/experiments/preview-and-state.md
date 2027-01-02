# Taskbar thumbnail and saved state

Code: [`electron/window-preview.js`](../../electron/window-preview.js),
[`electron/window-state.js`](../../electron/window-state.js),
[`native/hex_blur.cpp`](../../native/hex_blur.cpp).

## Taskbar thumbnail

Because the window covers the work area, its thumbnail was mostly grey with a
small honeycomb in it.

| Attempt | Result |
| --- | --- |
| `window.setThumbnailClip` (built into Electron) | The call succeeded and got the right rectangle, but the user still saw much empty space around the window. |
| Own iconic bitmaps | Works. |

### How the own pictures work

- `DWMWA_FORCE_ICONIC_REPRESENTATION` and `DWMWA_HAS_ICONIC_BITMAP` make
  Windows ask the window for pictures.
- `WM_DWMSENDICONICTHUMBNAIL` (`0x0323`) wants the honeycomb, scaled to the
  maximum size in `lParam`. `WM_DWMSENDICONICLIVEPREVIEWBITMAP` (`0x0326`) wants
  the window, shown where it is on screen.
- Pictures come from `capturePage`, 150ms after the last redraw, and are kept
  for when the window is minimized (a minimized window cannot be captured).
- The blur cannot be captured, so a dark colour is put behind the cells.
- Pixels are premultiplied BGRA.

### Testing it without hovering

Post `0x0323` to the window with lParam = width * 65536 + height, for example
100 × 60. A size larger than Windows allows fails with "The parameter is
incorrect".

## Saved position and size

Stored in `window-state.json` in Electron's `userData` folder, one entry per
module name: `{ x, y, width, height, anchor, maximized, content }`. Content
includes text/placeholder state and owned button tools with local grid positions.

- It is the honeycomb's rectangle and grid anchor, not the window bounds, which
  are only the work area. The anchor restores the same cells.
- Saved when a drag ends, after maximize/restore and after snapping or
  separating. Saving only on `close`, as Zenigma does, misses runs stopped from
  VS Code.
- While maximized, the values to restore to are saved.
- A rectangle with less than 64px on any screen is centred on the primary
  display, keeping its size as far as it fits. For a smaller module, cap that
  visibility threshold by its own width/height so a one-cell placeholder is not
  needlessly recentered.
- Coordinates and size must be integers. The anchor may be any finite number,
  because a snapped grid lies between pixels
  ([grouping.md](./grouping.md#fractions-of-a-pixel)).
- Invalid data is reported in the console and the defaults are used.

## Saved formations

`__groups` stores each host's membership and per-module layouts, anchors,
contents (including owned tools) and maximized/restore state. Main's group is always opened at startup.
This preserves the current rectangle-derived shape. Tile definitions, holes,
layer order and overlap permissions are not yet serialized; their model support
is not evidence that a future custom tile-based shape will reopen unchanged.
Opening Toolbox restores its saved group in one host, preserving the original
anchor even when the requested module was not the anchor. Future named-module
entry points can reuse `savedHostModules` and `openModule`.

Previously only groups containing main were saved, and saving live hosts
replaced the whole group list. This both omitted independent toolbox groups
and erased a group after its window closed. Now a secondary host is saved before
removing its modules on close. Subsequent saves retain groups whose members are
all closed, and replace groups containing any currently open member. Thus
splitting, joining or removing a member updates membership instead of reviving
an obsolete group. A group close preserves the whole group; an explicit
per-module removal still removes that member.

Repeated open requests focus the existing host rather than creating duplicate
modules. A saved member already open in another host is reported as an error
rather than silently transferred. Offscreen groups follow their anchor when it
is recentered. Standalone placeholders have no named reopen control.

`__openHosts` separately records the anchor of every host still open when main
closes or the application quits normally. Startup restores those hosts in
addition to main, including independent groups, standalone placeholders and
maximized/restore layouts. Groups closed earlier remain remembered but are not
part of that open-host snapshot. Routine layout saves preserve the snapshot
rather than replacing it with a partially started or closing application.
Old files without `__openHosts` keep the previous main-only startup behavior.
Invalid snapshots or missing layouts are reported; duplicate hosts are prevented.

Unit tests cover reopening through either member, retaining closed groups
across later saves, replacing membership on split/join, contents, maximized
layouts and missing displays. The focused Electron test checks a toolbox with a
placeholder attached: close/reopen after moving main, repeated requests,
maximized close/reopen and restore, and reopening through the Toolbox button in
a second app process. It uses isolated user data and no screen capture.
After a separate palette-test process, the saved-session fixture runs three
processes: the second closes main with a maximized
toolbox group and standalone placeholder still open, and the third verifies
that all three hosts reopen with their contents and restore layouts. Build mode
starts off unless an open standalone placeholder is restored; that starts the
app in build mode with a three-pulse warning.

Owned button positions and removals save immediately with module content, not
only at shutdown. Current tools are taken from the live module even while its
saved geometry comes from a maximized restore layout. The
[button-tool regression](../../e2e/button-tools.mjs) verifies saved positions,
Split/Close identity and removal across restart. On 2027-01-02 the user also
quickly checked restart, Split/Join, maximize/restore and tool removals, and
reported them working. Truly interrupted writes/runs remain untested.

Zenigma offsets a second main window from the first; HexP cannot open one yet.
