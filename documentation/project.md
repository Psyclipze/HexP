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
richer live state and attach/detach frame stability still need verification.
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
  starts off, and is not saved. Its icon stays visible after the flip; green
  tint indicates the active mode. Toolbox and Split flip into view only while
  building. Module creation, snapping, Split and programmatic Join are gated.
- Each group has one close/minimize/maximize set on main, or its first module
  when main is absent. Other attached modules can split in build mode; the
  anchor cannot. Closing main ends the app; closing a secondary host closes
  its whole group without forgetting the saved group.
- Closing main snapshots every still-open host; all those hosts reopen at startup.
  Previously closed groups remain saved without opening automatically.
  Opening Toolbox restores its saved shape,
  attachments, contents and maximized/restore layouts, or focuses its existing
  host. Future named-module links should reuse the same group-reopen mechanism.
- The toolbox has one draggable placeholder tool. Its palette button is a
  hexagon, but the created placeholder is currently a 240 x 240 multi-cell
  module, not yet a single-hexagon filler. Pressing the tool immediately creates
  its real host under the cursor; dragging moves it, and release either snaps
  it onto an eligible formation or leaves an independent window. Dropping
  inside another module is not an overlap-placement feature.
  The inactive preview stays cell-clipped while the toolbox retains pointer
  capture, without native mouse passthrough. Closing/cancelling it stops native
  blur updates; see [live palette drag](experiments/controls.md#live-palette-drag).
- Hole, overlap and ordered tile-group support exists in the model only; those
  definitions are not yet rendered or saved. Control flips are not the future
  content-reveal system.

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
