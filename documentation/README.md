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
So far there are two modules, the main area and the toolbox, both placeholders.
See the [hybrid roadmap](./hybrid-hosting-roadmap.md) and
[shared-host experiment](./experiments/shared-host.md). The earlier version, with
one native window per module, was removed; its record is in
[grouping experiments](./experiments/grouping.md).

### Hybrid hosting

| Requirement | Solution | State |
| --- | --- | --- |
| Attached modules behave as one window | One native host per attached formation | Done for two modules |
| Detached modules can be independent windows | A separate native host for a detached module | Done for the toolbox |
| Modules retain identity and contents across attach/detach | Host-independent module and formation model | Partly (live input value survives split/rejoin; membership and layouts are saved, contents are not; focus unverified) |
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
| No flicker while dragging, or when starting and ending | The window always covers the work area; only the honeycomb inside changes | Done | [Flicker](./experiments/window.md#flicker) |
| Maximize fills the screen as a rectangle; restore returns | The honeycomb grows to the work area, including cut-off cells | Done | [Maximize](./experiments/window.md#maximizing) |
| Reopen with the same position, size and cells | Saved after every change, per module | Done | [State](./experiments/preview-and-state.md#saved-position-and-size) |

### Controls

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Close, minimize, maximize in hexagon cells at the top right | HTML buttons laid over the top-right cells | Done | [Buttons](./experiments/controls.md#window-buttons) |
| Resize from the close button's outer edges only | 7px strip on sides without a neighbouring cell | Done | [Buttons](./experiments/controls.md#resizing-next-to-the-buttons) |
| Red close hover that keeps the blur | Translucent red fill | Done | [Buttons](./experiments/controls.md#hover-colours) |
| Circuit-style icons | SVG symbols; other styles kept as alternatives | Done | [Icons](./experiments/controls.md#icons) |
| Tiles press down under the cursor, with their neighbours | Individual tiles with shared corners that move in depth | Done | [Tile hover](./experiments/controls.md#tile-hover) |
| Toolbox button opens one toolbox | It opens in its own window; a second click focuses it | Done (toolbox is a placeholder) | [Toolbox](./experiments/controls.md#toolbox-window) |

### Taskbar

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| The thumbnail shows the window, not mostly empty space | The app supplies its own thumbnail pictures | Done (dark backdrop instead of blur) | [Thumbnail](./experiments/preview-and-state.md#taskbar-thumbnail) |

### Joining modules

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Modules snap together on any side, at any position, without overlaps or holes | Search on the hex grid when a window is released; or the Join button | Done (all sides only unit-tested) | [Snapping](./experiments/grouping.md#snapping) |
| A joined pair is and looks like one window | One native window with one shape and blur | Done | [Shared-host](./experiments/shared-host.md) |
| Split detaches and moves the module away | Own window, 96px away, 2s without snapping | Done | [Shared-host](./experiments/shared-host.md) |
| Closing the toolbox closes only it | It leaves the formation | Done | [Shared-host](./experiments/shared-host.md) |
| One main window is always open | Closing it ends the app and keeps the saved formation | Done | [Shared-host](./experiments/shared-host.md) |
| Minimize/restore together | They are one window | Done (taskbar unverified) | [Shared-host](./experiments/shared-host.md) |
| Resize the formation | Outer edges resize the main area; the join is not an edge | Done | [Resizing](./experiments/grouping.md#resizing-a-formation) |
| Maximize the formation | The toolbox docks at its side of the screen; the main area fills the rest | Done | [Shared-host](./experiments/shared-host.md) |
| Remember the formation | Membership and layouts are saved on every change and reopened at start | Done | [Shared-host](./experiments/shared-host.md) |
| Other applications keep painting while HexP is over them | The window region is never a plain rectangle | Done (confirmed by the user) | [Cause](./experiments/window.md#other-applications-stopped-painting) |

## Not verified

- Each case by hand. The user reported nothing worse than the earlier version;
  the checks of minimizing, reopening and closing use a simulated cursor.
- Flicker in frame sequences when snapping and separating.
- Taskbar and Alt+Tab behavior with a detached toolbox.
- Several displays and display scaling other than 100%.
- Speed of a maximized window (about 3,300 tiles).
- A packaged `.exe` on a second computer.
- F5 launch from VS Code was not pressed by the assistant; the same command
  (`electron.exe .`) was run.

## Keeping this up to date

- A requirement or its state changes: edit the tables above and the
  [hybrid roadmap](./hybrid-hosting-roadmap.md).
- An approach fails or a fix is not obvious: add a line to
  [tried-ideas.md](./tried-ideas.md) and the details to the matching document in
  [experiments/](./experiments/).
- Say whether something was measured, only seen, or assumed.
