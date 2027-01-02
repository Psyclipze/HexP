import { readFileSync, writeFileSync } from "node:fs";
import { validButtonTools } from "../ui/module-tools.js";
import { validTextTools } from "../ui/text-tools.js";

// How much of a restored window has to be on a screen, so it can still be grabbed.
const MIN_VISIBLE = 64;

function readAll(file) {
  try {
    const states = JSON.parse(readFileSync(file, "utf8"));
    if (states && typeof states === "object") return states;
    console.error("Could not load window state: invalid saved state");
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Could not load window state:", error);
  }
  return {};
}

export function loadWindowState(file, name, minWidth, minHeight) {
  const state = readAll(file)[name];
  if (!state) return null;
  const { x, y, width, height, anchor } = state;
  // The anchor is between pixels after snapping to another window's grid.
  if (![x, y, width, height].every(Number.isSafeInteger) || ![anchor?.x, anchor?.y].every(Number.isFinite) ||
      width < minWidth || height < minHeight) {
    console.error("Could not load window state: invalid saved state");
    return null;
  }
  let content;
  if (state.content !== undefined) {
    if (!state.content || typeof state.content !== "object" || Array.isArray(state.content)) {
      console.error("Could not load window state: invalid saved content");
      return null;
    }
    content = state.content;
    if (content.tools !== undefined && !validButtonTools(content.tools, { id: name, content })) {
      console.error("Could not load window state: invalid saved tools");
      return null;
    }
    if (content.textTools !== undefined && !validTextTools(content.textTools)) {
      console.error("Could not load window state: invalid saved text tools");
      return null;
    }
  }
  return {
    area: { x, y, width, height },
    anchor: { x: anchor.x, y: anchor.y },
    maximized: state.maximized === true,
    ...(content !== undefined ? { content } : {}),
  };
}

export function loadGroupState(file) {
  const state = readAll(file).__groups;
  if (!Array.isArray(state)) return [];
  const groups = [];
  for (const candidate of state) {
    if (!candidate || typeof candidate.id !== "string" || !Array.isArray(candidate.members)) {
      console.error("Could not load window groups: invalid saved state");
      continue;
    }
    const members = [];
    const occupied = new Set();
    for (const member of candidate.members) {
      if (!member || typeof member.id !== "string" ||
          !Number.isInteger(member.position?.q) || !Number.isInteger(member.position?.r)) {
        console.error("Could not load window groups: invalid saved member");
        members.length = 0;
        break;
      }
      if (member.layout !== undefined && (!member.layout || typeof member.layout !== "object")) {
        console.error("Could not load window groups: invalid saved layout");
        members.length = 0;
        break;
      }
      if (member.layout && (!validMemberLayout(member.layout) ||
          (member.layout.content?.tools !== undefined &&
            !validButtonTools(member.layout.content.tools, { id: member.id, content: member.layout.content })) ||
          (member.layout.content?.textTools !== undefined &&
            !validTextTools(member.layout.content.textTools)))) {
        console.error("Could not load window groups: invalid saved layout");
        members.length = 0;
        break;
      }
      const key = `${member.position.q},${member.position.r}`;
      if (occupied.has(key)) {
        console.error("Could not load window groups: overlapping saved members");
        members.length = 0;
        break;
      }
      occupied.add(key);
      members.push({
        id: member.id,
        position: { q: member.position.q, r: member.position.r },
        ...(member.layout ? { layout: member.layout } : {}),
      });
    }
    if (members.length) groups.push({ id: candidate.id, members });
  }
  return groups;
}

export function validMemberLayout(layout) {
  if (!layout || typeof layout !== "object") return false;
  const area = layout.area;
  const anchor = layout.anchor;
  return Boolean(area && Number.isSafeInteger(area.x) && Number.isSafeInteger(area.y) &&
    Number.isSafeInteger(area.width) && Number.isSafeInteger(area.height) &&
    area.width > 0 && area.height > 0 &&
    anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) &&
    typeof layout.maximized === "boolean");
}

export function getSavedGroupForMember(groups, memberId) {
  if (!memberId) return null;
  return groups.find((group) => group.members.some((member) => member.id === memberId)) ?? null;
}

export function loadOpenHostState(file) {
  const state = readAll(file).__openHosts;
  if (state === undefined) return [];
  if (!Array.isArray(state) || state.some((id) => typeof id !== "string" || !id.trim())) {
    console.error("Could not load open hosts: invalid saved state");
    return [];
  }
  return [...new Set(state)];
}

export function saveGroupState(file, groups, openHosts) {
  try {
    const states = readAll(file);
    states.__groups = groups.map((group) => ({
      id: group.id,
      members: group.members.map((member) => ({
        id: member.id,
        position: { q: member.position.q, r: member.position.r },
        ...(member.layout ? { layout: member.layout } : {}),
      })),
    }));
    if (openHosts !== undefined) states.__openHosts = openHosts;
    writeFileSync(file, JSON.stringify(states));
  } catch (error) {
    console.error("Could not save window groups:", error);
  }
}

// While maximized, the area and anchor are the ones to go back to.
export function saveWindowState(file, name, { area, anchor, maximized = false, content }) {
  try {
    writeFileSync(file, JSON.stringify({
      ...readAll(file),
      [name]: {
        ...area,
        anchor,
        maximized,
        ...(content !== undefined ? { content } : {}),
      },
    }));
  } catch (error) {
    console.error("Could not save window state:", error);
  }
}

// The saved rectangle if it is still on a screen. Otherwise it is centred on the primary screen,
// keeping the saved size as far as it fits.
export function placeArea(saved, workAreas, primary, defaultSize) {
  const minVisibleWidth = Math.min(MIN_VISIBLE, saved?.width ?? MIN_VISIBLE);
  const minVisibleHeight = Math.min(MIN_VISIBLE, saved?.height ?? MIN_VISIBLE);
  const visible = saved && workAreas.some((screen) =>
    Math.min(saved.x + saved.width, screen.x + screen.width) - Math.max(saved.x, screen.x) >= minVisibleWidth &&
    Math.min(saved.y + saved.height, screen.y + screen.height) - Math.max(saved.y, screen.y) >= minVisibleHeight);
  if (visible) return saved;
  const size = saved ?? defaultSize;
  const width = Math.min(size.width, primary.width);
  const height = Math.min(size.height, primary.height);
  return {
    x: primary.x + Math.round((primary.width - width) / 2),
    y: primary.y + Math.round((primary.height - height) / 2),
    width,
    height,
  };
}
