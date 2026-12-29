import { readFileSync, writeFileSync } from "node:fs";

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
  return { area: { x, y, width, height }, anchor: { x: anchor.x, y: anchor.y }, maximized: state.maximized === true };
}

// While maximized, the area and anchor are the ones to go back to.
export function saveWindowState(file, name, { area, anchor, maximized = false }) {
  try {
    writeFileSync(file, JSON.stringify({ ...readAll(file), [name]: { ...area, anchor, maximized } }));
  } catch (error) {
    console.error("Could not save window state:", error);
  }
}

// The saved rectangle if it is still on a screen. Otherwise it is centred on the primary screen,
// keeping the saved size as far as it fits.
export function placeArea(saved, workAreas, primary, defaultSize) {
  const visible = saved && workAreas.some((screen) =>
    Math.min(saved.x + saved.width, screen.x + screen.width) - Math.max(saved.x, screen.x) >= MIN_VISIBLE &&
    Math.min(saved.y + saved.height, screen.y + screen.height) - Math.max(saved.y, screen.y) >= MIN_VISIBLE);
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
