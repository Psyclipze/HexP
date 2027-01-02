import {
  HEX_RADIUS, HEX_WIDTH, HOVER_DEPTH, gridToScreen, hexCells, hexHoverDepth, hexMesh, moduleCells, ROW_HEIGHT,
} from "./honeycomb.js";
import {
  buttonToolSlots, cellAt, ownedButtonTools, paletteToolCells, reservedTextToolCells, textToolSlots,
  toolCellPosition, visibleButtonTools,
} from "./module-tools.js";
import { createLabeledInput, createTextTool, resizeTextTool, textToolsFit } from "./text-tools.js";

const cellGroup = document.getElementById("honeycomb-cells");
const lines = document.getElementById("honeycomb-lines");
const lineCutouts = document.getElementById("grid-line-cutouts");
const hoverFill = document.getElementById("honeycomb-highlight");
const menuOverlay = document.getElementById("menu-overlay");
// Which icons from index.html the window buttons use: 1, 4, 5 or 6.
const ICON_STYLE = 5;
// The hidden buttons of the page. Each module of the window gets copies of the ones it needs.
const [toolboxButton, buildButton, separatorButton, minimizeButton, maximizeButton, closeButton] =
  ["toolbox", "build", "separator", "minimize", "maximize", "close"].map((name) => document.getElementById(`${name}-button`));
const buttonTemplate = document.getElementById("button-button");
// Each module's owned buttons; predefined controls start at the right end of its top row.
const moduleButtons = new Map();
const allButtons = () => [...moduleButtons.values()].flat();
const moduleContents = new Map();
const moduleTextElements = new Map();
const inputSurfaces = new Map();
const moduleRoles = new Map();
const seenControlTransitions = new Map();
const seenModuleAlerts = new Map();
const activeControlTransitions = new Map();
const controlGhosts = new Map();
let buildMode = false;
const CONTROL_FLIP_MS = 360;
// At most three groups share a corner, so its average stays within the 1px input inset.
const TEXT_HOVER_GAP = 1.2;
// How far in from the outline an edge can be grabbed. The sides are zigzags, so they need more than top and bottom.
const SIDE_GRAB = HEX_WIDTH / 2 + 8;
const END_GRAB = 20;
const CORNER_GRAB = 48;
// How wide the resize strip is along a window button's outer edges.
const BUTTON_BORDER = 7;
const CONTROL_DRAG_DISTANCE = 4;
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
let pendingControlDrag = null;
let suppressedControlClick = null;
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
let toolDrag = null;
let remoteToolPreview = null;
let gridToolMenu = null;
let menuRequestSequence = 0;
let renderedTiles = [];
let textHoverGroups = [];
let textCornerGroups = new Map();

function onPress(button, action) {
  button.addEventListener("click", () => {
    if (suppressedControlClick === button) {
      suppressedControlClick = null;
      return;
    }
    highlight(null);
    action();
  });
}

function copyButtons(module, primary, attached) {
  const { id } = module;
  const placeholder = module.content?.placeholder === true || id.startsWith("placeholder-");
  const controls = {
    toolbox: [toolboxButton, () => window.electronAPI.openToolbox(), "Toolbox"],
    build: [buildButton, () => window.electronAPI.toggleBuildMode(),
      buildMode ? "Stop build mode" : "Start build mode"],
    minimize: [minimizeButton, () => window.electronAPI.minimizeWindow(), "Minimize"],
    maximize: [maximizeButton, () => window.electronAPI.toggleMaximize(), "Maximize"],
    close: [closeButton, () => placeholder
      ? window.electronAPI.closeModule(id) : window.electronAPI.closeWindow(),
    placeholder ? "Delete placeholder" : "Close"],
    split: [separatorButton, () => window.electronAPI.splitModule(id), "Split"],
    button: [buttonTemplate, () => console.info("This button has no assigned action"), "Button (unassigned)"],
  };
  return visibleButtonTools(module, primary, attached).map((tool) => {
    const kind = tool.action ?? "button";
    const [template, action, title] = controls[kind];
    const button = template.cloneNode(true);
    button.removeAttribute("id");
    button.setAttribute("data-module-id", id);
    button.setAttribute("data-tool-id", tool.id);
    button.setAttribute("data-action", kind);
    button.hidden = !buildMode && (kind === "toolbox" || kind === "split" || (placeholder && tool.action !== null));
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
function createContent(id) {
  const content = document.createElement("section");
  content.className = "module-content";
  if (id === "toolbox") {
    const tool = document.createElement("button");
    tool.type = "button";
    tool.className = "placeholder-tool";
    tool.title = "Placeholder";
    tool.setAttribute("aria-label", "Add placeholder");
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
    content.append(tool);
    const buttonTool = buttonTemplate.cloneNode(true);
    buttonTool.removeAttribute("id");
    buttonTool.className = "button-tool";
    buttonTool.title = "Button (right-drag to add)";
    buttonTool.setAttribute("aria-label", "Add button");
    buttonTool.hidden = false;
    buttonTool.addEventListener("pointerdown", (event) => {
      if (event.button !== 2 || !buildMode || toolDrag) return;
      event.preventDefault();
      event.stopPropagation();
      toolDrag = {
        pointerId: event.pointerId, palette: true, moduleId: "toolbox", toolId: "palette-button",
        kind: "button", start: { x: event.clientX, y: event.clientY }, moved: false, canEdit: true,
      };
      document.body.setPointerCapture(event.pointerId);
    });
    content.append(buttonTool);
    for (const [kind, caption, title] of [
      ["label", "L", "Label"], ["input", "I", "Input"], ["labeled-input", "L+I", "Labeled input"],
    ]) {
      const paletteButton = document.createElement("button");
      paletteButton.type = "button";
      paletteButton.className = `text-palette-${kind}`;
      paletteButton.textContent = caption;
      paletteButton.title = `${title} (right-drag to add)`;
      paletteButton.setAttribute("aria-label", `Add ${title.toLowerCase()}`);
      paletteButton.addEventListener("pointerdown", (event) => {
        if (event.button !== 2 || !buildMode || toolDrag) return;
        event.preventDefault();
        event.stopPropagation();
        toolDrag = {
          pointerId: event.pointerId, palette: true, moduleId: "toolbox", toolId: `palette-${kind}`,
          kind, start: { x: event.clientX, y: event.clientY }, moved: false, canEdit: true,
        };
        document.body.setPointerCapture(event.pointerId);
      });
      content.append(paletteButton);
    }
  }
  if (id.startsWith("placeholder-")) {
    content.title = "Placeholder";
    document.body.append(content);
    return content;
  }
  document.body.append(content);
  return content;
}

function showModules(modules, nextBuildMode) {
  const modeChanged = nextBuildMode !== buildMode;
  buildMode = nextBuildMode;
  if (!buildMode && toolDrag) finishToolDrag(true);
  const transitions = new Map();
  const alertedModules = new Set();
  const primaryId = (modules.find((module) => module.id === "main") ??
    modules.find((module) => module.content?.placeholder !== true) ?? modules[0])?.id;
  for (const [id, buttons] of moduleButtons) {
    if (modules.some((module) => module.id === id)) continue;
    for (const element of [...buttons, moduleContents.get(id)]) element.remove();
    for (const element of moduleTextElements.get(id)?.values() ?? []) removeTextElement(element);
    moduleButtons.delete(id);
    moduleContents.delete(id);
    moduleTextElements.delete(id);
    moduleRoles.delete(id);
    seenControlTransitions.delete(id);
    seenModuleAlerts.delete(id);
    activeControlTransitions.delete(id);
    for (const ghost of controlGhosts.get(id) ?? []) ghost.remove();
    controlGhosts.delete(id);
  }
  for (const { id, width, offset, content, controlTransition, alertTransition } of modules) {
    const primary = id === primaryId;
    const placeholder = content?.placeholder === true;
    const attached = modules.length > 1;
    const role = placeholder ? (attached ? "placeholder-attached" : "placeholder-standalone") :
      (primary ? "primary" : "secondary");
    const previousRole = moduleRoles.get(id);
    if (!moduleButtons.has(id)) {
      moduleButtons.set(id, copyButtons({ id, content }, primary, attached));
      moduleContents.set(id, createContent(id));
    } else if (previousRole !== role ||
        visibleButtonTools({ id, content }, primary, attached).map((tool) => tool.id).join(",") !==
          moduleButtons.get(id).map((button) => button.getAttribute("data-tool-id")).join(",") ||
        (modeChanged && (id === "main" || !primary || placeholder))) {
      for (const button of moduleButtons.get(id)) button.remove();
      moduleButtons.set(id, copyButtons({ id, content }, primary, attached));
      if (previousRole !== role && !placeholder) transitions.set(id, primary ? "detach" : "attach");
      else if (modeChanged && (id === "main" || (!primary && !placeholder))) {
        transitions.set(id, buildMode ? "build-on" : "build-off");
      }
    }
    moduleRoles.set(id, role);
    if (id === "toolbox") {
      moduleContents.get(id).querySelector(".placeholder-tool").disabled = !buildMode;
      moduleContents.get(id).querySelector(".button-tool").disabled = !buildMode;
      for (const kind of ["label", "input", "labeled-input"]) {
        moduleContents.get(id).querySelector(`.text-palette-${kind}`).disabled = !buildMode;
      }
    }
    if (alertTransition && seenModuleAlerts.get(id) !== alertTransition) {
      seenModuleAlerts.set(id, alertTransition);
      alertedModules.add(id);
    }
    if (controlTransition && !placeholder && seenControlTransitions.get(id) !== controlTransition.id) {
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
  return { transitions: active, alertedModules };
}

function cornerKey(corner, origin) {
  return `${(corner.x - origin.x).toFixed(3)},${(corner.y - origin.y).toFixed(3)}`;
}

function tilePath(tile) {
  return `M${tile.corners.map(({ x, y, depth }) => [x, y + (depth ?? 0)].join(",")).join("L")}z`;
}

function renderTile(tile) {
  const path = tilePath(tile);
  tile.fill.setAttribute("d", path);
  tile.outline.setAttribute("d", path);
  const depth = tile.corners.reduce((sum, corner) => sum + corner.depth, 0) / tile.corners.length;
  const tint = tile.buildActive ? "var(--build-tint)" :
    tile.toolCell ? "var(--tool-tint)" : "var(--window-tint)";
  tile.fill.style.fill = depth
    ? `color-mix(in srgb, ${tint}, rgba(0, 0, 0, 0.74) ${depth / HOVER_DEPTH * 25}%)`
    : tile.buildActive || tile.toolCell ? tint : "";
  if (tile === highlightedTile) hoverFill.setAttribute("d", path);
  for (const { button, tile: buttonTile } of buttonCells) {
    if (tile === buttonTile) button.querySelector(".window-icon").style.transform = `translateY(${depth}px)`;
  }
}

function updateInputSurfaces(elements) {
  const active = [];
  for (const element of elements) {
    const surface = inputSurfaces.get(element);
    if (!surface) continue;
    if (element.hidden) {
      surface.cutout.setAttribute("display", "none");
      continue;
    }
    const input = element.querySelector(".text-tool-body");
    active.push({ input, cutout: surface.cutout });
  }
  const rectangles = active.map(({ input }) => input.getBoundingClientRect());
  active.forEach(({ cutout }, index) => {
    const rect = rectangles[index];
    cutout.removeAttribute("display");
    for (const [name, value] of Object.entries({
      x: rect.left, y: rect.top, width: rect.width, height: rect.height,
    })) cutout.setAttribute(name, value);
  });
}

function updateInputSurface(element) {
  updateInputSurfaces([element]);
}

function removeTextElement(element) {
  inputSurfaces.get(element)?.cutout.remove();
  inputSurfaces.delete(element);
  element.remove();
}

function addTextHoverSurface(element, tiles, moduleId, tool) {
  const key = tool.groupId === undefined ? `tool:${tool.id}` : `group:${tool.groupId}`;
  let group = textHoverGroups.find((item) => item.moduleId === moduleId && item.key === key);
  if (!group) {
    group = { moduleId, key, elements: new Set(), corners: new Set(), neighbors: new Set(),
      bounds: { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }, depth: 0, target: 0 };
    textHoverGroups.push(group);
  }
  group.elements.add(element);
  for (const tile of tiles) {
    const { x, y } = tile.cell;
    group.bounds.left = Math.min(group.bounds.left, x - HEX_WIDTH / 2);
    group.bounds.right = Math.max(group.bounds.right, x + HEX_WIDTH / 2);
    group.bounds.top = Math.min(group.bounds.top, y - HEX_RADIUS);
    group.bounds.bottom = Math.max(group.bounds.bottom, y + HEX_RADIUS);
    for (const corner of tile.corners) group.corners.add(corner);
  }
}

function constrainTextHover(property) {
  const queue = [...textHoverGroups];
  for (let i = 0; i < queue.length; i++) {
    const group = queue[i];
    const maximum = group[property] + TEXT_HOVER_GAP;
    for (const neighbor of group.neighbors) {
      if (neighbor[property] <= maximum) continue;
      neighbor[property] = maximum;
      queue.push(neighbor);
    }
  }
}

function updateTextHoverGroups(groups) {
  const inputs = [];
  for (const group of groups) {
    for (const element of group.elements) {
      element.style.transform = `translateY(${group.depth}px)`;
      if (inputSurfaces.has(element)) inputs.push(element);
    }
  }
  updateInputSurfaces(inputs);
}

function clearGridHover() {
  if (hoverFrame !== null) cancelAnimationFrame(hoverFrame);
  hoverFrame = null;
  hoverTime = null;
  hoverPoint = null;
  targetedCorners.clear();
  activeCorners.clear();
  for (const group of textHoverGroups) {
    group.depth = 0;
    group.target = 0;
  }
  const changed = new Set();
  for (const corner of corners) {
    corner.target = 0;
    if (!corner.depth) continue;
    corner.depth = 0;
    for (const tile of corner.tiles) changed.add(tile);
  }
  for (const tile of changed) renderTile(tile);
  updateTextHoverGroups(textHoverGroups);
  if (gridToolMenu && changed.size) {
    gridToolMenu.lowerGrid.setAttribute("d", gridToolMenu.lowerTiles.map(tilePath).join(""));
  }
}

function animateHover(time) {
  hoverFrame = null;
  const elapsed = hoverTime === null ? 16 : Math.min(time - hoverTime, 50);
  hoverTime = time;
  const amount = 1 - Math.exp(-elapsed / 65);
  const changed = new Set();
  const movingGroups = [];
  for (const group of textHoverGroups) {
    if (group.depth === group.target) continue;
    group.depth += (group.target - group.depth) * amount;
    if (Math.abs(group.target - group.depth) < 0.005) group.depth = group.target;
    movingGroups.push(group);
  }
  for (const corner of activeCorners) {
    corner.depth += (corner.target - corner.depth) * amount;
    if (Math.abs(corner.target - corner.depth) < 0.005) {
      corner.depth = corner.target;
      activeCorners.delete(corner);
    }
    for (const tile of corner.tiles) changed.add(tile);
  }
  for (const tile of changed) renderTile(tile);
  updateTextHoverGroups(movingGroups);
  if (gridToolMenu && changed.size) {
    gridToolMenu.lowerGrid.setAttribute("d", gridToolMenu.lowerTiles.map(tilePath).join(""));
  }
  if (activeCorners.size || textHoverGroups.some((group) => group.depth !== group.target)) {
    hoverFrame = requestAnimationFrame(animateHover);
  } else hoverTime = null;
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
  for (const group of textHoverGroups) {
    const members = [...group.corners];
    const { left, right, top, bottom } = group.bounds;
    const distance = point ? Math.hypot(Math.max(0, left - point.x, point.x - right),
      Math.max(0, top - point.y, point.y - bottom)) : Infinity;
    const influence = Math.max(0, 1 - distance / (HEX_WIDTH * 1.5));
    group.target = members.some((corner) => corner.tiles.length < 3)
      ? 0 : Math.max(0, ...members.map((corner) => corner.target)) * influence;
  }
  constrainTextHover("target");
  for (const [corner, groups] of textCornerGroups) {
    corner.target = groups.reduce((sum, group) => sum + group.target, 0) / groups.length;
    if (!corner.target && !corner.depth) continue;
    if (corner.target) targetedCorners.add(corner);
    activeCorners.add(corner);
  }
  if ((activeCorners.size || textHoverGroups.some((group) => group.depth !== group.target)) &&
      hoverFrame === null) hoverFrame = requestAnimationFrame(animateHover);
}

function setIcon(button, name) {
  button.querySelector("use").setAttribute("href", `#${name}-${ICON_STYLE}`);
}

function reportTextToolResult(result) {
  result.then((reply) => {
    if (!reply.ok) console.warn(reply.error);
  }).catch((error) => console.error("Could not edit the text tool:", error));
}

function textCandidateFits(area, candidate, excludedIds) {
  const module = area.module;
  const palette = paletteToolCells(module, area.slots, area.whole);
  const occupied = [...area.slots.map((slot) => slot.cell), ...palette];
  occupied.push(...reservedTextToolCells(module, area.whole, excludedIds));
  return textToolsFit(candidate, area.whole.map((cell) => toolCellPosition(module, cell)),
    occupied.map((cell) => toolCellPosition(module, cell)));
}

function createTextElement(moduleId, tool) {
  const element = document.createElement("div");
  element.className = `text-tool text-tool-${tool.type}`;
  element.setAttribute("data-module-id", moduleId);
  element.setAttribute("data-tool-id", tool.id);
  const body = document.createElement(tool.type === "input" ? "input" : "span");
  body.className = "text-tool-body";
  if (tool.type === "input") {
    body.type = "text";
    body.setAttribute("aria-label", `${moduleId} input`);
    body.addEventListener("input", () => {
      reportTextToolResult(window.electronAPI.editTextTool(moduleId, tool.id, body.value));
    });
    const cutout = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    cutout.setAttribute("data-mask-module-id", moduleId);
    cutout.setAttribute("data-mask-tool-id", tool.id);
    lineCutouts.append(cutout);
    inputSurfaces.set(element, { cutout });
  }
  const handle = document.createElement("button");
  handle.type = "button";
  handle.className = "text-tool-resize";
  handle.setAttribute("aria-label", `Resize ${tool.type}`);
  handle.addEventListener("pointerdown", (event) => {
    if (!buildMode || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const start = event.clientX;
    const width = Number(element.getAttribute("data-width"));
    const area = areas.find((item) => item.id === moduleId);
    const tools = area?.module.content?.textTools ?? [];
    const target = tools.find((item) => item.id === tool.id);
    if (!area || !target) return;
    clearGridHover();
    const unit = target.groupId === undefined ? [target] : tools.filter((item) => item.groupId === target.groupId);
    const partner = target.type === "label" && target.groupId !== undefined
      ? unit.find((item) => item.type === "input") : null;
    const partnerElement = partner && moduleTextElements.get(moduleId)?.get(partner.id);
    const initialWidth = element.style.width;
    const initialPartnerLeft = partnerElement?.style.left;
    let next = width;
    let valid = true;
    handle.setPointerCapture(event.pointerId);
    const move = (current) => {
      if (current.pointerId !== event.pointerId) return;
      current.stopPropagation();
      next = Math.max(1, width + Math.round((current.clientX - start) / HEX_WIDTH));
      const candidate = resizeTextTool(unit, target.id, next);
      valid = textCandidateFits(area, candidate, unit.map((item) => item.id));
      element.style.width = `${next * HEX_WIDTH}px`;
      element.classList.toggle("tool-drag-invalid", !valid);
      if (partnerElement) {
        partnerElement.style.left = `${Number.parseFloat(initialPartnerLeft) + (next - width) * HEX_WIDTH}px`;
      }
      updateInputSurface(element);
      if (partnerElement) updateInputSurface(partnerElement);
    };
    const finish = (up) => {
      if (up.pointerId !== event.pointerId) return;
      if (up.type === "pointerup") move(up);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", cancel);
      handle.removeEventListener("lostpointercapture", cancel);
      element.style.width = initialWidth;
      element.classList.toggle("tool-drag-invalid", false);
      if (partnerElement) partnerElement.style.left = initialPartnerLeft;
      updateInputSurface(element);
      if (partnerElement) updateInputSurface(partnerElement);
      if (up.type !== "pointerup" || next === width) return;
      if (!valid) {
        console.warn("The text tool must fit on free cells inside its owning module");
        return;
      }
      reportTextToolResult(window.electronAPI.resizeTextTool(moduleId, tool.id, next));
    };
    const cancel = (cancelled) => finish(cancelled);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", cancel);
    handle.addEventListener("lostpointercapture", cancel);
  });
  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 2 || toolDrag) return;
    event.preventDefault();
    event.stopPropagation();
    toolDrag = {
      pointerId: event.pointerId, button: element, textTool: true, moduleId, toolId: tool.id,
      start: { x: event.clientX, y: event.clientY }, moved: false, canEdit: buildMode,
    };
    document.body.setPointerCapture(event.pointerId);
  });
  element.addEventListener("contextmenu", (event) => event.preventDefault());
  element.append(body, handle);
  document.body.append(element);
  return element;
}

function renderTextTools(module, cells, slots) {
  let elements = moduleTextElements.get(module.id);
  if (!elements) {
    elements = new Map();
    moduleTextElements.set(module.id, elements);
  }
  const tools = module.content?.textTools ?? [];
  for (const [id, element] of elements) {
    if (tools.some((tool) => tool.id === id)) continue;
    removeTextElement(element);
    elements.delete(id);
  }
  const palette = paletteToolCells(module, slots, cells);
  const occupied = [...slots.map((slot) => slot.cell), ...palette];
  const visible = textToolSlots(module, cells, occupied);
  for (const tool of tools) {
    let element = elements.get(tool.id);
    if (!element) {
      element = createTextElement(module.id, tool);
      elements.set(tool.id, element);
    }
    const slot = visible.find((item) => item.tool.id === tool.id);
    element.hidden = !slot;
    if (!slot) {
      updateInputSurface(element);
      continue;
    }
    const cell = slot.cells[0];
    const body = element.querySelector(".text-tool-body");
    const handle = element.querySelector(".text-tool-resize");
    element.setAttribute("data-width", String(tool.width));
    Object.assign(element.style, {
      left: `${cell.x - HEX_WIDTH / 2}px`,
      top: `${cell.y - HEX_RADIUS}px`,
      width: `${tool.width * HEX_WIDTH}px`,
      height: `${HEX_RADIUS * 2}px`,
    });
    handle.hidden = !buildMode;
    const tiles = renderedTiles.filter((tile) =>
      slot.cells.some((item) => Math.hypot(tile.cell.x - item.x, tile.cell.y - item.y) < 0.01));
    addTextHoverSurface(element, tiles, module.id, tool);
    if (tool.type === "input") {
      if (document.activeElement !== body && body.value !== tool.text) body.value = tool.text;
    } else {
      body.textContent = tool.text || "Label";
    }
  }
}

function editLabel(moduleId, toolId) {
  const element = moduleTextElements.get(moduleId)?.get(toolId);
  const area = areas.find((item) => item.id === moduleId);
  const tool = area?.module.content?.textTools?.find((item) => item.id === toolId && item.type === "label");
  if (!element || !tool || !buildMode) return;
  const editor = document.createElement("input");
  editor.className = "text-tool-label-editor";
  editor.value = tool.text;
  editor.setAttribute("aria-label", "Edit label");
  let cancelled = false;
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelled = true;
    if (event.key === "Escape" || event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      editor.blur();
    }
  });
  editor.addEventListener("blur", () => {
    if (!cancelled) reportTextToolResult(window.electronAPI.editTextTool(moduleId, toolId, editor.value));
    editor.remove();
  }, { once: true });
  element.append(editor);
  editor.focus();
  editor.select();
}

function drawHoneycomb({ modules, buildMode: nextBuildMode = false }) {
  closeGridToolMenu();
  const preservedMenu = gridToolMenu;
  const { transitions, alertedModules } = showModules(modules, nextBuildMode);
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
  const toolCellKeys = new Set();
  const toolboxIndex = modules.findIndex((module) => module.id === "toolbox");
  if (toolboxIndex >= 0) {
    const toolbox = modules[toolboxIndex];
    const buttons = moduleButtons.get("toolbox") ?? [];
    const tools = visibleButtonTools(toolbox,
      buttons.some((button) => button.getAttribute("data-action") === "close"), modules.length > 1);
    const palette = paletteToolCells(toolbox, buttonToolSlots(toolbox, tools, shown[toolboxIndex],
      moduleCells(toolbox, taken[toolboxIndex], false)), shown[toolboxIndex]);
    for (const [index, selector] of [
      ".placeholder-tool", ".button-tool", ".text-palette-label", ".text-palette-input", ".text-palette-labeled-input",
    ].entries()) {
      const tool = moduleContents.get("toolbox").querySelector(selector);
      const cell = palette[index];
      tool.hidden = !cell;
      if (!cell) continue;
      positionToolPreview(tool, cell);
      toolCellKeys.add(`${cell.x.toFixed(3)},${cell.y.toFixed(3)}`);
    }
  }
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
  renderedTiles = mesh.tiles;
  textHoverGroups = [];
  textCornerGroups = new Map();
  const alertDelays = new Map();
  shown.forEach((moduleCells, index) => {
    const module = modules[index];
    if (!alertedModules.has(module.id) || !moduleCells.length) return;
    const distances = moduleCells.map((cell) => Math.hypot(
      cell.x - module.offset.x - module.width / 2,
      cell.y - module.offset.y - module.height / 2,
    ));
    const nearest = Math.min(...distances);
    const range = Math.max(...distances) - nearest;
    moduleCells.forEach((cell, cellIndex) => {
      alertDelays.set(cell, range ? (distances[cellIndex] - nearest) / range * 240 : 0);
    });
  });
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
    tile.toolCell = toolCellKeys.has(`${tile.cell.x.toFixed(3)},${tile.cell.y.toFixed(3)}`);
    if (tile.toolCell) {
      tile.fill.classList.add("tool-cell");
    }
    renderTile(tile);
    if (alertDelays.has(tile.cell)) {
      tile.fill.classList.add("module-alert");
      tile.fill.style.setProperty("--module-alert-delay", `${alertDelays.get(tile.cell)}ms`);
    }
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
    const tools = visibleButtonTools(module,
      buttons.some((button) => button.getAttribute("data-action") === "close" ||
        button.getAttribute("data-action") === "minimize"), modules.length > 1);
    const slots = buttonToolSlots(module, tools, own, whole).map(({ tool, cell }) => ({
      tool, cell, button: buttons.find((button) => button.getAttribute("data-tool-id") === tool.id),
    }));
    renderTextTools(module, whole, slots);
    for (const button of buttons) {
      const action = button.getAttribute("data-action");
      button.hidden = !slots.some((slot) => slot.button === button) ||
        (!buildMode && (action === "toolbox" || action === "split" ||
          ((module.content?.placeholder === true || module.id.startsWith("placeholder-")) && action !== "button")));
    }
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
        leftmost: cell.x === Math.min(...own.map((item) => item.x)) || button === buttons[0],
        rightmost: cell.x === Math.max(...own.map((item) => item.x)) || button === buttons.at(-1),
        close: button.getAttribute("data-action") === "close",
      };
    }));
    const transition = transitions.get(module.id);
    if (transition) {
      const modeTransition = transition.type.startsWith("build-");
      const windowTools = ownedButtonTools(module)
        .filter((tool) => ["minimize", "maximize", "close"].includes(tool.action));
      const lastCells = modeTransition && module.id === "main"
        ? ["toolbox", "build"].map((action) => slots.find((slot) => slot.tool.action === action)?.cell)
        : buttonToolSlots(module, windowTools, own, whole).map(({ cell }) => cell);
      for (const [position, cell] of lastCells.entries()) {
        if (!cell) continue;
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
        const button = buttonCells.find((entry) =>
          Math.hypot(entry.cell.x - cell.x, entry.cell.y - cell.y) < 0.01)?.button;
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
    return [{ id: module.id, module, cells: own, whole, slots, taken: taken[index], outline }];
  });
  const changedTextTiles = new Set();
  for (const group of textHoverGroups) {
    const members = [...group.corners];
    group.depth = members.some((corner) => corner.tiles.length < 3)
      ? 0 : members.reduce((sum, corner) => sum + corner.depth, 0) / members.length;
    for (const corner of members) {
      if (!textCornerGroups.has(corner)) textCornerGroups.set(corner, []);
      const groups = textCornerGroups.get(corner);
      for (const other of groups) {
        group.neighbors.add(other);
        other.neighbors.add(group);
      }
      groups.push(group);
    }
  }
  constrainTextHover("depth");
  for (const [corner, groups] of textCornerGroups) {
    corner.depth = groups.reduce((sum, group) => sum + group.depth, 0) / groups.length;
    if (corner.depth) activeCorners.add(corner);
    for (const tile of corner.tiles) changedTextTiles.add(tile);
  }
  for (const tile of changedTextTiles) renderTile(tile);
  updateTextHoverGroups(textHoverGroups);
  for (const { tile } of buttonCells) renderTile(tile);
  if (preservedMenu && gridToolMenu === preservedMenu) {
    preservedMenu.lowerTiles = renderedTiles
      .filter((tile) => Math.hypot(tile.cell.x - preservedMenu.center.x, tile.cell.y - preservedMenu.center.y) < 140);
    preservedMenu.lowerGrid.setAttribute("d", preservedMenu.lowerTiles.map(tilePath).join(""));
  }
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
      button, cell, leftmost: entry.leftmost, rightmost: entry.rightmost,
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
    let left = over.leftmost && over.resizeSides.some((side) => side.x < 0);
    let right = over.rightmost && over.resizeSides.some((side) => side.x > 0);
    if (left && right) {
      left = x < over.cell.x - 1;
      right = x > over.cell.x + 1;
    }
    return withoutJoins({
      left,
      right,
      top: over.resizeSides.some((side) => side.y < -0.01),
      bottom: over.resizeSides.some((side) => side.y > 0.01),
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
  if (edges.left && edges.right) {
    edges.left = x < (outline.left + outline.right) / 2;
    edges.right = !edges.left;
  }
  if (edges.top && edges.bottom) {
    edges.top = y < (outline.top + outline.bottom) / 2;
    edges.bottom = !edges.top;
  }
  if (corner.left && corner.right) corner.left = corner.right = false;
  if (corner.top && corner.bottom) corner.top = corner.bottom = false;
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

function positionToolPreview(button, point) {
  Object.assign(button.style, {
    left: `${point.x - HEX_WIDTH / 2}px`,
    top: `${point.y - HEX_RADIUS}px`,
    width: `${HEX_WIDTH}px`,
    height: `${2 * HEX_RADIUS}px`,
  });
}

function positionTextToolPreview(button, point, width) {
  positionToolPreview(button, point);
  button.style.width = `${width * HEX_WIDTH}px`;
  const halfCell = HEX_WIDTH / 2;
  button.style.clipPath = `polygon(${halfCell}px 0, calc(100% - ${halfCell}px) 0, 100% 25%, 100% 75%, ` +
    `calc(100% - ${halfCell}px) 100%, ${halfCell}px 100%, 0 75%, 0 25%)`;
  button.querySelector(".window-icon").style.display = "none";
}

function moveToolPreview(point) {
  if (!toolDrag.moved) {
    if (Math.hypot(point.x - toolDrag.start.x, point.y - toolDrag.start.y) < CONTROL_DRAG_DISTANCE) return;
    toolDrag.moved = true;
    if (toolDrag.canEdit) {
      if (toolDrag.palette) {
        const preview = buttonTemplate.cloneNode(true);
        preview.removeAttribute("id");
        preview.hidden = false;
        toolDrag.button = preview;
        document.body.append(preview);
        window.electronAPI.startButtonToolDrag(toolDrag.kind);
      } else if (toolDrag.textTool) {
        const preview = buttonTemplate.cloneNode(true);
        preview.removeAttribute("id");
        preview.hidden = false;
        toolDrag.preview = preview;
        document.body.append(preview);
      }
      (toolDrag.preview ?? toolDrag.button).classList.add("tool-drag-preview");
    }
  }
  if (!toolDrag.canEdit) return;
  if (toolDrag.palette) {
    const owner = areas.find((area) => cellAt(area.cells, point));
    const cell = owner && cellAt(owner.cells, point);
    const palette = owner && paletteToolCells(owner.module, owner.slots, owner.cells);
    let invalid = !cell;
    if (cell && toolDrag.kind === "button") {
      invalid = owner.slots.some((slot) => slot.cell === cell) || palette.includes(cell) ||
        reservedTextToolCells(owner.module, owner.cells).includes(cell);
    } else if (cell) {
      const wholeCell = cellAt(owner.whole, point);
      if (!wholeCell) {
        positionTextToolPreview(toolDrag.button, cell, toolDrag.kind === "labeled-input" ? 5 :
          toolDrag.kind === "input" ? 4 : 1);
        toolDrag.button.classList.toggle("tool-drag-invalid", true);
        window.electronAPI.moveButtonToolDrag();
        return;
      }
      const position = toolCellPosition(owner.module, wholeCell);
      const candidate = toolDrag.kind === "labeled-input"
        ? createLabeledInput("preview-label", "preview-input", "preview-group", position)
        : [createTextTool(toolDrag.kind, "preview", position)];
      invalid = !textCandidateFits(owner, candidate, []);
    }
    if (toolDrag.kind === "button") positionToolPreview(toolDrag.button, cell ?? point);
    else positionTextToolPreview(toolDrag.button, cell ?? point, toolDrag.kind === "labeled-input" ? 5 :
      toolDrag.kind === "input" ? 4 : 1);
    toolDrag.button.classList.toggle("tool-drag-invalid", invalid);
    window.electronAPI.moveButtonToolDrag();
    return;
  }
  const owner = areas.find((area) => area.id === toolDrag.moduleId);
  const cell = owner && cellAt(toolDrag.textTool ? owner.whole : owner.cells, point);
  if (toolDrag.textTool) {
    let valid = false;
    let previewPoint = cell ?? point;
    let previewWidth = 1;
    if (cell) {
      const tools = owner.module.content?.textTools ?? [];
      const target = tools.find((tool) => tool.id === toolDrag.toolId);
      const unit = target?.groupId === undefined ? [target] : tools.filter((tool) => tool.groupId === target.groupId);
      if (target) {
        const pointerPosition = toolCellPosition(owner.module, cell);
        const grabbedCell = cellAt(owner.whole, toolDrag.start);
        const grabbed = grabbedCell ? toolCellPosition(owner.module, grabbedCell) : target.position;
        const position = {
          q: target.position.q + pointerPosition.q - grabbed.q,
          r: target.position.r + pointerPosition.r - grabbed.r,
        };
        const dq = position.q - target.position.q;
        const dr = position.r - target.position.r;
        const candidate = unit.map((tool) => ({
          ...tool, position: { q: tool.position.q + dq, r: tool.position.r + dr },
        }));
        const first = candidate.reduce((left, item) => item.position.q < left.position.q ? item : left);
        previewPoint = gridToScreen(first.position, {
          x: owner.module.offset.x + owner.module.anchor.x + HEX_WIDTH / 2,
          y: owner.module.offset.y + owner.module.anchor.y + HEX_RADIUS,
        });
        previewWidth = candidate.reduce((sum, item) => sum + item.width, 0);
        valid = textCandidateFits(owner, candidate, unit.map((item) => item.id));
        toolDrag.position = valid ? position : null;
      }
    } else toolDrag.position = null;
    positionTextToolPreview(toolDrag.preview, previewPoint, previewWidth);
    toolDrag.preview.classList.toggle("tool-drag-invalid", !valid);
    return;
  }
  const palette = owner && paletteToolCells(owner.module, owner.slots, owner.cells);
  const occupied = cell && (owner.slots.some((slot) => slot.cell === cell &&
    slot.tool.id !== toolDrag.toolId) || palette.includes(cell) ||
    reservedTextToolCells(owner.module, owner.cells).includes(cell));
  toolDrag.position = cell && !occupied ? toolCellPosition(owner.module, cell) : null;
  positionToolPreview(toolDrag.button, cell ?? point);
  toolDrag.button.classList.toggle("tool-drag-invalid", !toolDrag.position);
}

function finishToolDrag(cancelled = false) {
  if (!toolDrag) return;
  const session = toolDrag;
  toolDrag = null;
  const menuRequest = ++menuRequestSequence;
  let result;
  if (session.textTool) {
    session.preview?.remove();
    if (cancelled) return;
    if (!session.moved) {
      const area = areas.find((item) => item.id === session.moduleId);
      const tools = area?.module.content?.textTools ?? [];
      const tool = tools.find((item) => item.id === session.toolId);
      if (!tool) return;
      const label = tool.type === "label" ? tool :
        tools.find((item) => item.type === "label" && item.groupId !== undefined && item.groupId === tool.groupId);
      openGridToolMenu(session, {
        ok: true, removable: buildMode, predefined: false,
        canSplit: buildMode && tool.groupId !== undefined, labelId: buildMode ? label?.id : undefined,
      });
      return;
    }
    if (!session.canEdit) return;
    if (!session.position) {
      console.warn("Drop the text tool on free cells inside its owning module");
      return;
    }
    reportTextToolResult(window.electronAPI.moveTextTool(session.moduleId, session.toolId, session.position));
    return;
  }
  if (!session.moved) {
    if (cancelled) return;
    result = window.electronAPI.showButtonToolMenu(session.moduleId, session.toolId);
  } else if (!session.canEdit) {
    return;
  } else if (session.palette) {
    session.button.remove();
    result = window.electronAPI.endButtonToolDrag(cancelled);
  } else {
    session.button.classList.toggle("tool-drag-preview", false);
    session.button.classList.toggle("tool-drag-invalid", false);
    Object.assign(session.button.style, session.original);
    if (cancelled) return;
    if (!session.position) {
      console.warn("Drop the tool on a free cell inside its owning module");
      return;
    }
    result = window.electronAPI.moveButtonTool(session.moduleId, session.toolId, session.position);
  }
  result.then((reply) => {
    if (!reply.ok) console.warn(reply.error);
    else if (!session.moved && !cancelled && menuRequest === menuRequestSequence) openGridToolMenu(session, reply);
  }).catch((error) => console.error("Could not edit the button tool:", error));
}

function finishGridToolMenu(menu) {
  if (gridToolMenu !== menu) return;
  if (menu.hoverFrame !== null) cancelAnimationFrame(menu.hoverFrame);
  menu.button.remove();
  for (const element of menu.temporaryElements) element.remove();
  gridToolMenu = null;
  window.electronAPI.setButtonToolMenuRegion([]);
}

function closeGridToolMenu({ immediate = false } = {}) {
  menuRequestSequence++;
  if (!gridToolMenu) return;
  const menu = gridToolMenu;
  if (immediate) {
    finishGridToolMenu(menu);
    return;
  }
  if (menu.closing) return;
  menu.closing = true;
  menu.button.disabled = true;
  for (const button of menu.extraButtons ?? []) button.disabled = true;
  setMenuHoverPoint(null);
  const entrance = menu.ringGroup.getAnimations()
    .find((animation) => animation.animationName === "grid-context-menu-ring-appear");
  const duration = entrance?.effect?.getTiming().duration;
  const elapsed = entrance?.currentTime;
  const reverseDelay = typeof duration === "number" && typeof elapsed === "number"
    ? Math.max(0, duration - Math.max(0, Math.min(duration, elapsed))) : 0;
  for (const element of [menu.button, ...menu.extraButtons ?? [], menu.ringGroup, menu.cutouts, menu.shadows]) {
    element.style.animationDelay = `-${reverseDelay}ms`;
    element.classList.add("grid-context-menu-closing");
  }
  menu.ringGroup.addEventListener("animationend", (event) => {
    if (event.target === menu.ringGroup && event.animationName === "grid-context-menu-ring-disappear") {
      finishGridToolMenu(menu);
    }
  });
}

function setMenuHoverPoint(point) {
  const menu = gridToolMenu;
  if (!menu) return;
  let changed = false;
  for (const corner of menu.ringMesh.corners) {
    const target = point ? hexHoverDepth(corner, point, 2) : 0;
    if (corner.target !== target) changed = true;
    corner.target = target;
  }
  if (changed && menu.hoverFrame === null) {
    menu.hoverTime = null;
    menu.hoverFrame = requestAnimationFrame(animateMenuHover);
  }
}

function animateMenuHover(time) {
  const menu = gridToolMenu;
  if (!menu) return;
  menu.hoverFrame = null;
  const elapsed = menu.hoverTime === null ? 16 : Math.min(time - menu.hoverTime, 50);
  menu.hoverTime = time;
  const amount = 1 - Math.exp(-elapsed / 65);
  let active = false;
  for (const corner of menu.ringMesh.corners) {
    corner.depth += (corner.target - corner.depth) * amount;
    if (Math.abs(corner.target - corner.depth) < 0.005) corner.depth = corner.target;
    else active = true;
  }
  for (const [index, tile] of menu.ringMesh.tiles.entries()) {
    const path = tilePath(tile);
    for (const element of [tile.fill, tile.outline, tile.shadow, tile.cutout]) element.setAttribute("d", path);
    const depth = tile.corners.reduce((sum, corner) => sum + corner.depth, 0) / tile.corners.length;
    const tint = index === 0 ? "rgba(115, 36, 34, 0.88)" : "rgba(19, 40, 40, 0.84)";
    tile.fill.style.fill = depth
      ? `color-mix(in srgb, ${tint}, rgba(0, 0, 0, 0.74) ${depth / HOVER_DEPTH * 25}%)` : "";
    const button = index === 0 ? menu.button : menu.extraButtons?.find((item) =>
      Number(item.getAttribute("data-grid-menu-index")) === index);
    if (button) button.querySelector(".window-icon").style.transform = `translateY(${depth}px)`;
  }
  if (active) menu.hoverFrame = requestAnimationFrame(animateMenuHover);
  else menu.hoverTime = null;
}

function openGridToolMenu(session, reply) {
  closeGridToolMenu({ immediate: true });
  if (!reply?.ok) return;
  const area = areas.find((candidate) => candidate.id === session.moduleId);
  if (!area) return;
  let target = null;
  if (session.textTool && session.start) {
    target = cellAt(area.cells, session.start);
  } else if (session.palette) {
    const left = session.button ? Number.parseFloat(session.button.style.left) : Number.NaN;
    const top = session.button ? Number.parseFloat(session.button.style.top) : Number.NaN;
    if (Number.isFinite(left) && Number.isFinite(top)) {
      target = area.cells.find((cell) =>
        Math.hypot(cell.x - (left + HEX_WIDTH / 2), cell.y - (top + HEX_RADIUS)) < 1);
    }
    if (!target && session.start) {
      target = area.cells.find((cell) =>
        Math.hypot(cell.x - session.start.x, cell.y - session.start.y) < HEX_WIDTH);
    }
  } else {
    const left = Number.parseFloat(session.button.style.left);
    const top = Number.parseFloat(session.button.style.top);
    if (Number.isFinite(left) && Number.isFinite(top)) {
      target = area.cells.find((cell) =>
        Math.hypot(cell.x - (left + HEX_WIDTH / 2), cell.y - (top + HEX_RADIUS)) < 1);
    }
  }
  if (!target) return;
  const targetPosition = toolCellPosition(area.module, target);
  const directions = [
    { q: 1, r: -1 }, { q: 1, r: 0 }, { q: 0, r: 1 },
    { q: -1, r: 1 }, { q: -1, r: 0 }, { q: 0, r: -1 },
  ];
  const origin = {
    x: area.module.offset.x + area.module.anchor.x + HEX_WIDTH / 2,
    y: area.module.offset.y + area.module.anchor.y + HEX_RADIUS,
  };
  const ring = directions.map((direction) => {
    const position = { q: targetPosition.q + direction.q, r: targetPosition.r + direction.r };
    return gridToScreen(position, origin);
  });
  const ringOffset = { x: 6, y: 5 };
  const ringPoints = ring.map((point) => ({ x: point.x + ringOffset.x, y: point.y + ringOffset.y }));
  const minX = Math.min(...ringPoints.map((point) => point.x)) - HEX_WIDTH / 2 - 1;
  const minY = Math.min(...ringPoints.map((point) => point.y)) - HEX_RADIUS - 1;
  const maxX = Math.max(...ringPoints.map((point) => point.x)) + HEX_WIDTH / 2 + 1;
  const maxY = Math.max(...ringPoints.map((point) => point.y)) + HEX_RADIUS + 1;
  const shiftX = Math.max(0, -minX) - Math.max(0, maxX - window.innerWidth);
  const shiftY = Math.max(0, -minY) - Math.max(0, maxY - window.innerHeight);
  for (const point of ringPoints) {
    point.x += shiftX;
    point.y += shiftY;
  }
  const removePoint = ringPoints[0];
  const center = {
    x: ringPoints.reduce((sum, point) => sum + point.x, 0) / ringPoints.length,
    y: ringPoints.reduce((sum, point) => sum + point.y, 0) / ringPoints.length,
  };
  const svg = (name) => document.createElementNS("http://www.w3.org/2000/svg", name);
  const mask = svg("mask");
  mask.setAttribute("id", "grid-context-menu-shadow-mask");
  mask.setAttribute("maskUnits", "userSpaceOnUse");
  mask.setAttribute("x", "0");
  mask.setAttribute("y", "0");
  mask.setAttribute("width", "100%");
  mask.setAttribute("height", "100%");
  mask.setAttribute("mask-type", "luminance");
  const lowerGrid = svg("path");
  lowerGrid.setAttribute("fill", "white");
  const lowerTiles = renderedTiles
    .filter((tile) => Math.hypot(tile.cell.x - center.x, tile.cell.y - center.y) < 140);
  lowerGrid.setAttribute("d", lowerTiles.map(tilePath).join(""));
  mask.append(lowerGrid);
  const cutouts = svg("g");
  cutouts.classList.add("grid-context-menu-cutouts");
  cutouts.style.transformOrigin = `${center.x}px ${center.y}px`;
  mask.append(cutouts);
  const shadows = svg("g");
  shadows.setAttribute("mask", "url(#grid-context-menu-shadow-mask)");
  shadows.classList.add("grid-context-menu-shadows");
  const shadowShapes = svg("g");
  shadowShapes.classList.add("grid-context-menu-shadow-shapes");
  shadows.append(shadowShapes);
  const ringGroup = svg("g");
  ringGroup.classList.add("grid-context-menu-ring");
  ringGroup.style.transformOrigin = `${center.x}px ${center.y}px`;
  const ringMesh = hexMesh(ringPoints);
  for (const corner of ringMesh.corners) {
    corner.depth = 0;
    corner.target = 0;
  }
  for (const [index, temporary] of ringMesh.tiles.entries()) {
    const path = tilePath(temporary);
    temporary.fill = svg("path");
    temporary.outline = svg("path");
    temporary.fill.classList.add("grid-context-menu-ring-tile");
    if (index === 0) temporary.fill.classList.add("grid-context-menu-remove-tile");
    temporary.outline.classList.add("grid-context-menu-ring-outline");
    temporary.fill.setAttribute("d", path);
    temporary.outline.setAttribute("d", path);
    ringGroup.append(temporary.fill, temporary.outline);
    temporary.shadow = svg("path");
    temporary.shadow.setAttribute("d", path);
    shadowShapes.append(temporary.shadow);
    temporary.cutout = svg("path");
    temporary.cutout.setAttribute("d", path);
    temporary.cutout.setAttribute("fill", "black");
    cutouts.append(temporary.cutout);
  }
  menuOverlay.append(mask, shadows, ringGroup);
  const menuButton = closeButton.cloneNode(true);
  menuButton.removeAttribute("id");
  menuButton.hidden = false;
  menuButton.classList.add("grid-context-menu");
  menuButton.setAttribute("data-grid-menu-action", "remove");
  menuButton.setAttribute("aria-label", reply.removable ? "Remove tool" :
    reply.predefined ? "Remove tool (predefined)" : "Remove tool (build mode only)");
  menuButton.title = menuButton.getAttribute("aria-label");
  setIcon(menuButton, "close");
  Object.assign(menuButton.style, {
    left: `${removePoint.x - HEX_WIDTH / 2}px`,
    top: `${removePoint.y - HEX_RADIUS}px`,
    width: `${HEX_WIDTH}px`,
    height: `${2 * HEX_RADIUS}px`,
    transformOrigin: `${center.x - removePoint.x + HEX_WIDTH / 2}px ${center.y - removePoint.y + HEX_RADIUS}px`,
  });
  menuButton.disabled = !reply.removable;
  menuButton.classList.toggle("disabled", !reply.removable);
  menuButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  menuButton.addEventListener("click", () => {
    const menu = gridToolMenu;
    if (!reply.removable || !menu || menu.button !== menuButton || menu.closing) return;
    const ghost = session.button.cloneNode(true);
    ghost.removeAttribute("id");
    ghost.removeAttribute("data-tool-id");
    ghost.removeAttribute("data-action");
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("tabindex", "-1");
    ghost.classList.add("tool-removal-ghost");
    ghost.addEventListener("animationend", (event) => {
      if (event.target === ghost) ghost.remove();
    });
    document.body.append(ghost);
    session.button.style.visibility = "hidden";
    closeGridToolMenu();
    const result = session.textTool
      ? window.electronAPI.removeTextTool(session.moduleId, session.toolId)
      : window.electronAPI.removeButtonTool(session.moduleId, session.toolId);
    result.then((removeReply) => {
      if (!removeReply.ok) {
        ghost.remove();
        session.button.style.visibility = "";
        console.warn(removeReply.error);
      }
    }).catch((error) => {
      ghost.remove();
      session.button.style.visibility = "";
      console.error("Could not remove the button tool:", error);
    });
  });
  document.body.append(menuButton);
  const extraButtons = [];
  const addAction = (index, action, title, icon, callback) => {
    const point = ringPoints[index];
    const button = separatorButton.cloneNode(true);
    button.removeAttribute("id");
    button.hidden = false;
    button.classList.add("grid-context-menu");
    button.setAttribute("data-grid-menu-action", action);
    button.setAttribute("data-grid-menu-index", String(index));
    button.setAttribute("aria-label", title);
    button.title = title;
    setIcon(button, icon);
    Object.assign(button.style, {
      left: `${point.x - HEX_WIDTH / 2}px`,
      top: `${point.y - HEX_RADIUS}px`,
      width: `${HEX_WIDTH}px`,
      height: `${2 * HEX_RADIUS}px`,
      transformOrigin: `${center.x - point.x + HEX_WIDTH / 2}px ${center.y - point.y + HEX_RADIUS}px`,
    });
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", () => {
      if (!gridToolMenu || gridToolMenu.closing) return;
      closeGridToolMenu();
      callback();
    });
    extraButtons.push(button);
    document.body.append(button);
  };
  if (reply.canSplit) {
    addAction(1, "split", "Split tool", "separator",
      () => reportTextToolResult(window.electronAPI.splitTextTool(session.moduleId, session.toolId)));
  }
  if (reply.labelId) {
    addAction(5, "edit-label", "Edit label", "build", () => editLabel(session.moduleId, reply.labelId));
  }
  gridToolMenu = {
    button: menuButton,
    extraButtons,
    temporaryElements: [mask, shadows, ringGroup, ...extraButtons],
    lowerGrid,
    lowerTiles,
    ringGroup,
    cutouts,
    shadows,
    ringMesh,
    ringPoints,
    center,
    hoverFrame: null,
    hoverTime: null,
    closing: false,
  };
  window.electronAPI.setButtonToolMenuRegion(ringPoints);
}

document.body.addEventListener("pointerdown", (event) => {
  if (gridToolMenu && event.target?.classList?.contains("grid-context-menu-ring-tile")) {
    event.preventDefault();
    return;
  }
  if (!event.target?.closest?.(".grid-context-menu")) {
    const wasOpen = Boolean(gridToolMenu);
    closeGridToolMenu();
    if (wasOpen && !areas.some((area) => cellAt(area.cells, { x: event.clientX, y: event.clientY }))) return;
  }
  if (event.button === 2) {
    const over = buttonAt(event.clientX, event.clientY);
    if (!over || toolDrag) return;
    event.preventDefault();
    highlight(null);
    const button = over.button;
    toolDrag = {
      pointerId: event.pointerId, button,
      moduleId: button.getAttribute("data-module-id"), toolId: button.getAttribute("data-tool-id"),
      original: { left: button.style.left, top: button.style.top },
      start: { x: event.clientX, y: event.clientY }, moved: false, canEdit: buildMode,
    };
    document.body.setPointerCapture(event.pointerId);
    return;
  }
  if (event.button !== 0 || !areas.length || event.target?.closest?.("input")) return;
  const control = pressableAt(event.clientX, event.clientY);
  if (control) {
    pendingControlDrag = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY, button: control,
      moduleId: areaAt(event.clientX, event.clientY).id,
    };
    window.electronAPI.prepareDrag();
    return;
  }
  const over = buttonAt(event.clientX, event.clientY);
  if (over?.resize) suppressedControlClick = over.button;
  dragging = true;
  setHoverPoint({ x: event.clientX, y: event.clientY });
  document.body.setPointerCapture(event.pointerId);
  window.electronAPI.startDrag(edgesAt(event.clientX, event.clientY), areaAt(event.clientX, event.clientY).id);
});
document.body.addEventListener("pointermove", (event) => {
  if (toolDrag?.pointerId === event.pointerId) {
    moveToolPreview({ x: event.clientX, y: event.clientY });
    return;
  }
  if (pendingControlDrag?.pointerId === event.pointerId &&
      Math.hypot(event.clientX - pendingControlDrag.x, event.clientY - pendingControlDrag.y) >= CONTROL_DRAG_DISTANCE) {
    suppressedControlClick = pendingControlDrag.button;
    window.electronAPI.startDrag({}, pendingControlDrag.moduleId, true);
    pendingControlDrag = null;
    dragging = true;
    document.body.setPointerCapture(event.pointerId);
  }
  const point = { x: event.clientX, y: event.clientY };
  const overMenu = event.target?.classList?.contains("grid-context-menu-ring-tile") ||
    event.target?.closest?.(".grid-context-menu");
  if (!dragging && gridToolMenu && !gridToolMenu.closing && overMenu) {
    highlight(null);
    if (hoverPoint) setHoverPoint(null);
    const matrix = gridToolMenu.ringGroup.getScreenCTM();
    const local = matrix && new DOMPoint(point.x, point.y).matrixTransform(matrix.inverse());
    if (local && Number.isFinite(local.x) && Number.isFinite(local.y)) setMenuHoverPoint(local);
    document.body.style.cursor = "default";
    return;
  }
  if (gridToolMenu) setMenuHoverPoint(null);
  const pressable = dragging ? null : pressableAt(event.clientX, event.clientY);
  highlight(pressable);
  if (areas.length) setHoverPoint(point);
  if (dragging) window.electronAPI.moveDrag();
  else if (areas.length) {
    document.body.style.cursor = pressable ? "default" : cursorFor(edgesAt(event.clientX, event.clientY));
  }
});
document.body.addEventListener("pointerup", (event) => {
  if (toolDrag?.pointerId === event.pointerId) {
    moveToolPreview({ x: event.clientX, y: event.clientY });
    finishToolDrag();
    return;
  }
  if (suppressedControlClick) setTimeout(() => { suppressedControlClick = null; }, 0);
  if (pendingControlDrag?.pointerId !== event.pointerId) return;
  pendingControlDrag = null;
  window.electronAPI.cancelDragPreparation();
});
document.body.addEventListener("pointercancel", () => {
  finishToolDrag(true);
  suppressedControlClick = null;
  if (!pendingControlDrag) return;
  pendingControlDrag = null;
  window.electronAPI.cancelDragPreparation();
});
document.body.addEventListener("pointerleave", () => {
  highlight(null);
  setHoverPoint(null);
  setMenuHoverPoint(null);
});
document.body.addEventListener("lostpointercapture", (event) => {
  if (event.target && event.target !== document.body) return;
  if (toolDrag) {
    finishToolDrag(true);
    return;
  }
  if (!dragging) return;
  dragging = false;
  pendingControlDrag = null;
  window.electronAPI.endDrag();
});
document.body.addEventListener("contextmenu", (event) => {
  if (event.target?.classList?.contains("grid-context-menu-ring-tile") ||
      event.target?.closest?.(".grid-context-menu")) {
    event.preventDefault();
    return;
  }
  const placeholder = event.target?.closest?.(".placeholder-tool");
  if (placeholder) {
    event.preventDefault();
    const menuRequest = ++menuRequestSequence;
    window.electronAPI.showButtonToolMenu("toolbox", "palette-placeholder")
      .then((reply) => {
        if (!reply.ok) console.warn(reply.error);
        else if (menuRequest === menuRequestSequence) openGridToolMenu({ palette: true, button: placeholder, moduleId: "toolbox",
          toolId: "palette-placeholder", start: { x: event.clientX, y: event.clientY } }, reply);
      })
      .catch((error) => console.error("Could not open the tool menu:", error));
  } else if (buildMode || buttonAt(event.clientX, event.clientY) || event.target?.closest?.(".button-tool")) {
    event.preventDefault();
  }
});
document.body.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeGridToolMenu();
    finishToolDrag(true);
  }
});
window.addEventListener("blur", closeGridToolMenu);

setIcon(minimizeButton, "min");
setIcon(closeButton, "close");
window.electronAPI.onButtonToolPreview((point) => {
  if (!point) {
    remoteToolPreview?.remove();
    remoteToolPreview = null;
    return;
  }
  if (!remoteToolPreview) {
    remoteToolPreview = buttonTemplate.cloneNode(true);
    remoteToolPreview.removeAttribute("id");
    remoteToolPreview.hidden = false;
    remoteToolPreview.classList.add("tool-drag-preview");
    document.body.append(remoteToolPreview);
  }
  if (point.kind && point.kind !== "button") {
    positionTextToolPreview(remoteToolPreview, point, point.kind === "labeled-input" ? 5 :
      point.kind === "input" ? 4 : 1);
  } else positionToolPreview(remoteToolPreview, point);
  remoteToolPreview.classList.toggle("tool-drag-invalid", !point.valid);
});
window.electronAPI.onLayout(drawHoneycomb);
window.electronAPI.getLayout().then(drawHoneycomb);

