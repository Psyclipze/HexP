import { app, BrowserWindow, ipcMain } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { applyHoneycomb } from "./honeycomb-window.js";
import { shareBlur } from "./group-blur.js";
import {
  createWindowGroupModel, findHexSnap, SEPARATION_DISTANCE, SEPARATION_GUARD_MS,
} from "./window-group.js";

// The windows lie on top of each other, so Chromium would stop painting one while another is dragged.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const windowGroups = createWindowGroupModel();
windowGroups.createGroup("main");
windowGroups.addMember("main", { id: "main", position: { q: 0, r: 0 } });
const windowControllers = new Map();
const windowNames = new Map();
const separationGuards = new Map();

// The other windows in the same group.
function groupedWith(name) {
  const groupId = windowGroups.getMember(name)?.groupId;
  if (!groupId) return [];
  return windowGroups.getGroup(groupId).memberIds
    .filter((id) => id !== name && windowControllers.has(id))
    .map((id) => windowControllers.get(id));
}

function composeBlur(name) {
  const controller = windowControllers.get(name);
  if (!controller) return null;
  const groupId = windowGroups.getMember(name)?.groupId;
  // The group's order, not the caller's, so that the same window stays the carrier.
  const members = groupId
    ? windowGroups.getGroup(groupId).memberIds.map((id) => windowControllers.get(id)).filter(Boolean)
    : [controller];
  return shareBlur(members);
}

const isGuarded = (name) => (separationGuards.get(name) ?? 0) > Date.now();

// Moves the released window onto a nearby window's grid and joins their groups.
function snapWindow(name) {
  const controller = windowControllers.get(name);
  const member = windowGroups.getMember(name);
  if (controller.isMaximized() || isGuarded(name)) return;
  for (const [otherName, other] of windowControllers) {
    const partner = windowGroups.getMember(otherName);
    // One of the two has to be in a group and the other on its own.
    if (otherName === name || Boolean(member?.groupId) === Boolean(partner?.groupId) ||
        other.isMaximized() || isGuarded(otherName)) continue;
    const snap = findHexSnap(controller.getCells(), other.getCells());
    if (!snap) continue;
    const { q, r } = snap.offset;
    if (partner?.groupId) {
      windowGroups.addMember(partner.groupId,
        { id: name, position: { q: partner.position.q + q, r: partner.position.r + r } });
    } else {
      windowGroups.addMember(member.groupId,
        { id: otherName, position: { q: member.position.q - q, r: member.position.r - r } });
    }
    controller.shift(snap.dx, snap.dy);
    controller.save();
    // Puts the carrier under the others.
    composeBlur(name)?.raise();
    return;
  }
}

// Takes a window out of its group and moves it a little away from the others.
function separateWindow(name) {
  const others = groupedWith(name);
  if (!others.length) return;
  const controller = windowControllers.get(name);
  const centre = (cells) => ({
    x: cells.reduce((sum, cell) => sum + cell.x, 0) / cells.length,
    y: cells.reduce((sum, cell) => sum + cell.y, 0) / cells.length,
  });
  const own = centre(controller.getCells());
  const rest = centre(others.flatMap((other) => other.getCells()));
  const dx = own.x - rest.x;
  const dy = own.y - rest.y;
  const remaining = windowGroups.getGroup(windowGroups.getMember(name).groupId).memberIds
    .filter((id) => id !== name);
  windowGroups.detachMember(name);
  for (const id of remaining) composeBlur(id);
  separationGuards.set(name, Date.now() + SEPARATION_GUARD_MS);
  if (Math.abs(dx) >= Math.abs(dy)) controller.shift(Math.sign(dx) * SEPARATION_DISTANCE, 0);
  else controller.shift(0, Math.sign(dy) * SEPARATION_DISTANCE);
  controller.save();
}

function createWindow(name, defaultSize) {
  const window = new BrowserWindow({
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    maximizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  const controller = applyHoneycomb(window, name, defaultSize, () => composeBlur(name));
  windowControllers.set(name, controller);
  windowNames.set(window, name);
  window.once("closed", () => {
    const groupId = windowGroups.getMember(name)?.groupId;
    windowGroups.removeMember(name);
    windowControllers.delete(name);
    windowNames.delete(window);
    for (const id of windowGroups.getGroup(groupId)?.memberIds ?? []) composeBlur(id);
  });
  // Otherwise clicking one window of a group would leave the rest behind other applications.
  window.on("focus", () => {
    const others = groupedWith(name);
    if (!others.length) return;
    for (const other of others) other.raise();
    controller.raise();
    // Last, as it goes back under the windows it draws the blur for.
    composeBlur(name)?.raise();
  });
  // These run after the window's own drag handlers, so its area is already up to date.
  let drag = null;
  window.webContents.ipc.on("drag-start", (_event, edges) => {
    const area = controller.getArea();
    drag = { resizing: Object.values(edges).some(Boolean), start: area, last: area };
  });
  window.webContents.ipc.on("drag-move", () => {
    if (!drag || drag.resizing) return;
    const area = controller.getArea();
    const { last } = drag;
    drag.last = area;
    // A size change means a maximized window was just restored, which is not a movement.
    if (area.width !== last.width || area.height !== last.height) return;
    const dx = area.x - last.x;
    const dy = area.y - last.y;
    if (dx || dy) for (const other of groupedWith(name)) other.shift(dx, dy);
  });
  window.webContents.ipc.on("drag-end", () => {
    if (!drag) return;
    const { resizing, start } = drag;
    drag = null;
    const area = controller.getArea();
    if (resizing || (area.x === start.x && area.y === start.y)) return;
    for (const other of groupedWith(name)) other.save();
    snapWindow(name);
  });
  window.once("ready-to-show", () => window.show());
  window.loadFile(path.join(__dirname, "../ui/index.html"), { query: { window: name } }).catch((error) => {
    console.error(`Could not load ${name} window:`, error);
    if (!window.isDestroyed()) window.close();
  });
  return window;
}

function createMainWindow() {
  const main = createWindow("main");
  let toolbox = null;
  main.webContents.ipc.on("open-toolbox", () => {
    if (toolbox && !toolbox.isDestroyed()) {
      if (toolbox.isMinimized()) toolbox.restore();
      toolbox.focus();
      return;
    }
    toolbox = createWindow("toolbox", { width: 400, height: 350 });
    toolbox.once("closed", () => {
      toolbox = null;
    });
  });
}

ipcMain.on("window-close", (event) => BrowserWindow.fromWebContents(event.sender)?.close());
ipcMain.on("window-minimize", (event) => BrowserWindow.fromWebContents(event.sender)?.minimize());
ipcMain.on("separate-window", (event) => {
  const name = windowNames.get(BrowserWindow.fromWebContents(event.sender));
  if (name) separateWindow(name);
});

app.whenReady().then(createMainWindow);

app.on("window-all-closed", () => app.quit());
