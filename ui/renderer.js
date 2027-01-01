import { HEX_RADIUS, HEX_WIDTH, HOVER_DEPTH, hexCells, hexHoverDepth, hexMesh } from "./honeycomb.js";

const cellGroup = document.getElementById("honeycomb-cells");
const lines = document.getElementById("honeycomb-lines");
const hoverFill = document.getElementById("honeycomb-highlight");
// Which icons from index.html the window buttons use: 1, 4, 5 or 6.
const ICON_STYLE = 5;
const windowName = new URLSearchParams(window.location.search).get("window") ?? "main";
const isMainWindow = windowName === "main";
const [toolboxButton, separatorButton, minimizeButton, maximizeButton, closeButton] =
  ["toolbox", "separator", "minimize", "maximize", "close"].map((name) => document.getElementById(`${name}-button`));
toolboxButton.hidden = !isMainWindow;
separatorButton.hidden = isMainWindow;
if (windowName === "toolbox") document.title = "HexP - Toolbox";
// In the order they sit at the right end of the top row.
const buttons = [isMainWindow ? toolboxButton : separatorButton, minimizeButton, maximizeButton, closeButton];
// How far in from the outline an edge can be grabbed. The sides are zigzags, so they need more than top and bottom.
const SIDE_GRAB = HEX_WIDTH / 2 + 8;
const END_GRAB = 20;
const CORNER_GRAB = 48;
// How wide the resize strip is along a window button's outer edges.
const BUTTON_BORDER = 7;
// How close another window's cell has to be for an edge to count as the join.
const JOIN_REACH = HEX_WIDTH * 1.3;
// Directions from a cell to its six neighbours.
const SIDES = [0, 60, 120, 180, 240, 300].map((degrees) => {
  const angle = degrees * Math.PI / 180;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
let outline = null;
// Each window button's cell, with the sides of that cell that have no neighbour.
let buttonCells = [];
let dragging = false;
let corners = [];
let targetedCorners = new Set();
let activeCorners = new Set();
let hoverFrame = null;
let hoverTime = null;
let highlightedTile = null;
let hoverPoint = null;
let gridOrigin = null;
// The cells of the other windows in the group, and whether the group fills the screen.
let neighbours = [];
let formationMaximized = false;
let maximized = false;

function setFormation(formation) {
  neighbours = formation.neighbours ?? [];
  formationMaximized = Boolean(formation.formationMaximized);
  const filled = maximized || formationMaximized;
  setIcon(maximizeButton, filled ? "restore" : "max");
  maximizeButton.title = filled ? "Restore" : "Maximize";
  maximizeButton.setAttribute("aria-label", maximizeButton.title);
}

function cornerKey(corner, origin) {
  return `${(corner.x - origin.x).toFixed(3)},${(corner.y - origin.y).toFixed(3)}`;
}

function tilePath(tile) {
  return `M${tile.corners.map(({ x, y, depth }) => [x, y + depth].join(",")).join("L")}z`;
}

function renderTile(tile) {
  const path = tilePath(tile);
  tile.fill.setAttribute("d", path);
  tile.outline.setAttribute("d", path);
  const depth = tile.corners.reduce((sum, corner) => sum + corner.depth, 0) / tile.corners.length;
  tile.fill.style.fill = depth
    ? `color-mix(in srgb, var(--window-tint), rgba(0, 0, 0, 0.74) ${depth / HOVER_DEPTH * 25}%)`
    : "";
  if (tile === highlightedTile) hoverFill.setAttribute("d", path);
  for (const { button, tile: buttonTile } of buttonCells) {
    if (tile === buttonTile) button.querySelector(".window-icon").style.transform = `translateY(${depth}px)`;
  }
}

function animateHover(time) {
  hoverFrame = null;
  const elapsed = hoverTime === null ? 16 : Math.min(time - hoverTime, 50);
  hoverTime = time;
  const amount = 1 - Math.exp(-elapsed / 65);
  const changed = new Set();
  for (const corner of activeCorners) {
    corner.depth += (corner.target - corner.depth) * amount;
    if (Math.abs(corner.target - corner.depth) < 0.005) {
      corner.depth = corner.target;
      activeCorners.delete(corner);
    }
    for (const tile of corner.tiles) changed.add(tile);
  }
  for (const tile of changed) renderTile(tile);
  if (activeCorners.size) hoverFrame = requestAnimationFrame(animateHover);
  else hoverTime = null;
}

function setHoverPoint(point) {
  hoverPoint = point;
  for (const corner of targetedCorners) {
    corner.target = 0;
    activeCorners.add(corner);
  }
  targetedCorners.clear();
  if (point) {
    for (const corner of corners) {
      corner.target = hexHoverDepth(corner, point);
      if (!corner.target) continue;
      targetedCorners.add(corner);
      activeCorners.add(corner);
    }
  }
  if (activeCorners.size && hoverFrame === null) hoverFrame = requestAnimationFrame(animateHover);
}

function setIcon(button, name) {
  button.querySelector("use").setAttribute("href", `#${name}-${ICON_STYLE}`);
}

function drawHoneycomb(layout) {
  const { width, height, anchor, offset } = layout;
  ({ maximized } = layout);
  setFormation(layout);
  // Maximized, this includes the cells cut off at the edges and leaves room for the other windows.
  const free = (cell) => !maximized ||
    !neighbours.some((other) => Math.hypot(other.x - cell.x, other.y - cell.y) < HEX_RADIUS);
  const cells = hexCells(width, height, anchor, offset, maximized).filter(free);
  const whole = hexCells(width, height, anchor, offset).filter(free);
  const w = HEX_WIDTH / 2;
  const r = HEX_RADIUS;
  const depths = new Map();
  if (gridOrigin) {
    for (const corner of corners) {
      if (corner.depth) depths.set(cornerKey(corner, gridOrigin), corner.depth);
    }
  }
  gridOrigin = { x: offset.x + anchor.x, y: offset.y + anchor.y };
  if (hoverFrame !== null) cancelAnimationFrame(hoverFrame);
  hoverFrame = null;
  hoverTime = null;
  targetedCorners = new Set();
  activeCorners = new Set();
  highlight(null);
  for (const button of buttons) button.querySelector(".window-icon").style.transform = "";
  buttonCells = [];
  const mesh = hexMesh(cells);
  corners = mesh.corners;
  for (const corner of corners) {
    corner.depth = corner.tiles.length < 3 ? 0 : depths.get(cornerKey(corner, gridOrigin)) ?? 0;
    corner.target = 0;
    if (corner.depth) activeCorners.add(corner);
  }
  const fills = document.createDocumentFragment();
  const outlines = document.createDocumentFragment();
  for (const tile of mesh.tiles) {
    tile.fill = document.createElementNS("http://www.w3.org/2000/svg", "path");
    tile.outline = document.createElementNS("http://www.w3.org/2000/svg", "path");
    renderTile(tile);
    fills.append(tile.fill);
    outlines.append(tile.outline);
  }
  cellGroup.replaceChildren(fills);
  lines.replaceChildren(outlines);
  requestAnimationFrame(() => window.electronAPI.drawn());
  if (!whole.length) {
    setHoverPoint(hoverPoint);
    return;
  }

  const xs = cells.map((cell) => cell.x);
  const ys = cells.map((cell) => cell.y);
  outline = maximized
    ? { left: offset.x, right: offset.x + width, top: offset.y, bottom: offset.y + height }
    : {
      left: Math.min(...xs) - w,
      right: Math.max(...xs) + w,
      top: Math.min(...ys) - r,
      bottom: Math.max(...ys) + r,
    };

  // Cells come row by row from the top, left to right.
  const topRow = whole.filter(({ y }) => y === whole[0].y).slice(-buttons.length);
  buttonCells = topRow.map((cell, index) => {
    const button = buttons[buttons.length - topRow.length + index];
    Object.assign(button.style, {
      left: `${cell.x - w}px`,
      top: `${cell.y - r}px`,
      width: `${HEX_WIDTH}px`,
      height: `${r * 2}px`,
    });
    const outerSides = SIDES.filter((side) => !cells.some((other) =>
      Math.hypot(other.x - cell.x - side.x * HEX_WIDTH, other.y - cell.y - side.y * HEX_WIDTH) < 1));
    const tile = mesh.tiles.find(({ cell: candidate }) => candidate.x === cell.x && candidate.y === cell.y);
    return { button, cell, outerSides, tile };
  });
  for (const { tile } of buttonCells) renderTile(tile);
  if (hoverPoint && !dragging) highlight(pressableAt(hoverPoint.x, hoverPoint.y));
  setHoverPoint(hoverPoint);
}

// The window button under the point, and whether the point is on the resize strip along its outer edges.
function buttonAt(x, y) {
  for (const { button, cell, outerSides } of buttonCells) {
    // How far the point is inside the cell, measured from one of its sides.
    const depth = (side) => HEX_WIDTH / 2 - (x - cell.x) * side.x - (y - cell.y) * side.y;
    if (SIDES.some((side) => depth(side) < 0)) continue;
    const resizeSides = outerSides.filter((side) => depth(side) < BUTTON_BORDER);
    return { button, resize: resizeSides.length > 0, resizeSides };
  }
  return null;
}

// Where another window of the group lies beyond an edge, that edge is the join and does not resize.
// A maximized group can only be dragged out of it.
function withoutJoins(edges, x, y) {
  const joined = (dx, dy) => formationMaximized || neighbours.some((cell) => {
    const along = (cell.x - x) * dx + (cell.y - y) * dy;
    const across = Math.abs((cell.x - x) * dy) + Math.abs((cell.y - y) * dx);
    return along > 0 && along < JOIN_REACH && across <= HEX_WIDTH;
  });
  return {
    left: edges.left && !joined(-1, 0),
    right: edges.right && !joined(1, 0),
    top: edges.top && !joined(0, -1),
    bottom: edges.bottom && !joined(0, 1),
  };
}

function edgesAt(x, y) {
  const over = buttonAt(x, y);
  if (over?.resize) {
    return withoutJoins({
      left: over.button === buttons[0] && over.resizeSides.some((side) => side.x < 0),
      right: over.button === closeButton,
      top: true,
      bottom: false,
    }, x, y);
  }
  const near = (side, end) => ({
    left: x < outline.left + side,
    right: x > outline.right - side,
    top: y < outline.top + end,
    bottom: y > outline.bottom - end,
  });
  const edges = near(SIDE_GRAB, END_GRAB);
  const corner = near(CORNER_GRAB, CORNER_GRAB);
  if (edges.left || edges.right) Object.assign(edges, { top: corner.top, bottom: corner.bottom });
  else if (edges.top || edges.bottom) Object.assign(edges, { left: corner.left, right: corner.right });
  return withoutJoins(edges, x, y);
}

function cursorFor({ left, right, top, bottom }) {
  if ((left && top) || (right && bottom)) return "nwse-resize";
  if ((right && top) || (left && bottom)) return "nesw-resize";
  if (left || right) return "ew-resize";
  if (top || bottom) return "ns-resize";
  return "default";
}

// Set by hand because the buttons move from under the pointer, and their resize strips must not highlight.
function highlight(button) {
  for (const other of buttons) other.classList.toggle("hover", other === button);
  highlightedTile = buttonCells.find((entry) => entry.button === button)?.tile ?? null;
  hoverFill.setAttribute("d", highlightedTile ? tilePath(highlightedTile) : "");
  hoverFill.classList.toggle("close", button === closeButton);
}

// The button to press at this point, if the point is not on a resize strip.
function pressableAt(x, y) {
  const over = buttonAt(x, y);
  return over && !over.resize ? over.button : null;
}

document.body.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !outline || pressableAt(event.clientX, event.clientY)) return;
  dragging = true;
  setHoverPoint({ x: event.clientX, y: event.clientY });
  document.body.setPointerCapture(event.pointerId);
  window.electronAPI.startDrag(edgesAt(event.clientX, event.clientY));
});
document.body.addEventListener("pointermove", (event) => {
  const pressable = dragging ? null : pressableAt(event.clientX, event.clientY);
  highlight(pressable);
  if (outline) setHoverPoint({ x: event.clientX, y: event.clientY });
  if (dragging) window.electronAPI.moveDrag();
  else if (outline) {
    document.body.style.cursor = pressable ? "default" : cursorFor(edgesAt(event.clientX, event.clientY));
  }
});
document.body.addEventListener("pointerleave", () => {
  highlight(null);
  setHoverPoint(null);
});
document.body.addEventListener("lostpointercapture", () => {
  dragging = false;
  window.electronAPI.endDrag();
});

setIcon(minimizeButton, "min");
setIcon(closeButton, "close");
for (const [button, action] of [
  ...(isMainWindow ? [[toolboxButton, "openToolbox"]] : []),
  ...(!isMainWindow ? [[separatorButton, "separateWindow"]] : []),
  [minimizeButton, "minimizeWindow"],
  [maximizeButton, "toggleMaximize"],
  [closeButton, "closeWindow"],
]) {
  button.addEventListener("click", () => {
    highlight(null);
    window.electronAPI[action]();
  });
}
window.electronAPI.onLayout(drawHoneycomb);
window.electronAPI.onFormation?.(setFormation);
window.electronAPI.getLayout().then(drawHoneycomb);

