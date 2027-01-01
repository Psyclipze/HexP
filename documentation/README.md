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

The existing app still uses separate native windows. A separate shared-host
prototype has an attached main area and toolbox, split/rejoin, and saving and
reopening; it is not integrated into the app. Its automated checks pass; the
user has only checked dragging. See the
[hybrid roadmap](./hybrid-hosting-roadmap.md)
and [shared-host experiment](./experiments/shared-host.md).

### Planned hybrid hosting

| Requirement | Planned solution | State |
| --- | --- | --- |
| Attached modules behave as one window | One native host per attached formation | Partly (two-module prototype verified; not integrated) |
| Detached modules can be independent windows | A separate native host for a detached module | Partly (one-module split/rejoin prototype verified; not integrated) |
| Modules retain identity and contents across attach/detach | Host-independent module and formation model | Partly (live input value survives tested split/rejoin; membership and layouts are saved, contents are not; focus unverified) |
| Related modules can communicate, including when detached | Group restriction or explicit configuration; decide after the prototype | Open (undecided) |
| Browser functionality and untrusted content | Use Zenigma as a reference; review security and evaluate embedding | Open (not audited or implemented in HexP) |

### Window appearance

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Frameless window with low opacity and a blurred background | Transparent Electron window, tint drawn by the page, blur from a native module | Done | [Blur](./experiments/blur.md) |
| The window is a honeycomb, not a rectangle | `setShape` with 1px strips; blur clipped to the cell polygons | Done | [Blur](./experiments/blur.md), [Shape](./experiments/window.md#shape) |
| Blur stays when the window is not focused | Host backdrop brush from Windows.UI.Composition | Done | [Blur](./experiments/blur.md#first-approach-electrons-acrylic) |
| All windows use the modular hexagon style | One `applyHoneycomb` controller and one page for every window | Done | [Controls](./experiments/controls.md#toolbox-window) |

### Moving and sizing

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Move by dragging inside; resize by dragging a side or corner | Pointer events and the cursor position; Windows cannot resize see-through windows | Done | [Moving and resizing](./experiments/window.md#moving-and-resizing) |
| Resizing adds or removes cells; existing cells stay put | Fixed cell size and a saved grid anchor | Done | [Moving and resizing](./experiments/window.md#moving-and-resizing) |
| No flicker while dragging, or when starting and ending | The window always covers the work area; only the honeycomb inside changes | Done | [Flicker](./experiments/window.md#flicker) |
| Maximize fills the screen as a rectangle; restore returns | The honeycomb grows to the work area, including cut-off cells | Done | [Maximize](./experiments/window.md#maximizing) |
| Reopen with the same position, size and cells | Saved after every move and resize, per window name | Done | [State](./experiments/preview-and-state.md#saved-position-and-size) |

### Controls

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Close, minimize, maximize in hexagon cells at the top right | HTML buttons laid over the top-right cells | Done | [Buttons](./experiments/controls.md#window-buttons) |
| Resize from the close button's outer edges only | 7px strip on sides without a neighbouring cell | Done | [Buttons](./experiments/controls.md#resizing-next-to-the-buttons) |
| Red close hover that keeps the blur | Translucent red fill | Done | [Buttons](./experiments/controls.md#hover-colours) |
| Circuit-style icons | SVG symbols; other styles kept as alternatives | Done | [Icons](./experiments/controls.md#icons) |
| Tiles press down under the cursor, with their neighbours | Individual tiles with shared corners that move in depth | Done | [Tile hover](./experiments/controls.md#tile-hover) |
| Toolbox button opens one toolbox window | Second honeycomb window; a second click focuses it | Done (window is empty) | [Toolbox](./experiments/controls.md#toolbox-window) |

### Taskbar

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| The thumbnail shows the window, not mostly empty space | The app supplies its own thumbnail pictures | Done (dark backdrop instead of blur) | [Thumbnail](./experiments/preview-and-state.md#taskbar-thumbnail) |

### Grouping

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Windows snap together on any side, at any position, without overlaps or holes | Search on the hex grid when a window is released | Done | [Snapping](./experiments/grouping.md#snapping) |
| Joined windows move together | The dragged window shifts the others | Done (slight lag sometimes) | [Movement](./experiments/grouping.md#moving-together) |
| A joined pair looks like one window | One shared blur drawn by the lowest window | Done (confirmed by the user) | [Shared blur](./experiments/grouping.md#shared-blur) |
| The separator detaches and moves the window away | Leaves the group, moves 96px, 2s without snapping | Done | [Separating](./experiments/grouping.md#separating) |
| Closing a secondary window closes only it | It leaves the group | Done | [Lifecycle](./experiments/grouping.md#closing-minimizing-and-focus) |
| One main window is always open | Closing the last one ends the app and keeps the group | Done | [Lifecycle](./experiments/grouping.md#closing-minimizing-and-focus) |
| Minimize/restore together | One member's minimize or restore is passed to the others, from buttons or taskbar | Done (taskbar simulated) | [Lifecycle](./experiments/grouping.md#closing-minimizing-and-focus) |
| Resize the formation | Outer edges resize the main window; joined edges move in grid steps and take the other window along | Done (confirmed by the user) | [Resizing](./experiments/grouping.md#resizing-a-formation) |
| Maximize the formation | The other window docks at its side of the screen; the main window fills the rest | Partly (the toolbox overlaps the main window) | [Not solved](./experiments/grouping.md#not-solved-overlap-when-maximized) |
| Remember groups | Membership and layouts are saved on every change and reopened at start | Done | [Reopening](./experiments/grouping.md#reopening) |
| Other applications keep painting while HexP is over them | The window region is never a plain rectangle | Done (confirmed by the user) | [Cause](./experiments/window.md#other-applications-stopped-painting) |

## Not verified

- Each case by hand. The user found grouping generally good apart from
  maximizing; the individual checks of minimizing, reopening and closing use a
  simulated cursor and system commands.
- Flicker in frame sequences when snapping, separating, resizing and maximizing.
- In the hybrid prototype, anything beyond the user's brief check of dragging.
  In the normal app, a gap opens between joined windows while dragging.
- Several displays and display scaling other than 100%.
- Speed of a maximized window (about 3,300 tiles) and of dragging a group.
- A packaged `.exe` on a second computer.
- F5 launch from VS Code was set up but not pressed by the assistant.

## Keeping this up to date

- A requirement or its state changes: edit the tables above and the
  [hybrid roadmap](./hybrid-hosting-roadmap.md).
- An approach fails or a fix is not obvious: add a line to
  [tried-ideas.md](./tried-ideas.md) and the details to the matching document in
  [experiments/](./experiments/).
- Say whether something was measured, only seen, or assumed.
