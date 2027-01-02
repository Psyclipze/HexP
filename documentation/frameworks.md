# Frameworks, modules and SDKs

What HexP needs, and what each part is for. Versions are the ones it was built
with, not proven minimums.

## Install yourself

Needed once on a computer that builds HexP from source.

| What | Version used | What it is for |
| --- | --- | --- |
| Windows 11 | 26H2 | The blur uses Windows' own compositor. |
| Node.js, with npm | 26.13.1 / 10.8.1 | Runs the tooling and tests, installs the packages, and compiles the native module with its built-in `node-gyp`. |
| Python | 3.12.3 | Required by `node-gyp`. |
| Visual Studio 2022 Build Tools, workload *Desktop development with C++* | 17.14 | The C++ compiler and linker for `native/hex_blur.cpp`. |
| Windows 11 SDK (selectable in the same installer) | 10.0.26100.0 | Headers and libraries for the Windows APIs the blur uses, including C++/WinRT. |

VS Code is optional; it provides the F5 launch.

## Installed by `npm install`

Both are development dependencies listed in `package.json`.

| Package | Version used | What it is for |
| --- | --- | --- |
| `electron` | 45.8.2 | The application framework. Includes Chromium, which draws the pages, and its own Node.js, which runs the main process. |
| `electron-builder` | 26.18.0 | Packages the app as an installer or portable `.exe` (`npm run dist:win`). |

There are no runtime packages.

`npm install` also compiles the native module into `build/Release/hex_blur.node`.
The Electron program itself may only be downloaded on the first `npm start`. On a
fresh checkout, run that (or `npx install-electron`) before using F5.

## Used by the native blur module

Nothing extra to install: these come with Node.js, the Windows SDK and Windows.
The libraries are listed in `binding.gyp`.

| Part | What it is for |
| --- | --- |
| Node-API (`node_api.h`, version 8) | Lets JavaScript call the C++ code. It stays compatible across Node.js and Electron versions. |
| Windows.UI.Composition, through C++/WinRT (`windowsapp.lib`) | The blur of what is behind the window, and clipping it to the hexagons. |
| Direct2D (`d2d1.lib`) | Describes the hexagon outlines used for the clip. |
| Desktop Window Manager (`dwmapi.lib`) | Allows the window to sample what is behind it, and takes the app's own taskbar pictures (`electron/window-preview.js`). |
| DispatcherQueue (`CoreMessaging.lib`) | Required by the compositor on the app's thread. |

## Parts that need no package

- The interface is plain HTML, CSS, JavaScript and SVG, without a UI framework
  or bundler.
- Tests use Node.js' built-in `node:test`.
- Window positions are stored as JSON with Node.js' `fs`.
- Owned button tools and their positions/removals use the same saved module
  content. Current context menus use Electron's built-in `Menu`; the planned
  grid-cell menu does not yet replace it. Neither needs an additional package.

## Running a packaged app

Someone who only runs the packaged `.exe` needs Windows 11 with *Transparency
effects* turned on. They do not need Node.js, Python, Visual Studio or the SDK.
