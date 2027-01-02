# Shared host

The app's entry point is [`electron/main.js`](../../electron/main.js)
(`npm start` or F5). It began as a prototype next to a version with one native
window per module, which it has replaced.

It hosts attached main, toolbox and placeholder modules in one work-area-sized
transparent native window per formation. Modules have separate IDs, bounds, grid anchors, contents,
owned button tools and resize edges. Hosts manage module attachments; tool
ownership and saved local placement stay with each module.
State is saved in `%APPDATA%\hexp-browser`, in the
same format as the earlier version, so saved windows carry over.

Implementation: [`electron/main.js`](../../electron/main.js),
[`electron/formation.js`](../../electron/formation.js),
[`electron/host-state.js`](../../electron/host-state.js),
[`ui/renderer.js`](../../ui/renderer.js). Run the real-window checks with
[`e2e/app.mjs`](../../e2e/app.mjs):

```
.\node_modules\.bin\electron.cmd e2e\app.mjs
```

The test imports the app before Electron is ready, as the app's start-up
switches (`CalculateNativeWinOcclusion`) have no effect afterwards.

## Measured results

Measured on Windows build 26300, one 3440 × 1440 display at 100% scaling,
Electron 45.8.2:

- One `BrowserWindow` hosts both modules. The two main/toolbox outlines touch
  on the 40px grid. In the initial arrangement, `findHexSnap` gives them 16
  touching cell pairs with a 40px nearest-centre distance.
- The native shape catches clicks in both modules and passes clicks through
  outside the combined hexagon. Windows `WindowFromPoint` checked both the
  join and points around the outer shape.
- Clicking into either module's input and typing works. A pointer captured in
  one module keeps moving the whole formation across the join. The join is not
  a resize edge; both exposed outside edges are.
- At the time, each module had close, minimize, maximize and restore buttons.
  Those duplicate controls have since been replaced by one set per formation;
  see [group controls](./controls.md#group-controls-and-flipping).
- Resizing from all four edges and a corner preserves the join; moving keeps
  both modules aligned. Maximize fills the work area without overlap and
  restore returns both modules. Dragging main out of maximize keeps the grabbed
  spot under the cursor; dragging the docked toolbox carries on from where it
  is docked and main comes to it.
- Over a checkerboard and a large dark circle, the shared blur is continuous
  across the join. On one row, green-channel samples 34px either side of it
  were `20 22 24 26 29 33 36 41 59 67 74 82 90 99 108 116`; the slope through
  the join was no steeper than the neighbouring samples.
- The outline measured at the join and inside a module was 140 in the green
  channel, against 117 in the fill. Hover tilt crosses the join.
- A second Electron application reported `document.visibilityState ===
  "visible"` at rest, while the host was dragged, and while maximized. The
  control test first showed that this application becomes hidden under an
  ordinary opaque covering window.
- Screen capture on the 1600 × 1000 DIP test region sampled every 8px. A
  stationary press/release, movement in both directions, resizing from the
  left, right and top edges, and maximize/restore passed. A resting host does
  not redraw.

The original separate-window unit suite and end-to-end suite passed after
extracting the shared drag geometry. After the separate-window code was removed,
the suite had 44 tests. After the builder, control and saved-group additions,
both Electron regressions passed. After session restoration, live palette
dragging, the grey-fill fix and the closing-handle guard, `node --test` reports
59 passing tests and both Electron suites passed sequentially at that point. The native suite
checks normal-stacking preview pixels; the focused suite also checks late draw
notifications after preview cancellation/closure. See [testing](./testing.md).

After owned button tools, the latest full unit run passed 69 tests and both
focused Electron suites passed. The full native-window suite's later hit-test
failure remains unresolved; it must not be reported as currently passing.
Subsequent context-menu/removal changes passed renderer and button-tool checks.
The user quickly tested the latest checklist on 2027-01-02 and reported the
basic builder/tool behavior working, including no visible drag artifacts.
This does not replace measured attach/detach frames or exhaustive input tests.

## Parity with the separate-window app

Built so that the prototype could replace the app. Passed in the real-window test
with a simulated cursor:

- In build mode, the toolbox button opens its saved formation, or a standalone
  toolbox where it last was (centred if necessary). It joins when either it or
  main is released next to the other in build mode.
  The former Join button is no longer shown.
- A second start of the app shows the saved joined formation at the same place.
- Splitting a maximized formation keeps main maximized and moves the toolbox
  96px inward.

Only covered by unit tests: a formation from a missing display and reading state
saved by the separate-window app. Maximized secondary group close/reopen is now
also covered by the focused Electron test, including restarting with a maximized
independent toolbox formation and restoring its previous layout.

Built but not run on a screen: following the cursor to another display and
changes of display size.

## Gap while dragging (seen in the removed separate-window app)

The user saw a gap between the main area and the toolbox while dragging up and
left. A screen recording on 2027-01-01 showed it, and showed that F5 had started
**HexP Browser (Electron)**, the normal separate-window app: one window follows
the other, and the gap closes when the drag stops. Screen captures of quick
drags in the prototype showed no gap, and the user then tried it by hand and the
gap seemed to be gone.

Looking into the report turned up two real faults in the prototype's redraw
order:

- The window shape and blur moved before the page had drawn the new position,
  so the new shape clipped the old drawing.
- The `honeycomb-drawn` handler sent the layout again, so the page redrew
  without end. This also made the full test take about six minutes instead of
  under one.

The prototype now does what the separate-window app already did: the shape
stays open while dragging, and the blur is updated only when the page reports
it has drawn. The automated frame checks pass since. The two faults were fixed
together, so how much each contributed was not measured.

## Limits and next work

- Split creates a separate toolbox host; a grid drag returns the same
  module, and the entered text value survives both transitions and restarts.
- Secondary formations are now saved and restored when a named member is
  opened; see [saved formations](./preview-and-state.md#saved-formations).
  Standalone placeholders have no dedicated reopen button.
  Hosts left open when main closes now reopen automatically at startup,
  including standalone placeholders; groups closed earlier do not.
- One host covers one display, so a formation reaching onto a second display
  is cut off there.
- Focus transfer, all-direction snapping, multi-display/mixed-DPI support and
  taskbar/Alt+Tab behavior remain unverified.
- The toolbox's Placeholder cell creates a live independent host under the cursor at press and
  forwards its drag to the existing host snap path. The preview stays
  cell-shaped and inactive, without native mouse passthrough. Closing stops its
  draw notifications; see [live palette drag](./controls.md#live-palette-drag).
  The old programmatic
  target-based `placePlaceholder` helper remains main-oriented and is not used
  by the toolbox. Arbitrary interior placement and overlap remain unimplemented.
- Placeholders start multi-cell but can shrink to one cell and grow again.
  They can stand alone only in build mode; attached placeholders show Split,
  standalone placeholders show Delete, and neither has minimize/maximize.
  Tile holes, layers and overlap
  permissions exist in the model but are neither rendered nor saved yet.
- Button tools occupy existing module cells without creating a native host.
  Right-dragging stays inside the owner in build mode; a simple right-click
  opens a removal menu. Only custom tools can be removed. The Button toolbox
  cell can create an unassigned tool in any open module. Larger footprints,
  cross-module spans and grid-integrated menus remain future work; see
  [owned tools](./controls.md#owned-button-tools).

No change to native window bounds is needed during a move or resize: the host
keeps covering the work area, matching the existing anti-flicker strategy.

## Placeholder snapping

A detached placeholder initially did not snap because the release handler only looked
for the main and toolbox hosts. It now searches eligible hosts using the same
40px hex-grid snap in build mode, preserving the main host if present. A non-main formation
uses its first module as the resize and maximize lead.

[`e2e/placeholder-snap.mjs`](../../e2e/placeholder-snap.mjs) drives the real
Electron windows with a simulated cursor and isolated user data. It passed for
placeholder to main, main to placeholder, placeholder to detached toolbox,
and the resulting two-module formation to main. It also checked that the
standalone toolbox formation maximizes. These automated checks alone do not
verify physical input, all directions or frame transitions. The user later
quickly checked dragging and Split/Join with physical input and reported them
working; exhaustive directions and measured frames remain open. Secondary group restoration was
subsequently checked as described in [saved formations](./preview-and-state.md#saved-formations).

## Snap distance and seam gaps

The user reported that placeholders and the toolbox sometimes jump about two
hexagons when snapped. The old search prioritized fewer seam gaps over distance
within an 80px radius. With a 320 x 240 target at (0, 0) and a 240 x 240
module released at (310, -110), a geometry check returned a 76.02px move
instead of a touching candidate 11.70px away.

The search still requires a touching position within the 40px threshold, but
now considers moves up to 60px and ranks each by its distance plus 13.33px per
seam gap. It chooses the 11.70px candidate in that example. The existing
side-by-side seam tests still pass, but near a corner a closer candidate may
retain a seam gap rather than jumping farther. This does not implement overlap
or individual-tile snapping.

Unit tests check corner approaches on all four sides and the 60px maximum. The
focused Electron test checks that a placeholder released near a main-window
corner joins within 25px of its release point. It uses a simulated cursor, not
physical mouse input. The user accepted basic snapping in the quick checklist
test on 2027-01-02; exhaustive approaches and competing hosts remain unverified.
