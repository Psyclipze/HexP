// What the app saves and reopens. Nothing here depends on a native window.
import { hexCells } from "../ui/honeycomb.js";
import { attachModule, LEAD } from "./formation.js";
import { screenToGrid, shiftLayout } from "./hex-grid.js";
import {
  getSavedGroupForMember, loadGroupState, loadOpenHostState, loadWindowState, placeArea, saveGroupState, saveWindowState,
} from "./window-state.js";

function minimumFor(id, screens) {
  return id.startsWith("placeholder-")
    ? screens.placeholderMinimum ?? screens.minimum
    : screens.minimum;
}

// A module at its saved place if that is still on a screen, otherwise centred on the primary screen.
export function savedModule(file, id, size, screens, layout) {
  const minimum = minimumFor(id, screens);
  const saved = layout ?? loadWindowState(file, id, minimum.width, minimum.height);
  return {
    module: {
      id,
      area: { ...placeArea(saved?.area, screens.workAreas, screens.primary, size) },
      anchor: { ...(saved?.anchor ?? { x: 0, y: 0 }) },
      ...(saved?.content !== undefined ? { content: saved.content } : {}),
    },
    maximized: saved?.maximized === true,
  };
}

// The modules the main host starts with: main, and those saved as joined to it.
export function startingModules(file, sizes, screens) {
  return savedHostModules(file, LEAD, sizes, screens);
}

export function startingHosts(file, sizes, screens) {
  const hosts = [startingModules(file, sizes, screens)];
  const opened = new Set(hosts[0].modules.map((module) => module.id));
  for (const id of loadOpenHostState(file)) {
    if (opened.has(id)) continue;
    const minimum = minimumFor(id, screens);
    if (!sizes[id] && !loadWindowState(file, id, minimum.width, minimum.height)) {
      console.error(`Cannot reopen saved host ${id}: its layout is missing or invalid`);
      continue;
    }
    const host = savedHostModules(file, id, sizes, screens);
    if (host.modules.some((module) => opened.has(module.id))) {
      console.error(`Cannot reopen saved host ${id}: its formation overlaps an already-open formation`);
      continue;
    }
    hosts.push(host);
    for (const module of host.modules) opened.add(module.id);
  }
  return hosts;
}

// Opening any saved member restores its whole formation, using the original anchor.
export function savedHostModules(file, memberId, sizes, screens) {
  const group = getSavedGroupForMember(loadGroupState(file), memberId);
  const leadId = group?.members.find((member) => member.id === LEAD)?.id ??
    group?.members[0]?.id ?? memberId;
  const savedLead = group?.members.find((member) => member.id === leadId)?.layout;
  const { module: lead, maximized } = savedModule(file, leadId, sizes[leadId], screens, savedLead);
  // The others follow if the anchor had to be placed anew.
  const dx = savedLead ? lead.area.x - savedLead.area.x : 0;
  const dy = savedLead ? lead.area.y - savedLead.area.y : 0;
  let modules = [lead];
  for (const { id, layout } of group?.members ?? []) {
    if (id === leadId || modules.some((module) => module.id === id)) continue;
    if (!layout && !sizes[id]) continue;
    modules = layout
      ? [...modules, {
          id,
          ...shiftLayout(layout, dx, dy),
          ...(layout.content !== undefined ? { content: layout.content } : {}),
        }]
      : attachModule(modules, { id, ...sizes[id] });
  }
  return { modules, maximized };
}

// Each host is { modules, restore }, where restore holds the layouts to go back to while maximized.
// Modules that are not in any host keep their last saved place.
export function saveHosts(file, hosts, { rememberOpenHosts = false } = {}) {
  const openIds = new Set(hosts.flatMap(({ modules }) => modules.map((module) => module.id)));
  const groups = loadGroupState(file).filter((group) =>
    group.members.every((member) => !openIds.has(member.id)));
  for (const { modules, restore } of hosts) {
    const leadId = (modules.find((module) => module.id === LEAD) ?? modules[0])?.id;
    const saved = (restore ?? modules).map(({ id, area, anchor }) => ({
      id,
      area,
      anchor,
      maximized: Boolean(restore) && id === leadId,
      content: modules.find((module) => module.id === id)?.content,
    }));
    for (const { id, ...layout } of saved) saveWindowState(file, id, layout);
    const lead = saved.find((module) => module.id === leadId);
    if (!lead || saved.length < 2) continue;
    const firstCell = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area)[0];
    const origin = firstCell(lead);
    groups.push({
      id: leadId,
      members: saved.map(({ id, ...layout }) => ({
        id,
        position: screenToGrid(firstCell(layout), origin),
        layout,
      })),
    });
  }
  const openHosts = rememberOpenHosts
    ? hosts.flatMap(({ modules }) => {
      const lead = modules.find((module) => module.id === LEAD) ?? modules[0];
      return lead ? [lead.id] : [];
    })
    : undefined;
  saveGroupState(file, groups, openHosts);
}
