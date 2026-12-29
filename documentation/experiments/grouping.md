# Grouping windows

Experiments for snapping, moving together, the shared blur and separating. The
plan and its checkboxes are in the
[roadmap](../window-grouping-roadmap.md).

Code: [`electron/main.js`](../../electron/main.js),
[`electron/window-group.js`](../../electron/window-group.js),
[`electron/group-blur.js`](../../electron/group-blur.js),
[`electron/honeycomb-window.js`](../../electron/honeycomb-window.js),
[`native/hex_blur.cpp`](../../native/hex_blur.cpp).

## Design

- Each member stays its own window covering the work area. A group moves their
  honeycombs together. A shared native host was not tried.
- The model (`createWindowGroupModel`) keeps members with an identity, a whole
  grid position `{q, r}` and a group, separate from native windows.
- The main window starts in the group `main`. A window joins when one of the two
  is in a group and the other is on its own, so groups form around the main
  window.

### Coordinate spaces

| Space | Unit | Used for |
| --- | --- | --- |
| Screen | Logical pixels | Areas, cursor, cell centres |
| Window | Logical pixels from the window's top left | Shape, page drawing (`offset`) |
| Blur | Physical pixels of the window (logical × scale factor) | Native clip polygons |
| Grid | Axial `{q, r}` from a chosen origin cell | Snapping and member positions |

`gridToScreen`: x = origin.x + 40 × (q + r/2), y = origin.y + 34.64 × r.
`screenToGrid` is the inverse with cube rounding.

### Fractions of a pixel

A snapped grid usually lies between pixels, as rows are 34.64px apart. The area
stays in whole pixels and the anchor takes the rest (`shift`). `hexCells` allows
0.51px of slack so this does not remove a row or column.

## Snapping

Happens when a dragged window is released. Constant: `SNAP_DISTANCE` = 40px.

### What failed

| Attempt | Result |
| --- | --- |
| Snap the areas' rectangles edge to edge within 32px | Whole cells do not fill their area, so grids were offset, overlapping or apart. Snapping worked only left and right with the tops aligned, and often not at all. |
| Fix the direction asymmetry and "Member already exists" on rejoining | Fixed those two, not the alignment. |
| Lattice search preferring the most shared cell sides | Could slide a window along a side, away from where it was released. |
| Lattice search preferring the nearest place | Zigzag edges can touch and still leave holes: on the left side 3 contacts instead of 12. |

### What works

`findHexSnap`:

1. Try every grid place for the moving window within 40 + 40px of where it was
   released.
2. Reject places where cells would overlap or nothing touches.
3. Apply only if some touching place lies within 40px.
4. Choose the fewest holes (empty cells with at least four occupied neighbours
   from both windows), then the shortest distance.

### Measured in the real app

| Approach from | Smallest distance between cell centres | Touching cell pairs |
| --- | --- | --- |
| Right | 40 (exactly one cell) | 12 |
| Left | 40 | 12 |
| Bottom | 40 | 16 |
| Top | 40 | 14 |

After separating: distance at least 121, no contacts. Rejoining: 12 contacts.

## Moving together

The dragged window moves; after each step `main.js` shifts the other members by
the same amount. A drag from either window moved both by exactly the same
(60, 30) and (-60, -30).

Order matters: the window's own IPC handlers run before those in `main.js`, so
`main.js` sees the updated area, and since drag end saves before snapping,
`save()` is called again after the snap.

Known: the other window sometimes lags slightly. The user finds it tolerable;
not measured.

### A window that stopped repainting

Report: after snapping, moving one window looked as if only the other window's
mask moved while its picture stayed.

Cause: while dragged, a window's shape is the whole work area. Chromium's native
occlusion detection then treated the window underneath as hidden
(`visibilityState: hidden`, `requestAnimationFrame` stopped). Its shape moved
and its page was not repainted.

Fix:

```js
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
```

## Shared blur

Report: the colour behind the two windows looked quite different on the two
sides of the join.

### Finding a test that shows it

| Backdrop behind the windows | Result |
| --- | --- |
| Red/blue straight edge 30px left of the join | Smooth ramp across the join. **This hid the problem** and nearly led to rejecting the idea that the blurs do not blend. |
| Pale background with a large dark circle centred 20px from the join | Looked seamless. |
| Pale background with a large dark circle (radius 110) centred 80px to one side of the join | Hard zigzag step along the join. |

Cause: each window's blur only takes in what is behind its own shape, and
repeats its edge pixels beyond it. Two neighbouring blurs never mix.

Green channel on one row, x counted from the join:

| Setup | Values around the join |
| --- | --- |
| Two separate blurs | 78 at -4, then 33 flat from +4 (the unblurred colour under the tint): a step |
| One window's clip extended, its `setShape` region not | Still a jump: the region cuts the blur too |
| Extended clip and region | 75, 62, 56, 51, 47, 44, 42, 39, 37, 36: smooth |

### Rejected

Giving every window the union of all shapes: the top window would take the
clicks meant for the one below.

### Solution

`shareBlur(members)`:

- The **carrier** is the first member in group order that is neither minimized
  nor maximized. Lenders are the other such members with the same window bounds
  (same display).
- Lenders stop drawing first, so two blurs never lie on top of each other.
- The carrier's blur and shape are its own drawn cells plus the lenders' drawn
  cells. Each controller keeps what its page last drew (`drawn`), so the blur
  never runs ahead of the outlines.
- The carrier must stay below the others, or its larger shape would take their
  clicks. The native `keepBelow` subclasses it and, on `WM_WINDOWPOSCHANGING`,
  raises the others first and places the carrier under them while Windows is
  still raising it. This needs `comctl32.lib`.
- It is recomposed after a redraw, minimize, restore, snap, separate, close and
  focus. On focus the carrier is raised last.

### Measured in the real app

Dark circle 80px beside the join, row y=220, at -30, -2, +2, +6 … +30:

`132, 71, 65, 59, 54, 50, 46, 42, 40, 38`

The same values after snapping, focusing the toolbox, focusing main, moving by
either window, rejoining and restoring from minimized. After separating, closing
or minimizing the carrier, each remaining window blurs only itself, as expected.

Not checked: activating the carrier with a real mouse click (only `focus()` was
used), the lag with the extra work, and the older snapping measurements were not
rerun as one set after this change. The user has confirmed that the blur is
smooth from one window to the other.

## Separating

The separator button (secondary windows):

- leaves the group,
- moves 96px (`SEPARATION_DISTANCE`) away from the rest, along the longer axis,
- cannot snap for 2s (`SEPARATION_GUARD_MS`),
- can be dragged back to join again.

## Closing and focus

- Closing a window removes only that member. The main window used to close the
  toolbox; it no longer does. The app quits when the last window is closed.
- Focusing one member raises the whole group, so the rest do not stay behind
  other applications.

## Current limits

- Minimize, maximize and resize affect one window only.
- A maximized or minimized member, or one on another display, blurs alone.
- Groups are not saved.
- Hover tilt does not cross the join, and edges at the join still resize.
- The outline at the join is drawn by both windows; it may be brighter (not
  measured).
- Snapping happens only on release.
- A main window closed while the toolbox is open cannot be reopened.
- `moveMember`, `moveGroup` and `setMemberLayout` exist in the model and its
  tests but the app does not use them yet.
