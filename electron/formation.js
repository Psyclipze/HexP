// The modules that share one host: where each one is, and what the host draws, blurs and clips for
// them. Modules are { id, area, anchor } in screen coordinates and lie on one hex grid. Nothing here
// depends on a native window.
import { cellShape, cornerAnchor, HEX_WIDTH, hexCells, moduleCells, ROW_HEIGHT } from "../ui/honeycomb.js";
import {
  dockOffset, findHexSnap, followResize, resizeLayout, resizeRules, shiftLayout,
} from "./hex-grid.js";

// The module that resizes and fills the screen. Others keep their size.
export const LEAD = "main";

const wholeCells = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area);
const leadModule = (modules) => modules.find((module) => module.id === LEAD) ?? modules[0];

// What the page needs to draw the modules, relative to the host window's top left corner.
export function pageModules(modules, bounds, maximized) {
  const lead = leadModule(modules);
  return modules.map(({ id, area, anchor, content, detached }) => ({
    id,
    width: area.width,
    height: area.height,
    anchor,
    content,
    detached,
    offset: { x: area.x - bounds.x, y: area.y - bounds.y },
    maximized: maximized && id === lead?.id,
  }));
}

// Every cell the page draws, so that blur, shape and outlines come from the same layout.
export function formationCells(modules) {
  const whole = modules.map((module) => hexCells(module.width, module.height, module.anchor, module.offset));
  return modules.flatMap((module, index) =>
    moduleCells(module, whole.filter((_cells, other) => other !== index).flat()));
}

// The rectangles of the host window that the modules take up, and so where it catches clicks.
export function formationShape(modules, cells, width) {
  if (!cells.length) return [];
  const first = Math.min(...modules.map((module) => module.offset.y)) - 1;
  const last = Math.max(...modules.map((module) => module.offset.y + module.height));
  return cellShape(cells, first, last).map((rect) => {
    const x = Math.max(rect.x, 0);
    return { ...rect, x, width: Math.min(rect.x + rect.width, width) - x };
  }).filter((rect) => rect.width > 0);
}

// The same distance for every module, so that they stay on one grid.
export function moveFormation(modules, dx, dy) {
  return modules.map((module) => ({ ...module, ...shiftLayout(module, dx, dy) }));
}

// Resizing any exposed edge resizes the lead module; the others go along with the edge they lie beyond.
export function resizeFormation(modules, edges, dx, dy, minimum, workArea) {
  const lead = leadModule(modules);
  const before = wholeCells(lead);
  const others = modules.filter((module) => module !== lead);
  const rules = resizeRules(before, others.map(wholeCells), workArea);
  const resized = { ...lead, ...resizeLayout(lead, edges, dx, dy, minimum, rules) };
  const after = wholeCells(resized);
  return modules.map((module) => {
    if (module === lead) return resized;
    const moved = followResize(before, after, wholeCells(module));
    return { ...module, ...shiftLayout(module, moved.dx, moved.dy) };
  });
}

// The lead module takes over the work area and the others dock at its edge, on its grid.
export function maximizeFormation(modules, workArea) {
  const lead = leadModule(modules);
  const anchor = cornerAnchor(workArea.width);
  const [origin] = hexCells(workArea.width, workArea.height, anchor, workArea);
  const leadCells = wholeCells(lead);
  return modules.map((module) => {
    if (module === lead) return { ...module, area: { ...workArea }, anchor };
    const { dx, dy } = dockOffset(leadCells, wholeCells(module), origin, workArea);
    return { ...module, ...shiftLayout(module, dx, dy) };
  });
}

// The layouts to carry on dragging from when a maximized formation is dragged. A dragged main (or only)
// module gets its size back with the grabbed spot still under the cursor. Another dragged module stays
// where it is docked. Either way the others come along, keeping their places around it.
export function restoreForDrag(restore, current, draggedId, cursor) {
  const dragged = current.find((module) => module.id === draggedId) ??
    current.find((module) => module.id === LEAD) ?? current[0];
  const saved = restore.find((module) => module.id === dragged.id);
  let { x, y } = dragged.area;
  if (dragged.id === leadModule(restore)?.id) {
    x = Math.round(cursor.x - (cursor.x - x) / dragged.area.width * saved.area.width);
    y = Math.round(cursor.y - (cursor.y - y) / dragged.area.height * saved.area.height);
  }
  return restore.map((module) => ({ ...module, ...shiftLayout(module, x - saved.area.x, y - saved.area.y) }));
}

// Attaches a module to the lead module's right side, on the lead module's grid.
export function attachModule(modules, { id, width, height }) {
  const lead = modules.find((module) => module.id === LEAD);
  // Level tops need the module's rows to interlock with the lead's, which its first or second row does.
  const [placed] = [0, ROW_HEIGHT].flatMap((lift) => {
    const beside = {
      id,
      area: { x: lead.area.x + lead.area.width - HEX_WIDTH / 2, y: lead.area.y, width, height },
      anchor: { x: lead.anchor.x, y: lead.anchor.y - lift },
    };
    const snap = findHexSnap(wholeCells(beside), wholeCells(lead));
    return snap ? [{
      ...snap,
      module: {
        ...beside,
        ...shiftLayout(beside, snap.dx, snap.dy),
        gridPosition: { q: snap.offset.q, r: snap.offset.r },
      },
    }] : [];
  }).sort((a, b) => a.holes - b.holes || a.distance - b.distance);
  return [...modules, placed.module];
}
