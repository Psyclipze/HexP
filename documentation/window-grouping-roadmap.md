# Window grouping roadmap

Status: in progress. Moving, snapping, separating, resizing, minimizing and
reopening work. Maximizing a joined pair does not yet: the toolbox overlaps the
main window (see [noticed issues](#noticed-issues)). Work through the stages in order, review the
result and run the listed checks before proceeding. The first target is the main
window and toolbox; keep the design usable for individual tiles and tile groups
later, but do not implement tile movement as part of this work.

A ticked box means built and checked. An open box is not built, or not yet
verified; the note says which. "Checked in the app" means the
[end-to-end script](../e2e/grouping.mjs), which drives the real windows with a
simulated cursor, not a hand on the mouse. The user tried it by hand on
2027-01-01: the two earlier issues are fixed, maximizing is not right, and the
rest seems good. Measurements are in
[experiments/grouping.md](./experiments/grouping.md).

| Stage | State |
| --- | --- |
| 0. Prototype rendering | Mostly done |
| 1. Shared model | Done for what is used |
| 2. Geometry and rendering | Mostly done: hover tilt, outline at the join and scaling are open |
| 3. Snap and separate | Mostly done |
| 4. Group actions | Done |
| 5. Resize, maximize, restore | Partly: maximizing a joined pair is not solved; minimum sizes, some corners and other displays are open |
| 6. Save and reopen | Done |
| 7. End-to-end validation | Partly |

## Intended behavior

- [x] Moving two windows close enough makes their hexagonal grids snap
  together, forming one window or at least looking and behaving like one. Tiles
  must align without unintended overlaps or gaps.
- [x] Joined windows move together.
- [x] Joined windows minimize and restore together.
- [ ] Resizing and maximizing operate on the formation; for now, resize the main
  window's region rather than changing the other window's size. Restore the
  earlier formation after maximizing. *(Resizing works; maximizing does not
  yet.)*
- [x] Closing a joined secondary window closes only that window and separates it
  from the others.
- [x] One main window is always open: closing the last one closes every window
  and ends the app. A joined group is kept and reopens on the next start.
- [x] The separator button detaches its window and moves it slightly away. It
  must not immediately snap back without a deliberate new attempt.
- [x] Remember groups and their member layouts. Opening any window that is still
  a member of a saved group opens the whole group. Closing or separating a
  member updates the saved membership.
- [x] Windows retain their own identities and contents. Snapping and detaching
  must not silently discard or duplicate them.

### Open questions

- [x] Snap distance and timing: 40px, on release.
- [x] Maximized formation: the other window keeps its size and docks at the
  screen edge on its side; the main window fills the rest, without overlap.
  *(Decided, not working yet.)*
- [x] Closing the main window: it ends the app (see above).
- [ ] What happens to the remaining members if a future group contains more than
  two windows.

## Current state

- [`electron/window-group.js`](../electron/window-group.js) has the group model,
  the snap search, and how members follow a resize or dock on maximize.
- [`electron/group-blur.js`](../electron/group-blur.js) shares one blur between
  members.
- [`electron/main.js`](../electron/main.js) snaps, separates, and routes drags,
  resizing, maximizing, minimizing and saving through the group.
- [`electron/honeycomb-window.js`](../electron/honeycomb-window.js) manages one
  window's area, drag, resize, maximize, shape and blur.
- [`electron/window-state.js`](../electron/window-state.js) saves single windows
  and, separately, group membership and member layouts.
- Tiles are individually drawn but have no persistent identity or ownership.

## 0. Analyze and prototype the rendering approach

- [ ] Compare a shared native host for a group with coordinated separate native
  windows. Consider future member contents, control ownership, pointer capture,
  taskbar behavior, native shapes, blur and separation. *(Only separate windows
  were tried; they work so far.)*
- [x] Prototype the promising approach with two touching honeycomb regions and
  verify shared edges and the blur clip during movement. `setShape` does cut the
  native module's blur (unlike the earlier acrylic).
- [x] Verify input regions at the join. *(Windows hit testing on both sides of
  it, side by side only.)*
- [ ] Decide how grouped maximize can fill the work area while preserving the
  other member's size and keeping both members' controls accessible. Review
  the visible result before committing to that behavior. *(Decided: the other
  member docks at its side. Built, but reviewed by the user and not accepted:
  the toolbox overlaps the main window.)*
- [x] Record what was actually tested, the result and any constraints.

**Gate:** Demonstrate touching, moving and separating without lost input,
visible holes, stale blur or a transition blink.

- [x] Touching, moving and separating without holes or stale blur (checked with
  still captures).
- [ ] No lost input.
- [ ] No transition blink, compared over multiple frames.

## 1. Introduce a shared model

- [x] Represent members and groups separately from native window handles and
  rendering, with a stable identity and a position in the group's grid.
- [x] Keep the model able to represent tile groups later without implementing
  that feature now.
- [x] Define coordinate spaces, grid origin and rounding
  ([coordinate spaces](./experiments/grouping.md#coordinate-spaces)).
- [ ] Define tile ownership. Member layouts are used to reopen a group, but
  tiles still belong to no one.

**Gate:**

- [x] Unit tests for group creation, membership, move and detach, identity and
  coordinate conversions.
- [x] Existing standalone window behavior and saved layouts still work.

## 2. Make group geometry and rendering agree

- [x] Derive outlines and blur from the same layout.
- [x] One shared blur, so the join does not show in the background colour
  *(confirmed by the user)*.
- [ ] Hover tilt continuous across the join.
- [ ] No double-bright outline at the join. *(Measured slightly brighter: 112
  against 104 inside a window, over a fill of 74.)*
- [x] Only exposed formation edges act as resize edges.
- [x] Window buttons remain usable.
- [ ] Verify display origins and logical-to-physical pixel scaling. *(Only one
  display at 100% available.)*

**Gate:**

- [x] Geometry tests for neighbour directions, negative coordinates and
  rounding.
- [x] Geometry tests for shared corners across members.
- [x] In Electron, outline and blur match at a join.
- [x] In Electron, hover and clicks match at a join. *(Checked which window gets
  the pointer on each side.)*
- [x] The standalone window behaves as before.

## 3. Snap and separate

- [x] Detect eligible nearby windows and join on a valid grid alignment without
  overlapping tiles.
- [x] Decide and document the snap threshold and timing: 40px, on release.
- [x] Wire the separator to detach and move away, with a 2s guard.

**Gate:**

- [x] Approach from all four sides.
- [x] Just inside and just outside the threshold.
- [ ] Competing candidates. *(Needs a third window.)*
- [x] Separation and a deliberate rejoin.
- [x] Drag from either window.
- [ ] Frame sequences checked for a blink at attach and detach.

## 4. Coordinate group actions

- [x] Route movement through the group.
- [x] Route minimize/restore through the group.
- [x] Closing a secondary window removes it from the group and closes only it.
- [x] Closing the main window ends the app and keeps the group.
- [x] Focusing a member raises the group.
- [x] Taskbar restoration leads to a usable group. *(Checked with the system
  commands a taskbar click sends, not by clicking.)*

**Gate:**

- [x] Move the formation from either member.
- [x] Minimize and restore from controls and taskbar entries (as above).
- [x] Close each member in turn in the real app and check what remains.
- [x] Detached windows remain independent.

## 5. Resize, maximize and restore

- [x] Resize the main member as the formation's outer edges are dragged,
  keeping other members' size and identity.
- [ ] Maximize the formation using the approach decided in stage 0. *(The
  toolbox still overlaps the main window.)*
- [x] Restore the previous positions, sizes and grid alignment.
- [x] Handle dragging a maximized group and keep the group reachable near screen
  edges.

**Gate:**

- [ ] Every outer edge and corner, both members' controls, minimum sizes,
  maximize/restore cycles and dragging after maximize. *(In the app: the four
  sides, one corner, the toolbox's right edge, cycles and dragging. Minimum
  sizes only in unit tests.)*
- [ ] No tiles overlap or disappear and no internal seam becomes a resize
  border. *(Holds while resizing; overlap reported when maximized.)*
- [ ] Multiple displays and scaling where available; record what cannot be
  tested. *(Not available: one display of 3440 × 1440 at 100%.)*

## 6. Save and reopen groups

- [x] Persist membership, each member's layout and what is needed to restore a
  maximized group.
- [x] Opening any saved member recreates the group without duplicates.
- [x] Save on joining, separating, closing and after movement/resizing, not only
  at shutdown.
- [x] Keep compatibility with existing window-state files.
- [x] Validate group data with explicit errors, and handle missing displays.

**Gate:** Use an isolated temporary user-data directory, never the user's real
window state.

- [x] Old ungrouped state, reopening a group and repeated open requests. *(Only
  the main window can start the app, so a group is always reopened through it.)*
- [x] Joined and separated state, closing one member, maximized state.
- [x] Interrupted runs and a missing display.

## 7. End-to-end validation

- [x] Run `node --test` and focused tests added during the stages.
- [x] Exercise the real Electron/Windows shape and native blur, not just model
  tests or an offscreen renderer.
- [ ] Test taskbar thumbnails and restore behavior with groups.
- [ ] Capture and compare frame sequences over an app-owned patterned test
  background for moving, snapping, separating, resizing and maximizing. Limit
  captures to that test area so private desktop content is not recorded.
- [ ] Check performance on a normal and a maximized formation, with scaling and
  multiple displays where available. Establish comparison criteria from the
  existing standalone behavior before judging regressions.
- [ ] Confirm standalone windows, controls, hover, transparency and saved state
  still work. Record failures and non-obvious fixes in
  [tried-ideas.md](./tried-ideas.md) and [experiments/](./experiments/).

Only mark the grouping work complete after the agreed behavior and its
regressions have been verified together. A visual prototype or geometry-only
unit test is not a substitute for the native window checks.

# Noticed Issues

- [x] dragging a window freezes other windows, for example is the video of a browser with youtube open frozen, audio still works but the image of the video is frozen until the dragging is stopped, (not always, as fars as i  can tell its mainly for secondary windows, and after draging a secondary window for one time only the main window also shows the problem)
  - Cause: while dragged (and while maximized) HexP's window region was a plain
    rectangle over the whole screen, so the browser thought it was covered.
    Fixed by [leaving one pixel out](./tried-ideas.md#window-shape). Confirmed
    by the user.
- [x] resizing main window while grouped can lead to the border not beeing properly aligned anymore
  - Cause: the other window moved by the dragged pixels, but cells come and go in
    whole steps. Fixed: a [joined edge moves in grid
    steps](./experiments/grouping.md#resizing-a-formation). Confirmed by the
    user.
- [ ] maximizing a joined pair: the main window is maximized and the toolbox window then overlaps it
  - Not investigated yet; see [what is known](./experiments/grouping.md#not-solved-overlap-when-maximized).
