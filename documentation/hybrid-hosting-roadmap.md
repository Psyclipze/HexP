# Hybrid hosting roadmap

Status: **shared-host prototype and basic split/rejoin verified; the user's
visual review is only partly done**. The current app still groups separate native windows.
The separate prototype hosts an attached main area and toolbox in one native
window and can move the toolbox to an independent host and back; it is not
integrated into the app.

This roadmap replaces the separate-window grouping roadmap. Checks from that
roadmap are carried forward where applicable, but results for the current
implementation do not prove the hybrid design works. Existing measurements and
dead ends remain in [experiments/grouping.md](./experiments/grouping.md) and
[tried-ideas.md](./tried-ideas.md).

## Decisions and open questions

- [x] Choose hybrid hosting: a formation of attached modules uses one host;
  detached modules may use separate hosts.
- [x] Defer the relationship between dependent modules, such as an address bar
  and browser content: group restrictions versus explicit configuration will
  be decided after the hosting approach is proven.
- [ ] Decide which module types can be detached or hosted independently, and
  how any module-specific constraints are expressed.
- [ ] Decide how groups with more than two modules and multiple main windows
  behave, including close and ownership rules.
- [ ] Decide how module controls and taskbar entries are presented when
  attached versus detached, without silently changing existing semantics.
- [ ] Decide how a formation spanning multiple displays and different scale
  factors is hosted.

## 0. Baseline and shared-host prototype

- [x] Record the separate-window baseline, including the unresolved visible
  maximize overlap, in [grouping experiments](./experiments/grouping.md).
- [x] Prototype a main area and toolbox in one native host, with separate
  module identities and contents, using the existing grid and visual style
  where practical.
- [x] Derive the formation outline, shape, blur and hit regions from the same
  layout. Verify that clicks outside the shape reach what is behind it.
- [x] Check the shared blur over a patterned backdrop, continuous hover tilt
  and no double-bright outline at the join.
- [x] Verify controls and input on both sides of the join, including pointer
  capture and exposed resize edges.
- [x] Test movement and resizing with frame sequences, including start and
  end. Keep the existing work-area host strategy as the initial baseline;
  changing native bounds previously caused flicker.
- [x] Verify that other applications continue painting while the host is
  dragged and maximized.
- [ ] Record measurements, failures and limitations in the relevant
  experiments; review the visible result before proceeding.

Prototype entry point: `npm run prototype` or the VS Code launch configuration
**HexP shared host prototype**. The recorded checks and current limits are in
[shared-host experiments](./experiments/shared-host.md).

**Gate:** Demonstrate a touching, moving and resizing formation with correct
input, no unintended gaps or overlapping cells, seamless blur and no visible
transition blink. The frame checks for movement, resizing and maximize/restore
pass. The gap the user saw while dragging was in the normal app; in the
prototype it seemed to be gone when they tried it. The rest of their visual
review is outstanding. Still images alone do not prove the absence of flicker.

## 1. Module and formation model

- [x] Represent hosts, formations, modules and their stable identities
  independently of native window handles and rendering.
- [x] Define tile ownership, module contents, grid coordinates, screen
  coordinates, origins and rounding. Preserve alignment at fractional pixels.
- [ ] Keep the model usable for individual tiles and tile groups later without
  requiring tile movement in this stage.
- [ ] Define valid placements and collision rules, including multiple
  candidates and formations with more than two modules.
- [x] Unit-test membership, identity, ownership, coordinate conversions,
  geometry, negative coordinates, rounding and shared corners.

## 2. Attach and detach

- [ ] Snap eligible modules or formations on any side and at any grid position,
  without unintended overlaps or holes. Preserve the current 40px, on-release
  behavior unless a change is agreed.
- [ ] Transfer an attached module to the shared host; separating it creates
  an independent host and moves it away. Prevent immediate accidental rejoin;
  the current baseline uses 96px and a 2s guard.
- [ ] Preserve module identity and contents, without silent loss or
  duplication. Test live state, focus and input during host transitions;
  document any unavoidable limitations before adopting the design.
- [ ] Check all four approach directions, threshold boundaries, competing
  candidates, deliberate separation and rejoin, and dragging from either
  module.
- [ ] Compare frame sequences through attach and detach for blinks, holes,
  stale blur and lost input.

**Gate:** A real main/toolbox pair can repeatedly attach and detach with the
agreed appearance and behavior, not just pass model tests.

**Verified so far:** The prototype splits the toolbox to a separate host,
retains its input value, and rejoins it through the Join control or by dragging
the toolbox or main next to the other. All-direction snapping, transition-frame
sequences and focus transfer remain open.

## 3. Formation actions and lifecycle

- [ ] Move a formation from either module and raise it together.
- [x] Resize through exposed edges and corners; internal joins must not become
  resize edges. Keep the toolbox's size and identity when resizing the main
  area, as in the current behavior, unless the behavior is changed explicitly.
- [ ] Maximize the formation: the toolbox retains its size and docks on its
  side at the screen edge while the main area fills the rest, without overlap.
  Keep controls accessible and restore the earlier formation. Review the
  visible result; geometry-only tests missed the current reported problem.
- [ ] Support dragging after maximize and keeping the formation reachable near
  screen edges.
- [ ] Minimize and restore an attached formation together, including from the
  taskbar. Detached hosts remain independent.
- [x] Closing a secondary module closes only it. At least one main window must
  remain: closing the last main window closes all windows and ends the app.
- [ ] Test outer edges and corners, minimum sizes, controls, maximize/restore
  cycles, closing each member, focus and taskbar behavior, with real input as
  well as automated checks.

## 4. Save and reopen

- [ ] Persist module identity, membership, content state, layouts, grid
  alignment and the information needed to restore a maximized formation.
- [ ] Save after joining, separating, closing, moving and resizing, not just
  at shutdown.
- [x] Closing a secondary module updates saved membership; closing the last
  main window preserves its saved formation for the next start.
- [ ] Reopen saved formations without duplicate modules; opening a member of a
  saved group should reopen the group. The current app only starts through the
  main window, so reopening through other members has not been verified.
- [x] Preserve compatibility with existing standalone and group state files.
  Validate saved data with explicit errors and handle missing displays.
- [ ] Test old ungrouped state, joined and detached state, closing a member,
  maximized state, repeated open requests, interrupted runs and a missing
  display. Use isolated temporary user data.

## Replacing the separate-window app

- [x] Give the prototype the app's behaviour: saving and reopening, the toolbox
  opening on its own, snapping either way, and dragging and separating while
  maximized.
- [ ] The user has tried the prototype and accepts it in place of the app.
- [ ] Make the shared host the app's entry point, carrying over saved windows.
- [ ] Remove the separate-window code, its test and the unused page paths, and
  update the documentation.

## 5. Browser content and module dependencies

- [ ] After proving hybrid hosting, decide whether dependent modules must
  share a formation or can be explicitly connected across hosts.
- [ ] Use Zenigma as a functionality reference, not as a security guarantee.
  Review browser isolation, permissions, navigation, popups and updates before
  loading arbitrary web content.
- [ ] Prototype an appropriate embedded browser approach. Evaluate
  `WebContentsView` against the required layout, layering, input, hexagonal
  clipping and host transitions; do not assume live page state survives
  rehosting.
- [ ] Test the browser and its controls across attachment, detachment,
  resizing, focus, closing and reopening before treating them as supported.

## 6. End-to-end validation

- [ ] Run focused model tests and `node --test`; exercise real Electron/Windows
  shapes and native blur, not just geometry or an offscreen renderer.
- [ ] Test taskbar thumbnails and real taskbar restore behavior for attached
  and detached hosts.
- [ ] Capture frame sequences over an app-owned patterned backdrop for moving,
  snapping, separating, resizing and maximizing. Limit capture to the test area.
- [ ] Measure normal and maximized formation performance against the existing
  standalone baseline, including several modules. Do not assume one host is
  automatically faster.
- [ ] Test multiple displays, non-100% scaling, missing displays and a packaged
  `.exe` on another computer where available; record anything not tested.
- [ ] Confirm standalone windows, controls, hover, transparency, saved state
  and other applications' painting still work.
- [ ] Obtain a visual review of the complete behavior and record failures and
  non-obvious fixes in [tried-ideas.md](./tried-ideas.md) and
  [experiments/](./experiments/).

Only mark the hybrid design complete after its behavior and regressions are
verified together. Baseline tests for separate windows are not proof for it.
