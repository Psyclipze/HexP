# HexP documentation

What the project has to do, how it does it, and where the details are.

| Document | Read it for |
| --- | --- |
| This page | Each requirement, its solution and its state. |
| [tried-ideas.md](./tried-ideas.md) | Short list of what failed and what works. Read before changing the window. |
| [experiments/](./experiments/) | The detailed record: experiments, measurements, causes and dead ends. |
| [window-grouping-roadmap.md](./window-grouping-roadmap.md) | Grouping stages with checkboxes. |
| [frameworks.md](./frameworks.md) | What has to be installed, and why. |
| [../todo.md](../todo.md) | What comes next. |

## Requirements and solutions

State: **Done** works as required, **Partly** has known gaps, **Open** is not
built. What has only been checked in part is listed
[further down](#not-verified).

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
| A joined pair looks like one window | One shared blur drawn by the lowest window | Done, awaiting user confirmation | [Shared blur](./experiments/grouping.md#shared-blur) |
| The separator detaches and moves the window away | Leaves the group, moves 96px, 2s without snapping | Done | [Separating](./experiments/grouping.md#separating) |
| Closing closes only the clicked window | Main no longer closes the toolbox | Done | [Lifecycle](./experiments/grouping.md#closing-and-focus) |
| Minimize/restore together | | Open | [Roadmap](./window-grouping-roadmap.md) |
| Resize and maximize the formation | | Open | [Roadmap](./window-grouping-roadmap.md) |
| Remember groups | | Open | [Roadmap](./window-grouping-roadmap.md) |

## Not verified

- Clicks and hover exactly at the join of two grouped windows.
- Flicker in frame sequences when snapping and separating.
- Several displays and display scaling other than 100%.
- Speed of a maximized window (about 3,300 tiles) and of dragging a group.
- A packaged `.exe` on a second computer.
- F5 launch from VS Code was set up but not pressed by the assistant.

## Keeping this up to date

- A requirement or its state changes: edit the tables above.
- An approach fails or a fix is not obvious: add a line to
  [tried-ideas.md](./tried-ideas.md) and the details to the matching document in
  [experiments/](./experiments/).
- Say whether something was measured, only seen, or assumed.
