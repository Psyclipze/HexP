# Buttons, icons, tile hover and the toolbox window

Code: [`ui/renderer.js`](../../ui/renderer.js),
[`ui/index.html`](../../ui/index.html), [`ui/styles.css`](../../ui/styles.css),
[`ui/honeycomb.js`](../../ui/honeycomb.js).

## Window buttons

By default, the main or anchor module has minimize, maximize and close in the last cells
of its top row, with Toolbox and Build to their left on main. Toolbox and
attached modules' Split controls are visible only in build mode; hidden controls
leave plain hexagons in the same positions, with no click or keyboard target.
Other attached modules have no duplicate window controls.
Standalone modules have their own window controls and no Split button.

Placeholders have no minimize/maximize controls. In build mode their single
control is Split when attached and Close/Delete when standalone; in normal mode
that control is hidden. A placeholder may be standalone while building, but
leaving build mode is refused until it is attached or deleted.

Hit testing is done by the page from the pointer position (`buttonAt`), not by
CSS: the button's cell is a hexagon, and part of it may be a resize strip. The
hover state is a class set by the page, because CSS `:hover` would include the
strip and the buttons move from under a still pointer.

Pressing a control can also move the host: after 4px of movement the original
cursor position starts a drag, and its release does not activate the control.
A stationary click still performs the control action; pressing a resize strip
does not. The original screen cursor position is prepared on press, without
starting a drag until movement passes the threshold. Starting the drag on
every button press broke the existing stationary-click regression; transferring
pointer capture alone also allowed a dragged Minimize button to activate on
release, so the subsequent click is explicitly suppressed.

### Owned button tools

Button tools were brought forward from the later element work. A module owns
its button records in `content.tools`, with stable identities and module-local
axial grid positions. Hosts still manage module attachments; their main/anchor
module owns the host's controls. Default tools preserve their actions and
visibility rules. Close and Split use the same `control-close` identity, so a
moved control retains its position when the module splits or joins.

In build mode, right-drag a button to another free cell inside its owner.
Left-click still activates its action, and left-drag still moves the formation.
Occupied cells and other modules reject the drop; Escape, pointer cancellation
and capture loss restore the original placement. The preview turns red for an
invalid local drop. Tools snap to existing cells without changing the window
shape or blur; occupied text-tool cells reject button placement.

Right-button movement must pass 4px before a tool drag or Button palette
creation starts. A stationary right-click instead opens a six-cell ring around
the target, with Remove at the top-right.
Remove is available for custom tools in build mode; predefined controls and
palette entries cannot be removed. Outside build mode the menu remains available
on existing tools, with removal disabled. Removal validates current ownership
and build mode again when selected, so stale menus cannot remove protected or
transferred tools. Removing a custom tool updates its module and saved content.
Renderer and Electron tests cover click/drag separation, disabled predefined
removal, stale-menu rejection and removal persistence across restart.

The ring is drawn on a separate SVG overlay above the underlying controls,
offset 6px right and 5px down, with darker translucent fills, brighter outlines
and drop shadows. The entire ring and Remove icon rotate and grow together
from the ring's centre; the shadow fades in near the end. An SVG mask confines
the shadow to lower-grid cells and cuts out all upper-ring cells, so the upper
cells do not cast shadows on each other. The lower-grid part of the mask follows
the changing tile paths during hover. Reduced-motion mode shortens the entrance.
Hovering a ring cell directs the shared-corner press effect to the upper layer
and clears the lower-layer hover; the ring's outer corners remain fixed to its
native region. On dismissal the ring and icon rotate and shrink back to the
centre. Selecting Remove persists the change immediately and shows a
noninteractive copy of the old button flipping away while the ring closes.
Stale and rejected removals still leave the original tool intact.
When the ring would extend beyond the work area, it is shifted inside it as a
unit. The host temporarily adds the ring and shadow footprint to its native
region and the ring to its blur clip; closing the menu restores the base shape
after the exit animation. Redraws retain the region until then, so they cannot
clip the ring halfway through the exit. If dismissal interrupts the entrance,
the exit starts from the current animation progress rather than jumping to full size.

The earlier implementation was clipped at grid edges by `setShape`. Its
temporary hex paths also contained `NaN` because freshly created corners had
no hover depth; the very faint fills and lower stacking made depth harder to
see. Missing depth now defaults to zero. The Electron regression checks valid
paths, captures changed pixels outside the base grid, checks the actual
Windows region before/open/after Escape, clicks Remove on a top-edge tool, and
checks the maximized work-area boundary.
The same regression samples the animation midway and compares rendered pixels
with and without the shadow, checking that upper-cell interiors and the area
outside the lower grid are unchanged while the lower grid receives a shadow.
It also checks upper-only hover, synchronized mask paths, reverse dismissal,
the tool's flip and native-region continuity during removal. On 2027-01-02 the
user reported that the latest behavior works as intended. This general
acceptance does not establish exhaustive physical-input or display-edge coverage.

Toolbox has a second green grid cell, Button, with a circuit-style button icon.
Right-drag it to add an unassigned button to a free cell in any open module.
The destination module becomes the owner; editing afterward cannot transfer it.
Attached and detached toolboxes both work. Unassigned buttons have an explicit
tooltip and no configured action; action configuration is later work.

Positions save with module content, including maximized restore layouts and
Split/Join. A resize that removes a saved cell temporarily falls back to a free
visible cell without overwriting the saved position. Predefined controls take
priority over custom tools when there are too few cells; hidden custom tools
reappear when space returns. Invalid saved tool identities, actions or grid
coordinates are logged and rejected.

Opening the toolbox's native region for a button preview caused capture loss
in the simulated-input test: `lostpointercapture` with no held buttons followed
the right-button press, and no button was created. Keep native regions unchanged.
The toolbox retains capture, and other hosts render a temporary preview on their
existing destination cells through IPC. No preview window is created. The
[button-tool regression](../../e2e/button-tools.mjs) checks right-dragging,
invalid drops, Escape, creation across hosts, retained actions and restart.
Automated checks pass; the user quickly tested tool movement, creation,
cancellation, persistence and existing actions on 2027-01-02 and reported them
working. This is a manual smoke test, not exhaustive input verification. Larger
tools spanning modules, transfer between owners and action configuration are
not implemented.

### Text tools

Label, Input and Labeled Input occupy toolbox cells and are right-dragged into
free whole cells of an open module. The preset starts as an adjacent one-cell
label and four-cell input. Previews show the full footprint, including across
hosts; placement does not create another native window. Right-dragging an
existing tool moves it within its owner, while right-edge handles resize widths
in whole cells in build mode. An attached label moves its input when resized.
The context ring edits label text, splits an attached pair and removes tools.
Adjacent ungrouped labels and inputs join when placed or moved together.
Content, positions, widths and grouping are saved. A pair that no longer fits
is hidden until it fits again, without deleting its state.

The input's original 24px-high rectangular border began 11px from the top of
the cell. For the 40px-wide hexagon, the flat-sided middle begins about 11.55px
down and is about 23.09px high, so its corners extended outside the occupied
cells. The default focus outline extended farther. The input is now inset by
1px horizontally and vertically inside that middle, with its focus outline
offset inward. The Electron regression measures focused and unfocused bounds,
including widths of one, four and five cells.

Input focus now uses a 1px inset outline derived from the label's green hue,
brightened for visibility; the original label color was too dark to distinguish
well in a captured app image. A reusable SVG mask removes grid outlines only
where an input is drawn, leaving the cell fills and existing native blur intact.
The cutout follows the actual input bounds through resize and hover, and is
removed or hidden along with its tool. Reusing `data-tool-id` on the cutout
initially made existing tool selectors find the SVG rectangle instead of the
tool, breaking a drag; cutouts now use separate mask-specific attributes.

The first input-only hover moved and compressed the field independently of
the cell corners. The user reported that it could leave the moving grid border
and did not like the effect. A subsequent rigid grouping moved the label,
input and cells together, but merging all tools that shared a corner caused
every neighboring input to press down; the user asked to lessen this.

A labeled pair now shares one hover depth, while separate tools have their own.
Influence falls with distance to the tool, and shared corners take the average
of their groups' depths. Adjacent group depths are limited to 1.2px difference:
at a three-way corner the average can then differ by at most 0.8px from any
group, inside the input border's 1px inset. This reduces the hovered field's
movement when a neighboring field is still, rather than pulling that field
down. Groups touching the native outline stay fixed, and hover is reset while
a text tool is resized, including its preview.

The Electron regression samples pointer positions, neighboring four-cell and
one-cell inputs, a three-way junction, transitions, an outer edge and resizing.
It checks the input border against the actual moving cell polygons. Captured
app pixels confirm lines disappear inside the input and remain outside; the
cutout also tracks hover and resize. The input remains translucent, but
`capturePage` does not show native blur. On 2027-01-02 the user accepted the
focus styling and line masking, then reported satisfaction with the revised
hover. This does not establish exhaustive coverage.

The former renderer-created sample inputs are gone. Nonempty saved sample
text migrates into a labeled input if five free cells exist in a row. If not,
the old text remains saved, a warning is logged and a later module recording
retries migration.

A detached toolbox gains controls. Initially, the palette recalculated its
cells without reserving the existing text tools, so an input disappeared under
a palette entry after separation. Palette selection now reserves text-tool
coordinates, and compares cell coordinates rather than object identity because
the whole and visible cell lists contain different objects for the same cells.
The unit and focused Electron regressions check the reflow and input after
detachment. The text regression also covers placement in two modules, editing,
resize, grouping and Split, a detached toolbox drag to main, restart and legacy
migration, including a blocked migration that succeeds after enlargement.
These use simulated input; broader physical/visual review and constrained-layout
cases remain open.

### Resizing next to the buttons

The position of the close button changed several times:

| Step | Design | Why it changed |
| --- | --- | --- |
| 1 | Close in the top-right corner cell | The corner could not be used to resize. |
| 2 | One cell in from the corner | User wanted it back in the corner. |
| 3 | In the corner, about 7px of its whole border resizes | Only the outside edges should resize. |
| 4 | 7px strip (`BUTTON_BORDER`) only on sides without a neighbouring cell | Current. |

The other buttons use the same test. The strip follows exposed cell sides; on
a single-cell placeholder it can resize all four edges. Opposite edges are
never selected together just because the cell is narrow.

Elsewhere on the outline, the grab zones are 28px at the sides (they are
zigzags), 20px at top and bottom and 48px at corners.

### Hover colours

Close turns red, the others light up faintly. An opaque red hid the blur, so the
red is translucent.

## Icons

SVG symbols named `name-style` in `index.html`; `ICON_STYLE` picks the style.

| Style | Look | Note |
| --- | --- | --- |
| 1 | Glitch: cyan and magenta offset | First choice |
| 2 | Neon blades | Close icon only |
| 3 | Targeting display | Close icon only |
| 4 | Sliced bands | Readable at real size |
| 5 | Circuit traces with square nodes | **In use** (user's choice); finest detail is hard to see at real size |
| 6 | Slash blades, cyan to magenta | Readable at real size |

Circuit-style icons also exist for options (cog), back, forward, refresh,
toolbox, search and separator. Toolbox, separator (Split) and the circular
Build icon are connected; the other additional tools remain unimplemented.

To compare styles, temporarily place them in extra tiles of the running window;
large preview images alone did not show how they read at real size.

## Tile hover

Requirement: the side of a tile under the cursor is pressed down, like Metro
tiles, and touching tiles go with it. Tiles should later be movable.

Steps taken:

1. Tiles were one SVG path; each became its own element with an identity.
2. `hexMesh` gives adjacent tiles the same corner objects, so moving a corner
   moves every tile touching it and no gaps appear.
3. `hexHoverDepth` presses corners within 60px of the pointer, up to 4px, with a
   cosine falloff. The page eases towards that depth and darkens the fill.

Rules:

- Corners with fewer than three tiles (the outline) stay fixed, so the window
  shape and blur still match.
- The effect does not change hit areas. The blur does not tilt.
- The icon of a button moves down with its tile.

| Problem | Cause | Fix |
| --- | --- | --- |
| The tilt vanished on mouse press | Drag start redraws the layout and creates new corners | Keep corner depths keyed by their position relative to the grid origin across redraws |

## Toolbox window

- The toolbox button opens the toolbox in a second window (400 × 350 by
  default), including its saved attachments and restore layouts; clicking
  again restores and focuses the existing host. It is visible in build mode.
- All windows load the same page, so each gets the same style, buttons and blur.
- A secondary attached toolbox has Split in its corner in build mode; an anchor
  or standalone toolbox has the group's window controls. Drag in build mode to
  join another host.
- The toolbox's first available grid cell is the placeholder tool; its name is
  the hover tooltip, not a separate label. Dragging it creates a 240 x 240
  module, which can be resized down to one cell. The tool has no plus icon:
  the cell stays green while nearby tiles tilt, brightens on hover and gains a
  stronger green overlay during a drag.
- The next available grid cell is Button, with a circuit-style button icon.
  Right-dragging past 4px creates an unassigned tool on drop inside a module;
  a stationary right-click opens its protected context menu. See
  [owned tools](#owned-button-tools).
- A placeholder can be an independent host while building, but build mode
  cannot end until every placeholder is attached or deleted. In build mode it
  has Split while attached and Close/Delete while standalone; it has no
  minimize/maximize controls.

## Live palette drag

Pressing the toolbox's placeholder grid cell in build mode immediately creates
an independent host centered on the cursor. The cell has no separate palette
shape or label; hovering it shows the "Placeholder" tooltip. The toolbox keeps
pointer capture and forwards
move/release/cancel events to that host's normal drag lifecycle. The new window
is shown inactive without enabling native mouse passthrough. Pointer capture
in the toolbox routes drag input there; the preview does not take focus.
Its native shape stays confined to its cells, with
shape and blur updated on `honeycomb-drawn`. On release it returns to the normal
host drag policy.

On release, the existing 40px-trigger snap search runs; the new module either
joins an eligible formation or stays where it was dropped as a separate window.
No second module is created at release. Dropping over another module's interior
does not enable overlap placement. The older target-based `placePlaceholder`
API remains for programmatic uses, but is not used by toolbox pointer drags.

Moves and release are accepted while the new renderer is loading. A quick
release completes once the host is ready to show. Pointer cancellation, capture
loss, toolbox-host destruction or leaving build mode removes the unfinished
host. Intentional cancellation during loading is distinguished from a genuine
load failure, which is still logged and cleaned up.

Renderer tests cover start/move/end forwarding, capture loss, cancellation and
build-mode gating. An isolated Electron palette run checks initial position,
cursor following, a free drop, direct snap to main, attached/standalone toolbox
sources, early release/cancellation and build-mode exit. It uses simulated held
mouse input, not physical-mouse interaction or frame capture.

### Keeping the preview off the rest of the screen

The user reported screen-wide coloring when the new module appeared. The
preview inherited ordinary dragging's full-window native region even though
the toolbox, not the preview, owned pointer capture. `GetWindowRgn` confirmed a
1600 x 1000 region in the test area, both at creation and after movement.

Only live palette previews now keep a cell-shaped native region. Apply it on
`honeycomb-drawn`, alongside blur, rather than clipping ahead of the page's
redraw. Native bounds remain fixed; ordinary dragging keeps its existing open
shape. The region returns to normal host handling on release.

The first native screen test did not reproduce the user's coloring, but did
fail the region-size check. After clipping, both checks passed: the region
fits within the 240 x 240 module plus outline allowance, more than 50 samples
outside the module/existing formation change by at most 3 green levels, and
more than five cell centres change by over 6 levels, proving the preview is
visible. However, the user confirmed the grey background persisted.

The first test started the drag through IPC and made the windows always-on-top,
which masked the actual problem. Normal window stacking and held-button input
on the palette reproduce the grey fill: outside samples change by up to 188
green levels, at creation and after movement, despite the correct native region.
Removing `setIgnoreMouseEvents(true)` from preview creation makes both pixel
checks pass. The toolbox already owns pointer capture, so native mouse
passthrough is unnecessary. Keep `showInactive()` and the cell-shaped region.
The regression now uses that normal stacking and pointer path, checking that
the preview does not take focus and the toolbox retains capture.

### Draw notifications after closing

A test run exposed an uncaught "The handle is invalid" in the blur update.
The `honeycomb-drawn` listener could outlive its native window. Detach it when
closing starts and guard against closing/destroyed windows before updating
shape or blur. Palette cancellation and explicit preview closure tests inject
a late draw notification to check that it does not update a destroyed handle.

## Group controls and flipping

On joining, an ordinary secondary module's minimize and maximize cells become
plain hexagons and its close cell becomes Split in build mode, otherwise a plain
cell. A placeholder has Split when attached, including when it is the formation
anchor; after splitting it has Close/Delete. It never has minimize or maximize
controls. On splitting, ordinary standalone modules get their three window
controls back. The ordinary control tile paths and old/new icons animate through
a 360ms flip without changing native hit regions; reduced-motion settings
shorten the animation.

The user requested Split instead of Delete on attached placeholders. Stale
Delete requests are rejected until splitting. When the split leaves another
placeholder alone, mark it standalone too so build-mode exit remains blocked.
Splitting a maximized placeholder anchor must use its saved restore layout,
not its screen-sized maximized layout; re-anchor the remaining maximized group
or restore a lone remaining placeholder. Focused Electron tests cover both
placeholder-only and toolbox formations, including maximized splits.

The window regression test checked the single set of group controls, edge
resize, minimize, maximize, close and split with simulated input. The focused
placeholder test checked the running flip animations and that closing a
secondary group leaves main open. The animation's visible appearance and
physical-mouse interaction were subsequently tried by the user, who reported
that the behavior works as intended.

A redraw during host startup initially removed the animated tile paths before
the flip finished. The renderer now carries the elapsed animation time into
replacement paths, without restarting the icon animation. A detached host
receives its transition after it is shown, so the flip does not run while the
window is still hidden.

## Build mode

Build mode is application-wide and starts off on every launch unless an open
standalone placeholder requires editing; it is not saved with the formation.
Only main has its toggle, between Toolbox and Minimize.
The circular circuit-style build icon remains visible on both sides of the
flip; the hexagon gains a light green tint when active. Toolbox and Split flip between
plain cells and controls. Hidden controls do not intercept dragging or keyboard
focus. Existing toolbox windows stay open, but their Placeholder and Button
palette entries are disabled outside build mode. Existing custom button tools
stay visible, and their context menu disables removal outside build mode.

The main process gates snapping, Toolbox opening, placeholder placement, Split
and the programmatic Join API, so stale renderer requests cannot build while
the mode is off. It also blocks ending build mode while any placeholder is
standalone and flashes each such module red three times. Open standalone placeholders
restored at startup start the app in build mode and receive the same alert.
Each pulse lasts 600ms and colors only the cell fills pure red (RGB 255, 0, 0).
Cells ripple outward from the module centre, with delays normalized from 0 to
240ms across the visible cells. A single cell starts immediately. For a more
noticeable but still translucent peak, tint alpha rises by 20% of its remaining
transparency: the default 10% becomes 28%, and a customized 30% becomes 44%.
All three pulses return to the configured normal tint. Outlines, shadows and native
blur are not changed. Renderer tests check outward ordering and the single-cell case.
The focused Electron test checks staggered colors, timing, maximum red,
peak alpha (including a customized tint), restoration of the normal tint, and the absence of outline
animation and filters. These checks pass; the user accepted the three-pulse
ripple and blocked exit behavior in the quick checklist test on 2027-01-02.
Placeholders have a build-only Split control when attached and Close/Delete
when standalone, with no minimize/maximize controls. Their default 240 x 240
size can be resized down to 40 x 47, which
contains exactly one hexagon. Ordinary movement, resizing, close, minimize and
maximize remain unchanged for other modules. New hosts inherit the current
mode; switching main updates all hosts. Native shape and blur geometry are
unchanged by the flips.

One-cell standalone placeholders keep their saved position and size on restart.
State validation uses the placeholder-specific minimum, and screen placement
requires visibility only up to the saved cell's own dimensions; the usual 64px
threshold would otherwise recenter a 40 x 47 cell on every launch.

The user reported that a one-cell placeholder could not be enlarged or moved.
Its Delete button occupied the cell, and the old button resize hit test could
select opposite edges together. Further, a 40 x 47 rectangle can fall between
grid cells after resizing, leaving no cell for the host model. Edge selection
now follows the exposed side, and a resize that would leave no visible cell is
expanded just enough to retain an original cell without shifting the grid.
The focused Electron test grows and shrinks a cell from every edge, drags it
from Delete, and checks that a stationary Delete click still works.

At minimum width there may be fewer than five cells in main's top row.
Toolbox wraps to the next row instead of losing a control or placing it outside
the shape; Build and the three window controls remain in the top row. The
exposed edge of the leftmost top-row control remains a resize strip.

Renderer tests cover default-hidden controls, ordering, toggling, tint, flip
classes, hidden Split hit testing and narrow layouts. The focused Electron test
checks global mode propagation, blocked build requests and snapping while off,
successful snapping and separation while on, one-cell placeholder resizing,
blocked build-mode exit and startup recovery. These checks and all 69 unit
tests pass. The latest full Electron regression failed its native hit-test
check, although its movement, sizing, blur, frame and close checks passed;
see [testing](./testing.md). The user reviewed the initial
build-mode behavior positively. Retaining the icon on its active side is
checked by renderer and Electron tests; that icon adjustment still has no
separate explicit visual review. The placeholder/toolbox styling, one-cell
sizing and movement, attached Split/standalone Delete, warning and tool/menu
changes were reported working in the user's quick checklist test on 2027-01-02.
