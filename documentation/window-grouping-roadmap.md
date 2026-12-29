# Window grouping roadmap

Status: in progress. Moving, snapping and separating work (see the readme for what is missing). Work through the stages in order, review the
result and run the listed checks before proceeding. The first target is the main
window and toolbox; keep the design usable for individual tiles and tile groups
later, but do not implement tile movement as part of this work.

A ticked box means built and checked. An open box is not built, or not yet
verified; the note says which. Measurements are in
[experiments/grouping.md](./experiments/grouping.md).

| Stage | State |
| --- | --- |
| 0. Prototype rendering | Mostly done |
| 1. Shared model | Done for what is used |
| 2. Geometry and rendering | Partly |
| 3. Snap and separate | Mostly done |
| 4. Group actions | Partly: no minimize/restore together |
| 5. Resize, maximize, restore | Not started |
| 6. Save and reopen | Not started |
| 7. End-to-end validation | Barely started |

## Intended behavior

- [x] Moving two windows close enough makes their hexagonal grids snap
  together, forming one window or at least looking and behaving like one. Tiles
  must align without unintended overlaps or gaps.
- [x] Joined windows move together.
- [ ] Joined windows minimize and restore together.
- [ ] Resizing and maximizing operate on the formation; for now, resize the main
  window's region rather than changing the other window's size. Restore the
  earlier formation after maximizing.
- [x] Closing a joined window closes only the one clicked and separates it from
  the others. In particular, closing a joined main window must not implicitly
  close the toolbox.
- [x] The separator button detaches its window and moves it slightly away. It
  must not immediately snap back without a deliberate new attempt.
- [ ] Remember groups and their member layouts. Opening any window that is still
  a member of a saved group opens the whole group. Closing or separating a
  member updates the saved membership.
- [x] Windows retain their own identities and contents. Snapping and detaching
  must not silently discard or duplicate them.

### Open questions

- [x] Snap distance and timing: 40px, on release.
- [ ] How to distribute the formation on a maximized screen.
- [ ] How to reopen the main window if it was closed while the toolbox remains.
- [ ] What happens to the remaining members if a future group contains more than
  two windows.

## Current state

- [`electron/window-group.js`](../electron/window-group.js) has the group model
  and the snap search.
- [`electron/group-blur.js`](../electron/group-blur.js) shares one blur between
  members.
- [`electron/main.js`](../electron/main.js) snaps, separates, moves groups and
  raises them on focus.
- [`electron/honeycomb-window.js`](../electron/honeycomb-window.js) manages one
  window's area, drag, resize, maximize, shape and blur.
- [`electron/window-state.js`](../electron/window-state.js) saves single windows
  only.
- Tiles are individually drawn but have no persistent identity or ownership.

## 0. Analyze and prototype the rendering approach

- [ ] Compare a shared native host for a group with coordinated separate native
  windows. Consider future member contents, control ownership, pointer capture,
  taskbar behavior, native shapes, blur and separation. *(Only separate windows
  were tried; they work so far.)*
- [x] Prototype the promising approach with two touching honeycomb regions and
  verify shared edges and the blur clip during movement. `setShape` does cut the
  native module's blur (unlike the earlier acrylic).
- [ ] Verify input regions at the join.
- [ ] Decide how grouped maximize can fill the work area while preserving the
  other member's size and keeping both members' controls accessible. Review
  the visible result before committing to that behavior.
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
- [ ] Define tile ownership. Member layouts can be stored but the app does not
  use them yet.

**Gate:**

- [x] Unit tests for group creation, membership, move and detach, identity and
  coordinate conversions.
- [x] Existing standalone window behavior and saved layouts still work.

## 2. Make group geometry and rendering agree

- [x] Derive outlines and blur from the same layout.
- [x] One shared blur, so the join does not show in the background colour
  *(awaiting user confirmation)*.
- [ ] Hover tilt continuous across the join.
- [ ] No double-bright outline at the join (not measured).
- [ ] Only exposed formation edges act as resize edges.
- [x] Window buttons remain usable.
- [ ] Verify display origins and logical-to-physical pixel scaling.

**Gate:**

- [x] Geometry tests for neighbour directions, negative coordinates and
  rounding.
- [ ] Geometry tests for shared corners across members.
- [x] In Electron, outline and blur match at a join.
- [ ] In Electron, hover and clicks match at a join.
- [x] The standalone window behaves as before.

## 3. Snap and separate

- [x] Detect eligible nearby windows and join on a valid grid alignment without
  overlapping tiles.
- [x] Decide and document the snap threshold and timing: 40px, on release.
- [x] Wire the separator to detach and move away, with a 2s guard.

**Gate:**

- [x] Approach from all four sides.
- [ ] Just inside and just outside the threshold (only a clearly too distant
  window is tested).
- [ ] Competing candidates.
- [x] Separation and a deliberate rejoin.
- [x] Drag from either window.
- [ ] Frame sequences checked for a blink at attach and detach.

## 4. Coordinate group actions

- [x] Route movement through the group.
- [ ] Route minimize/restore through the group.
- [x] Closing a member removes it from the group and closes only that member.
- [x] The main-window close handler no longer closes the toolbox.
- [x] Focusing a member raises the group.
- [ ] Taskbar restoration leads to a usable group.

**Gate:**

- [x] Move the formation from either member.
- [ ] Minimize and restore from controls and taskbar entries.
- [ ] Close each member in turn in the real app and check what remains.
- [x] Detached windows remain independent.

## 5. Resize, maximize and restore

- [ ] Resize the main member as the formation's outer edges are dragged,
  keeping other members' size and identity.
- [ ] Maximize the formation using the approach decided in stage 0.
- [ ] Restore the previous positions, sizes and grid alignment.
- [ ] Handle dragging a maximized group and keep the group reachable near screen
  edges.

**Gate:**

- [ ] Every outer edge and corner, both members' controls, minimum sizes,
  maximize/restore cycles and dragging after maximize.
- [ ] No tiles overlap or disappear and no internal seam becomes a resize
  border.
- [ ] Multiple displays and scaling where available; record what cannot be
  tested.

## 6. Save and reopen groups

- [ ] Persist membership, each member's layout and what is needed to restore a
  maximized group.
- [ ] Opening any saved member recreates the group without duplicates.
- [ ] Save on joining, separating, closing and after movement/resizing, not only
  at shutdown.
- [ ] Keep compatibility with existing window-state files.
- [ ] Validate group data with explicit errors, and handle missing displays.

**Gate:** Use an isolated temporary user-data directory, never the user's real
window state.

- [ ] Old ungrouped state, reopening through either member and repeated open
  requests.
- [ ] Joined and separated state, closing one member, maximized state.
- [ ] Interrupted runs and a missing display.

## 7. End-to-end validation

- [x] Run `node --test` and focused tests added during the stages.
- [x] Exercise the real Electron/Windows shape and native blur, not just model
  tests or an offscreen renderer *(for moving, snapping and separating)*.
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
