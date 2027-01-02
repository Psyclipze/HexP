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
Current module types are main, toolbox and empty placeholders. The toolbox has
one draggable tool; its palette icon is one hexagon, but it currently creates a
240 x 240 multi-cell module. Main/toolbox and three-module attachment cases
are tested, not every larger formation.
See the [hybrid roadmap](./hybrid-hosting-roadmap.md) and
[shared-host experiment](./experiments/shared-host.md). The earlier version, with
one native window per module, was removed; its record is in
[grouping experiments](./experiments/grouping.md).

### Hybrid hosting

| Requirement | Solution | State |
| --- | --- | --- |
| Attached modules behave as one window | One native host per attached formation | Done for tested main/toolbox and three-module attachment cases |
| Detached modules can be independent windows | A separate native host for a detached module | Done for the toolbox and placeholder |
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
| No flicker while dragging, or when starting and ending | The window always covers the work area; only the honeycomb inside changes | Done for ordinary host movement/resizing and maximize/restore frame checks; live palette frames unverified | [Flicker](./experiments/window.md#flicker) |
| Maximize fills the screen as a rectangle; restore returns | The honeycomb grows to the work area, including cut-off cells | Done | [Maximize](./experiments/window.md#maximizing) |
| Reopen with the same position, size and cells | Saved after every change, per module | Done | [State](./experiments/preview-and-state.md#saved-position-and-size) |

### Controls

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| One set of close, minimize and maximize controls per window or group | Controls on the main or anchor module; other modules have Split in build mode | Done (automated checks and user review) | [Buttons](./experiments/controls.md#group-controls-and-flipping) |
| Build mode for assembling windows and modules | Main's build hexagon toggles all hosts; starts off, keeps its icon with green tint when active; flips Toolbox and Split controls and gates assembly | Done for current controls (automated checks and initial user review; retained-icon adjustment not visually reviewed) | [Build mode](./experiments/controls.md#build-mode) |
| Resize from the close button's outer edges only | 7px strip on sides without a neighbouring cell | Done | [Buttons](./experiments/controls.md#resizing-next-to-the-buttons) |
| Red close hover that keeps the blur | Translucent red fill | Done | [Buttons](./experiments/controls.md#hover-colours) |
| Circuit-style icons | SVG symbols; other styles kept as alternatives | Done | [Icons](./experiments/controls.md#icons) |
| Tiles press down under the cursor, with their neighbours | Individual tiles with shared corners that move in depth | Done | [Tile hover](./experiments/controls.md#tile-hover) |
| Toolbox button opens one toolbox | Opens its saved formation, including attachments; repeated clicks focus the existing host | Done (automated Electron checks; toolbox is a placeholder) | [Saved formations](./experiments/preview-and-state.md#saved-formations) |
| Add tools from a hexagonal palette | Create a cell-clipped placeholder host under the cursor on press, move it during the drag, then snap on release or keep it independent | Done for tested attached/standalone toolbox drags and native preview clipping (physical-mouse review open) | [Live palette drag](./experiments/controls.md#live-palette-drag) |
| A live palette preview does not grey-fill the surrounding screen | Keep its native region cell-shaped and do not enable native mouse passthrough; the toolbox owns pointer capture | Done for normal-stacking native pixel checks at creation and after movement (physical-mouse confirmation open) | [Preview clipping](./experiments/controls.md#keeping-the-preview-off-the-rest-of-the-screen) |
| Closing or cancelling a preview cannot update a destroyed native handle | Remove its draw listener on close and guard closing/destroyed windows | Done for cancellation and explicit-close late-notification tests | [Late draws](./experiments/controls.md#draw-notifications-after-closing) |
| Single-hexagon placeholders fill space and shape formations | Current placeholder is a 240 x 240 module | Open for true single-cell creation | [Roadmap](./hybrid-hosting-roadmap.md#next-implementation-and-remaining-gates) |

### Taskbar

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| The thumbnail shows the window, not mostly empty space | The app supplies its own thumbnail pictures | Done (dark backdrop instead of blur) | [Thumbnail](./experiments/preview-and-state.md#taskbar-thumbnail) |

### Joining modules

| Requirement | Solution | State | Details |
| --- | --- | --- | --- |
| Every module, element and window can snap together without unexpected jumps, in build mode only | Search eligible hosts on the hex grid when released, balancing distance and seam gaps; bypass search outside build mode | Partly (placeholder and toolbox formations tested with simulated cursor; individual elements and all sides unverified) | [Snapping](./experiments/shared-host.md#snap-distance-and-seam-gaps) |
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
| Intentional holes and optional module overlap | Host-independent model accepts tile groups, holes, layers and overlap permissions | Partly (model only; renderer and host-state persistence do not use these definitions) |
| Synchronized flips reveal another module's content | Existing control flips provide an animation example, not a content-reveal system | Open |

## Not verified

- Every case by hand. The user accepted the shared-host prototype, group
  controls and initial build mode; the retained-icon adjustment and latest
  saved-group behavior have automated evidence but no explicit visual review.
- Focus preservation and richer live content across host changes.
- Flicker in frame sequences when snapping and separating.
- Live palette-drag frame stability and physical-mouse confirmation of the
  latest grey-fill fix.
- Taskbar and Alt+Tab behavior with a detached toolbox.
- Several displays and display scaling other than 100%.
- Speed of a maximized window (about 3,300 tiles).
- A packaged `.exe` on a second computer.
- F5 launch from VS Code was not pressed by the assistant; the same command
  (`electron.exe .`) was run.

Latest verification: 59 unit tests, the extended palette/session Electron
check, and the full native-window regression passed after removing preview mouse
passthrough and guarding late draw notifications. Normal-stacking palette drags
check retained capture, preview visibility and unchanged surrounding pixels;
cancellation/closure tests check stale draws cannot update destroyed handles.
See [testing](./experiments/testing.md) for scope; passing tests do not close
the remaining roadmap gates.

## Keeping this up to date

- A requirement or its state changes: edit the tables above and the
  [hybrid roadmap](./hybrid-hosting-roadmap.md).
- An approach fails or a fix is not obvious: add a line to
  [tried-ideas.md](./tried-ideas.md) and the details to the matching document in
  [experiments/](./experiments/).
- Say whether something was measured, only seen, or assumed.
