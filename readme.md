# HexP

A framework in development for assembling hexagonal windows and apps with
Electron. A browser is one planned use.

Currently: a frameless main window shaped as a honeycomb, with low opacity and a blurred background behind the cells, and a toolbox that can be attached to it or stand on its own. Both are placeholders with a text field.

- Drag a side or corner of the honeycomb to resize: the cells keep their size and more or fewer of them are shown.
- Drag anywhere else to move the window.
- The three corner cells at the top right minimize, maximize and close. A thin strip along their outer edges resizes instead.
- The toolbox button to their left opens the toolbox in its own window. Click it again to focus the toolbox.
- Release a dragged toolbox or main window next to the other, on any side, and they join: their cells snap onto one grid and they become one window with one blur. The toolbox's Join button does the same.
- A joined toolbox moves, minimizes and maximizes with the main area. Resizing changes the main area only. When maximized, the toolbox docks at its side of the screen and the main area fills the rest.
- The Split button in the joined toolbox's corner gives it its own window again and moves it away.
- Closing the main window closes the whole app; closing the toolbox closes only that.
- Maximize fills the screen's work area as a full rectangle, with the cells cut off at the edges; the button then restores the earlier size. Dragging a maximized window also restores it, and dragging its edge resizes it from the maximized size.
- The app reopens with the position, size, cell layout and maximized state it last had, and with the toolbox if it was joined.

## Run

Requires Windows 11, with *Settings > Personalization > Colors > Transparency effects* turned on.

Building from source also needs Python and Visual Studio 2022 Build Tools with the *Desktop development with C++* workload and a Windows 11 SDK. People running a packaged `.exe` need none of these. See [documentation/frameworks.md](documentation/frameworks.md) for every module, framework and SDK and what it is for.

```
npm install
npm start
```

`npm install` compiles the native blur module. After changing `native/hex_blur.cpp`, run `npm install` again. Tests run with `node --test`; the on-screen test with `.\node_modules\.bin\electron.cmd e2e\app.mjs` (about a minute, leave the mouse alone).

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
