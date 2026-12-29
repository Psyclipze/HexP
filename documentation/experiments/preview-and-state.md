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
window name: `{ x, y, width, height, anchor, maximized }`.

- It is the honeycomb's rectangle and grid anchor, not the window bounds, which
  are only the work area. The anchor restores the same cells.
- Saved when a drag ends, after maximize/restore and after snapping or
  separating. Saving only on `close`, as Zenigma does, misses runs stopped from
  VS Code.
- While maximized, the values to restore to are saved.
- A rectangle with less than 64px on any screen is centred on the primary
  display, keeping its size as far as it fits.
- Coordinates and size must be integers. The anchor may be any finite number,
  because a snapped grid lies between pixels
  ([grouping.md](./grouping.md#fractions-of-a-pixel)).
- Invalid data is reported in the console and the defaults are used.

Not stored: groups. Zenigma offsets a second main window from the first; HexP
cannot open one yet, so that is still to be added.
