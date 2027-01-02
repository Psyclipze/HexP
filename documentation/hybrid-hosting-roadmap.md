# Hybrid hosting roadmap

Status: **the shared host is the app; the basic builder and saved formations
are implemented**. Main, toolbox and placeholder modules can share one native
window or use independent hosts. Build mode controls assembly, and named
windows reopen their saved attachments. The separate-window code is removed.
Unchecked items below are still open; checked items have the scope stated.

This roadmap replaces the separate-window grouping roadmap. Results measured
with separate windows do not prove the same for the shared host. Existing
measurements and dead ends remain in
[experiments/grouping.md](./experiments/grouping.md) and
[tried-ideas.md](./tried-ideas.md).

## Current evidence and roadmap fit

The earlier placeholder implementation passed 62 unit tests and the
[builder/group-reopen regression](../e2e/placeholder-snap.mjs). The
[full window regression](../e2e/app.mjs) and
its repeat each failed the native hit-test check; see
[testing](./experiments/testing.md). The user accepted
the shared-host behavior, group controls and initial build-mode behavior.
The retained build icon has automated evidence but no separate explicit visual
review. On 2027-01-02 the user quickly checked the latest testing checklist and
reported all items working: toolbox cells, one-cell placeholders, Split/Delete,
the warning ripple, owned button movement/creation, context menus/removal,
saved tool state and existing actions, with no reported visible drag artifacts.
This closes those basic manual checks, not exhaustive focus, frame-sequence,
taskbar or multi-display validation.
Owned button tools have now been prioritized and implemented. All 78 unit
tests and the focused button, placeholder and text-tool Electron suites pass. The
[button-tool regression](../e2e/button-tools.mjs) covers editing, creation,
ownership, actions and saved positions. The user also reports that the latest
raised context-menu behavior works as intended. This acceptance does not
establish exhaustive edge, display or physical-input coverage.
The [text-tool regression](../e2e/text-tool-state.mjs) covers simulated
placement, editing, resizing, grouping, host transitions, persistence and
legacy text migration. The user accepted input focus, line masking and the
revised hover; broader text-tool review remains open.

The additions fit the hybrid design; they do not replace it or settle the
deferred module-dependency and multi-display decisions. Build mode intentionally
restricts assembly to an explicit mode, not ordinary movement or resizing.
Saving independent groups fulfills part of stage 4 earlier than the remaining
stage 2 validation. Stages are work areas, not a requirement to finish every
earlier checkbox before implementing a later feature.

Important implementation gaps, rather than changes to the agreed direction:

- The toolbox placeholder tool occupies an existing grid cell, while its new
  module still starts at 240 x 240 and can be resized down to one cell.
- A placeholder can be independent only while building. Build-mode exit is
  blocked until it is attached or deleted; restoring an open standalone
  placeholder starts build mode and flashes it three times. The user-requested alert
  has automated coverage and the user's quick visual acceptance.
- Button-tool identity, ownership, grid placement and persistence are now
  implemented ahead of the wider element work. Right-dragging stays inside
  the owner in build mode. Label and input tools can occupy multiple cells.
  General overlapping ownership,
  tools spanning modules and action configuration remain later work.
- Live palette drags now create and move the new host under the cursor, then
  reuse host snapping on release. The legacy programmatic `placePlaceholder`
  target path still uses main-oriented placement; the toolbox no longer uses it.
  Arbitrary interior/overlap placement is not implemented.
- The model supports holes, layers and optional overlap, but the renderer still
  derives cells from module rectangles. Tile definitions and overlap permissions
  are not saved by the host-state serializer. Intentional holes, coincident
  modules and synchronized content reveals remain future work.
- Current snapping rejects overlapping cells and penalizes seam gaps. This is
  the baseline for today's module areas, not a permanent prohibition on the
  future hole/overlap design.

## Decisions and open questions

- The remaining decisions below are deferred until a broader implementation and
  real-use basis exists. Revisit them after the hosting and lifecycle behavior
  has been exercised further, rather than blocking the current prototype on
  policy choices.
- Intentional holes are valid formation structure, not automatically a defect;
  placement rules should distinguish deliberate gaps from unintended overlap or
  accidental gaps.
- Module overlap remains a supported possibility for later module types. For
  example, a navigation module may be placed over a content module. The model
  should keep module identity and ownership separate instead of assuming every
  occupied cell is exclusive.
- Hexagons may later act as switches that reveal or replace another module's
  content; the hosting model should not prevent coincident or overlapping
  module surfaces or synchronized groups of cells.
- [x] Choose hybrid hosting: a formation of attached modules uses one host;
  detached modules may use separate hosts.
- [x] Defer the relationship between dependent modules, such as an address bar
  and browser content: group restrictions versus explicit configuration will
  be decided after the hosting approach is proven.
- [ ] Decide which module types can be detached or hosted independently, and
  how any module-specific constraints are expressed. Placeholder is the first
  constrained type: standalone only in build mode, with deletion available
  there and no minimize/maximize controls.
- [x] Use main as the anchor when present, otherwise the first module. A
  secondary host closes its whole group; an attached placeholder can split
  even when it is the anchor.
- [ ] Decide behavior for multiple main windows and any module-specific
  ownership exceptions. Three-module attachment is tested, not a complete policy.
- [x] Use one set of window controls per formation, on main or the formation's
  anchor. Other attached modules have Split instead of their window controls;
  main remains the anchor and does not split away. Placeholders are an
  exception: Split detaches them, and Close deletes them only while standalone
  in build mode; they have no minimize/maximize controls.
- [x] Implement and automatically verify build mode: main has a toggle between
  Toolbox and Minimize;
  Toolbox and Split flip into view only while building. Snapping and adding or
  separating modules require build mode; normal movement and sizing remain
  available. Build mode applies to all hosts and starts off on each app launch
  unless an open standalone placeholder requires editing.
  The build icon stays visible on both sides of the flip, with green tint while
  active. The user accepted initial build mode; the retained icon needs review.
- [ ] Decide how taskbar entries are presented when attached versus detached.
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
- [x] Record baseline measurements, failures and limitations in the relevant
  experiments; obtain the user's acceptance of the shared-host prototype.

The recorded checks and current limits are in
[shared-host experiments](./experiments/shared-host.md).

**Gate:** Demonstrate a touching, moving and resizing formation with correct
input, no unintended gaps or overlapping cells, seamless blur and no visible
transition blink. The frame checks for movement, resizing and maximize/restore
pass, and the user tried the prototype and found nothing worse than the
separate-window app. Still images alone do not prove the absence of flicker.

## 1. Module and formation model

- [x] Represent hosts, formations, modules and their stable identities
  independently of native window handles and rendering.
- [x] Define tile ownership, module contents, grid coordinates, screen
  coordinates, origins and rounding. Preserve alignment at fractional pixels.
- [x] Keep the model usable for individual tiles and tile groups later without
  requiring tile movement in this stage. Support overlap, holes and ordered
  tile groups in the host-independent model.
- [ ] Define valid placements and collision rules, including multiple
  candidates and formations with more than two modules.
- [x] Unit-test membership, identity, ownership, coordinate conversions,
  geometry, negative coordinates, rounding and shared corners.
- [x] Bring forward module-owned button tools, including predefined controls,
  with stable identities and persisted local grid positions. Right-drag only
  within the owner in build mode; reject occupied cells and preserve ordinary
  actions, Split/Join and maximize/restore (automated checks and user quick test).
- [x] Add a Button toolbox grid cell and circuit-style icon. Right-drag creates
  an unassigned button in a destination module, including from a detached
  toolbox, with no extra native window (automated checks and user quick test).
- [x] Open a context menu on a simple right-click instead of dragging. Allow
  custom-tool removal only in build mode; protect predefined tools and
  revalidate stale menu requests. Persist removal across restart (renderer
  and focused Electron checks plus user quick test).
- [x] Review owned button tools with physical mouse input and visually
  (user quick checklist test on 2027-01-02).
- [x] Obtain a quick user review of the grid-integrated menu.
  A six-cell ring rotates and grows from its centre above the grid, with Remove
  at top-right. Its offset shadow is confined to the lower grid; hover targets
  the upper ring. The ring reverses its entrance on dismissal, and a removed
  button flips away. The native region and blur include the ring until its exit
  finishes. Automated Windows checks cover these interactions, shadow and edge
  pixels, region restoration, removal and the maximized boundary. On 2027-01-02
  the user reported that it works as intended. Predefined and out-of-build-mode
  removal remain disabled. Exhaustive physical-input and display-boundary cases
  remain unverified.
- [ ] Extend tools to configurable actions, other larger footprints and cross-module
  spans or ownership transfer when needed.
- [x] Add reusable label and single-line input tools and a labeled-input preset
  composed of both. Keep all occupied cells inside the owning module and reject
  collisions. The labeled input starts with a one-cell label and a four-cell
  input; preserve existing sample input text when replacing it. If migration
  lacks space, retain the old text and retry after layout changes.
- [x] Allow the input and label widths to be resized independently in whole
  cells using their right edges in build mode. Resizing an attached label moves
  its input to keep them joined. Height remains fixed. If a module becomes too
  small, temporarily hide the tool without losing its contents.
- [x] Add label text editing to the right-click menu and put Split on the
  right side of the labeled-input menu, producing separately usable tools.
  Persist placement, widths, grouping and contents.
- [x] Review the input focus tint, outline masking and hover; the user reported
  satisfaction on 2027-01-02. Automated simulated-input and app-pixel checks pass.
- [ ] Visually and physically review text-tool placement, editing, resizing,
  grouping, host transitions and persistence, including constrained modules.

## 2. Attach and detach

- [x] Make an existing toolbox grid cell the placeholder tool, with its name
  available as a hover tooltip. It creates a 240 x 240 placeholder module.
- [x] Keep the tool green through tile hover, remove its plus icon, and add
  hover/pressed feedback (automated checks and user quick test).
- [x] Allow a placeholder to resize down to one hexagon; the module may start
  multi-cell. Grow and shrink again from every edge with simulated input.
- [x] Drag a formation from a control after pointer movement without activating
  the   control; preserve stationary clicks (simulated input and user quick test).
- [x] Keep placeholders standalone only while building. Block build-mode exit
  while one is unattached, ripple pure red outward across each blocking
  module's cells three times with a translucent peak opacity boost, and restore open standalone
  placeholders in build mode with the same alert (automated checks and user quick test).
- [x] Give placeholders no minimize/maximize controls. Show Split while attached
  and Delete while standalone in build mode; reject stale attached Delete
  requests. Verify main, toolbox and placeholder-only formations, including
  placeholder anchors and maximized splits (simulated input).
- [x] Create the new module under the cursor at palette press, move its real
  host while the toolbox retains capture, and snap or keep it independent on
  release. Verify attached/standalone toolbox sources, quick release, pointer
  cancellation, capture loss and exiting build mode.
- [x] Confine the live palette preview's native region to its cells, synchronized
  with drawing. Verify native region size, visible preview cells and unchanged
  surrounding screen pixels at creation and after movement. Use normal window
  stacking and held-button palette input; avoid native mouse passthrough, which
  caused grey screen fill despite the correct shape.
- [x] Stop native blur updates when a preview starts closing; test late draw
  notifications after cancellation and explicit closure without a handle crash.
- [x] Quick-check live palette dragging/snapping with physical mouse input,
  including visible flicker, grey fill and blur (user checklist test).
- [ ] Extend live palette snapping tests to more populated destination
  formations and exhaustive physical-input cases.
- [x] Snap current placeholder, toolbox and main hosts in build mode; support
  moving a two-module formation onto main to form a three-module group.
- [ ] Enable every module, element, window and formation to snap to others on
  any side and at any grid position. Distinguish accidental gaps/collisions from
  intentional holes and permitted overlap when those are implemented.
  Preserve the 40px on-release trigger in build mode and avoid large jumps.
  Individual tiles and tile groups remain future work.
- [x] Transfer current modules to the shared host; Split creates an independent
  host and moves the secondary module away, with a 96px baseline and 2s rejoin
  guard. Hide Split on standalone and ordinary anchor modules, but allow
  attached placeholder anchors to split; guard stale requests.
- [x] Preserve module identity and placeholder/text contents through tested
  split/rejoin transitions without duplicate modules.
- [ ] Preserve and test focus and richer live content during host transitions;
  current text-value preservation is not proof for embedded browser content.
- [x] Unit-test all-side geometry, threshold boundaries, competing candidates
  and bounded travel; test deliberate split/rejoin and dragging from either
  main/toolbox module in Electron.
- [ ] Exercise all approach directions, threshold boundaries and competing
  hosts end-to-end with real input, beyond the current simulated-cursor cases.
- [ ] Compare frame sequences through attach and detach for blinks, holes,
  stale blur and lost input.

**Gate:** A real main/toolbox pair can repeatedly attach and detach with the
agreed appearance and behavior, not just pass model tests.

**Verified so far:** In build mode, toolbox splits and rejoins through a drag or
the programmatic Join API, retaining its text value. Placeholders join main and
a standalone toolbox, and the toolbox/placeholder formation joins main.
Build requests and snapping are blocked when build mode is off. Candidate
travel is capped at 60px; the 40px trigger is unchanged. The user quickly checked
the latest drag, Split/Join and persistence behavior and reported it working.
Exhaustive real-input
directions, attach/detach frame sequences and focus transfer remain open.

## 3. Formation actions and lifecycle

- [x] Move the main/toolbox formation from either module using one host,
  including pointer capture across the join.
- [ ] Verify activation, raising and focus ordering among independent hosts.
- [x] Resize through exposed edges and corners; internal joins must not become
  resize edges. Keep the toolbox's size and identity when resizing the main
  area, as in the current behavior, unless the behavior is changed explicitly.
- [x] Maximize the main/toolbox formation: the toolbox retains its size and docks on its
  side at the screen edge while the main area fills the rest, without overlap.
  Keep controls accessible and restore the earlier formation. Shared-host
  Electron checks pass; the old separate-window overlap was not carried over.
- [x] Restore by dragging either module after maximize; test independent
  toolbox/placeholder formation maximize and restore.
- [ ] Extend edge-reachability and maximize checks to varied multi-module
  formations and display layouts.
- [x] Minimize and programmatically restore an attached formation together;
  detached hosts remain independent.
- [ ] Verify actual taskbar minimize/restore and Alt+Tab behavior.
- [x] Closing a secondary host closes its whole formation. Split a secondary
  module first to close it separately. Closing the last main window closes all
  windows and ends the app.
- [ ] Test outer edges and corners, minimum sizes, controls, maximize/restore
  cycles, closing each member, focus and taskbar behavior, with real input as
  well as automated checks.

## 4. Save and reopen

- [x] Persist current module IDs, membership, text/placeholder contents,
  rectangular layouts, anchors and maximized/restore state for all host groups.
- [ ] Persist tile definitions, holes, layers and overlap permissions before
  rendering and reopening customizable tile-based formations.
- [x] Save after joining, separating, closing, moving and resizing, not just
  at shutdown; retain closed secondary groups across subsequent saves.
- [x] Splitting or explicitly removing a secondary module updates membership;
  closing a secondary host preserves its group for reopening;
  closing the last main window preserves its saved formation for the next start.
- [x] Reopen saved formations without duplicate modules through the current
  main and Toolbox entry points. The shared saved-host loader restores a whole
  group when any member is requested; future named-module links can reuse it.
  Verify Toolbox close/reopen, repeated requests and reopening after restart.
- [x] On main close or normal application quit, remember all still-open hosts.
  Restore main, independent groups and standalone modules on the next launch,
  including maximized/restore layouts. Keep previously closed groups saved
  without opening them automatically. Verify in a three-process Electron run.
- [x] Preserve compatibility with existing standalone and group state files.
  Validate saved data with explicit errors and handle missing displays.
- [x] Test old ungrouped/group state, joined/detached state, membership updates,
  maximized layouts, repeated open requests and missing-display recentering.
  Test Toolbox close/reopen and a second-process restart with isolated user data.
- [x] Restore an independent maximized toolbox formation after restarting
  Electron, then restore its previous layout.
- [x] Reopen a one-cell standalone placeholder at its saved size and position,
  in build mode with its startup alert.
- [ ] Test truly interrupted writes/runs.

All formations are saved, including closed secondary groups. Main close or
normal application quit also saves which hosts are open: these reopen at startup.
Previously closed groups wait for a named-module request such as Toolbox.
Standalone placeholders reopen if left open at shutdown, but still have no
dedicated button to reopen them after they are closed individually. Restoring
one starts in build mode and flashes it three times, including at the one-cell
minimum; build mode cannot end until it is attached or deleted.

## Replacing the separate-window app

- [x] Give the prototype the app's behaviour: saving and reopening, the toolbox
  opening on its own, snapping either way, and dragging and separating while
  maximized.
- [x] The user has tried the prototype and accepts it in place of the app.
- [x] Make the shared host the app's entry point, carrying over saved windows.
- [x] Remove the separate-window code, its test and the unused page paths, and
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

- [x] Run focused model tests and `node --test`; exercise real Electron/Windows
  shapes and native blur, not just geometry or an offscreen renderer.
- [ ] Test taskbar thumbnails and real taskbar restore behavior for attached
  and detached hosts.
- [x] Capture baseline frame sequences over an app-owned backdrop for moving,
  resizing and maximizing/restoring; limit capture to the test area.
- [ ] Capture frame sequences through snapping and separating.
- [ ] Measure normal and maximized formation performance against the existing
  standalone baseline, including several modules. Do not assume one host is
  automatically faster.
- [ ] Test multiple displays, non-100% scaling, missing displays and a packaged
  `.exe` on another computer where available; record anything not tested.
- [x] Confirm baseline standalone windows, controls, hover, transparency, saved
  state and other applications' painting in the earlier full Electron regression.
- [ ] Resolve the subsequent full native-window hit-test failure and rerun that
  regression after the latest builder/tool changes.
- [x] Obtain a quick user visual/physical-input review of the latest builder
  and tool checklist; record acceptance and its limited scope.
- [ ] Obtain a visual review of the complete behavior and record failures and
  non-obvious fixes in [tried-ideas.md](./tried-ideas.md) and
  [experiments/](./experiments/).

Only mark the hybrid design complete after its behavior and regressions are
verified together. Baseline tests for separate windows are not proof for it.

## Next implementation and remaining gates

Toolbox now has Placeholder, Button, Label, Input and Labeled Input grid cells. Placeholders can resize to
one cell while remaining temporary standalone windows only in build mode.
Modules own movable button tools, and simple right-click menus remove custom
tools while protecting predefined ones. The user accepted the latest checklist
in a quick test; those basic manual checks are done.

The user accepted the current grid-integrated context menu and input focus,
line masking and hover. Label and input tools have focused automated coverage;
broader manual review remains.
The remaining hosting gates include
exhaustive stage 2 input and attach/detach-frame validation, focus handling
and lifecycle checks.
Explain the proposed
implementation briefly and obtain the user's approval before starting another
roadmap implementation.

General overlapping tool/element ownership, tile-state persistence and
synchronized content flips remain later work; the toolbox cell integration
does not implement overlapping tile persistence, and control-button flips do
not implement content reveal. Browser, taskbar, performance, multi-display and
packaging gates are still open.
