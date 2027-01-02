import { app, BrowserWindow, ipcMain, screen } from "electron";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cellShape, cornerAnchor, hexCells, hexCorners, HEX_RADIUS, HEX_WIDTH, moduleCells, notched } from "../ui/honeycomb.js";
import {
  attachModule,
  formationCells,
  formationShape,
  maximizeFormation,
  moveFormation,
  pageModules,
  resizeFormation,
  restoreForDrag,
} from "./formation.js";
import { savedHostModules, savedModule, saveHosts, startingHosts } from "./host-state.js";
import { compareHexSnaps, findHexSnap, resizeLayout, screenToGrid, shiftLayout } from "./hex-grid.js";
import { createModuleModel } from "./module-model.js";
import { applyPreview } from "./window-preview.js";
import {
  buttonToolSlots, cellAt, defaultButtonTools, ownedButtonTools, paletteToolCells, reservedTextToolCells,
  toolCellPosition, visibleButtonTools,
} from "../ui/module-tools.js";
import {
  createLabeledInput, createTextTool, resizeTextTool, splitTextTools, textToolsFit, validTextTools,
} from "../ui/text-tools.js";

const require = createRequire(import.meta.url);
const native = require("../build/Release/hex_blur.node");
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Detached hosts lie on top of each other, so Chromium must not stop painting one while another is dragged.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

const LEAD = "main";
const TOOLBOX = "toolbox";
const MAIN_HOST = "host-main";
const E2E_MODE = Boolean(process.env.E2E_FOLDER);
const MAIN_SIZE = E2E_MODE ? { width: 700, height: 500 } : { width: 1000, height: 700 };
const TOOLBOX_SIZE = E2E_MODE ? { width: 280, height: 240 } : { width: 400, height: 350 };
const PLACEHOLDER_SIZE = { width: 240, height: 240 };
const PLACEHOLDER_MINIMUM = { width: HEX_WIDTH, height: Math.ceil(2 * HEX_RADIUS) };
const MINIMUM = { width: 200, height: 150 };
const SNAP_GUARD_MS = 2000;
const DETACH_DISTANCE = 96;

const model = createModuleModel();
const hosts = new Map();
const moduleContent = new Map();
const snapGuards = new Map();
const placeholderDrags = new Map();
const legacyTextWarnings = new Set();
let hostSequence = 0;
let controlTransitionSequence = 0;
let moduleAlertSequence = 0;
let buildMode = false;
let quitting = false;

const stateFile = () => path.join(app.getPath("userData"), "window-state.json");
const screens = () => ({
  minimum: MINIMUM,
  placeholderMinimum: PLACEHOLDER_MINIMUM,
  workAreas: screen.getAllDisplays().map((display) => display.workArea),
  primary: screen.getPrimaryDisplay().workArea,
});

// Saved after every change, because stopping the app from VS Code does not close the windows first.
function persist(rememberOpenHosts = false) {
  if (quitting) return;
  saveHosts(stateFile(), [...hosts.values()]
    .map((record) => ({ modules: hostModules(record), restore: record.restore })), { rememberOpenHosts });
}

// A host window covers the work area of one display.
function coverDisplay(record, { workArea }) {
  const bounds = record.window.getBounds();
  if (["x", "y", "width", "height"].every((key) => bounds[key] === workArea[key])) return;
  record.window.setBounds(workArea);
}

const wholeCells = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area);

function cloneContent(content) {
  return structuredClone(content);
}

function isPlaceholder(module) {
  return module.content?.placeholder === true;
}

function gridOrigin(module) {
  return {
    x: module.area.x + module.anchor.x + 20,
    y: module.area.y + module.anchor.y + 23,
  };
}

function layoutOf(module) {
  return { area: module.area, anchor: module.anchor };
}

function screenPosition(module, origin) {
  const [cell] = wholeCells(module);
  if (!cell) throw new Error(`Module ${module.id} has no visible cells`);
  return screenToGrid(cell, origin);
}

function hostModules(record) {
  const formation = model.getFormation(record.formationId);
  if (!formation) return [];
  return formation.moduleIds.map((id) => {
    const module = model.getModule(id);
    return {
      id: module.id,
      ...module.layout,
      content: module.content,
      detached: module.detached,
      allowOverlap: module.allowOverlap,
      tiles: module.tiles,
    };
  });
}

function recordModules(record, modules) {
  const lead = modules.find((module) => module.id === LEAD) ?? modules[0];
  if (!lead) {
    if (model.getFormation(record.formationId)?.moduleIds.length) {
      throw new Error(`Cannot clear non-empty formation ${record.formationId}`);
    }
    return;
  }

  const origin = gridOrigin(lead);
  model.setFormationOrigin(record.formationId, origin);

  for (const module of modules) {
    const previousContent = moduleContent.get(module.id) ?? module.content ?? { text: "" };
    const content = { ...previousContent, tools: ownedButtonTools({ ...module, content: previousContent }) };
    let migratedText = false;
    if ((module.id === LEAD || module.id === TOOLBOX) &&
        typeof content.text === "string" && content.text.length) {
      const pageModule = {
        id: module.id, content, width: module.area.width, height: module.area.height,
        anchor: module.anchor, offset: { x: module.area.x, y: module.area.y },
      };
      const cells = moduleCells(pageModule, [], false);
      const primary = (modules.find((item) => item.id === LEAD) ??
        modules.find((item) => !isPlaceholder(item)) ?? modules[0]).id;
      const tools = visibleButtonTools(pageModule, module.id === primary, modules.length > 1);
      const slots = buttonToolSlots(pageModule, tools, cells);
      const occupiedCells = [...slots.map((slot) => slot.cell), ...paletteToolCells(pageModule, slots, cells)];
      occupiedCells.push(...reservedTextToolCells(pageModule, cells));
      const occupied = occupiedCells.map((cell) => toolCellPosition(pageModule, cell));
      const available = cells.map((cell) => toolCellPosition(pageModule, cell));
      const labelId = `label-${randomUUID()}`;
      const inputId = `input-${randomUUID()}`;
      const groupId = `group-${randomUUID()}`;
      const position = available.find((point) => textToolsFit(
        createLabeledInput(labelId, inputId, groupId, point, module.id, content.text), available, occupied));
      if (position) {
        content.textTools = [
          ...(content.textTools ?? []),
          ...createLabeledInput(labelId, inputId, groupId, position, module.id, content.text),
        ];
        delete content.text;
        migratedText = true;
        legacyTextWarnings.delete(module.id);
      } else if (!legacyTextWarnings.has(module.id)) {
        console.warn(`Cannot migrate ${module.id} text until the module has five free cells in one row`);
        legacyTextWarnings.add(module.id);
      }
    }
    module.content = cloneContent(content);
    moduleContent.set(module.id, cloneContent(content));

    const current = model.getModule(module.id);
    if (!current) {
      model.addModule({
        id: module.id,
        hostId: record.id,
        formationId: record.formationId,
        position: screenPosition(module, origin),
        layout: layoutOf(module),
        content,
        detached: Boolean(module.detached),
        allowOverlap: Boolean(module.allowOverlap),
        tiles: module.tiles,
      });
    } else if (current.formationId !== record.formationId) {
      model.transferModule(
        module.id,
        record.formationId,
        screenPosition(module, origin),
        layoutOf(module),
        Boolean(module.detached),
      );
    }

    model.setModulePlacement(
      module.id,
      screenPosition(module, origin),
      layoutOf(module),
      Boolean(module.detached),
      Boolean(module.allowOverlap),
    );
    if (current && migratedText) model.setModuleContent(module.id, content);
  }
}

function hostLayout(record) {
  return {
    hostId: record.id,
    buildMode,
    modules: pageModules(hostModules(record), record.window.getBounds(), Boolean(record.restore))
      .map((module) => ({
        ...module,
        ...(record.moduleAlerts.has(module.id) ? { alertTransition: record.moduleAlerts.get(module.id) } : {}),
        controlTransition: record.window.isVisible() ? record.controlTransitions.get(module.id) : undefined,
      })),
  };
}

function setupHost(modules, id, options = {}) {
  const lead = modules.find((module) => module.id === LEAD) ?? modules[0];
  if (!lead) throw new Error("A host must start with at least one module");

  const { workArea } = screen.getDisplayMatching(lead.area);
  const window = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    hasShadow: false,
    backgroundColor: "#00000000",
    title: "HexP",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const handle = window.getNativeWindowHandle();

  const record = {
    id,
    formationId: `${id}-formation`,
    window,
    restore: null,
    drag: null,
    paletteDrag: Boolean(options.paletteDrag),
    ready: null,
    controlTransitions: new Map(),
    moduleAlerts: new Map(),
    flashModules(ids) {
      for (const id of ids) record.moduleAlerts.set(id, ++moduleAlertSequence);
      update();
    },
    setModules(nextModules, transition) {
      recordModules(record, nextModules);
      if (transition) record.controlTransitions.set(transition.moduleId, {
        id: ++controlTransitionSequence,
        type: transition.type,
      });
      update();
    },
    update,
  };
  if (options.controlTransition) {
    record.controlTransitions.set(options.controlTransition.moduleId, {
      id: ++controlTransitionSequence,
      type: options.controlTransition.type,
    });
  }

  model.createHost(id);
  model.createFormation(record.formationId, id, gridOrigin(lead));
  hosts.set(id, record);
  recordModules(record, modules);

  let blurPoints = null;
  let menuCells = [];
  let pendingShape = null;
  let readyResolve;
  let readyReject;
  let readyToShow = false;
  let hasDrawn = false;
  let hasShown = false;
  let readySignaled = false;
  let loadFailed = false;
  let closing = false;
  record.ready = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  const preview = applyPreview(window, native, () => {
    const cells = formationCells(hostLayout(record).modules);
    if (!cells.length) return { x: 0, y: 0, width: 0, height: 0 };
    const xs = cells.map((cell) => cell.x);
    const ys = cells.map((cell) => cell.y);
    const bounds = window.getBounds();
    const left = Math.max(0, Math.floor(Math.min(...xs) - HEX_WIDTH / 2));
    const top = Math.max(0, Math.floor(Math.min(...ys) - HEX_RADIUS));
    return {
      x: left,
      y: top,
      width: Math.min(bounds.width, Math.ceil(Math.max(...xs) + HEX_WIDTH / 2)) - left,
      height: Math.min(bounds.height, Math.ceil(Math.max(...ys) + HEX_RADIUS)) - top,
    };
  });

  const maybeReady = () => {
    if (!readyToShow || !hasDrawn) return;
    if (!options.deferShow && !hasShown && !window.isDestroyed()) {
      window.show();
      hasShown = true;
    }
    if (!readySignaled) {
      readySignaled = true;
      readyResolve(record);
    }
  };

  function shapeAndBlur(layout, bounds, baseCells) {
    const shadowCells = menuCells.map(({ x, y }) => ({ x: x + 7, y: y + 8 }));
    const overlayCells = [...menuCells, ...shadowCells];
    const overlayShape = overlayCells.length
      ? cellShape(overlayCells, Math.max(0, Math.floor(Math.min(...overlayCells.map((cell) => cell.y)) - HEX_RADIUS - 10)),
        Math.min(bounds.height, Math.ceil(Math.max(...overlayCells.map((cell) => cell.y)) + HEX_RADIUS + 10)))
        .map((rect) => {
          const x = Math.max(0, rect.x);
          return { ...rect, x, width: Math.min(bounds.width, rect.x + rect.width) - x };
        }).filter((rect) => rect.width > 0)
      : [];
    const baseShape = record.drag && !record.paletteDrag
      ? [{ x: 0, y: 0, width: bounds.width, height: bounds.height }]
      : formationShape(layout.modules, baseCells, bounds.width);
    const scale = screen.getDisplayMatching(bounds).scaleFactor;
    blurPoints = Float32Array.from([...baseCells, ...menuCells].flatMap((cell) => hexCorners(cell).flat()),
      (value) => value * scale);
    return notched([...baseShape, ...overlayShape], bounds.width - 1, bounds.height - 1);
  }

  function update() {
    if (window.isDestroyed()) return;
    const bounds = window.getBounds();
    const layout = hostLayout(record);
    const nativeShape = shapeAndBlur(layout, bounds, formationCells(layout.modules));
    if (record.paletteDrag) pendingShape = nativeShape;
    else {
      pendingShape = null;
      window.setShape(nativeShape);
    }
    window.setTitle(layout.modules.some((module) => module.id === LEAD) ? "HexP" : "HexP - Toolbox");
    window.webContents.send("honeycomb-layout", layout);
  }

  record.setMenuCells = (cells) => {
    if (closing || window.isDestroyed()) return;
    menuCells = cells;
    const bounds = window.getBounds();
    const layout = hostLayout(record);
    window.setShape(shapeAndBlur(layout, bounds, formationCells(layout.modules)));
    native.update(handle, blurPoints, 6);
  };

  window.loadFile(path.join(__dirname, "..", "ui", "index.html")).catch((error) => {
    if (!record.cancelled) console.error(`Could not load host ${id}:`, error);
    loadFailed = true;
    readyReject(error);
    if (!window.isDestroyed()) window.close();
  });

  window.on("page-title-updated", (event) => event.preventDefault());
  window.once("ready-to-show", () => {
    readyToShow = true;
    maybeReady();
  });
  // The blur follows once the page is about to show the same cells, so they move together. Sending the
  // layout again from here would make the page redraw without end.
  const onDrawn = () => {
    if (closing || window.isDestroyed()) return;
    if (!blurPoints) {
      update();
      return;
    }
    if (pendingShape) {
      window.setShape(pendingShape);
      pendingShape = null;
    }
    native.update(handle, blurPoints, 6);
    if (!record.drag && !record.toolDrag) preview.refresh();
    hasDrawn = true;
    maybeReady();
  };
  window.webContents.ipc.on("honeycomb-drawn", onDrawn);
  window.on("resize", update);
  window.on("move", update);
  window.on("maximize", update);
  window.on("unmaximize", update);
  window.on("restore", update);
  window.on("closed", () => {
    native.remove(handle);
    hosts.delete(id);
    if (hostModules(record).length === 0) {
      model.deleteFormation(record.formationId);
      model.deleteHost(id);
    }
    if (id === MAIN_HOST) app.quit();
  });
  window.on("close", () => {
    closing = true;
    window.webContents.ipc.removeListener("honeycomb-drawn", onDrawn);
    if (record.toolDrag) {
      record.toolDrag = false;
      for (const host of hosts.values()) {
        if (host !== record && !host.window.isDestroyed()) host.window.webContents.send("button-tool-preview", null);
      }
    }
    if (id === MAIN_HOST) {
      persist(true);
      quitting = true;
    }
    if (quitting || loadFailed) return;
    persist();
    for (const module of hostModules(record)) {
      moduleContent.set(module.id, cloneContent(module.content));
      model.removeModule(module.id);
    }
    persist();
  });

  if (options.alertModules?.length) {
    record.ready.then(() => record.flashModules(options.alertModules))
      .catch((error) => console.error(`Could not alert restored placeholders in ${id}:`, error));
  }
  return record;
}

function findHostForModule(id) {
  return [...hosts.values()].find((record) => hostModules(record).some((module) => module.id === id));
}

function getMainHost() {
  return findHostForModule(LEAD);
}

// A named module opens with its saved formation, or focuses its already-open host.
async function openModule(id, size) {
  const existing = findHostForModule(id);
  if (existing) {
    if (existing.window.isMinimized()) existing.window.restore();
    existing.window.show();
    existing.window.focus();
    return;
  }

  const { modules, maximized } = savedHostModules(stateFile(), id, { [id]: size }, screens());
  for (const module of modules) {
    if (findHostForModule(module.id)) {
      throw new Error(`Cannot reopen ${id}: saved member ${module.id} is already open`);
    }
    moduleContent.set(module.id, cloneContent(module.content ?? { text: "" }));
  }
  const record = setupHost(
    modules.map((module) => ({
      ...module,
      detached: modules.length === 1,
      content: cloneContent(moduleContent.get(module.id)),
    })),
    `host-${++hostSequence}`,
    { deferShow: true },
  );
  if (maximized) maximize(record);
  else persist();
  await record.ready;
  record.window.show();
  record.window.focus();
}

function closeModule(record, id) {
  const modules = hostModules(record);
  const module = modules.find((item) => item.id === id);
  if (!module) return;
  if (isPlaceholder(module) && !buildMode) {
    console.warn(`Cannot remove placeholder ${id}: build mode is off`);
    return;
  }
  if (isPlaceholder(module) && modules.length > 1) {
    console.warn(`Cannot remove placeholder ${id}: split it from its formation first`);
    return;
  }
  if (id === LEAD) {
    app.quit();
    return;
  }

  moduleContent.set(id, cloneContent(module.content));
  model.removeModule(id);
  if (record.restore) record.restore = record.restore.filter((item) => item.id !== id);
  const remaining = modules.filter((item) => item.id !== id);
  record.setModules(remaining);
  if (remaining.length === 0) record.window.close();
  persist();
}

async function splitModule(record, id) {
  // Over a maximized main there is only room further into the screen, and main stays maximized.
  const away = record.restore ? -DETACH_DISTANCE : DETACH_DISTANCE;
  const modules = hostModules(record);
  const module = modules.find((item) => item.id === id);
  if (!module || module.detached) return;
  const lead = modules.find((item) => item.id === LEAD) ?? modules[0];
  if (modules.length < 2 || (module === lead && !isPlaceholder(module))) {
    console.warn(`Cannot split ${id}: it is the only module or the formation anchor`);
    return;
  }

  const splitSource = record.restore && module === lead
    ? record.restore.find((item) => item.id === id)
    : module;
  if (!splitSource) throw new Error(`Cannot split ${id}: its restore layout is missing`);
  const cells = wholeCells(splitSource);
  const center = {
    x: cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length,
    y: cells.reduce((sum, cell) => sum + cell.y, 0) / cells.length,
  };
  const otherCells = modules
    .filter((item) => item !== module)
    .flatMap((item) => wholeCells(item));
  const otherCenter = {
    x: otherCells.reduce((sum, cell) => sum + cell.x, 0) / otherCells.length,
    y: otherCells.reduce((sum, cell) => sum + cell.y, 0) / otherCells.length,
  };
  const { workArea } = screen.getDisplayMatching(splitSource.area);
  const horizontal = Math.abs(center.x - otherCenter.x) >= Math.abs(center.y - otherCenter.y);
  const dx = horizontal ? Math.sign(center.x - otherCenter.x) * away : 0;
  const dy = horizontal ? 0 : Math.sign(center.y - otherCenter.y) * away;
  const shifted = shiftLayout(splitSource, dx || (dy ? 0 : away), dy);
  const clampedX = Math.max(workArea.x, Math.min(shifted.area.x, workArea.x + workArea.width - shifted.area.width));
  const clampedY = Math.max(workArea.y, Math.min(shifted.area.y, workArea.y + workArea.height - shifted.area.height));
  const adjusted = shiftLayout(shifted, clampedX - shifted.area.x, clampedY - shifted.area.y);
  const detached = {
    ...adjusted,
    id: module.id,
    detached: true,
    content: cloneContent(module.content),
  };

  const detachedHost = setupHost([detached], `host-${++hostSequence}`, {
    deferShow: true,
    controlTransition: { moduleId: id, type: "detach" },
  });
  try {
    await detachedHost.ready;
  } catch (error) {
    const remaining = hostModules(record);
    const origin = gridOrigin(remaining.find((item) => item.id === LEAD) ?? remaining[0]);
    model.transferModule(id, record.formationId, screenPosition(module, origin), layoutOf(module), false);
    recordModules(record, hostModules(record));
    detachedHost.setModules([]);
    if (!detachedHost.window.isDestroyed()) detachedHost.window.close();
    model.deleteFormation(detachedHost.formationId);
    model.deleteHost(detachedHost.id);
    record.update();
    throw error;
  }

  if (record.restore) record.restore = record.restore.filter((item) => item.id !== id);
  let remaining = hostModules(record).filter((item) => item.id !== id);
  if (record.restore && remaining.length === 1 && isPlaceholder(remaining[0])) {
    remaining = record.restore;
    record.restore = null;
  } else if (record.restore && module === lead) {
    remaining = fillScreen(record.restore, workArea);
  }
  if (remaining.length === 1 && remaining[0].id !== LEAD) {
    remaining = [{ ...remaining[0], detached: true }];
    if (record.restore) record.restore = record.restore.map((item) => ({ ...item, detached: true }));
  }
  record.setModules(remaining);
  detachedHost.window.show();
  detachedHost.update();
  detachedHost.window.focus();
  snapGuards.set(id, Date.now() + SNAP_GUARD_MS);
  persist();
}

function joinModule(source, id) {
  const module = (source.restore ?? hostModules(source)).find((item) => item.id === id);
  const target = getMainHost();
  if (!module || !target || source === target) return;
  if (target.restore) maximize(target);

  const joined = attachModule(hostModules(target), {
    id,
    width: module.area.width,
    height: module.area.height,
  });
  const joinedModule = joined.find((item) => item.id === id);
  joinedModule.detached = false;
  joinedModule.content = cloneContent(module.content);
  target.setModules(joined, { moduleId: id, type: "attach" });
  const remaining = hostModules(source).filter((item) => item.id !== id);
  source.setModules(remaining);
  if (remaining.length === 0) source.window.close();
  target.window.show();
  target.window.focus();
  persist();
}

function screenCells(record) {
  const bounds = record.window.getBounds();
  return formationCells(hostLayout(record).modules).map((cell) => ({
    ...cell,
    x: cell.x + bounds.x,
    y: cell.y + bounds.y,
  }));
}

function trySnap(source) {
  if (!buildMode) return;
  const eligible = (record) => !record.restore && !record.window.isDestroyed() &&
    record.window.isVisible() && !record.window.isMinimized() &&
    hostModules(record).every((module) => (snapGuards.get(module.id) ?? 0) <= Date.now());
  if (!eligible(source)) return;
  const cells = screenCells(source);
  let best = null;
  for (const target of hosts.values()) {
    if (target === source || !eligible(target)) continue;
    const snap = findHexSnap(cells, screenCells(target));
    if (snap && (!best || compareHexSnaps(snap, best.snap) < 0)) {
      best = { target, snap };
    }
  }
  if (!best) return;

  const { target, snap } = best;
  const main = getMainHost();
  const destination = source === main ? source : target;
  const other = destination === source ? target : source;
  const otherModules = hostModules(other);
  const otherLead = otherModules.find((module) => module.id === LEAD) ?? otherModules[0];
  const moved = moveFormation(hostModules(source), snap.dx, snap.dy);
  const joined = (destination === source
    ? [...moved, ...hostModules(target)]
    : [...hostModules(target), ...moved]).map((module) => ({ ...module, detached: false }));
  destination.setModules(joined, { moduleId: otherLead.id, type: "attach" });
  other.setModules([]);
  other.window.close();
  destination.window.show();
}

function beginDrag(record, edges, moduleId, cursor = screen.getCursorScreenPoint()) {
  const modules = hostModules(record);
  record.drag = {
    moduleId,
    // A maximized formation can only be dragged out of it.
    edges: record.restore && modules.length > 1 ? {} : edges,
    cursor,
    modules: modules.map((module) => ({ ...module })),
    moved: false,
  };
}

function resizeModules(modules, edges, dx, dy, workArea) {
  const lead = modules.find((module) => module.id === LEAD) ?? modules[0];
  const minimum = isPlaceholder(lead) ? PLACEHOLDER_MINIMUM : MINIMUM;
  if (modules.length > 1) {
    return resizeFormation(modules, edges, dx, dy, minimum, workArea);
  }
  const [module] = modules;
  return [{
    ...module,
    ...resizeLayout(module, edges, dx, dy, minimum),
  }];
}

function moveDrag(record) {
  const { drag } = record;
  if (!drag) return;
  const point = screen.getCursorScreenPoint();
  if (!drag.moved && point.x === drag.cursor.x && point.y === drag.cursor.y) return;
  drag.moved = true;

  const resizing = Object.values(drag.edges).some(Boolean);
  // Dragging out of maximized restores the sizes; resizing a lone maximized module starts from it.
  if (record.restore) {
    if (!resizing) drag.modules = restoreForDrag(record.restore, drag.modules, drag.moduleId, drag.cursor);
    record.restore = null;
  }

  const display = screen.getDisplayNearestPoint(point);
  coverDisplay(record, display);
  // Keeping the grabbed spot on screen means the modules can always be grabbed again.
  const { workArea } = display;
  const dx = Math.min(workArea.x + workArea.width - 1, Math.max(workArea.x, point.x)) - drag.cursor.x;
  const dy = Math.min(workArea.y + workArea.height - 1, Math.max(workArea.y, point.y)) - drag.cursor.y;
  const moved = resizing
    ? resizeModules(drag.modules, drag.edges, dx, dy, workArea)
    : moveFormation(drag.modules, dx, dy);
  recordModules(record, moved);
  record.update();
}

function endDrag(record) {
  const { drag } = record;
  if (!drag) return;
  record.drag = null;
  record.update();
  if (!drag.moved) return;
  if (!Object.values(drag.edges).some(Boolean)) trySnap(record);
  persist();
}

function fillScreen(modules, workArea) {
  if (modules.length > 1 || modules.some((module) => module.id === LEAD)) return maximizeFormation(modules, workArea);
  return modules.map((module) => ({ ...module, area: { ...workArea }, anchor: cornerAnchor(workArea.width) }));
}

const displayOf = (modules) =>
  screen.getDisplayMatching((modules.find((module) => module.id === LEAD) ?? modules[0]).area);

function maximize(record) {
  const modules = hostModules(record);
  if (modules.length === 1 && isPlaceholder(modules[0])) {
    console.warn(`Cannot maximize standalone placeholder ${modules[0].id}`);
    return;
  }
  if (record.restore) {
    recordModules(record, record.restore);
    record.restore = null;
  } else {
    record.restore = modules.map((module) => ({ ...module }));
    recordModules(record, fillScreen(modules, displayOf(modules).workArea));
  }
  record.update();
  persist();
}

function onDisplayChange() {
  for (const record of hosts.values()) {
    const modules = record.restore ?? hostModules(record);
    if (!modules.length) continue;
    const display = displayOf(modules);
    coverDisplay(record, display);
    if (record.restore) recordModules(record, fillScreen(record.restore, display.workArea));
    record.update();
  }
}

function placePlaceholder(targetId, point, dragging = false) {
  const id = `placeholder-${randomUUID()}`;
  const content = { text: "", placeholder: true };
  moduleContent.set(id, cloneContent(content));

  if (targetId) {
    const target = findHostForModule(targetId);
    if (!target || target.restore) return;
    const modules = attachModule(hostModules(target), {
      id,
      width: PLACEHOLDER_SIZE.width,
      height: PLACEHOLDER_SIZE.height,
    });
    const placed = modules.find((module) => module.id === id);
    placed.content = cloneContent(content);
    placed.allowOverlap = true;
    placed.tiles = {
      groups: [{ id: "placeholder", positions: [], layer: 0, visible: true }],
      holes: [],
    };
    target.setModules(modules);
    persist();
    target.window.show();
    target.window.focus();
    return;
  }

  const { module } = savedModule(stateFile(), id, PLACEHOLDER_SIZE, screens());
  if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
    const display = screen.getDisplayNearestPoint(point);
    const x = dragging ? Math.round(point.x - module.area.width / 2)
      : display.workArea.x + Math.round((display.workArea.width - module.area.width) / 2);
    const y = dragging ? Math.round(point.y - module.area.height / 2)
      : display.workArea.y + Math.round((display.workArea.height - module.area.height) / 2);
    module.area = { ...module.area, x, y };
  }
  const record = setupHost([{
    ...module,
    detached: true,
    content,
    allowOverlap: true,
    tiles: {
      groups: [{ id: "placeholder", positions: [], layer: 0, visible: true }],
      holes: [],
    },
  }], `host-${++hostSequence}`, { deferShow: dragging, paletteDrag: dragging });
  if (!dragging) persist();
  return record;
}

function finishPlaceholderDrag(sender, cancelled = false) {
  const session = placeholderDrags.get(sender);
  if (!session) return;
  if (!cancelled && !session.ready) {
    session.released = true;
    return;
  }
  placeholderDrags.delete(sender);
  sender.removeListener("destroyed", session.cancel);
  const { record } = session;
  record.window.removeListener("closed", session.cancel);
  if (cancelled) {
    record.cancelled = true;
    for (const module of hostModules(record)) {
      model.removeModule(module.id);
      moduleContent.delete(module.id);
    }
    if (record.window.isDestroyed()) {
      model.deleteFormation(record.formationId);
      model.deleteHost(record.id);
    } else {
      record.setModules([]);
      record.window.close();
    }
    persist();
  } else if (!record.window.isDestroyed()) {
    record.paletteDrag = false;
    endDrag(record);
  }
}

function startPlaceholderDrag(sender) {
  if (placeholderDrags.has(sender)) {
    console.warn("Cannot start a placeholder drag: a drag is already pending");
    return;
  }
  const owner = [...hosts.values()].find((host) => host.window.webContents === sender);
  if (!owner || !hostModules(owner).some((module) => module.id === TOOLBOX)) {
    console.warn("Cannot start a placeholder drag: the toolbox host could not be found");
    return;
  }
  const point = screen.getCursorScreenPoint();
  const record = placePlaceholder(null, point, true);
  beginDrag(record, {}, hostModules(record)[0].id);
  record.drag.moved = true;
  const session = { record, ready: false, released: false, cancel: () => finishPlaceholderDrag(sender, true) };
  placeholderDrags.set(sender, session);
  sender.once("destroyed", session.cancel);
  record.window.once("closed", session.cancel);
  record.ready.then(() => {
    if (placeholderDrags.get(sender) !== session || record.window.isDestroyed()) return;
    session.ready = true;
    record.window.showInactive();
    record.update();
    if (session.released) finishPlaceholderDrag(sender);
  }).catch((error) => {
    if (record.cancelled) return;
    console.error("Could not start placeholder drag:", error);
    finishPlaceholderDrag(sender, true);
  });
}

function buttonToolError(message) {
  console.warn(message);
  return { ok: false, error: message };
}

function toolPlacement(record, moduleId, position, movingId) {
  const modules = hostLayout(record).modules;
  const module = modules.find((item) => item.id === moduleId);
  if (!module) return { error: "The tool's owning module is not in this host" };
  const taken = modules.filter((item) => item !== module)
    .flatMap((item) => hexCells(item.width, item.height, item.anchor, item.offset));
  const cells = moduleCells(module, taken);
  const cell = cells.find((item) => {
    const at = toolCellPosition(module, item);
    return at.q === position.q && at.r === position.r;
  });
  if (!cell) return { error: "Drop the tool inside its owning module" };
  const primary = (modules.find((item) => item.id === LEAD) ??
    modules.find((item) => !isPlaceholder(item)) ?? modules[0]).id;
  const tools = visibleButtonTools(module, module.id === primary, modules.length > 1);
  const slots = buttonToolSlots(module, tools, cells, moduleCells(module, taken, false));
  const palette = paletteToolCells(module, slots, cells);
  if (slots.some((slot) => slot.cell === cell && slot.tool.id !== movingId) ||
      palette.includes(cell) ||
      reservedTextToolCells(module, cells).includes(cell)) {
    return { error: "That cell already contains a tool" };
  }
  return { module };
}

function saveButtonTools(record, moduleId, tools) {
  const module = hostModules(record).find((item) => item.id === moduleId);
  const content = { ...module.content, tools };
  moduleContent.set(moduleId, cloneContent(content));
  model.setModuleContent(moduleId, content);
  record.update();
  persist();
}

function textToolPlacement(record, moduleId, candidate, excludedIds = []) {
  const modules = hostLayout(record).modules;
  const module = modules.find((item) => item.id === moduleId);
  if (!module) return { error: "The tool's owning module is not in this host" };
  const taken = modules.filter((item) => item !== module)
    .flatMap((item) => hexCells(item.width, item.height, item.anchor, item.offset));
  const cells = moduleCells(module, taken, false);
  const primary = (modules.find((item) => item.id === LEAD) ??
    modules.find((item) => !isPlaceholder(item)) ?? modules[0]).id;
  const tools = visibleButtonTools(module, module.id === primary, modules.length > 1);
  const slots = buttonToolSlots(module, tools, cells);
  const occupiedCells = [...slots.map((slot) => slot.cell), ...paletteToolCells(module, slots, cells)];
  const available = cells.map((cell) => toolCellPosition(module, cell));
  const occupied = occupiedCells.map((cell) => toolCellPosition(module, cell));
  occupied.push(...reservedTextToolCells(module, cells, excludedIds)
    .map((cell) => toolCellPosition(module, cell)));
  if (!textToolsFit(candidate, available, occupied)) {
    return { error: "The text tool must fit on free cells inside its owning module" };
  }
  return { module };
}

function saveTextTools(record, moduleId, tools, redraw = true) {
  if (!validTextTools(tools)) throw new TypeError("Cannot save invalid text tools");
  const module = hostModules(record).find((item) => item.id === moduleId);
  if (!module) throw new Error(`Cannot save text tools for missing module: ${moduleId}`);
  const content = { ...module.content, textTools: tools };
  moduleContent.set(moduleId, cloneContent(content));
  model.setModuleContent(moduleId, content);
  if (redraw) record.update();
  persist();
}

function textToolUnit(tools, toolId) {
  const tool = tools.find((item) => item.id === toolId);
  if (!tool) return null;
  return tool.groupId === undefined ? [tool] : tools.filter((item) => item.groupId === tool.groupId);
}

function newTextTools(kind, position, preview = false) {
  const id = (type) => preview ? `preview-${type}` : `${type}-${randomUUID()}`;
  return kind === "labeled-input"
    ? createLabeledInput(id("label"), id("input"), id("group"), position)
    : [createTextTool(kind, id(kind), position)];
}

function joinAdjacentTextTool(record, moduleId, tools, toolId) {
  const moved = tools.find((item) => item.id === toolId);
  if (!moved || moved.groupId !== undefined) return tools;
  const neighbour = tools.find((item) => item.id !== moved.id && item.groupId === undefined &&
    item.type !== moved.type && item.position.r === moved.position.r &&
    (moved.type === "label" ? moved.position.q + moved.width === item.position.q
      : item.position.q + item.width === moved.position.q));
  if (!neighbour) return tools;
  const groupId = `group-${randomUUID()}`;
  const pair = [moved, neighbour].map((item) => ({ ...item, groupId }));
  if (textToolPlacement(record, moduleId, pair, pair.map((item) => item.id)).error) return tools;
  return tools.map((item) => pair.find((member) => member.id === item.id) ?? item);
}

function removeButtonTool(record, moduleId, toolId) {
  if (!buildMode) return buttonToolError("Cannot remove a tool: build mode is off");
  const module = !record.window.isDestroyed() && hostModules(record).find((item) => item.id === moduleId);
  if (!module) return buttonToolError("Cannot remove a tool: its owning module is not in this host");
  if (defaultButtonTools(module).some((tool) => tool.id === toolId)) {
    return buttonToolError("Predefined tools cannot be removed");
  }
  const tools = ownedButtonTools(module);
  if (!tools.some((tool) => tool.id === toolId)) return buttonToolError("Cannot remove an unknown tool");
  saveButtonTools(record, moduleId, tools.filter((tool) => tool.id !== toolId));
  return { ok: true };
}

function registerIpc() {
  const building = (action) => {
    if (buildMode) return true;
    console.warn(`Cannot ${action}: build mode is off`);
    return false;
  };
  const textToolHost = (event, moduleId) => {
    const record = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    const module = record && hostModules(record).find((item) => item.id === moduleId);
    return module ? { record, module } : null;
  };
  ipcMain.handle("text-tool-create", (event, moduleId, kind, position) => {
    if (!buildMode) return buttonToolError("Cannot add a text tool: build mode is off");
    const host = textToolHost(event, moduleId);
    if (!host) return buttonToolError("Cannot add a text tool: its owning module is not in this host");
    if (!["label", "input", "labeled-input"].includes(kind) ||
        !Number.isSafeInteger(position?.q) || !Number.isSafeInteger(position?.r) ||
        (kind === "labeled-input" && !Number.isSafeInteger(position.q + 1))) {
      return buttonToolError("Cannot add a text tool: invalid type or position");
    }
    const created = newTextTools(kind, position);
    const placement = textToolPlacement(host.record, moduleId, created);
    if (placement.error) return buttonToolError(placement.error);
    const updated = [...(host.module.content?.textTools ?? []), ...created];
    saveTextTools(host.record, moduleId, joinAdjacentTextTool(host.record, moduleId, updated, created[0].id));
    return { ok: true, ids: created.map((tool) => tool.id) };
  });
  ipcMain.handle("text-tool-edit", (event, moduleId, toolId, text) => {
    const host = textToolHost(event, moduleId);
    if (!host || typeof text !== "string") return buttonToolError("Cannot edit text: invalid host or text");
    const tools = host.module.content?.textTools ?? [];
    const tool = tools.find((item) => item.id === toolId);
    if (!tool) return buttonToolError("Cannot edit an unknown text tool");
    if (tool.type === "label" && !buildMode) return buttonToolError("Cannot edit a label: build mode is off");
    saveTextTools(host.record, moduleId, tools.map((item) => item.id === toolId ? { ...item, text } : item),
      tool.type === "label");
    return { ok: true };
  });
  ipcMain.handle("text-tool-resize", (event, moduleId, toolId, width) => {
    if (!buildMode) return buttonToolError("Cannot resize a text tool: build mode is off");
    const host = textToolHost(event, moduleId);
    if (!host || !Number.isSafeInteger(width) || width < 1) {
      return buttonToolError("Cannot resize a text tool: invalid host or width");
    }
    const tools = host.module.content?.textTools ?? [];
    const unit = textToolUnit(tools, toolId);
    if (!unit) return buttonToolError("Cannot resize an unknown text tool");
    const target = unit.find((tool) => tool.id === toolId);
    if (target.type === "label" && target.groupId !== undefined &&
        !Number.isSafeInteger(target.position.q + width)) {
      return buttonToolError("Cannot resize a text tool: width exceeds valid grid coordinates");
    }
    const candidate = resizeTextTool(unit, toolId, width);
    const placement = textToolPlacement(host.record, moduleId, candidate, unit.map((item) => item.id));
    if (placement.error) return buttonToolError(placement.error);
    const byId = new Map(candidate.map((item) => [item.id, item]));
    saveTextTools(host.record, moduleId, tools.map((item) => byId.get(item.id) ?? item));
    return { ok: true };
  });
  ipcMain.handle("text-tool-move", (event, moduleId, toolId, position) => {
    if (!buildMode) return buttonToolError("Cannot move a text tool: build mode is off");
    const host = textToolHost(event, moduleId);
    if (!host || !Number.isSafeInteger(position?.q) || !Number.isSafeInteger(position?.r)) {
      return buttonToolError("Cannot move a text tool: invalid host or position");
    }
    const tools = host.module.content?.textTools ?? [];
    const unit = textToolUnit(tools, toolId);
    if (!unit) return buttonToolError("Cannot move an unknown text tool");
    const target = unit.find((tool) => tool.id === toolId);
    const dq = position.q - target.position.q;
    const dr = position.r - target.position.r;
    const candidate = unit.map((tool) => ({
      ...tool, position: { q: tool.position.q + dq, r: tool.position.r + dr },
    }));
    const placement = textToolPlacement(host.record, moduleId, candidate, unit.map((item) => item.id));
    if (placement.error) return buttonToolError(placement.error);
    const byId = new Map(candidate.map((item) => [item.id, item]));
    const updated = tools.map((item) => byId.get(item.id) ?? item);
    saveTextTools(host.record, moduleId, joinAdjacentTextTool(host.record, moduleId, updated, toolId));
    return { ok: true };
  });
  ipcMain.handle("text-tool-split", (event, moduleId, toolId) => {
    if (!buildMode) return buttonToolError("Cannot split a text tool: build mode is off");
    const host = textToolHost(event, moduleId);
    if (!host) return buttonToolError("Cannot split a text tool: its host is missing");
    const tools = host.module.content?.textTools ?? [];
    const tool = tools.find((item) => item.id === toolId);
    if (!tool?.groupId) return buttonToolError("Cannot split an ungrouped text tool");
    saveTextTools(host.record, moduleId, splitTextTools(tools, tool.groupId));
    return { ok: true };
  });
  ipcMain.handle("text-tool-remove", (event, moduleId, toolId) => {
    if (!buildMode) return buttonToolError("Cannot remove a text tool: build mode is off");
    const host = textToolHost(event, moduleId);
    if (!host) return buttonToolError("Cannot remove a text tool: its host is missing");
    const tools = host.module.content?.textTools ?? [];
    const unit = textToolUnit(tools, toolId);
    if (!unit) return buttonToolError("Cannot remove an unknown text tool");
    const removed = new Set(unit.map((item) => item.id));
    saveTextTools(host.record, moduleId, tools.filter((item) => !removed.has(item.id)));
    return { ok: true };
  });
  ipcMain.on("button-tool-menu-region", (event, cells) => {
    const record = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    if (!record) {
      console.warn("Cannot update a tool menu: its host is missing");
      return;
    }
    const bounds = record.window.getBounds();
    if (!Array.isArray(cells) || (cells.length !== 0 && cells.length !== 6) ||
        cells.some((cell) => !Number.isFinite(cell?.x) || !Number.isFinite(cell?.y) ||
          cell.x < 0 || cell.y < 0 || cell.x > bounds.width || cell.y > bounds.height)) {
      console.warn("Cannot update a tool menu: invalid cell positions");
      return;
    }
    record.setMenuCells(cells);
  });
  ipcMain.handle("button-tool-menu", (event, moduleId, toolId) => {
    const record = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    const module = record && hostModules(record).find((item) => item.id === moduleId);
    if (!module) return buttonToolError("Cannot open a tool menu: its owning module is not in this host");
    const palette = moduleId === TOOLBOX &&
      ["palette-button", "palette-placeholder", "palette-label", "palette-input", "palette-labeled-input"].includes(toolId);
    if (!palette && !ownedButtonTools(module).some((tool) => tool.id === toolId)) {
      return buttonToolError("Cannot open a menu for an unknown tool");
    }
    const predefined = palette || defaultButtonTools(module).some((tool) => tool.id === toolId);
    return {
      ok: true,
      removable: buildMode && !predefined,
      predefined,
      inBuildMode: buildMode,
    };
  });
  ipcMain.handle("button-tool-remove", (event, moduleId, toolId) => {
    const record = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    if (!record) return buttonToolError("Cannot remove a tool: its host is missing");
    const module = hostModules(record).find((item) => item.id === moduleId);
    if (!module) return buttonToolError("Cannot remove a tool: its owning module is not in this host");
    if (!building("remove a tool")) return buttonToolError("Cannot remove a tool: build mode is off");
    if (defaultButtonTools(module).some((tool) => tool.id === toolId)) {
      return buttonToolError("Cannot remove a predefined tool");
    }
    if (!ownedButtonTools(module).some((tool) => tool.id === toolId)) {
      return buttonToolError("Cannot remove an unknown tool");
    }
    return removeButtonTool(record, moduleId, toolId);
  });
  ipcMain.handle("button-tool-move", (event, moduleId, toolId, position) => {
    if (!buildMode) return buttonToolError("Cannot move a tool: build mode is off");
    const record = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    if (!record) return buttonToolError("Cannot move a tool: its host is missing");
    if (!Number.isSafeInteger(position?.q) || !Number.isSafeInteger(position?.r)) {
      return buttonToolError("Cannot move a tool: invalid grid position");
    }
    const placement = toolPlacement(record, moduleId, position, toolId);
    if (placement.error) return buttonToolError(placement.error);
    const tools = ownedButtonTools(placement.module);
    if (!tools.some((tool) => tool.id === toolId)) return buttonToolError("Cannot move an unknown tool");
    saveButtonTools(record, moduleId, tools.map((tool) => tool.id === toolId ? { ...tool, position } : tool));
    return { ok: true };
  });
  ipcMain.on("button-tool-drag-start", (event, kind = "button") => {
    const record = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    if (!record || !hostModules(record).some((module) => module.id === TOOLBOX) || !buildMode ||
        !["button", "label", "input", "labeled-input"].includes(kind)) {
      buttonToolError("Cannot add a tool: open Toolbox in build mode first");
      return;
    }
    record.toolDrag = kind;
  });
  ipcMain.on("button-tool-drag-move", (event) => {
    const source = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    if (!source?.toolDrag) return;
    const cursor = screen.getCursorScreenPoint();
    for (const record of hosts.values()) {
      if (record === source) continue;
      const bounds = record.window.getBounds();
      const point = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };
      const modules = hostLayout(record).modules;
      let preview = null;
      for (const module of modules) {
        const taken = modules.filter((item) => item !== module)
          .flatMap((item) => hexCells(item.width, item.height, item.anchor, item.offset));
        const cell = cellAt(moduleCells(module, taken), point);
        if (!cell) continue;
        const position = toolCellPosition(module, cell);
        const placement = source.toolDrag === "button"
          ? toolPlacement(record, module.id, position)
          : textToolPlacement(record, module.id, newTextTools(source.toolDrag, position, true));
        preview = { x: cell.x, y: cell.y, valid: !placement.error, kind: source.toolDrag };
        break;
      }
      record.window.webContents.send("button-tool-preview", preview);
    }
  });
  ipcMain.handle("button-tool-drag-end", (event, cancelled = false) => {
    const source = [...hosts.values()].find((host) => host.window.webContents === event.sender);
    if (!source?.toolDrag) return buttonToolError("Cannot add a button without a toolbox drag");
    const kind = source.toolDrag;
    source.toolDrag = false;
    for (const record of hosts.values()) record.window.webContents.send("button-tool-preview", null);
    if (cancelled) return { ok: true };
    if (!buildMode) return buttonToolError("Cannot add a button: build mode is off");
    const cursor = screen.getCursorScreenPoint();
    for (const record of hosts.values()) {
      const bounds = record.window.getBounds();
      const point = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };
      const modules = hostLayout(record).modules;
      for (const module of modules) {
        const taken = modules.filter((item) => item !== module)
          .flatMap((item) => hexCells(item.width, item.height, item.anchor, item.offset));
        const cell = cellAt(moduleCells(module, taken), point);
        if (!cell) continue;
        const position = toolCellPosition(module, cell);
        if (kind === "button") {
          const placement = toolPlacement(record, module.id, position);
          if (placement.error) return buttonToolError(placement.error);
          saveButtonTools(record, module.id, [
            ...ownedButtonTools(module), { id: `button-${randomUUID()}`, type: "button", action: null, position },
          ]);
        } else {
          const created = newTextTools(kind, position);
          const placement = textToolPlacement(record, module.id, created);
          if (placement.error) return buttonToolError(placement.error);
          const updated = [...(module.content?.textTools ?? []), ...created];
          saveTextTools(record, module.id, joinAdjacentTextTool(record, module.id, updated, created[0].id));
        }
        return { ok: true };
      }
    }
    return buttonToolError("Drop the button on a free cell inside a module");
  });
  ipcMain.on("toggle-build-mode", (event) => {
    const record = getMainHost();
    if (!record || record.window.webContents !== event.sender) {
      console.warn("Only the main module can toggle build mode");
      return;
    }
    if (buildMode) {
      const blocked = [...hosts.values()].flatMap((host) =>
        hostModules(host).filter((module) => isPlaceholder(module) && module.detached)
          .map((module) => ({ host, id: module.id })));
      if (blocked.length) {
        for (const host of new Set(blocked.map(({ host: item }) => item))) {
          host.flashModules(blocked.filter((item) => item.host === host).map(({ id }) => id));
        }
        return;
      }
    }
    buildMode = !buildMode;
    if (!buildMode) {
      for (const sender of placeholderDrags.keys()) finishPlaceholderDrag(sender, true);
    }
    for (const host of hosts.values()) host.update();
  });
  ipcMain.on("open-toolbox", () => {
    if (building("open toolbox")) {
      openModule(TOOLBOX, TOOLBOX_SIZE).catch((error) => console.error("Could not open toolbox:", error));
    }
  });
  ipcMain.on("place-placeholder", (event, targetId, point) => {
    if (!building("place placeholder")) return;
    const bounds = [...hosts.values()].find((item) => item.window.webContents === event.sender)?.window.getBounds();
    const screenPoint = point && bounds
      ? { x: bounds.x + point.x, y: bounds.y + point.y }
      : point;
    placePlaceholder(targetId, screenPoint);
  });
  ipcMain.on("placeholder-drag-start", (event) => {
    if (building("drag a placeholder")) startPlaceholderDrag(event.sender);
  });
  ipcMain.on("placeholder-drag-move", (event) => {
    const session = placeholderDrags.get(event.sender);
    if (session && !session.released) moveDrag(session.record);
  });
  ipcMain.on("placeholder-drag-end", (event) => {
    const session = placeholderDrags.get(event.sender);
    if (session) moveDrag(session.record);
    finishPlaceholderDrag(event.sender);
  });
  ipcMain.on("placeholder-drag-cancel", (event) => finishPlaceholderDrag(event.sender, true));
  ipcMain.on("close-module", (event, id) => {
    const record = findHostForModule(id);
    if (record) closeModule(record, id);
  });
  ipcMain.on("close-window", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (!record) throw new Error("The closing host could not be found");
    const modules = hostModules(record);
    if (modules.length === 1 && isPlaceholder(modules[0])) {
      closeModule(record, modules[0].id);
      return;
    }
    record.window.close();
  });
  ipcMain.on("split-module", (event, id) => {
    if (!building("split module")) return;
    const record = findHostForModule(id);
    if (record) splitModule(record, id).catch((error) => console.error(`Could not split ${id}:`, error));
  });
  ipcMain.on("join-module", (event, id) => {
    if (!building("join module")) return;
    const record = findHostForModule(id);
    if (record) joinModule(record, id);
  });
  ipcMain.on("module-content-change", (event, id, content) => {
    const record = findHostForModule(id);
    const module = record && hostModules(record).find((item) => item.id === id);
    if (!module) return;
    if (content && (Object.hasOwn(content, "tools") || Object.hasOwn(content, "textTools"))) {
      console.warn("Use tool placement to change owned tools");
      return;
    }
    module.content = { ...module.content, ...content };
    moduleContent.set(id, cloneContent(module.content));
    model.setModuleContent(id, module.content);
  });
  ipcMain.on("window-minimize", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (!record) throw new Error("The minimizing host could not be found");
    const modules = hostModules(record);
    if (modules.length === 1 && isPlaceholder(modules[0])) {
      console.warn(`Cannot minimize standalone placeholder ${modules[0].id}`);
      return;
    }
    record.window.minimize();
  });
  ipcMain.on("toggle-maximize", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (!record) return;
    const modules = hostModules(record);
    if (modules.length === 1 && isPlaceholder(modules[0])) {
      console.warn(`Cannot maximize standalone placeholder ${modules[0].id}`);
      return;
    }
    maximize(record);
  });
  ipcMain.on("drag-prepare", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (record) record.dragOrigin = screen.getCursorScreenPoint();
  });
  ipcMain.on("drag-prepare-cancel", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (record) record.dragOrigin = null;
  });
  ipcMain.on("drag-start", (event, edges, moduleId, prepared) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (!record) return;
    if (prepared && !record.dragOrigin) throw new Error("Cannot start drag without a prepared cursor");
    const cursor = prepared ? record.dragOrigin : undefined;
    record.dragOrigin = null;
    beginDrag(record, edges, moduleId, cursor);
  });
  ipcMain.on("drag-move", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (record) moveDrag(record);
  });
  ipcMain.on("drag-end", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (record) endDrag(record);
  });
  ipcMain.handle("honeycomb-layout", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    return record ? hostLayout(record) : null;
  });
}

app.whenReady().then(() => {
  registerIpc();
  screen.on("display-metrics-changed", onDisplayChange);
  const savedHosts = startingHosts(stateFile(),
    { [LEAD]: MAIN_SIZE, [TOOLBOX]: TOOLBOX_SIZE }, screens());
  const restoredPlaceholders = savedHosts.flatMap(({ modules }) =>
    modules.length === 1 && modules[0].id !== LEAD && isPlaceholder(modules[0])
      ? [modules[0].id]
      : []);
  buildMode = restoredPlaceholders.length > 0;
  for (const { modules, maximized } of savedHosts) {
    for (const module of modules) {
      moduleContent.set(module.id, cloneContent(module.content ?? { text: "" }));
    }
    const record = setupHost(modules.map((module) =>
      ({
        ...module,
        content: cloneContent(moduleContent.get(module.id) ?? module.content ?? { text: "" }),
        detached: modules.length === 1 && module.id !== LEAD,
      })), modules.some((module) => module.id === LEAD) ? MAIN_HOST : `host-${++hostSequence}`,
    { alertModules: modules.filter((module) => restoredPlaceholders.includes(module.id)).map(({ id }) => id) });
    if (maximized) maximize(record);
  }
});

app.on("before-quit", () => {
  persist(true);
  quitting = true;
});

app.on("window-all-closed", () => {
  if (!E2E_MODE) app.quit();
});
