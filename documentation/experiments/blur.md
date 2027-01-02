# Blur behind the window

Experiments for the blur of a single window. The blur of the removed grouped
windows is in [grouping.md](./grouping.md#shared-blur).

Code: [`native/hex_blur.cpp`](../../native/hex_blur.cpp),
[`binding.gyp`](../../binding.gyp),
[`electron/main.js`](../../electron/main.js).

## Current solution

- The window is created with `transparent: true` and no frame.
- `DwmSetWindowAttribute(DWMWA_USE_HOSTBACKDROPBRUSH)` lets it sample what is
  behind it.
- A `DesktopWindowTarget` (not topmost, so it lies behind the page) holds a
  sprite visual with `CreateHostBackdropBrush()`.
- The visual is clipped with a geometric clip made from a Direct2D path: one
  polygon per cell, in physical pixels, with winding fill so that adjacent cells
  form one area.
- The tint is not part of the blur. The page fills the cell paths with
  `--window-tint` ([`ui/styles.css`](../../ui/styles.css)).
- The blur strength is fixed by Windows.
- The compositor needs a `DispatcherQueue` on the calling thread.
- The page sends `honeycomb-drawn` after painting, and only then is the blur
  updated, so it does not run ahead of the outlines.

Requirements: Windows 11 with *Transparency effects* on; building needs Visual
Studio Build Tools and a Windows SDK ([frameworks.md](../frameworks.md)).

## First approach: Electron's acrylic

The first version used `backgroundMaterial: "acrylic"`. It needs no SDK and no
C++.

| Observation | Consequence |
| --- | --- |
| Windows turns acrylic solid grey when the window loses focus. | A `WM_NCACTIVATE` call through the `koffi` package kept it drawn as active. This is a workaround a Windows update could break. |
| It always fills the whole rectangle. | Fine for a rectangle, useless for a honeycomb. |

## Trying to cut a ready-made blur to hexagons

| Attempt | Result |
| --- | --- |
| Acrylic with `window.setShape` | Clips the page and the clicks. The acrylic still fills the rectangle. |
| `SetWindowCompositionAttribute`, accent states 3 and 4 | Ignores the window region too. |
| Native host backdrop brush with a geometric clip | Works. `koffi` and the workaround were removed. |

Cost of the change: a see-through window cannot be resized or maximized by
Windows, so the app does both itself ([window.md](./window.md)).

### `setShape` and the composition blur

`setShape` does **not** cut the acrylic material, but it **does** cut the
composition blur of the native module. This was found while grouping windows:
giving only the clip the neighbour's cells was not enough
([grouping.md](./grouping.md#shared-blur)).

Live toolbox previews keep this native shape confined to their cells, with
shape and blur updates synchronized on `honeycomb-drawn`. Do not enable native
mouse passthrough on them: it caused grey screen fill under normal stacking,
even with the correct shape. Remove the draw listener when closing starts
so queued notifications cannot update an invalid native handle. See
[preview clipping](./controls.md#keeping-the-preview-off-the-rest-of-the-screen).

Placeholder alerts animate only the page's cell fills, not this native blur:
three pure-red pulses with a translucent opacity boost (10% to 28% by default)
return to the configured tint. Button-tool movement and destination previews
also leave native blur and regions unchanged. The user accepted the warning
and reported no lost blur or grey fill in the quick checklist test on
2027-01-02; this is not an additional native pixel measurement.

## Things that look like bugs

- A blur cannot be judged over a plain colour; use a pattern behind it.
- Over stripes, the blur sometimes kept the previous background after the
  stripes were swapped. A small ordinary-sized window did the same, so it is not
  caused by the window covering the screen. It has not been reported in normal
  use.
- Screen captures made with `capturePage` do not contain the blur. Use
  `desktopCapturer` ([testing.md](./testing.md)).
