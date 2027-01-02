import {
  HEX_RADIUS, HEX_WIDTH, HOVER_DEPTH, hexCells, hexHoverDepth, hexMesh, moduleCells, ROW_HEIGHT,
} from "./honeycomb.js";

const cellGroup = document.getElementById("honeycomb-cells");
const lines = document.getElementById("honeycomb-lines");
const hoverFill = document.getElementById("honeycomb-highlight");
// Which icons from index.html the window buttons use: 1, 4, 5 or 6.
const ICON_STYLE = 5;
// The hidden buttons of the page. Each module of the window gets copies of the ones it needs.
const [toolboxButton, buildButton, separatorButton, minimizeButton, maximizeButton, closeButton] =
  ["toolbox", "build", "separator", "minimize", "maximize", "close"].map((name) => document.getElementById(`${name}-button`));
// Each module's buttons, in the order they sit at the right end of its top row.
const moduleButtons = new Map();
const allButtons = () => [...moduleButtons.values()].flat();
const moduleContents = new Map();
const moduleRoles = new Map();
const seenControlTransitions = new Map();
const activeControlTransitions = new Map();
const controlGhosts = new Map();
let buildMode = false;
const CONTROL_FLIP_MS = 360;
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
// Each module's id, cells and outline, and the cells of the window's other modules.
let areas = [];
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
// Whether the window has several modules and they fill the screen.
let formationMaximized = false;

function onPress(button, action) {
  button.addEventListener("click", () => {
    highlight(null);
    action();
  });
}

function copyButtons(id, primary) {
  const controls = primary
    ? [
      ...(id === "main" ? [
        [toolboxButton, () => window.electronAPI.openToolbox(), "Toolbox", "toolbox"],
        [buildButton, () => window.electronAPI.toggleBuildMode(),
          buildMode ? "Stop build mode" : "Start build mode", "build"],
      ] : []),
      [minimizeButton, () => window.electronAPI.minimizeWindow(), "Minimize", "minimize"],
      [maximizeButton, () => window.electronAPI.toggleMaximize(), "Maximize", "maximize"],
      [closeButton, () => window.electronAPI.closeWindow(), "Close", "close"],
    ]
    : [[separatorButton, () => window.electronAPI.splitModule(id), "Split", "split"]];
  return controls.map(([template, action, title, kind]) => {
    const button = template.cloneNode(true);
    button.removeAttribute("id");
    button.setAttribute("data-module-id", id);
    button.setAttribute("data-action", kind);
    button.hidden = !buildMode && (kind === "toolbox" || kind === "split");
    if (kind === "build") {
      button.setAttribute("aria-pressed", String(buildMode));
      setIcon(button, "build");
    }
    button.title = title;
    button.setAttribute("title", title);
    button.setAttribute("aria-label", title);
    onPress(button, action);
    document.body.append(button);
    return button;
  });
}

// Stands in for what a module will contain. It is kept through redraws, so that its state survives.
function createContent(id, state) {
  const content = document.createElement("section");
  content.className = "module-content";
  if (id === "toolbox") {
    const palette = document.createElement("div");
    palette.className = "tool-palette";
    const label = document.createElement("span");
    label.textContent = "Placeholder";
    const tool = document.createElement("button");
    tool.type = "button";
    tool.className = "placeholder-tool";
    tool.title = "Drag to add a placeholder";
    tool.setAttribute("aria-label", "Drag Placeholder tool");
    let draggingTool = false;
    tool.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !buildMode) return;
      event.preventDefault();
      event.stopPropagation();
      draggingTool = true;
      tool.setPointerCapture(event.pointerId);
      tool.classList.toggle("dragging", true);
      window.electronAPI.startPlaceholderDrag();
    });
    tool.addEventListener("pointermove", (event) => {
      if (!draggingTool) return;
      event.stopPropagation();
      window.electronAPI.movePlaceholderDrag();
    });
    tool.addEventListener("pointerup", (event) => {
      if (!draggingTool) return;
      draggingTool = false;
      tool.classList.toggle("dragging", false);
      event.stopPropagation();
      window.electronAPI.endPlaceholderDrag();
    });
    const cancelToolDrag = (event) => {
      event.stopPropagation();
      if (!draggingTool) return;
      draggingTool = false;
      tool.classList.toggle("dragging", false);
      window.electronAPI.cancelPlaceholderDrag();
    };
    tool.addEventListener("pointercancel", cancelToolDrag);
    tool.addEventListener("lostpointercapture", cancelToolDrag);
    palette.append(label, tool);
    content.append(palette);
  }
  if (id.startsWith("placeholder-")) {
    content.title = "Placeholder";
    document.body.append(content);
    return content;
  }
  const title = document.createElement("h1");
  title.textContent = `${id} module`;
  const input = document.createElement("input");
  input.placeholder = `Type in ${id}`;
  input.setAttribute("aria-label", `${id} text`);
  input.value = state?.text ?? "";
  input.addEventListener("input", () => {
    window.electronAPI.updateModuleContent(id, { text: input.value });
  });
  content.append(title, input);
  document.body.append(content);
  return content;
}

function showModules(modules, nextBuildMode) {
  const modeChanged = nextBuildMode !== buildMode;
  buildMode = nextBuildMode;
  const transitions = new Map();
  const primaryId = (modules.find((module) => module.id === "main") ?? modules[0])?.id;
  for (const [id, buttons] of moduleButtons) {
    if (modules.some((module) => module.id === id)) continue;
    for (const element of [...buttons, moduleContents.get(id)]) element.remove();
    moduleButtons.delete(id);
    moduleContents.delete(id);
    moduleRoles.delete(id);
    seenControlTransitions.delete(id);
    activeControlTransitions.delete(id);
    for (const ghost of controlGhosts.get(id) ?? []) ghost.remove();
    controlGhosts.delete(id);
  }
  for (const { id, width, offset, content, controlTransition } of modules) {
    const primary = id === primaryId;
    const previousRole = moduleRoles.get(id);
    if (!moduleButtons.has(id)) {
      moduleButtons.set(id, copyButtons(id, primary));
      moduleContents.set(id, createContent(id, content));
    } else if (previousRole !== primary || (modeChanged && (id === "main" || !primary))) {
      for (const button of moduleButtons.get(id)) button.remove();
      moduleButtons.set(id, copyButtons(id, primary));
      if (previousRole !== primary) transitions.set(id, primary ? "detach" : "attach");
      else if (id === "main" || !primary) transitions.set(id, buildMode ? "build-on" : "build-off");
    }
    moduleRoles.set(id, primary);
    if (id === "toolbox") moduleContents.get(id).querySelector(".placeholder-tool").disabled = !buildMode;
    if (controlTransition && seenControlTransitions.get(id) !== controlTransition.id) {
      seenControlTransitions.set(id, controlTransition.id);
      if ((controlTransition.type === "attach" && !primary) ||
          (controlTransition.type === "detach" && primary)) {
        transitions.set(id, controlTransition.type);
      }
    }
    Object.assign(moduleContents.get(id).style, {
      left: `${offset.x + HEX_WIDTH}px`,
      top: `${offset.y + 2 * ROW_HEIGHT}px`,
      width: `${Math.max(0, Math.min(width - 2 * HEX_WIDTH, 240))}px`,
    });
  }
  const now = performance.now();
  for (const [id, type] of transitions) {
    for (const ghost of controlGhosts.get(id) ?? []) ghost.remove();
    controlGhosts.set(id, []);
    activeControlTransitions.set(id, { type, startedAt: now });
  }
  const active = new Map();
  for (const [id, transition] of activeControlTransitions) {
    const elapsed = now - transition.startedAt;
    if (elapsed >= CONTROL_FLIP_MS) activeControlTransitions.delete(id);
    else active.set(id, { ...transition, elapsed, fresh: transitions.has(id) });
  }
  return active;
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
  const tint = tile.buildActive ? "var(--build-tint)" : "var(--window-tint)";
  tile.fill.style.fill = depth
    ? `color-mix(in srgb, ${tint}, rgba(0, 0, 0, 0.74) ${depth / HOVER_DEPTH * 25}%)`
    : tile.buildActive ? tint : "";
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

function drawHoneycomb({ modules, buildMode: nextBuildMode = false }) {
  const transitions = showModules(modules, nextBuildMode);
  if (!modules.length) return;
  const maximized = modules.some((module) => module.maximized);
  formationMaximized = maximized && modules.length > 1;
  for (const buttons of moduleButtons.values()) {
    const button = buttons.find((item) => item.getAttribute("data-action") === "maximize");
    if (!button) continue;
    setIcon(button, maximized ? "restore" : "max");
    button.title = maximized ? "Restore" : "Maximize";
    button.setAttribute("aria-label", button.title);
  }
  // A maximized module leaves the cells of the others free.
  const taken = modules.map((module) => modules.filter((other) => other !== module)
    .flatMap(({ width, height, anchor, offset }) => hexCells(width, height, anchor, offset)));
  const shown = modules.map((module, index) => moduleCells(module, taken[index]));
  const cells = shown.flat();
  const w = HEX_WIDTH / 2;
  const r = HEX_RADIUS;
  const depths = new Map();
  if (gridOrigin) {
    for (const corner of corners) {
      if (corner.depth) depths.set(cornerKey(corner, gridOrigin), corner.depth);
    }
  }
  const [{ offset, anchor }] = modules;
  gridOrigin = { x: offset.x + anchor.x, y: offset.y + anchor.y };
  if (hoverFrame !== null) cancelAnimationFrame(hoverFrame);
  hoverFrame = null;
  hoverTime = null;
  targetedCorners = new Set();
  activeCorners = new Set();
  highlight(null);
  for (const button of allButtons()) button.querySelector(".window-icon").style.transform = "";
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

  areas = modules.flatMap((module, index) => {
    const whole = moduleCells(module, taken[index], false);
    if (!whole.length) return [];
    const own = shown[index];
    const xs = own.map((cell) => cell.x);
    const ys = own.map((cell) => cell.y);
    const outline = module.maximized
      ? { left: module.offset.x, right: module.offset.x + module.width,
        top: module.offset.y, bottom: module.offset.y + module.height }
      : {
        left: Math.min(...xs) - w,
        right: Math.max(...xs) + w,
        top: Math.min(...ys) - r,
        bottom: Math.max(...ys) + r,
      };
    const buttons = moduleButtons.get(module.id);
    // Cells come row by row from the top, left to right.
    const topRow = whole.filter(({ y }) => y === whole[0].y).slice(-buttons.length);
    const overflow = buttons.length - topRow.length;
    const slots = [
      ...whole.filter(({ y }) => y !== whole[0].y).slice(0, overflow)
        .map((cell, position) => ({ cell, button: buttons[position] })),
      ...topRow.map((cell, position) => ({ cell, button: buttons[overflow + position] })),
    ];
    buttonCells.push(...slots.map(({ cell, button }) => {
      Object.assign(button.style, {
        left: `${cell.x - w}px`,
        top: `${cell.y - r}px`,
        width: `${HEX_WIDTH}px`,
        height: `${r * 2}px`,
      });
      const outerSides = SIDES.filter((side) => !cells.some((other) =>
        Math.hypot(other.x - cell.x - side.x * HEX_WIDTH, other.y - cell.y - side.y * HEX_WIDTH) < 1));
      const tile = mesh.tiles.find(({ cell: candidate }) => candidate.x === cell.x && candidate.y === cell.y);
      if (tile && button.getAttribute("data-action") === "build") tile.buildActive = buildMode;
      return {
        button, cell, outerSides, tile,
        leftmost: cell === topRow[0] || button === buttons[0],
        rightmost: button === buttons.at(-1),
        close: button.getAttribute("data-action") === "close",
      };
    }));
    const transition = transitions.get(module.id);
    if (transition) {
      const modeTransition = transition.type.startsWith("build-");
      const lastCells = modeTransition && module.id === "main"
        ? slots.map(({ cell }) => cell)
        : whole.filter(({ y }) => y === whole[0].y).slice(-3);
      for (const [position, cell] of lastCells.entries()) {
        if (modeTransition && (module.id === "main" ? position > 1 : position !== 2)) continue;
        const tile = mesh.tiles.find(({ cell: candidate }) => candidate.x === cell.x && candidate.y === cell.y);
        for (const path of [tile?.fill, tile?.outline]) {
          if (!path) continue;
          path.classList.add("control-flip-tile");
          path.style.animationDelay = `-${transition.elapsed}ms`;
        }
        if (modeTransition && module.id === "main" && position === 1 && tile) {
          tile.fill.classList.add("build-flip-tile");
          tile.fill.style.setProperty("--build-from", buildMode ? "var(--window-tint)" : "var(--build-tint)");
          tile.fill.style.setProperty("--build-to", buildMode ? "var(--build-tint)" : "var(--window-tint)");
        }
        if (!transition.fresh) continue;
        const button = buttonCells.find((entry) => entry.cell === cell)?.button;
        if (button && !button.hidden) button.classList.add("control-flip-in");
        let template = null;
        if (modeTransition) {
          if (module.id === "main") {
            if (position === 1) template = buildButton;
            else if (position === 0 && !buildMode) template = toolboxButton;
          } else if (!buildMode) template = separatorButton;
        } else if (transition.type === "attach") {
          template = [minimizeButton, maximizeButton, closeButton][position];
        } else if (position === 2 && buildMode) template = separatorButton;
        if (!template) continue;
        const ghost = template.cloneNode(true);
        ghost.removeAttribute("id");
        ghost.hidden = false;
        if (transition.type === "attach" && position === 1) setIcon(ghost, maximized ? "restore" : "max");
        ghost.classList.add("control-flip-ghost");
        ghost.setAttribute("aria-hidden", "true");
        ghost.setAttribute("tabindex", "-1");
        Object.assign(ghost.style, {
          left: `${cell.x - w}px`,
          top: `${cell.y - r}px`,
          width: `${HEX_WIDTH}px`,
          height: `${r * 2}px`,
        });
        ghost.addEventListener("animationend", () => ghost.remove(), { once: true });
        controlGhosts.get(module.id).push(ghost);
        document.body.append(ghost);
      }
    }
    return [{ id: module.id, cells: own, taken: taken[index], outline }];
  });
  for (const { tile } of buttonCells) renderTile(tile);
  if (hoverPoint && !dragging) highlight(pressableAt(hoverPoint.x, hoverPoint.y));
  setHoverPoint(hoverPoint);
}

// The window button under the point, and whether the point is on the resize strip along its outer edges.
function buttonAt(x, y) {
  for (const entry of buttonCells) {
    const { button, cell, outerSides } = entry;
    if (button.hidden) continue;
    // How far the point is inside the cell, measured from one of its sides.
    const depth = (side) => HEX_WIDTH / 2 - (x - cell.x) * side.x - (y - cell.y) * side.y;
    if (SIDES.some((side) => depth(side) < 0)) continue;
    const resizeSides = outerSides.filter((side) => depth(side) < BUTTON_BORDER);
    return {
      button, leftmost: entry.leftmost, rightmost: entry.rightmost,
      resize: resizeSides.length > 0, resizeSides,
    };
  }
  return null;
}

// The module under the point, or else the closest one.
function areaAt(x, y) {
  if (areas.length === 1) return areas[0];
  let best = null;
  let closest = Infinity;
  for (const area of areas) {
    for (const cell of area.cells) {
      const distance = Math.hypot(cell.x - x, cell.y - y);
      if (distance < closest) [best, closest] = [area, distance];
    }
  }
  return best;
}

// Where another module lies beyond an edge, that edge is the join and does not resize. Maximized
// modules can only be dragged out of it.
function withoutJoins(edges, x, y, others) {
  const joined = (dx, dy) => formationMaximized || others.some((cell) => {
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
  const { outline, taken: others } = areaAt(x, y);
  const over = buttonAt(x, y);
  if (over?.resize) {
    return withoutJoins({
      left: over.leftmost && over.resizeSides.some((side) => side.x < 0),
      right: over.rightmost,
      top: true,
      bottom: false,
    }, x, y, others);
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
  return withoutJoins(edges, x, y, others);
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
  for (const other of allButtons()) other.classList.toggle("hover", other === button);
  const entry = buttonCells.find((candidate) => candidate.button === button);
  highlightedTile = entry?.tile ?? null;
  hoverFill.setAttribute("d", highlightedTile ? tilePath(highlightedTile) : "");
  hoverFill.classList.toggle("close", Boolean(entry?.close));
}

// The button to press at this point, if the point is not on a resize strip.
function pressableAt(x, y) {
  const over = buttonAt(x, y);
  return over && !over.resize ? over.button : null;
}

document.body.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !areas.length || event.target?.closest?.("input") ||
      pressableAt(event.clientX, event.clientY)) return;
  dragging = true;
  setHoverPoint({ x: event.clientX, y: event.clientY });
  document.body.setPointerCapture(event.pointerId);
  window.electronAPI.startDrag(edgesAt(event.clientX, event.clientY), areaAt(event.clientX, event.clientY).id);
});
document.body.addEventListener("pointermove", (event) => {
  const pressable = dragging ? null : pressableAt(event.clientX, event.clientY);
  highlight(pressable);
  if (areas.length) setHoverPoint({ x: event.clientX, y: event.clientY });
  if (dragging) window.electronAPI.moveDrag();
  else if (areas.length) {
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
window.electronAPI.onLayout(drawHoneycomb);
window.electronAPI.getLayout().then(drawHoneycomb);

