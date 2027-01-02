# HexP

A framework in development for assembling hexagonal windows and apps with
Electron. A browser is one planned use.

Currently: a frameless main window shaped as a honeycomb, with low opacity and a blurred background behind the cells, a toolbox with a draggable placeholder tool, and empty placeholder modules. Main and toolbox also have prototype text fields.

- Drag a side or corner of the honeycomb to resize: the cells keep their size and more or fewer of them are shown.
- Drag anywhere else to move the window.
- Each window or attached group has one set of minimize, maximize and close controls. A thin strip along their outer edges resizes instead.
- Build mode starts off. Click the main module's build hexagon between Toolbox and Minimize to toggle it for all windows. Its circular circuit-style icon stays visible after flipping, with a lightly green-tinted hexagon while active.
- Build mode flips the Toolbox and attached modules' Split hexagons to reveal their controls; switching it off hides them again. The toolbox button opens the toolbox in its own window, or focuses it if already open.
- In build mode, press the placeholder tool to create a new module under the cursor immediately. Drag it to the desired location: release near an eligible formation's edge to snap it in, or elsewhere to keep it as a separate window. The created placeholder is currently 240 x 240, not a single hexagon.
- The dragged preview stays clipped to its cells without greying the surrounding screen; the toolbox retains drag capture. Closing or cancelling the preview stops its native blur updates.
- In build mode, release a dragged toolbox or main window next to the other, on any side, and they join: their cells snap onto one grid and they become one window with one blur. Outside build mode, moving and resizing still work but snapping and adding or splitting modules are disabled.
- A joined toolbox moves, minimizes and maximizes with the main area. Resizing changes the main area only. When maximized, the toolbox docks at its side of the screen and the main area fills the rest.
- An attached secondary module's corner becomes a Split button; its other window controls become plain cells. Split gives the module its own window and controls again.
- The main module anchors its group. Closing the main window closes the whole app; closing a separate window closes that window and its group.
- Maximize fills the screen's work area as a full rectangle, with the cells cut off at the edges; the button then restores the earlier size. Dragging a maximized window also restores it, and dragging its edge resizes it from the maximized size.
- The app reopens with the position, size, cell layout and maximized state it last had, and with the toolbox if it was joined.
- A separate toolbox also remembers its attached modules, shape and maximized/restore layouts. Closing its group keeps that configuration; clicking Toolbox opens the same group again, including after restarting the app.
- Closing main remembers every host still open and restores them on the next launch, including independent groups and standalone placeholders. Groups closed earlier stay saved but do not open automatically. Build mode still starts off.

## Run

Requires Windows 11, with *Settings > Personalization > Colors > Transparency effects* turned on.

Building from source also needs Python and Visual Studio 2022 Build Tools with the *Desktop development with C++* workload and a Windows 11 SDK. People running a packaged `.exe` need none of these. See [documentation/frameworks.md](documentation/frameworks.md) for every module, framework and SDK and what it is for.

```
npm install
npm start
```

`npm install` compiles the native blur module. After changing `native/hex_blur.cpp`, run `npm install` again. Tests run with `node --test`; the on-screen test with `.\node_modules\.bin\electron.cmd e2e\app.mjs` (about a minute, leave the mouse alone). It includes normal-stacking palette preview pixel checks. The focused builder and group-reopen test is `.\node_modules\.bin\electron.cmd e2e\placeholder-snap.mjs`; it uses isolated state, runs a separate palette fixture and three app processes for saved-session checks, and does not capture the screen. Run the two Electron suites sequentially to avoid interference.

In VS Code, press F5 to launch. Closing the window ends the debug session. In a workspace that also contains Zenigma, first pick *HexP* in the Run and Debug view.

## Window appearance

Requirements, solutions and their state are in [documentation/README.md](documentation/README.md).
What has been tried, and why the window works this way, is in [documentation/tried-ideas.md](documentation/tried-ideas.md), with details in [documentation/experiments/](documentation/experiments/).
Attached modules share one native window and a detached module gets its own;
what remains is in
[documentation/hybrid-hosting-roadmap.md](documentation/hybrid-hosting-roadmap.md).

- `ui/honeycomb.js` defines the cells (`HEX_WIDTH` sets their size); the window outline, blur and drawn lines all follow it.
- `native/hex_blur.cpp` draws the Windows blur clipped to the cells. Its strength is set by Windows.
- `ui/index.html` holds the window button icons; `ICON_STYLE` in `ui/renderer.js` picks the style (1, 4, 5 or 6). Close icons 2 and 3 have no minimize and maximize icons yet.
- `--window-tint` in `ui/styles.css` sets the tint drawn over it; a higher alpha makes the window more solid.
- The window itself always covers the screen's work area and only the honeycomb inside it moves and resizes, because changing a see-through window's bounds flickers. The taskbar thumbnail and its hover preview are pictures the app supplies itself (`electron/window-preview.js`), showing only the honeycomb on a dark backdrop instead of the blur.
