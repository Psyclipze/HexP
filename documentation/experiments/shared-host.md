# Shared host

The app's entry point is [`electron/main.js`](../../electron/main.js)
(`npm start` or F5). It began as a prototype next to a version with one native
window per module, which it has replaced.

It hosts a main area and toolbox in one work-area-sized transparent native
window. Both modules have separate IDs, bounds, grid anchors, contents,
controls and resize edges. State is saved in `%APPDATA%\hexp-browser`, in the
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
- Each module's close, minimize, maximize and restore buttons work. Closing
  the toolbox leaves the main module. Maximizing or minimizing from either
  module acts on the shared host.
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
`node --test` reports 44 passing tests and the real-window test passes.

## Parity with the separate-window app

Built so that the prototype could replace the app. Passed in the real-window test
with a simulated cursor:

- The toolbox button opens the toolbox in its own window where it last was, or
  centred. It joins when either it or main is released next to the other, or
  with the Join button.
- A second start of the app shows the saved joined formation at the same place.
- Splitting a maximized formation keeps main maximized and moves the toolbox
  96px inward.

Only covered by unit tests: reopening a maximized formation, a formation from a
missing display, and reading state saved by the separate-window app.

Built but not run on a screen: restoring a maximized window after a restart,
following the cursor to another display, and changes of display size.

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

- Split creates a separate toolbox host; Join and a grid drag return the same
  module, and the entered text value survives both transitions. The text is not
  saved between starts.
- One host covers one display, so a formation reaching onto a second display
  is cut off there.
- Focus transfer, all-direction snapping, multi-display/mixed-DPI support and
  taskbar/Alt+Tab behavior remain unverified.

No change to native window bounds is needed during a move or resize: the host
keeps covering the work area, matching the existing anti-flicker strategy.
