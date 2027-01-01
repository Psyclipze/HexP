import { app, BrowserWindow, ipcMain, screen } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { cornerAnchor, hexCells } from "../ui/honeycomb.js";
import { applyHoneycomb } from "./honeycomb-window.js";
import { shareBlur } from "./group-blur.js";
import {
  createWindowGroupModel, dockOffset, findHexSnap, followResize, resizeRules,
  SEPARATION_DISTANCE, SEPARATION_GUARD_MS,
} from "./window-group.js";
import {
  getSavedGroupForMember,
  getSavedMembersToReopen,
  loadGroupState,
  saveGroupState,
} from "./window-state.js";

// The windows lie on top of each other, so Chromium would stop painting one while another is dragged.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

// The group forms around this window, and closing it ends the app.
const LEAD = "main";
const TOOLBOX_SIZE = { width: 400, height: 350 };
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const windowGroups = createWindowGroupModel();
windowGroups.createGroup(LEAD);
windowGroups.addMember(LEAD, { id: LEAD, position: { q: 0, r: 0 } });
const windowControllers = new Map();
const windowNames = new Map();
const separationGuards = new Map();
// While the group fills the screen: each member's layout and first cell from before.
let formation = null;
// The drag in progress.
let drag = null;
let toolbox = null;
let quitting = false;

const stateFile = () => path.join(app.getPath("userData"), "window-state.json");

function persistGroups() {
  if (quitting) return;
  const savedLayout = (id) => {
    if (!formation?.layouts.has(id)) return windowControllers.get(id)?.getLayout() ?? null;
    return { ...formation.layouts.get(id), maximized: id === LEAD };
  };
  const groups = [];
  for (const groupId of new Set(
    [...windowControllers.keys()].map((id) => windowGroups.getMember(id)?.groupId).filter(Boolean),
  )) {
    const group = windowGroups.getGroup(groupId);
    if (!group || group.memberIds.length < 2) continue;
    groups.push({
      id: groupId,
      members: group.memberIds.map((id) => ({
        id,
        position: windowGroups.getMember(id).position,
        layout: savedLayout(id),
      })),
    });
  }
  saveGroupState(stateFile(), groups);
}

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

// Brings everything that depends on who is joined up to date.
function refreshFormation() {
  for (const controller of windowControllers.values()) {
    // A maximized window leaves room for the others, so its cells change with them.
    if (controller.isMaximized()) controller.redraw();
    else controller.refreshFormation();
  }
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
    persistGroups();
    // Puts the carrier under the others.
    composeBlur(name)?.raise();
    refreshFormation();
    return;
  }
}

// A member that leaves the group is no longer restored with the others.
function leaveFormation(name) {
  formation?.layouts.delete(name);
  formation?.cells.delete(name);
  if (formation && formation.cells.size < 2) formation = null;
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
  // Over a maximized window there is only room further into the screen.
  const away = formation ? -SEPARATION_DISTANCE : SEPARATION_DISTANCE;
  const dx = own.x - rest.x;
  const dy = own.y - rest.y;
  const remaining = windowGroups.getGroup(windowGroups.getMember(name).groupId).memberIds
    .filter((id) => id !== name);
  leaveFormation(name);
  windowGroups.detachMember(name);
  for (const id of remaining) composeBlur(id);
  separationGuards.set(name, Date.now() + SEPARATION_GUARD_MS);
  if (Math.abs(dx) >= Math.abs(dy)) controller.shift(Math.sign(dx) * away, 0);
  else controller.shift(0, Math.sign(dy) * away);
  controller.save();
  persistGroups();
  refreshFormation();
}

// The main window takes over the screen and the others move to its edge, on its grid.
function maximizeFormation() {
  const lead = windowControllers.get(LEAD);
  const members = windowGroups.getGroup(LEAD).memberIds.filter((id) => windowControllers.has(id));
  const leadCells = lead.getCells();
  const { workArea } = screen.getDisplayMatching(lead.getArea());
  const [origin] = hexCells(workArea.width, workArea.height, cornerAnchor(workArea.width), workArea);
  formation = {
    layouts: new Map(members.map((id) => [id, windowControllers.get(id).getLayout()])),
    cells: new Map(members.map((id) => [id, windowControllers.get(id).getCells()[0]])),
  };
  for (const other of groupedWith(LEAD)) {
    const { dx, dy } = dockOffset(leadCells, other.getCells(), origin, workArea);
    other.shift(dx, dy);
  }
  lead.toggleMaximize();
  composeBlur(LEAD)?.raise();
  refreshFormation();
  persistGroups();
}

// Puts the formation back as it was before maximizing. A dragged member stays where it has been
// dragged to and the others come to it.
function restoreFormation(dragged) {
  const { cells } = formation;
  formation = null;
  const lead = windowControllers.get(LEAD);
  // A dragged main window has already restored itself.
  if (lead.isMaximized()) lead.toggleMaximize();
  const offset = { x: 0, y: 0 };
  if (dragged) {
    const now = windowControllers.get(dragged).getCells()[0];
    offset.x = now.x - cells.get(dragged).x;
    offset.y = now.y - cells.get(dragged).y;
  }
  for (const [id, from] of cells) {
    const controller = windowControllers.get(id);
    if (id === dragged) continue;
    const now = controller.getCells()[0];
    controller.shift(from.x + offset.x - now.x, from.y + offset.y - now.y);
    controller.save();
  }
  composeBlur(LEAD)?.raise();
  refreshFormation();
  persistGroups();
}

// A grouped window maximizes and restores the whole formation.
function toggleMaximize(name) {
  if (!groupedWith(name).length) windowControllers.get(name)?.toggleMaximize();
  else if (formation) restoreFormation();
  else maximizeFormation();
}

function startDrag(name, edges) {
  const grouped = groupedWith(name).length > 0;
  let resizing = Object.values(edges).some(Boolean);
  let target = name;
  let rules;
  let followers = [];
  // A maximized formation can only be dragged out of it.
  if (grouped && formation) {
    edges = {};
    resizing = false;
  } else if (grouped && resizing) {
    // Resizing a formation resizes the main window, whichever member's edge is dragged.
    target = LEAD;
    const lead = windowControllers.get(LEAD);
    followers = groupedWith(LEAD).map((controller) => ({ controller, cells: controller.getCells(), dx: 0, dy: 0 }));
    const { workArea } = screen.getDisplayMatching(lead.getArea());
    rules = resizeRules(lead.getCells(), followers.map((follower) => follower.cells), workArea);
  }
  const controller = windowControllers.get(target);
  controller.startDrag(edges, rules);
  const area = controller.getArea();
  drag = { name, target, resizing, followers, cells: controller.getCells(), start: area, last: area };
}

function moveDrag() {
  const controller = windowControllers.get(drag?.target);
  if (!controller) return;
  controller.moveDrag();
  const area = controller.getArea();
  const { last } = drag;
  drag.last = area;
  if (drag.resizing) {
    const cells = controller.getCells();
    for (const follower of drag.followers) {
      const { dx, dy } = followResize(drag.cells, cells, follower.cells);
      follower.controller.shift(dx - follower.dx, dy - follower.dy);
      Object.assign(follower, { dx, dy });
    }
    return;
  }
  const others = groupedWith(drag.target);
  if (formation && others.length) {
    const left = drag.target === LEAD
      ? !controller.isMaximized()
      : area.x !== drag.start.x || area.y !== drag.start.y;
    if (left) {
      restoreFormation(drag.target);
      drag.last = controller.getArea();
    }
    return;
  }
  // A size change means a maximized window was just restored, which is not a movement.
  if (area.width !== last.width || area.height !== last.height) return;
  const dx = area.x - last.x;
  const dy = area.y - last.y;
  if (dx || dy) for (const other of others) other.shift(dx, dy);
}

function endDrag() {
  if (!drag) return;
  const { name, target, resizing, start } = drag;
  drag = null;
  const controller = windowControllers.get(target);
  if (!controller) return;
  controller.endDrag();
  const area = controller.getArea();
  if (!resizing && area.x === start.x && area.y === start.y) return;
  for (const other of groupedWith(target)) other.save();
  if (!resizing) snapWindow(name);
  persistGroups();
  refreshFormation();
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
  const controller = applyHoneycomb(
    window,
    name,
    defaultSize,
    () => composeBlur(name),
    () => ({
      neighbours: groupedWith(name).flatMap((other) => other.getCells()),
      maximized: formation !== null && groupedWith(name).length > 0,
    }),
  );
  windowControllers.set(name, controller);
  windowNames.set(window, name);
  window.on("close", () => {
    if (name !== LEAD || quitting) return;
    // Saved while still joined, so that the group comes back on the next start.
    persistGroups();
    quitting = true;
  });
  window.once("closed", () => {
    windowControllers.delete(name);
    windowNames.delete(window);
    if (drag?.name === name || drag?.target === name) drag = null;
    if (quitting) {
      if (name === LEAD) app.quit();
      return;
    }
    const groupId = windowGroups.getMember(name)?.groupId;
    leaveFormation(name);
    windowGroups.removeMember(name);
    for (const id of windowGroups.getGroup(groupId)?.memberIds ?? []) composeBlur(id);
    persistGroups();
    refreshFormation();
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
  // Joined windows are minimized and restored together, from their buttons or the taskbar.
  window.on("minimize", () => {
    for (const other of groupedWith(name)) if (!other.isMinimized()) other.minimize();
  });
  window.on("restore", () => {
    for (const other of groupedWith(name)) if (other.isMinimized()) other.restore();
  });
  window.webContents.ipc.on("toggle-maximize", () => toggleMaximize(name));
  window.webContents.ipc.on("drag-start", (_event, edges) => startDrag(name, edges));
  window.webContents.ipc.on("drag-move", moveDrag);
  window.webContents.ipc.on("drag-end", endDrag);
  window.once("ready-to-show", () => window.show());
  window.loadFile(path.join(__dirname, "../ui/index.html"), { query: { window: name } }).catch((error) => {
    console.error(`Could not load ${name} window:`, error);
    if (!window.isDestroyed()) window.close();
  });
  return window;
}

function openToolbox() {
  if (toolbox && !toolbox.isDestroyed()) {
    if (toolbox.isMinimized()) toolbox.restore();
    toolbox.focus();
    return;
  }
  toolbox = createWindow("toolbox", TOOLBOX_SIZE);
  toolbox.once("closed", () => {
    toolbox = null;
  });
}

// Opens the saved group again. If its screen is gone, the main window is placed anew and the others
// follow it.
function reopenGroup() {
  const saved = getSavedGroupForMember(loadGroupState(stateFile()), LEAD);
  if (!saved) return;
  const lead = windowControllers.get(LEAD);
  const savedLead = saved.members.find((member) => member.id === LEAD);
  windowGroups.moveMember(LEAD, savedLead.position);
  const from = savedLead.layout?.area;
  lead.applyLayout(savedLead.layout && { ...savedLead.layout, maximized: false });
  const offset = from ? { x: lead.getArea().x - from.x, y: lead.getArea().y - from.y } : { x: 0, y: 0 };
  for (const member of getSavedMembersToReopen(saved, [LEAD])) {
    if (member.id !== "toolbox") continue;
    windowGroups.addMember(LEAD, member);
    openToolbox();
    const { layout } = member;
    windowControllers.get(member.id).applyLayout(layout && {
      ...layout,
      area: { ...layout.area, x: layout.area.x + offset.x, y: layout.area.y + offset.y },
    });
  }
  if (savedLead.layout?.maximized && groupedWith(LEAD).length) maximizeFormation();
  else refreshFormation();
}

function createMainWindow() {
  const main = createWindow(LEAD);
  main.webContents.ipc.on("open-toolbox", openToolbox);
  reopenGroup();
}

ipcMain.on("window-close", (event) => BrowserWindow.fromWebContents(event.sender)?.close());
ipcMain.on("window-minimize", (event) => BrowserWindow.fromWebContents(event.sender)?.minimize());
ipcMain.on("separate-window", (event) => {
  const name = windowNames.get(BrowserWindow.fromWebContents(event.sender));
  if (name) separateWindow(name);
});

app.whenReady().then(createMainWindow);

app.on("before-quit", () => {
  quitting = true;
});
app.on("window-all-closed", () => app.quit());
