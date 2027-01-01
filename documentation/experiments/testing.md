# Testing the window

## Unit tests

```
node --test
```

Covers the grid, button and resize hit testing, saved state, the module model,
the shared layout, snapping, following a resize and docking
([`test/`](../../test/)). They do not show whether the real window looks right.

## End-to-end

```
.\node_modules\.bin\electron.cmd e2e\app.mjs
```

Runs the real app with visual and frame-sequence checks
([`e2e/app.mjs`](../../e2e/app.mjs)), for about a minute on the test machine.
Set `$env:E2E_FRAMES_ONLY='1'` for only the redraw and frame checks (about 20
seconds). The test-only main and toolbox are 700 × 500 and 280 × 240 DIP; the
backdrop and windows are confined to a synthetic 1600 × 1000 DIP region at the
top-right. Leave the mouse alone. It checks Windows' actual hit testing, the
shared blur, outside click-through, other-app painting and recorded screen
frames. Screenshots are opt-in with `E2E_SHOTS`; temporary test data is removed
afterwards. The full run starts the app a second time to check that the saved
formation reopens.

## Test machine

Windows build 26300, one display of 3440 × 1440 (work area 3440 × 1392), 100%
scaling, Electron 45.8.2.

## Driving the real app

A temporary `.mjs` script outside the project, run with:

```
.\node_modules\.bin\electron.cmd <script>
```

1. Point `app.setPath("userData", ...)` at a temporary folder and write a
   `window-state.json` there with known positions, for example main
   `200,150,500,400` and toolbox `800,160,400,350`. The real saved state stays
   untouched.
2. Register an `app.whenReady` handler that replaces
   `screen.getCursorScreenPoint` with a function returning the simulated cursor.
3. Then `await import` of `electron/main.js`, before Electron is ready, and do
   the rest in a second `whenReady` handler.
4. Drive with
   `webContents.executeJavaScript("window.electronAPI.startDrag({}, 'main')")`,
   `moveDrag()` and `endDrag()`, or send real events with
   `webContents.sendInputEvent`.
5. Read the layout with `window.electronAPI.getLayout()` and pass each module to
   `hexCells` to work out where cells and joins are.

The assistant's other scripts were deleted after use.

## Looking at the screen

- Open an own window behind the app as a backdrop, make all windows
  `setAlwaysOnTop(true)` and order them with `moveTop()`.
- Capture with `desktopCapturer.getSources` at the physical screen size and crop
  to the backdrop at once, so nothing private is saved.
- `toBitmap()` gives BGRA; take the median over several rows to skip outlines.
- Wait about 1.2s after changing the backdrop.
- For flicker, record with `desktopCapturer` and `getUserMedia` and compare
  frames. One screenshot misses it.

## Traps

| Trap | What to do |
| --- | --- |
| The real mouse disturbs a run | Log the received events and rerun before believing an odd result |
| `setBounds` on the app's window from a script | Do not: the app is not told and draws in the wrong place |
| Striped test page renders white | Give the body `min-height: 100vh` |
| Judging blur over a plain colour | Use a pattern |
| A straight colour edge hides a blur seam | Use a large dark shape to one side of the seam |
| Thin outlines are unreliable in video | Count changed pixels between frames |
| `capturePage` has no blur | Capture the screen |
| `app.exit` in a script still fires `closed` | To act like stopping from VS Code, use `process.kill(process.pid)` |
| `sendInputEvent` bypasses the window's region | For which window gets a click, ask `WindowFromPoint` |
| `npm install` fails on the native module | Close running HexP windows; the file is locked |
