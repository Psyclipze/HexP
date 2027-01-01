import { app, BrowserWindow, ipcMain, screen } from "electron";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cornerAnchor, hexCells, hexCorners, HEX_RADIUS, HEX_WIDTH, notched } from "../ui/honeycomb.js";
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
import { savedModule, saveHosts, startingModules } from "./host-state.js";
import { findHexSnap, resizeLayout, screenToGrid, shiftLayout } from "./hex-grid.js";
import { createModuleModel } from "./module-model.js";
import { applyPreview } from "./window-preview.js";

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
const MINIMUM = { width: 200, height: 150 };
const SNAP_GUARD_MS = 2000;
const DETACH_DISTANCE = 96;

const model = createModuleModel();
const hosts = new Map();
const moduleContent = new Map([
  [LEAD, { text: "" }],
  [TOOLBOX, { text: "" }],
]);
const snapGuards = new Map();
let hostSequence = 0;
let quitting = false;

const stateFile = () => path.join(app.getPath("userData"), "window-state.json");
const screens = () => ({
  minimum: MINIMUM,
  workAreas: screen.getAllDisplays().map((display) => display.workArea),
  primary: screen.getPrimaryDisplay().workArea,
});

// Saved after every change, because stopping the app from VS Code does not close the windows first.
function persist() {
  if (quitting) return;
  saveHosts(stateFile(), [...hosts.values()]
    .map((record) => ({ modules: hostModules(record), restore: record.restore })));
}

// A host window covers the work area of one display.
function coverDisplay(record, { workArea }) {
  const bounds = record.window.getBounds();
  if (["x", "y", "width", "height"].every((key) => bounds[key] === workArea[key])) return;
  record.window.setBounds(workArea);
}

const wholeCells = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area);

function cloneContent(content) {
  return { ...content };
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
    const content = moduleContent.get(module.id) ?? module.content ?? { text: "" };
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
    );
  }
}

function hostLayout(record) {
  return {
    hostId: record.id,
    modules: pageModules(hostModules(record), record.window.getBounds(), Boolean(record.restore)),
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
    ready: null,
    setModules(nextModules) {
      recordModules(record, nextModules);
      update();
    },
    update,
  };

  model.createHost(id);
  model.createFormation(record.formationId, id, gridOrigin(lead));
  hosts.set(id, record);
  recordModules(record, modules);

  let blurPoints = null;
  let readyResolve;
  let readyReject;
  let readyToShow = false;
  let hasDrawn = false;
  let hasShown = false;
  let readySignaled = false;
  let loadFailed = false;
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

  function update() {
    if (window.isDestroyed()) return;
    const bounds = window.getBounds();
    const layout = hostLayout(record);
    const cells = formationCells(layout.modules);
    // While dragging the shape stays open, so it cannot clip a honeycomb that the page has not redrawn yet.
    const rects = record.drag
      ? [{ x: 0, y: 0, width: bounds.width, height: bounds.height }]
      : formationShape(layout.modules, cells, bounds.width);
    window.setShape(notched(rects, bounds.width - 1, bounds.height - 1));
    window.setTitle(layout.modules.some((module) => module.id === LEAD) ? "HexP" : "HexP - Toolbox");
    const scale = screen.getDisplayMatching(bounds).scaleFactor;
    blurPoints = Float32Array.from(cells.flatMap((cell) => hexCorners(cell).flat()), (value) => value * scale);
    window.webContents.send("honeycomb-layout", layout);
  }

  window.loadFile(path.join(__dirname, "..", "ui", "index.html")).catch((error) => {
    console.error(`Could not load host ${id}:`, error);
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
  window.webContents.ipc.on("honeycomb-drawn", () => {
    if (!blurPoints) {
      update();
      return;
    }
    native.update(handle, blurPoints, 6);
    if (!record.drag) preview.refresh();
    hasDrawn = true;
    maybeReady();
  });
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
    if (id === MAIN_HOST) {
      persist();
      quitting = true;
    }
    if (quitting || loadFailed) return;
    for (const module of hostModules(record)) {
      moduleContent.set(module.id, cloneContent(module.content));
      model.removeModule(module.id);
    }
    persist();
  });

  return record;
}

function findHostForModule(id) {
  return [...hosts.values()].find((record) => hostModules(record).some((module) => module.id === id));
}

function getMainHost() {
  return findHostForModule(LEAD);
}

// A toolbox that is not open gets its own host, where it last was. It is joined by snapping it to main.
async function openToolbox() {
  const existing = findHostForModule(TOOLBOX);
  if (existing) {
    if (existing.window.isMinimized()) existing.window.restore();
    existing.window.show();
    existing.window.focus();
    return;
  }

  const { module, maximized } = savedModule(stateFile(), TOOLBOX, TOOLBOX_SIZE, screens());
  const record = setupHost(
    [{ ...module, detached: true, content: cloneContent(moduleContent.get(TOOLBOX)) }],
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
  if (id === LEAD) {
    app.quit();
    return;
  }

  const modules = hostModules(record);
  const module = modules.find((item) => item.id === id);
  if (!module) return;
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
  if (!module || id === LEAD || module.detached) return;

  const cells = wholeCells(module);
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
  const { workArea } = screen.getDisplayMatching(module.area);
  const horizontal = Math.abs(center.x - otherCenter.x) >= Math.abs(center.y - otherCenter.y);
  const dx = horizontal ? Math.sign(center.x - otherCenter.x) * away : 0;
  const dy = horizontal ? 0 : Math.sign(center.y - otherCenter.y) * away;
  const shifted = shiftLayout(module, dx || (dy ? 0 : away), dy);
  const clampedX = Math.max(workArea.x, Math.min(shifted.area.x, workArea.x + workArea.width - shifted.area.width));
  const clampedY = Math.max(workArea.y, Math.min(shifted.area.y, workArea.y + workArea.height - shifted.area.height));
  const adjusted = shiftLayout(shifted, clampedX - shifted.area.x, clampedY - shifted.area.y);
  const detached = {
    ...adjusted,
    id: module.id,
    detached: true,
    content: cloneContent(module.content),
  };

  const detachedHost = setupHost([detached], `host-${++hostSequence}`, { deferShow: true });
  try {
    await detachedHost.ready;
  } catch (error) {
    const origin = gridOrigin(hostModules(record).find((item) => item.id === LEAD));
    model.transferModule(id, record.formationId, screenPosition(module, origin), layoutOf(module), false);
    detachedHost.setModules([]);
    if (!detachedHost.window.isDestroyed()) detachedHost.window.close();
    model.deleteFormation(detachedHost.formationId);
    model.deleteHost(detachedHost.id);
    record.update();
    throw error;
  }

  if (record.restore) record.restore = record.restore.filter((item) => item.id !== id);
  record.setModules(hostModules(record).filter((item) => item.id !== id));
  detachedHost.window.show();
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
  target.setModules(joined);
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
  const main = getMainHost();
  const toolbox = findHostForModule(TOOLBOX);
  if (!main || !toolbox || main === toolbox || main.restore || toolbox.restore) return;
  if (main.window.isMinimized() || toolbox.window.isMinimized()) return;
  if ((snapGuards.get(TOOLBOX) ?? 0) > Date.now()) return;
  const snap = findHexSnap(screenCells(source), screenCells(source === main ? toolbox : main));
  if (!snap) return;

  // The released one moves onto the other's grid, and both end up in the main host.
  const move = (record) => (record === source ? moveFormation(hostModules(record), snap.dx, snap.dy)
    : hostModules(record));
  const joined = [...move(main), ...move(toolbox)].map((module) => ({ ...module, detached: false }));
  main.setModules(joined);
  toolbox.setModules([]);
  toolbox.window.close();
  main.window.show();
}

function beginDrag(record, edges, moduleId) {
  const modules = hostModules(record);
  record.drag = {
    moduleId,
    // A maximized formation can only be dragged out of it.
    edges: record.restore && modules.length > 1 ? {} : edges,
    cursor: screen.getCursorScreenPoint(),
    modules: modules.map((module) => ({ ...module })),
    moved: false,
  };
}

function resizeModules(modules, edges, dx, dy, workArea) {
  if (modules.length > 1) {
    return resizeFormation(modules, edges, dx, dy, MINIMUM, workArea);
  }
  const [module] = modules;
  return [{
    ...module,
    ...resizeLayout(module, edges, dx, dy, MINIMUM),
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
  if (modules.some((module) => module.id === LEAD)) return maximizeFormation(modules, workArea);
  return modules.map((module) => ({ ...module, area: { ...workArea }, anchor: cornerAnchor(workArea.width) }));
}

const displayOf = (modules) =>
  screen.getDisplayMatching((modules.find((module) => module.id === LEAD) ?? modules[0]).area);

function maximize(record) {
  const modules = hostModules(record);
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

function registerIpc() {
  ipcMain.on("open-toolbox", () => openToolbox());
  ipcMain.on("close-module", (event, id) => {
    const record = findHostForModule(id);
    if (record) closeModule(record, id);
  });
  ipcMain.on("split-module", (event, id) => {
    const record = findHostForModule(id);
    if (record) splitModule(record, id).catch((error) => console.error(`Could not split ${id}:`, error));
  });
  ipcMain.on("join-module", (event, id) => {
    const record = findHostForModule(id);
    if (record) joinModule(record, id);
  });
  ipcMain.on("module-content-change", (event, id, content) => {
    const record = findHostForModule(id);
    const module = record && hostModules(record).find((item) => item.id === id);
    if (!module) return;
    module.content = { ...module.content, ...content };
    moduleContent.set(id, cloneContent(module.content));
    model.setModuleContent(id, module.content);
  });
  ipcMain.on("window-minimize", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (!record) throw new Error("The minimizing host could not be found");
    record.window.minimize();
  });
  ipcMain.on("toggle-maximize", (event) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (record) maximize(record);
  });
  ipcMain.on("drag-start", (event, edges, moduleId) => {
    const record = [...hosts.values()].find((item) => item.window.webContents === event.sender);
    if (record) beginDrag(record, edges, moduleId);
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
  const { modules, maximized } = startingModules(stateFile(),
    { [LEAD]: MAIN_SIZE, [TOOLBOX]: TOOLBOX_SIZE }, screens());
  const main = setupHost(modules.map((module) =>
    ({ ...module, content: cloneContent(moduleContent.get(module.id)), detached: false })), MAIN_HOST);
  if (maximized) maximize(main);
});

app.on("before-quit", () => {
  persist();
  quitting = true;
});

app.on("window-all-closed", () => {
  if (!E2E_MODE) app.quit();
});
