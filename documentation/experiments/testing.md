# Testing the window

## Unit tests

```
node --test
```

Covers the grid, button and resize hit testing, saved state, the group model,
snapping and blur sharing ([`test/`](../../test/)). 19 tests. They do not show
whether the real window looks right.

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
2. Import `electron/main.js`.
3. Inside `app.whenReady`, replace `screen.getCursorScreenPoint` with a function
   returning the simulated cursor.
4. Drive with
   `webContents.executeJavaScript("window.electronAPI.startDrag({})")`,
   `moveDrag()` and `endDrag()`, or send real events with
   `webContents.sendInputEvent`.
5. Read the layout with `window.electronAPI.getLayout()` and pass it to
   `hexCells` to work out where cells and joins are.

The assistant's scripts were deleted after use. Keeping a reusable one in the
repository would be worthwhile.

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
| `npm install` fails on the native module | Close running HexP windows; the file is locked |
