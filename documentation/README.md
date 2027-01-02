# HexP documentation

What the project has to do, how it does it, and where the details are.

| Document | Read it for |
| --- | --- |
| This page | Each requirement, its solution and its state. |
| [tried-ideas.md](./tried-ideas.md) | Short list of what failed and what works. Read before changing the window. |
| [experiments/](./experiments/) | The detailed record: experiments, measurements, causes and dead ends. |
| [project.md](./project.md) | Project idea, chosen hybrid direction and browser reference. |
| [hybrid-hosting-roadmap.md](./hybrid-hosting-roadmap.md) | Hybrid hosting stages and verification gates. |
| [frameworks.md](./frameworks.md) | What has to be installed, and why. |
| [../todo.md](../todo.md) | What comes next. |

## Requirements and solutions

State: **Done** works as required, **Partly** has known gaps, **Open** is not
built. What has only been checked in part is listed
[further down](#not-verified).

Attached modules share one native window and a detached module gets its own.
Current module types are main, toolbox and empty placeholders. Hosts manage
attachments; each module owns its button tools, including predefined controls.
The toolbox has Placeholder, Button, Label, Input and Labeled Input grid cells.
Placeholder creates a 240 x 240 module that can
be resized to one cell. Placeholders may be standalone only in build mode;
leaving build mode requires them to be attached or deleted. Main/toolbox and
three-module attachment cases are tested, not every larger formation.
In build mode, right-drag tools within their owner or right-click to remove
custom tools; predefined tools cannot be removed. The new Button tool is
unassigned. Text tools occupy whole cells within their owning module.
Configurable actions and cross-module tools remain future work.
See the [hybrid roadmap](./hybrid-hosting-roadmap.md) and
[shared-host experiment](./experiments/shared-host.md). The earlier version, with
one native window per module, was removed; its record is in
[grouping experiments](./experiments/grouping.md).

### Hybrid hosting

| Requirement | Solution | State |
| --- | --- | --- |
| Attached modules behave as one window | One native host per attached formation | Done for tested main/toolbox and three-module attachment cases |
| Detached modules can be independent windows | A separate native host for a detached module | Done for the toolbox; placeholders may be standalone only in build mode |
| Modules retain identity and contents across attach/detach | Host-independent module and formation model | Partly (live input value survives split/rejoin and restarts; focus unverified) |
| Related modules can communicate, including when detached | Group restriction or explicit configuration | Open (undecided) |
| Browser functionality and untrusted content | Use Zenigma as a reference; review security and evaluate embedding | Open (not audited or implemented in HexP) |

### Window appearance

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Frameless window with low opacity and a blurred background | Transparent Electron window, tint drawn by the page, blur from a native module | Done | [Blur](./experiments/blur.md) |
| The window is a honeycomb, not a rectangle | `setShape` with 1px strips; blur clipped to the cell polygons | Done | [Blur](./experiments/blur.md), [Shape](./experiments/window.md#shape) |
| Blur stays when the window is not focused | Host backdrop brush from Windows.UI.Composition | Done | [Blur](./experiments/blur.md#first-approach-electrons-acrylic) |
| All windows use the modular hexagon style | One window setup and one page for every window | Done | [Shared-host](./experiments/shared-host.md) |

### Moving and sizing

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Move by dragging inside; resize by dragging a side or corner | Pointer events and the cursor position; Windows cannot resize see-through windows | Done | [Moving and resizing](./experiments/window.md#moving-and-resizing) |
| Resizing adds or removes cells; existing cells stay put | Fixed cell size and a saved grid anchor | Done | [Moving and resizing](./experiments/window.md#moving-and-resizing) |
| No flicker while dragging, or when starting and ending | The window always covers the work area; only the honeycomb inside changes | Done for ordinary host frame checks and user quick visual test; measured live palette frames remain open | [Flicker](./experiments/window.md#flicker) |
| Maximize fills the screen as a rectangle; restore returns | The honeycomb grows to the work area, including cut-off cells | Done | [Maximize](./experiments/window.md#maximizing) |
| Reopen with the same position, size and cells | Saved after every change, per module | Done | [State](./experiments/preview-and-state.md#saved-position-and-size) |

### Controls

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| One set of close, minimize and maximize controls per window or group | Ordinary controls belong to main or the eligible control module; placeholders have Split when attached and Delete when standalone, with no minimize/maximize | Done (automated checks and user quick test) | [Buttons](./experiments/controls.md#group-controls-and-flipping) |
| Build mode for assembling windows and modules | Main's build hexagon toggles all hosts; starts off unless an unattached placeholder is restored; blocks exit until placeholders are attached or deleted | Done for tested behavior (automated checks and user quick test) | [Build mode](./experiments/controls.md#build-mode) |
| Resize from the close button's outer edges only | 7px strip on sides without a neighbouring cell | Done | [Buttons](./experiments/controls.md#resizing-next-to-the-buttons) |
| Drag from window controls without activating them | Start dragging after 4px of pointer movement; stationary clicks retain their actions | Done (automated checks and user quick test) | [Buttons](./experiments/controls.md#window-buttons) |
| Red close hover that keeps the blur | Translucent red fill | Done | [Buttons](./experiments/controls.md#hover-colours) |
| Circuit-style icons | SVG symbols; other styles kept as alternatives | Done | [Icons](./experiments/controls.md#icons) |
| Modules own movable button tools, including their default controls | Stable tool identities and saved local grid positions; right-drag within the owner in build mode; keep existing actions and host attachment behavior | Done (focused unit/Electron checks and user quick test) | [Owned tools](./experiments/controls.md#owned-button-tools) |
| Right-click tools to remove custom ones, not predefined controls | Raised ring has upper-layer hover, rotating entrance and reverse exit; Remove is build-only and revalidated, with a button-removal flip | Done for tested behavior (automated checks pass and user reports it works as intended; exhaustive edge cases remain open) | [Owned tools](./experiments/controls.md#owned-button-tools) |
| Add an unassigned Button tool from a toolbox grid cell | Circuit-style button icon; right-drag from attached or detached toolbox onto a free module cell without creating a window | Done (focused Electron checks and user quick test); action configuration and larger tools deferred | [Owned tools](./experiments/controls.md#owned-button-tools) |
| Reusable label, single-line input and splittable labeled-input tools | Module-owned tools, independent widths, label editing, Split, line masking and input hover | Partly (automated checks pass; user accepted input focus, line masking and hover; broader review remains open) | [Text tools](./experiments/controls.md#text-tools) |
| Tiles press down under the cursor, with their neighbours | Individual tiles with shared corners that move in depth | Done | [Tile hover](./experiments/controls.md#tile-hover) |
| Toolbox button opens one toolbox | Opens its saved formation, including attachments; repeated clicks focus the existing host | Done (automated Electron checks; toolbox is a placeholder) | [Saved formations](./experiments/preview-and-state.md#saved-formations) |
| Add placeholder modules from the toolbox grid | Use a persistently green grid cell without an icon, with a hover tooltip; brighten on hover and strengthen on drag; create a cell-clipped host under the cursor on press, then snap or keep it independent in build mode | Done (automated checks and user quick test) | [Live palette drag](./experiments/controls.md#live-palette-drag) |
| A live palette preview does not grey-fill the surrounding screen | Keep its native region cell-shaped and do not enable native mouse passthrough; the toolbox owns pointer capture | Done for native pixel checks and user quick test; exhaustive frame capture remains open | [Preview clipping](./experiments/controls.md#keeping-the-preview-off-the-rest-of-the-screen) |
| Closing or cancelling a preview cannot update a destroyed native handle | Remove its draw listener on close and guard closing/destroyed windows | Done for cancellation and explicit-close late-notification tests | [Late draws](./experiments/controls.md#draw-notifications-after-closing) |
| Placeholders can fill as little as one hexagon | Default size remains 240 x 240; retain a visible cell at minimum, allow growth from every edge, and preserve the size on restart | Done (automated resize/restart checks and user quick test) | [Roadmap](./hybrid-hosting-roadmap.md#next-implementation-and-remaining-gates) |
| A placeholder cannot remain a standalone window outside build mode | Block build-mode exit and ripple pure red across cell fills three times with a translucent opacity boost at the peak; restore such open hosts in build mode | Done (Electron checks and user quick test) | [Build mode](./experiments/controls.md#build-mode) |

### Taskbar

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| The thumbnail shows the window, not mostly empty space | The app supplies its own thumbnail pictures | Done (dark backdrop instead of blur) | [Thumbnail](./experiments/preview-and-state.md#taskbar-thumbnail) |

### Joining modules

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Every module, element and window can snap together without unexpected jumps, in build mode only | Search eligible hosts on the hex grid when released, balancing distance and seam gaps; bypass search outside build mode | Partly (placeholder/toolbox formations have automated and user quick checks; individual elements and exhaustive directions unverified) | [Snapping](./experiments/shared-host.md#snap-distance-and-seam-gaps) |
| A joined pair is and looks like one window | One native window with one shape and blur | Done | [Shared-host](./experiments/shared-host.md) |
| Split detaches and moves the module away | Own window, 96px away, 2s without snapping | Done | [Shared-host](./experiments/shared-host.md) |
| Close a secondary group without closing main | The group's host closes; Split a module first to close it alone | Done (automated Electron test) | [Shared-host](./experiments/shared-host.md) |
| One main window is always open | Closing it ends the app and keeps the saved formation | Done | [Shared-host](./experiments/shared-host.md) |
| Minimize/restore together | They are one window | Done (taskbar unverified) | [Shared-host](./experiments/shared-host.md) |
| Resize the formation | Outer edges resize the main or anchor area; the join is not an edge | Done for tested formations | [Shared-host](./experiments/shared-host.md) |
| Maximize the formation | The toolbox docks at its side of the screen; the main area fills the rest | Done | [Shared-host](./experiments/shared-host.md) |
| Remember each named window's formation | Save all host groups and retain closed groups; named-module buttons reopen their saved group | Done for current main and toolbox entry points (automated tests) | [Saved formations](./experiments/preview-and-state.md#saved-formations) |
| Restore all windows open when main closes | Save open host anchors separately from remembered groups; reopen those hosts at startup without duplication | Done (unit tests and three-process Electron check) | [Saved formations](./experiments/preview-and-state.md#saved-formations) |
| Other applications keep painting while HexP is over them | The window region is never a plain rectangle | Done (confirmed by the user) | [Cause](./experiments/window.md#other-applications-stopped-painting) |

### Future tile-based formations

| Requirement | Current basis | State |
| --- | --- | --- |
| Intentional holes and overlapping modules, tools and elements | Host-independent model accepts tile groups, holes, layers and overlap permissions; owned button tools currently occupy single existing cells | Partly (general overlap rendering and tile-definition persistence do not use these definitions) |
| Synchronized flips reveal another module's content | Existing control flips provide an animation example, not a content-reveal system | Open |

## Not verified

- Exhaustive cases beyond the user's quick checklist test on 2027-01-02.
  Placeholder sizing/controls, the warning ripple, owned tools, context menus,
  saved tool state and ordinary actions were reported working. The retained
  build icon still has no separate explicit review.
- Exhaustive raised context-menu physical input, including grid-edge and
  work-area-boundary cases beyond the user's general acceptance.
- Physical and visual review of text-tool placement, resizing, editing, grouping
  and persistence, including constrained modules; input focus, line masking and
  hover were accepted separately.
- Focus preservation and richer live content across host changes.
- Flicker in frame sequences when snapping and separating.
- Measured live palette-drag frame stability beyond the user's quick check
  for visible flicker, grey fill and lost blur.
- Taskbar and Alt+Tab behavior with a detached toolbox.
- Several displays and display scaling other than 100%.
- Speed of a maximized window (about 3,300 tiles).
- A packaged `.exe` on a second computer.
- F5 launch from VS Code was not pressed by the assistant; the same command
  (`electron.exe .`) was run.

Latest full unit run: 78 tests passed. Focused text-tool, button-tool and
placeholder Electron regressions passed.
On 2027-01-02 the user reported the latest raised context-menu behavior works
as intended, after the earlier builder/tool checklist was also accepted. This
is acceptance of tested behavior, not exhaustive testing. The full
native-window regression still failed its native hit-test check; the restart
stage did not run. See [testing](./experiments/testing.md) for the diagnostic and
remaining scope.

## Keeping this up to date

- A requirement or its state changes: edit the tables above and the
  [hybrid roadmap](./hybrid-hosting-roadmap.md).
- An approach fails or a fix is not obvious: add a line to
  [tried-ideas.md](./tried-ideas.md) and the details to the matching document in
  [experiments/](./experiments/).
- Say whether something was measured, only seen, or assumed.
