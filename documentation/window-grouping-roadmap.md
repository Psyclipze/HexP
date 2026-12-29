# Window grouping roadmap

Status: planned, not implemented. Work through the stages in order, review the
result and run the listed checks before proceeding. The first target is the main
window and toolbox; keep the design usable for individual tiles and tile groups
later, but do not implement tile movement as part of this work.

## Intended behavior

- Moving two windows close enough makes their hexagonal grids snap together,
  forming one window or at least looking and behaving like one. Tiles must align
  without unintended overlaps or gaps.
- Joined windows move, minimize and restore together. Resizing and maximizing
  operate on the formation; for now, resize the main window's region rather than
  changing the other window's size. Restore the earlier formation after
  maximizing.
- Closing a joined window closes only the one clicked and separates it from
  the others. In particular, closing a joined main window must not implicitly
  close the toolbox.
- The separator button detaches its window and moves it slightly away. It must
  not immediately snap back without a deliberate new attempt.
- Remember groups and their member layouts. Opening any window that is still a
  member of a saved group opens the whole group. Closing or separating a member
  updates the saved membership.
- Windows retain their own identities and contents. Snapping and detaching
  must not silently discard or duplicate them.

The precise snap distance, whether snapping occurs during dragging or on
release, and how to distribute the formation on a maximized screen still need
to be worked out and reviewed. Also decide how to reopen the main window if it
was closed while the toolbox remains, and what happens to the remaining members
if a future group contains more than two windows. Do not treat these open
questions as already implemented behavior.

## Current starting point

- [`electron/honeycomb-window.js`](../electron/honeycomb-window.js) manages one
  window's honeycomb area, dragging, resizing, maximize and blur updates. The
  native window normally covers the display's work area; the honeycomb moves
  inside it.
- [`ui/honeycomb.js`](../ui/honeycomb.js) generates the grid and shares corner
  objects within one rendered mesh. Tiles are individually drawn, but do not
  yet have persistent identities or ownership.
- [`ui/renderer.js`](../ui/renderer.js) handles tile hover and button/resize
  hit testing for one window. The separator is an inactive placeholder.
- [`electron/window-state.js`](../electron/window-state.js) saves individual
  rectangles, anchors and maximized states. It currently accepts only safe
  integers for saved coordinates and anchors; grid alignment and display
  scaling need explicit consideration before changing that format.
- [`electron/main.js`](../electron/main.js) opens one toolbox and currently
  closes it when the main window closes. There is no group model, grouped
  lifecycle or saved group membership.
- The existing successful and failed window techniques are recorded in
  [tried-ideas.md](./tried-ideas.md). They describe individual windows, not a
  proven grouping approach.

## 0. Analyze and prototype the rendering approach

1. Compare a shared native host for a group with coordinated separate native
   windows. Consider future member contents, control ownership, pointer capture,
   taskbar behavior, native shapes, blur and separation.
2. Prototype the promising approach with two touching honeycomb regions.
   Verify how shared edges, the blur clip and input regions behave during
   movement and transitions. Do not assume that `setShape` clips the native
   blur: it did not do so in previous single-window experiments.
3. Decide how grouped maximize can fill the work area while preserving the
   other member's size and keeping both members' controls accessible. Review
   the visible result before committing to that behavior.
4. Record what was actually tested, the result and any constraints in
   [tried-ideas.md](./tried-ideas.md). Clearly distinguish untested ideas from
   observed successes and failures.

**Gate:** Demonstrate touching, moving and separating without lost input,
visible holes, stale blur or a transition blink. Compare multiple frames, not
just a screenshot. If neither approach meets this gate, analyze and test an
alternative before building the rest on top of it.

## 1. Introduce a shared model

Represent members and groups separately from native window handles and
rendering. Each member needs a stable identity, its own layout/content
ownership, and a position in the group's grid. Record group membership and
the information needed to restore and separate members. Keep the model able to
represent tile groups later without implementing that feature now.

Define coordinate spaces, grid origin, rounding and ownership before using the
model for snapping. The grid has fractional geometric coordinates even though
saved window state currently requires integers. Avoid accumulated drift and
ambiguous or duplicate tile ownership.

**Gate:** Unit-test group creation, membership, move and detach operations,
identity/ownership preservation and coordinate conversions. Existing
standalone window behavior and saved layouts must still work.

## 2. Make group geometry and rendering agree

Derive member tiles, the combined outline, hit regions and blur geometry from
the same layout. Handle shared corners/edges across member boundaries so hover
tilt remains continuous without a double-bright outline. Only exposed
formation edges should act as resize edges; window buttons must remain usable.
Account for display origins and logical-to-physical pixel scaling.

**Gate:** Geometry tests cover all six neighbour directions, staggered rows,
shared corners, overlap detection, negative coordinates and rounding. In
Electron, verify the outline, blur, hover and clicks match at a join and that
the existing standalone window still behaves as before.

## 3. Snap and separate

Detect eligible nearby windows, pick an unambiguous valid grid alignment and
join without losing content or placing two members on the same tiles. Decide
and document the snap threshold and activation timing after trying them. Wire
the separator to detach the selected member and move it away, with a guard
against accidental immediate rejoining.

**Gate:** Test approaching from different sides, just inside/outside the
threshold, competing candidates, overlapping formations, separation and a
deliberate subsequent rejoin. Verify both drag directions and accessible
controls. Check frame sequences for a blink at attach and detach.

## 4. Coordinate group actions

Route movement and minimize/restore through the group while preserving each
member's identity. Closing a member must remove it from the group and close
only that member. Review the existing main-window close handler so a joined
toolbox is not closed as a side effect. Ensure focus, pointer capture and
taskbar restoration still lead to a usable group.

**Gate:** Move the formation from either member, minimize and restore from
available controls/taskbar entries, and close each member in turn. Verify
remaining windows, shapes and controls are usable and that detached or
standalone windows remain independent.

## 5. Resize, maximize and restore

Implement resizing of the main member as the formation's outer edges are
dragged, keeping other members' size and identity. Maximize the formation to
the work area using the approach reviewed in stage 0; restore the previous
member positions, sizes and grid alignment. Handle dragging a maximized group
and keeping the group reachable near screen edges.

**Gate:** Test every outer edge/corner, both members' controls, minimum sizes,
maximize/restore cycles and dragging after maximize. Verify no tiles overlap
or disappear unintentionally and no internal seam becomes a resize border.
Check multiple displays and scaling where available; record any limitation
that cannot yet be tested.

## 6. Save and reopen groups

Persist membership and each member's layout as well as any state needed to
restore a maximized group. On opening any saved member, recreate the group
without opening duplicate members. Save changes when joining, separating,
closing a member and completing movement/resizing; do not rely solely on
normal application shutdown.

Preserve compatibility with existing individual window-state files. Define
validation and explicit error reporting for invalid or incomplete group data,
and handle displays that are no longer available without making the group
unreachable.

**Gate:** Test old ungrouped state, reopening through either member, repeated
open requests, joined and separated state, closing one member, maximized
state, interrupted runs and a missing display. Use an isolated temporary
user-data directory, never the user's real window state.

## 7. End-to-end validation

- Run `node --test` and focused tests added during the stages.
- Exercise the real Electron/Windows shape and native blur, not just model
  tests or an offscreen renderer. Test taskbar thumbnails and restore behavior.
- Capture and compare frame sequences over an app-owned patterned test
  background for moving, snapping, separating, resizing and maximizing. Limit
  captures to that test area so private desktop content is not recorded.
- Check performance on a normal and a maximized formation, with scaling and
  multiple displays where available. Establish comparison criteria from the
  existing standalone behavior before judging regressions.
- Confirm standalone windows, controls, hover, transparency and saved state
  still work. Record failures and non-obvious fixes in
  [tried-ideas.md](./tried-ideas.md).

Only mark the grouping work complete after the agreed behavior and its
regressions have been verified together. A visual prototype or geometry-only
unit test is not a substitute for the native window checks.
