# Tasks

## Todo

- [ ] Implement option for hexagon orientation (in general tools should also have alternative orientation)
- [ ] Add tab/tabpage tools
- [ ] Add tool group for WebBrowser
    - [ ] Add url tool
    - [ ] Add web content
    - [ ] Add navigation tool
    - [ ] Add tab tool (maybe re-use general tab tool)
    - [ ] Add bookmark tool
    - [ ] Functionality to synchronize two videos (meaning stopping one will stop the other too, same for going forward or backward and so on, or have a combined remote for it)
- [ ] Add tool group for OS Browser
    - [ ] Add tool for browsing directories/files
- [ ] Analyze possibility of square cells grid

## In Progress

- [ ] Prototype and implement hybrid module hosting ([roadmap](documentation/hybrid-hosting-roadmap.md))
- [ ] Implement modular window builder functionality
    - [x] Implement tiles separately and not as one svg
    - [x] Add toolbox window with a draggable placeholder tool
    - [x] Add placeholder tool selection
        - [x] Hexagonal tool creates a placeholder module or standalone window
        - [x] Drag the real new module under the cursor from attached or standalone toolbox
        - [x] Drop as a separate window or snap immediately on release
        - [x] Prevent grey screen fill during live dragging; verify native pixels with normal stacking
        - [x] Ignore late draw notifications after preview cancellation or closure without a native-handle crash
        - [x] Quick-check placeholder dragging and snapping with physical mouse input
        - [ ] Extend validation to more populated destination formations
    - [x] Add global build mode with flipping Toolbox/Split controls and gated snapping
    - [x] Use one set of window controls per group and guard invalid Split requests
    - [x] Remember and reopen Toolbox attachments, contents and restore layouts
    - [x] Restore all hosts left open when main closes, including standalone modules
- [ ] Implement content tool and add it to toolbox
- [ ] Implement a title tile and add it to toolbox
- [ ] Implement placeholder tiles and add it to toolbox

## In Testing

- [ ] Visually and physically review text-tool placement, editing, resizing,
  grouping, host transitions and persistence (focused automated checks pass)
- [ ] Exhaustively verify raised context-menu physical input at grid and
  work-area edges (automated checks pass; user accepted the general behavior)
- [ ] Verify focus ordering and measured attach/detach frame stability beyond the quick smoke test
- [ ] Visually review the retained build icon specifically
- [ ] Verify taskbar/Alt+Tab and multi-display behavior

## On Hold

## Completed

- [x] Review input focus styling, grid-line masking and hover
  (user reported satisfaction; broader text-tool review remains open)
- [x] Implement reusable Label, Input and splittable Labeled Input tools, replace
  sample inputs and preserve legacy text; verify widths, context actions and
  persistence with focused automated checks
- [x] Review the raised context-menu behavior (user reports it works as intended)
- [x] Closing the current main window closes all windows and ends the app
  (Electron regression; multiple main windows are not implemented)
- [x] Add button tool and implement all current buttons as such even if they are "predefined"
  (module-owned tools, saved positions, build-mode right-dragging within the owner;
  automated checks and user quick test passed; configurable actions and larger tools remain later work)
- [x] Implement window buttons as a tool and add it to toolbox
  (Button cell creates an unassigned tool; existing controls retain their actions)
- [x] Add right-click context menus to tools with Remove for custom tools
  (build-mode-only removal; predefined tools protected; drag separation and
  persisted removal verified with renderer/Electron tests and user quick test)
- [x] Visually and physically verify right-dragging owned button tools and the Button toolbox cell
- [x] Visually verify the tool right-click menu and custom-tool removal
- [x] Quick-check toolbox colors, one-cell shrinking/growing/moving and placeholder Split/Delete controls
- [x] Visually verify the three-pulse red ripple and blocked build-mode exit
- [x] Quick-check saved tool positions/removals, Split/Join, maximize/restore and existing button actions
- [x] Quick-check live dragging for grey fill, visible flicker and lost blur
  (user reported all checklist items working on 2027-01-02; this is not exhaustive
  direction, focus, frame-sequence, taskbar or multi-display verification)
