# Tasks

## Todo

- [ ] Implement option for hexagon orientation (in general tools should also have alternative orientation)
- [ ] Add url tool
- [ ] Add navigation tool
- [ ] Add tab tool
- [ ] Add bookmark tool

## In Progress

- [ ] Prototype and implement hybrid module hosting ([roadmap](documentation/hybrid-hosting-roadmap.md))
- [ ] Implement modular window builder functionality
    - [x] Implement tiles separately and not as one svg
    - [x] Add toolbox window with a draggable placeholder tool
    - [x] Add placeholder tool selection
        - [x] Hexagonal tool creates a placeholder module or standalone window
        - [ ] Make the created placeholder a single hexagon (currently 240 x 240)
        - [x] Drag the real new module under the cursor from attached or standalone toolbox
        - [x] Drop as a separate window or snap immediately on release
        - [x] Prevent grey screen fill during live dragging; verify native pixels with normal stacking
        - [x] Ignore late draw notifications after preview cancellation or closure without a native-handle crash
        - [ ] Extend populated-destination and physical-mouse validation
    - [x] Add global build mode with flipping Toolbox/Split controls and gated snapping
    - [x] Use one set of window controls per group and guard invalid Split requests
    - [x] Remember and reopen Toolbox attachments, contents and restore layouts
    - [x] Restore all hosts left open when main closes, including standalone modules
    - [ ] Implement content tool and add it to toolbox
    - [ ] Implement window buttons as a tool and add it to toolbox
    - [ ] Implement a title tile and add it to toolbox
    - [ ] Implement placeholder tiles and add it to toolbox

## In Testing

- [ ] Verify focus and attach/detach frame stability with real input
- [ ] Visually review retained build icon and latest saved-group reopening
- [ ] Confirm the latest live-preview grey-fill fix with physical mouse input and check drag frame stability
- [ ] Verify taskbar/Alt+Tab and multi-display behavior

## On Hold

## Completed

- [x] Closing the current main window closes all windows and ends the app
  (Electron regression; multiple main windows are not implemented)
