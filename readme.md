# HexP

A framework in development for assembling hexagonal windows and apps with
Electron. A browser is one planned use.

Currently: a frameless main window shaped as a honeycomb, with low opacity and a blurred background behind the cells.

- Drag a side or corner of the honeycomb to resize: the cells keep their size and more or fewer of them are shown.
- Drag anywhere else to move the window.
- The three corner cells at the top right minimize, maximize and close. A thin strip along their outer edges resizes instead.
- The toolbox button to their left opens a separate hexagonal toolbox window. Click it again to focus the existing toolbox.
- Secondary windows show a separator icon in the same position. It detaches that window from its group and moves it away.
- Release a dragged window next to another one, on any side, and its cells snap onto the other's grid. Joined windows move together from either one and share one blur. They also resize, minimize and restore together, and reopen joined after a restart. Grouping is still in progress: when a joined pair is maximized, the toolbox overlaps the main window.
- Closing the main window closes the whole app; closing another window closes only that one.
- Maximize fills the screen's work area as a full rectangle, with the cells cut off at the edges; the button then restores the earlier size. Dragging a maximized window also restores it, and dragging its edge resizes it from the maximized size.
- Each window reopens with the position, size, cell layout and maximized state it last had. New windows get this by passing their own name to `applyHoneycomb`.

## Run

Requires Windows 11, with *Settings > Personalization > Colors > Transparency effects* turned on.

Building from source also needs Python and Visual Studio 2022 Build Tools with the *Desktop development with C++* workload and a Windows 11 SDK. People running a packaged `.exe` need none of these. See [documentation/frameworks.md](documentation/frameworks.md) for every module, framework and SDK and what it is for.

```
npm install
npm start
```

`npm install` compiles the native blur module. After changing `native/hex_blur.cpp`, run `npm install` again. Tests run with `node --test`.

In VS Code, press F5 to launch. Closing the window ends the debug session. In a workspace that also contains Zenigma, first pick *HexP Browser (Electron)* in the Run and Debug view.

## Shared-host prototype

The hybrid-hosting prototype is separate from the normal app and does not
change its saved state. Run it with `npm run prototype`, or choose **HexP
shared host prototype** in VS Code. Joined modules share one hexagonal host; the
toolbox button opens the toolbox on its own, and it joins when released next to
the main area. See
[the roadmap](documentation/hybrid-hosting-roadmap.md) for what is verified and
what remains.

## Window appearance

Requirements, solutions and their state are in [documentation/README.md](documentation/README.md).
What has been tried, and why the window works this way, is in [documentation/tried-ideas.md](documentation/tried-ideas.md), with details in [documentation/experiments/](documentation/experiments/).
The chosen direction is a shared host for attached modules and separate hosts
for detached modules. The shared-host prototype is separate from the current
app; the steps and test gates are in
[documentation/hybrid-hosting-roadmap.md](documentation/hybrid-hosting-roadmap.md).

- `ui/honeycomb.js` defines the cells (`HEX_WIDTH` sets their size); the window outline, blur and drawn lines all follow it.
- `native/hex_blur.cpp` draws the Windows blur clipped to the cells. Its strength is set by Windows.
- `ui/index.html` holds the window button icons; `ICON_STYLE` in `ui/renderer.js` picks the style (1, 4, 5 or 6). Close icons 2 and 3 have no minimize and maximize icons yet.
- `--window-tint` in `ui/styles.css` sets the tint drawn over it; a higher alpha makes the window more solid.
- The window itself always covers the screen's work area and only the honeycomb inside it moves and resizes, because changing a see-through window's bounds flickers. The taskbar thumbnail and its hover preview are pictures the app supplies itself (`electron/window-preview.js`), showing only the honeycomb on a dark backdrop instead of the blur.
