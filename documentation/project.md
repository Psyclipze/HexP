# Project HexP

## Idea

HexP is intended to be a framework for building custom windows and apps from
modules arranged on a hexagonal grid.

For example, a user could open the toolbox, select browser tools, and add an
address bar, navigation controls and a content area to a main window to build a
web browser. More configuration will be needed; this is the general idea.

Every module, element and window should be able to snap together with others.
This includes future individual tiles and tile groups, not only today's
main window, toolbox and placeholder. The user should be able to place them
near the intended position without unexpected large jumps. Assembly and snapping
are enabled only in build mode; normal movement and resizing remain available
outside that mode.

Intentional holes are allowed in a formation. Future module types may overlap,
such as navigation placed over content, and synchronized tile flips may reveal
the underlying content. Keep module identity, ownership and layer information
separate; today's rectangular-module snapping is not the final placement policy.

## Chosen direction: hybrid hosting

A module is a piece of the app, not necessarily a native operating-system
window. Modules attached in a formation should share one native host and behave
like one window. A detached module can instead have its own native host. For
example, snapping the toolbox to the main window should make it part of the
same host; separating it should give it a host of its own.

Modules should keep their identity and contents across these transitions.
Text and placeholder contents survive the tested host transitions. Focus,
richer live state and measured attach/detach frame stability still need
verification beyond the user's quick checklist test.
Individual modules and tiles must not
automatically require a native window.

Some modules depend on others: for example, an address bar must know which
browser content it controls. Whether to require such modules to share a group
or to offer another way to configure their relationship is **undecided**. Make
that decision after proving the hosting approach.

Attached modules share one native host and a detached module has its own; this
works for main, toolbox and placeholders, including a tested three-module group.
This does not establish every larger formation or multiple main windows. See the
[hybrid roadmap](hybrid-hosting-roadmap.md).

## Current builder basis

- Main has a build toggle between Toolbox and Minimize. Build mode is global,
  starts off unless an open standalone placeholder is restored, and is not
  saved. Its icon stays visible after the flip; green
  tint indicates the active mode. Toolbox and Split flip into view only while
  building. Module creation, snapping, Split and programmatic Join are gated.
- Each group has one close/minimize/maximize set on main, or its first
  non-placeholder module when main is absent. Other attached modules can split
  in build mode. An attached placeholder can split even when it is the anchor;
  it has no minimize/maximize and switches to Delete when standalone.
  Closing main ends the app; closing a secondary host closes
  its whole group without forgetting the saved group.
- Closing main snapshots every still-open host; all those hosts reopen at startup.
  Previously closed groups remain saved without opening automatically.
  Opening Toolbox restores its saved shape,
  attachments, contents and maximized/restore layouts, or focuses its existing
  host. Future named-module links should reuse the same group-reopen mechanism.
- The toolbox has Placeholder, Button, Label, Input and Labeled Input tools
  integrated into grid cells.
  Placeholder has no plus icon, stays green through hover/drag, and shows its
  name as a tooltip. Its new module starts at 240 x 240 but can shrink to one
  cell and grow again. Pressing the tool with the left button immediately creates
  its real host under the cursor; dragging moves it, and release either snaps
  it onto an eligible formation or leaves an independent window. Dropping
  inside another module is not an overlap-placement feature.
  The inactive preview stays cell-clipped while the toolbox retains pointer
  capture, without native mouse passthrough. Closing/cancelling it stops native
  blur updates; see [live palette drag](experiments/controls.md#live-palette-drag).
- Placeholders may be standalone only while building. Ending build mode is
  blocked until they are attached or deleted. Each blocker receives three
  600ms pure-red pulses, rippling outward with up to 240ms cell delay and a
  translucent opacity boost (10% to 28% by default), then returns to its normal
  tint without changing blur or outlines. Open standalone placeholders restore
  in build mode with the same warning.
- Hosts manage module attachments; modules, including the main/anchor surface
  of a host, own their tools. Predefined window controls are button tools with
  stable identities. Right-drag in build mode moves a tool between free cells
  within its owner; tool ownership cannot currently transfer. Positions save
  through Split/Join, maximize/restore and restart. Larger tools may later span
  modules; this is not implemented.
- Right-drag the Button toolbox cell to create an unassigned button in an open
  module. It creates no native window. A simple right-click opens a
  grid-integrated six-cell ring around the target, with Remove at top-right;
  custom tools can be removed in build mode, but predefined tools cannot. The
  ring rotates and grows into view above the grid, with upper-layer hover and a
  shadow confined to the lower grid. It exits in reverse; a removed button flips
  away. The user reports that the latest behavior works as intended. Button
  action configuration remains future work.
- Label and single-line Input are separately placeable module-owned tools; the
  Labeled Input preset starts as a one-cell label and four-cell input. Their
  widths resize independently in build mode, and a label resize moves its
  attached input. Edit labels and split grouped pairs through the context menu;
  adjacent standalone labels and inputs can join again. Their state survives
  tested host transitions and restart. Legacy nonempty sample text is migrated
  when five free cells exist; otherwise it is retained and migration retried.
  The user accepted input focus, line masking and hover; broader physical and
  visual review remains open.
- Hole, overlap and ordered tile-group support exists in the model only; those
  definitions are not yet rendered or saved. Control flips are not the future
  content-reveal system.

On 2027-01-02 the user quickly tested the latest builder/tool checklist and
reported it working. This covers basic manual behavior and appearance, not
exhaustive focus, performance, frame-sequence, taskbar or multi-display checks.

## Browser functionality

Zenigma is a useful reference for browser functionality, but its implementation
should not be assumed ready to copy without further work. A brief inspection
found that Zenigma uses Electron and Chromium, disables Node integration and
enables context isolation in its main browser window, and denies default
session permission requests. It also uses Electron's `<webview>` tag with
`allowpopups`; Electron currently discourages `<webview>` and recommends
considering alternatives such as `WebContentsView`.

Chromium does not remove the need to design and review the app's security.
Browser content isolation, permissions, navigation, popups and embedding need
further work and verification. The inspection was not a security audit. For
reference, see Electron's [web embeds guide](https://www.electronjs.org/docs/latest/tutorial/web-embeds)
and [security guide](https://www.electronjs.org/docs/latest/tutorial/security).

## Links

- [Hybrid hosting roadmap](hybrid-hosting-roadmap.md)
- [Requirements and current state](README.md)
- [Frameworks](frameworks.md)
- [Tried ideas and experiment records](tried-ideas.md)
