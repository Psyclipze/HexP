// What the shared host saves and reopens, in the same file format as the separate-window app, so that
// saved windows carry over. Nothing here depends on a native window.
import { hexCells } from "../ui/honeycomb.js";
import { attachModule, LEAD } from "./formation.js";
import { screenToGrid, shiftLayout } from "./window-group.js";
import {
  getSavedGroupForMember, loadGroupState, loadWindowState, placeArea, saveGroupState, saveWindowState,
} from "./window-state.js";

// A module at its saved place if that is still on a screen, otherwise centred on the primary screen.
export function savedModule(file, id, size, { minimum, workAreas, primary }, layout) {
  const saved = layout ?? loadWindowState(file, id, minimum.width, minimum.height);
  return {
    module: {
      id,
      area: { ...placeArea(saved?.area, workAreas, primary, size) },
      anchor: { ...(saved?.anchor ?? { x: 0, y: 0 }) },
    },
    maximized: saved?.maximized === true,
  };
}

// The modules the main host starts with: main, and those saved as joined to it.
export function startingModules(file, sizes, screens) {
  const group = getSavedGroupForMember(loadGroupState(file), LEAD);
  const savedLead = group?.members.find((member) => member.id === LEAD)?.layout;
  const { module: lead, maximized } = savedModule(file, LEAD, sizes[LEAD], screens, savedLead);
  // The others follow if main had to be placed anew.
  const dx = savedLead ? lead.area.x - savedLead.area.x : 0;
  const dy = savedLead ? lead.area.y - savedLead.area.y : 0;
  let modules = [lead];
  for (const { id, layout } of group?.members ?? []) {
    if (id === LEAD || !sizes[id] || modules.some((module) => module.id === id)) continue;
    modules = layout
      ? [...modules, { id, ...shiftLayout(layout, dx, dy) }]
      : attachModule(modules, { id, ...sizes[id] });
  }
  return { modules, maximized };
}

// Each host is { modules, restore }, where restore holds the layouts to go back to while maximized.
// Modules that are not in any host keep their last saved place.
export function saveHosts(file, hosts) {
  const groups = [];
  for (const { modules, restore } of hosts) {
    const saved = (restore ?? modules).map(({ id, area, anchor }) => ({
      id,
      area,
      anchor,
      maximized: Boolean(restore) && (id === LEAD || modules.length === 1),
    }));
    for (const { id, ...layout } of saved) saveWindowState(file, id, layout);
    const lead = saved.find((module) => module.id === LEAD);
    if (!lead || saved.length < 2) continue;
    const firstCell = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area)[0];
    const origin = firstCell(lead);
    groups.push({
      id: LEAD,
      members: saved.map(({ id, ...layout }) => ({
        id,
        position: screenToGrid(firstCell(layout), origin),
        layout,
      })),
    });
  }
  saveGroupState(file, groups);
}
