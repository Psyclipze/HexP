# Project HexP

## Idea

HexP is intended to be a framework for building custom windows and apps from
modules arranged on a hexagonal grid.

For example, a user could open the toolbox, select browser tools, and add an
address bar, navigation controls and a content area to a main window to build a
web browser. More configuration will be needed; this is the general idea.

## Chosen direction: hybrid hosting

A module is a piece of the app, not necessarily a native operating-system
window. Modules attached in a formation should share one native host and behave
like one window. A detached module can instead have its own native host. For
example, snapping the toolbox to the main window should make it part of the
same host; separating it should give it a host of its own.

Modules should keep their identity and contents across these transitions.
Preserving live state, focus and appearance while moving between hosts still
needs to be prototyped and verified. Individual modules and tiles must not
automatically require a native window.

Some modules depend on others: for example, an address bar must know which
browser content it controls. Whether to require such modules to share a group
or to offer another way to configure their relationship is **undecided**. Make
that decision after proving the hosting approach.

The current app still uses separate native windows, even when they are joined.
A two-module shared-host prototype is available separately, but the hybrid
design is not integrated. See the [hybrid roadmap](hybrid-hosting-roadmap.md)
for the migration and verification.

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
