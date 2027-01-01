# Grouping windows

Experiments for snapping, moving together, the shared blur and separating. The
new hybrid plan and its checkboxes are in the
[roadmap](../hybrid-hosting-roadmap.md). The experiments below describe the
current separate-window implementation, not a verified shared-host prototype.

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

`main.js` receives the drag events and calls the dragged window's controller
before moving the others. Drag end saves before snapping, so `save()` is called
again after the snap.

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

This only covers HexP's own windows. Other applications had the same problem,
see [window.md](./window.md#other-applications-stopped-painting). Setting
`backgroundThrottling: false` and `paintWhenInitiallyHidden` was tried for that
and removed again.

## Resizing a formation

Report: after resizing the main window while joined, the join no longer lined up.

Cause: the main window's cells stay put and come and go in whole steps, but the
other window was moved by the pixels the edge had been dragged.

Solution (`resizeRules`, `followResize`):

- Only the main window is resized. Dragging an outer edge of another member
  resizes the main window too; the member keeps its size.
- An edge with a member beyond it moves in steps of 40px sideways, or two rows
  (69.28px) up and down, which keeps the shape of that side. Other edges resize
  as before.
- The member moves by the same, calculated from where the drag started so that
  nothing adds up. If the main window no longer reaches it, it slides along the
  join by whole steps.
- A step that would push the member off the screen is not taken.
- The edge at the join is not a resize edge: the page is told the other
  members' cells and looks for one beyond the pointer.

The user confirmed on 2027-01-01 that the join stays aligned.

## Maximizing a formation

Chosen by the user: the other window keeps its size and docks at the screen edge
on its side, and the main window fills the rest.

- `dockOffset` puts the member on the maximized main window's grid, against that
  edge. The main window draws all cells that reach into the screen except those
  the member covers, so there are neither gaps nor overlaps. On top, it stays
  clear of the main window's buttons.
- One blur still serves both, so maximized windows can be carriers.
- Maximize on either member does the same. Restoring puts back the earlier
  cells exactly.
- Dragging either member restores the formation; the dragged one stays under the
  cursor.
- The earlier layouts are what is saved, with the main window marked maximized.

### Not solved: overlap when maximized

Report (2027-01-01): maximizing maximizes the main window, and the toolbox
window then overlaps it.

Not reproduced or investigated. The script found no shared cells for a joined
pair maximized through the same calls the buttons make, so either of these may
be what was seen; neither is confirmed:

- The pair was joined and docked as above. A screenshot of that shows one
  unbroken full-screen honeycomb with no visible edge around the toolbox, only
  its buttons, which can read as a window lying on top.
- The toolbox was not joined. Snapping skips maximized windows, so a toolbox
  opened or dragged over a maximized main window simply lies on it.

Find out which it was before changing the layout.

## Checked in the app

`e2e/grouping.mjs` on 2027-01-01, all passing. After each resize the closest
cells of the two windows are exactly 40px apart and the number of touching pairs
is unchanged. Maximized, the two windows' cells add up to the cells of the full
screen. Windows hit testing gives each side of the join its own window.

This compares cell positions, not how the result looks: it passed although the
user sees an overlap when maximized.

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

- The **carrier** is the first member in group order that is not minimized.
  Lenders are the other such members with the same window bounds (same
  display).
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

## Closing, minimizing and focus

- Closing a secondary window removes only that member.
- Closing the main window ends the app: at least one main window has to be open
  (chosen by the user, before it closed only itself). The group is saved first,
  so it reopens as it was.
- Minimizing or restoring one member does the same to the others, whether from a
  button or the taskbar.
- Focusing one member raises the whole group, so the rest do not stay behind
  other applications.

## Reopening

The saved group is opened at start. If its screen is gone, the main window is
placed anew and the others move by the same amount.

## Current limits

- Maximizing: the toolbox overlaps the main window
  ([not solved](#not-solved-overlap-when-maximized)).
- A member on another display blurs alone.
- Hover tilt does not cross the join.
- The outline at the join is drawn by both windows and is slightly brighter:
  112 against 104 inside a window, over a fill of 74 (green channel).
- Snapping happens only on release.
- Ending both windows from outside at once, such as "Close all windows" on the
  taskbar, may reach the toolbox first, which then leaves the saved group. Not
  tested.
- Groups of more than two windows are not designed or tested.
- `moveGroup` and `setMemberLayout` exist in the model and its tests but the app
  does not use them yet.
