// Run with .\node_modules\.bin\electron.cmd e2e\placeholder-snap.mjs
// Uses isolated user data and simulated cursor positions; no screen capture.
import { app, BrowserWindow, screen } from "electron";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attachModule } from "../electron/formation.js";
import { savedHostModules, saveHosts, startingHosts, startingModules } from "../electron/host-state.js";
import { findHexSnap, shiftLayout } from "../electron/hex-grid.js";
import { hexCells } from "../ui/honeycomb.js";

if (!process.env.E2E_FOLDER) {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-placeholder-snap-"));
  const paletteFolder = path.join(folder, "palette");
  mkdirSync(paletteFolder);
  let result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
    stdio: "inherit",
    timeout: 60000,
    env: { ...process.env, E2E_FOLDER: paletteFolder, E2E_PALETTE_DRAG: "1" },
  });
  if (!result.error && result.status === 0) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit",
      timeout: 60000,
      env: { ...process.env, E2E_FOLDER: folder },
    });
  }
  if (!result.error && result.status === 0) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit",
      timeout: 60000,
      env: { ...process.env, E2E_FOLDER: folder, E2E_TOOLBOX_REOPEN: "1" },
    });
  }
  if (!result.error && result.status === 0) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit",
      timeout: 60000,
      env: { ...process.env, E2E_FOLDER: folder, E2E_SESSION_REOPEN: "1" },
    });
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  if (result.error) console.error(result.error);
  app.exit(result.error || result.status === null ? 1 : result.status);
} else {
  const folder = process.env.E2E_FOLDER;
  app.setPath("userData", path.join(folder, "data"));
  let cursor;
  app.whenReady().then(() => {
    const { workArea } = screen.getPrimaryDisplay();
    if (workArea.width < 1200 || workArea.height < 800) {
      throw new Error("The placeholder snap test requires a 1200 x 800 work area");
    }
    cursor = { x: workArea.x + 150, y: workArea.y + 150 };
    screen.getCursorScreenPoint = () => ({ ...cursor });
    mkdirSync(path.join(folder, "data"), { recursive: true });
    if (!process.env.E2E_TOOLBOX_REOPEN && !process.env.E2E_SESSION_REOPEN) {
      saveHosts(path.join(folder, "data", "window-state.json"), [{
      modules: [{
        id: "main",
        area: { x: workArea.x + 100, y: workArea.y + 100, width: 700, height: 500 },
        anchor: { x: 0, y: 0 },
      }],
      restore: null,
      }]);
    }
  });
  await import("../electron/main.js");
  app.whenReady().then(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (condition, description) => {
      for (let tries = 0; tries < 100; tries++) {
        if (await condition()) return;
        await sleep(100);
      }
      throw new Error(`Timed out waiting for ${description}`);
    };
    await waitFor(() => BrowserWindow.getAllWindows()[0]?.isVisible(), "main window");
    const main = BrowserWindow.getAllWindows()[0];
    const modules = async (window) => {
      const bounds = window.getBounds();
      const { modules: list } = await window.webContents.executeJavaScript("window.electronAPI.getLayout()");
      return list.map((module) => ({
        ...module,
        area: {
          x: bounds.x + module.offset.x, y: bounds.y + module.offset.y,
          width: module.width, height: module.height,
        },
      }));
    };
    const invoke = async (window, method, ...args) => {
      await window.webContents.executeJavaScript(`window.electronAPI.${method}(${args.map(JSON.stringify).join(",")})`);
      await sleep(100);
    };
    const controls = (window) => window.webContents.executeJavaScript(`Array.from(
      document.querySelectorAll(".window-button[data-action]:not([hidden])"),
      (button) => ({ module: button.dataset.moduleId, action: button.dataset.action })
    )`);
    const firstCell = (module) =>
      hexCells(module.area.width, module.area.height, module.anchor, module.area)[0];
    const dragTo = async (window, module, point) => {
      const first = firstCell(module);
      cursor = { x: Math.round(first.x), y: Math.round(first.y) };
      await invoke(window, "startDrag", {}, module.id);
      cursor = { x: Math.round(point.x), y: Math.round(point.y) };
      await invoke(window, "moveDrag");
      await invoke(window, "endDrag");
    };

    if (process.env.E2E_SESSION_REOPEN) {
      await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
        BrowserWindow.getAllWindows().every((window) => window.isVisible()), "all shutdown hosts to reopen");
      const { workArea } = screen.getPrimaryDisplay();
      const expected = startingHosts(path.join(folder, "data", "window-state.json"),
        { main: { width: 700, height: 500 }, toolbox: { width: 280, height: 240 } },
        { minimum: { width: 200, height: 150 }, workAreas: [workArea], primary: workArea });
      assert.equal(expected.length, 3);
      const layouts = (list) => list.map(({ id, area, anchor, content }) => ({ id, area, anchor, content }));
      for (const saved of expected) {
        const window = (await Promise.all(BrowserWindow.getAllWindows().map(async (host) =>
          ({ host, list: await modules(host) })))).find(({ list }) =>
          list[0].id === saved.modules[0].id)?.host;
        assert.ok(window, "a shutdown host was not reopened");
        assert.equal((await modules(window))[0].maximized, saved.maximized);
        if (saved.maximized) await invoke(window, "toggleMaximize");
        assert.deepEqual(layouts(await modules(window)), layouts(saved.modules));
        assert.equal((await window.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode, false);
      }
      assert.equal(expected.find((host) => host.modules[0].id === "toolbox").modules.length, 2);
      assert.equal(expected.find((host) => host.modules[0].id === "toolbox").maximized, true);
      console.log("ok closing main reopens its group, a maximized toolbox group, and a standalone placeholder");
      app.exit(0);
      return;
    }

    if (process.env.E2E_TOOLBOX_REOPEN) {
      assert.deepEqual((await modules(main)).map((module) => module.id), ["main"]);
      const { workArea } = screen.getPrimaryDisplay();
      const expected = savedHostModules(
        path.join(folder, "data", "window-state.json"), "toolbox",
        { toolbox: { width: 280, height: 240 } },
        { minimum: { width: 200, height: 150 }, workAreas: [workArea], primary: workArea },
      );
      assert.equal(expected.modules.length, 2, "closed toolbox formation was forgotten");
      await invoke(main, "toggleBuildMode");
      await main.webContents.executeJavaScript(`document.querySelector('[data-action="toolbox"]').click()`);
      await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
        "saved toolbox formation after restart");
      const reopened = BrowserWindow.getAllWindows().find((window) => window !== main);
      const layouts = (list) => list.map(({ id, area, anchor, content }) => ({ id, area, anchor, content }));
      assert.deepEqual(layouts(await modules(reopened)), layouts(expected.modules));
      await invoke(main, "openToolbox");
      assert.equal(BrowserWindow.getAllWindows().length, 2, "opening a saved member duplicated its host");
      console.log("ok toolbox button restores its saved attachments and shape after restart");
      await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
      await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
        BrowserWindow.getAllWindows().every((window) => window.isVisible()), "standalone shutdown placeholder");
      await invoke(reopened, "toggleMaximize");
      await main.webContents.executeJavaScript(
        `setTimeout(() => document.querySelector('[data-action="close"]').click(), 50)`);
      return;
    }

    assert.deepEqual((await controls(main)).map((item) => item.action),
      ["build", "minimize", "maximize", "close"]);
    await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
    await invoke(main, "openToolbox");
    assert.equal(BrowserWindow.getAllWindows().length, 1, "building actions worked while build mode was off");
    await main.webContents.executeJavaScript(`document.querySelector('[data-action="build"]').click()`);
    await sleep(100);
    assert.equal((await main.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode, true);
    const buildAnimation = await main.webContents.executeJavaScript(`({
      tiles: document.querySelectorAll(".control-flip-tile").length,
      active: document.querySelector('[data-action="build"]').getAttribute("aria-pressed"),
      icon: document.querySelector('[data-action="build"] use').hasAttribute("href")
    })`);
    assert.deepEqual(buildAnimation, { tiles: 4, active: "true", icon: true });
    await sleep(400);
    if (process.env.E2E_PALETTE_DRAG) {
      await invoke(main, "openToolbox");
      await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
        "toolbox for live palette drag");
      let paletteHost = BrowserWindow.getAllWindows().find((window) => window !== main);
      const [paletteModule] = await modules(paletteHost);
      const paletteCell = firstCell(paletteModule);
      const paletteWorkArea = screen.getPrimaryDisplay().workArea;
      await dragTo(paletteHost, paletteModule, {
        x: paletteCell.x + paletteWorkArea.x + paletteWorkArea.width - paletteModule.width - 30 - paletteModule.area.x,
        y: paletteCell.y + paletteWorkArea.y + paletteWorkArea.height - paletteModule.height - 30 - paletteModule.area.y,
      });
      const paletteMouse = async (type, point) => {
        cursor = { x: Math.round(point.x), y: Math.round(point.y) };
        const bounds = paletteHost.getBounds();
        paletteHost.webContents.sendInputEvent({
          type, x: cursor.x - bounds.x, y: cursor.y - bounds.y, button: "left", clickCount: 1,
          ...(type === "mouseMove" ? { modifiers: ["leftButtonDown"] } : {}),
        });
        await sleep(100);
      };
      const startPaletteDrag = async () => {
        const bounds = paletteHost.getBounds();
        const center = await paletteHost.webContents.executeJavaScript(`(() => {
          const rect = document.querySelector(".placeholder-tool").getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        })()`);
        await paletteMouse("mouseDown", { x: bounds.x + center.x, y: bounds.y + center.y });
        await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
          window !== main && window !== paletteHost && window.isVisible()), "live placeholder under cursor");
        return BrowserWindow.getAllWindows().find((window) => window !== main && window !== paletteHost);
      };
      let livePlaceholder = await startPaletteDrag();
      let [liveModule] = await modules(livePlaceholder);
      assert.ok(Math.abs(liveModule.area.x + liveModule.width / 2 - cursor.x) <= 1 &&
        Math.abs(liveModule.area.y + liveModule.height / 2 - cursor.y) <= 1, "new module is not under the cursor");
      const freePoint = { x: paletteWorkArea.x + 1100, y: paletteWorkArea.y + 700 };
      await paletteMouse("mouseMove", freePoint);
      [liveModule] = await modules(livePlaceholder);
      assert.ok(Math.abs(liveModule.area.x + liveModule.width / 2 - cursor.x) <= 1 &&
        Math.abs(liveModule.area.y + liveModule.height / 2 - cursor.y) <= 1, "new module did not follow the cursor");
      await paletteMouse("mouseUp", freePoint);
      assert.equal(BrowserWindow.getAllWindows().length, 3, "free drop did not keep its own window");
      assert.deepEqual((await modules(livePlaceholder))[0].area, liveModule.area, "free drop jumped away");
      await invoke(livePlaceholder, "closeWindow");

      livePlaceholder = await startPaletteDrag();
      [liveModule] = await modules(livePlaceholder);
      const [paletteLead] = await modules(main);
      const paletteAttached = attachModule([paletteLead], {
        id: liveModule.id, width: liveModule.width, height: liveModule.height,
      })[1];
      const snapPoint = {
        x: paletteAttached.area.x + liveModule.width / 2,
        y: paletteAttached.area.y + liveModule.height / 2,
      };
      await paletteMouse("mouseMove", snapPoint);
      await paletteMouse("mouseUp", snapPoint);
      await waitFor(() => BrowserWindow.getAllWindows().length === 2, "new module to snap directly on release");
      assert.deepEqual((await modules(main)).map((module) => module.id), ["main", liveModule.id]);
      await invoke(main, "closeModule", liveModule.id);

      livePlaceholder = await startPaletteDrag();
      const cancelledPreviewIpc = livePlaceholder.webContents.ipc;
      await paletteHost.webContents.executeJavaScript(
        `document.querySelector(".placeholder-tool").dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }))`);
      await waitFor(() => BrowserWindow.getAllWindows().length === 2, "cancelled module drag to be removed");
      assert.doesNotThrow(() => cancelledPreviewIpc.emit("honeycomb-drawn"),
        "a late draw from a cancelled preview updated its destroyed native window");
      await paletteMouse("mouseUp", cursor);

      livePlaceholder = await startPaletteDrag();
      const closedPreviewIpc = livePlaceholder.webContents.ipc;
      await invoke(livePlaceholder, "closeWindow");
      assert.doesNotThrow(() => closedPreviewIpc.emit("honeycomb-drawn"),
        "a late draw from a closed preview updated its destroyed native window");
      await paletteMouse("mouseMove", freePoint);
      await paletteMouse("mouseUp", freePoint);
      assert.equal(BrowserWindow.getAllWindows().length, 2, "closing the new host left a stale drag session");

      await paletteHost.webContents.executeJavaScript(
        `window.electronAPI.startPlaceholderDrag(); window.electronAPI.endPlaceholderDrag()`);
      await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
        window !== main && window !== paletteHost && window.isVisible()), "quick release before host readiness");
      const quickDrop = BrowserWindow.getAllWindows().find((window) => window !== main && window !== paletteHost);
      await invoke(quickDrop, "closeWindow");
      await paletteHost.webContents.executeJavaScript(
        `window.electronAPI.startPlaceholderDrag(); window.electronAPI.cancelPlaceholderDrag()`);
      await sleep(200);
      assert.equal(BrowserWindow.getAllWindows().length, 2, "early cancellation left a module host");

      await invoke(paletteHost, "joinModule", "toolbox");
      await waitFor(() => BrowserWindow.getAllWindows().length === 1, "palette toolbox to join main");
      paletteHost = main;
      livePlaceholder = await startPaletteDrag();
      await paletteMouse("mouseMove", freePoint);
      await paletteMouse("mouseUp", freePoint);
      assert.equal(BrowserWindow.getAllWindows().length, 2, "attached toolbox could not drag out a new module");
      await invoke(livePlaceholder, "closeWindow");
      livePlaceholder = await startPaletteDrag();
      await invoke(main, "toggleBuildMode");
      await waitFor(() => BrowserWindow.getAllWindows().length === 1, "build-mode exit to cancel palette drag");
      await paletteMouse("mouseUp", cursor);
      await invoke(main, "toggleBuildMode");
      await invoke(main, "closeModule", "toolbox");
      console.log("ok palette drag creates under the cursor, follows it, drops freely, snaps directly, and cancels");
      app.exit(0);
      return;
    }
    await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "placeholder window");
    let placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    let [placeholder] = await modules(placeholderHost);
    assert.deepEqual((await controls(placeholderHost)).map((item) => item.action),
      ["minimize", "maximize", "close"]);
    let [lead] = await modules(main);
    const released = {
      ...placeholder,
      ...shiftLayout(placeholder,
        lead.area.x + lead.area.width - 10 - placeholder.area.x,
        lead.area.y - 110 - placeholder.area.y),
    };
    const releaseCell = firstCell(released);
    await invoke(main, "toggleBuildMode");
    assert.equal((await placeholderHost.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode,
      false, "build mode did not propagate to detached hosts");
    await invoke(placeholderHost, "toggleBuildMode");
    await invoke(placeholderHost, "joinModule", placeholder.id);
    assert.equal((await main.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode, false);
    assert.equal(BrowserWindow.getAllWindows().length, 2, "Join worked while build mode was off");
    assert.equal(await main.webContents.executeJavaScript(
      `document.querySelector('[data-action="build"] use').getAttribute("href")`), "#build-5");
    await dragTo(placeholderHost, placeholder, releaseCell);
    assert.equal(BrowserWindow.getAllWindows().length, 2, "snapping worked while build mode was off");
    await invoke(main, "toggleBuildMode");
    await sleep(400);
    [placeholder] = await modules(placeholderHost);
    await dragTo(placeholderHost, placeholder, { x: releaseCell.x - 10, y: releaseCell.y });
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "placeholder to join main");
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main", placeholder.id]);
    assert.deepEqual((await controls(main)).map((item) => item.action),
      ["toolbox", "build", "minimize", "maximize", "close", "split"]);
    const attachAnimation = await main.webContents.executeJavaScript(`({
      tiles: document.querySelectorAll(".control-flip-tile").length,
      ghosts: document.querySelectorAll(".control-flip-ghost").length,
      icon: document.querySelector('[data-action="split"] use').getAnimations()
        .some((animation) => animation.animationName === "control-icon-in"),
      maximizeGhost: [...document.querySelectorAll(".control-flip-ghost use")]
        .some((icon) => icon.getAttribute("href") === "#max-5")
    })`);
    assert.deepEqual(attachAnimation, { tiles: 6, ghosts: 3, icon: true, maximizeGhost: true });
    const joinedCell = firstCell((await modules(main))[1]);
    assert.ok(Math.hypot(joinedCell.x - releaseCell.x, joinedCell.y - releaseCell.y) < 25,
      "placeholder jumped away from its release point");
    console.log("ok placeholder dragged onto main joins the shared host");

    await invoke(main, "toggleBuildMode");
    assert.deepEqual((await controls(main)).map((item) => item.action),
      ["build", "minimize", "maximize", "close"]);
    await invoke(main, "splitModule", placeholder.id);
    assert.equal(BrowserWindow.getAllWindows().length, 1, "Split worked outside build mode");
    await invoke(main, "toggleBuildMode");
    await sleep(400);
    await main.webContents.executeJavaScript(`document.querySelector('[data-action="split"]').click()`);
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "placeholder to split");
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    [placeholder] = await modules(placeholderHost);
    assert.deepEqual((await controls(placeholderHost)).map((item) => item.action),
      ["minimize", "maximize", "close"]);
    const detachAnimation = await placeholderHost.webContents.executeJavaScript(`({
      tiles: document.querySelectorAll(".control-flip-tile").length,
      ghosts: document.querySelectorAll(".control-flip-ghost").length,
      icon: document.querySelector('[data-action="close"] use').getAnimations()
        .some((animation) => animation.animationName === "control-icon-in")
    })`);
    assert.deepEqual(detachAnimation, { tiles: 6, ghosts: 1, icon: true });
    await invoke(placeholderHost, "splitModule", placeholder.id);
    assert.equal(placeholderHost.isDestroyed(), false);
    [lead] = await modules(main);
    const attached = attachModule([lead], {
      id: placeholder.id, width: placeholder.width, height: placeholder.height,
    })[1];
    const from = firstCell(attached);
    const to = firstCell(placeholder);
    const mainCell = firstCell(lead);
    await sleep(2100);
    await dragTo(main, lead, { x: mainCell.x + to.x - from.x, y: mainCell.y + to.y - from.y });
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "main to join placeholder");
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main", placeholder.id]);
    console.log("ok main dragged onto placeholder keeps the main host");

    await invoke(main, "closeModule", placeholder.id);
    [lead] = await modules(main);
    const { workArea } = screen.getPrimaryDisplay();
    const mainPoint = firstCell(lead);
    await dragTo(main, lead, {
      x: mainPoint.x + workArea.x + 20 - lead.area.x,
      y: mainPoint.y + workArea.y + 20 - lead.area.y,
    });
    await invoke(main, "openToolbox");
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "toolbox window");
    const toolboxHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    const [toolbox] = await modules(toolboxHost);
    const toolboxPoint = firstCell(toolbox);
    await dragTo(toolboxHost, toolbox, {
      x: toolboxPoint.x + workArea.x + workArea.width - toolbox.width - 20 - toolbox.area.x,
      y: toolboxPoint.y + workArea.y + workArea.height - toolbox.height - 20 - toolbox.area.y,
    });
    const [movedToolbox] = await modules(toolboxHost);
    await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
    await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
      window !== main && window !== toolboxHost && window.isVisible()), "second placeholder window");
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main && window !== toolboxHost);
    [placeholder] = await modules(placeholderHost);
    const desired = {
      ...placeholder,
      ...shiftLayout(placeholder,
        movedToolbox.area.x - placeholder.area.x,
        movedToolbox.area.y - placeholder.area.y - placeholder.height),
    };
    const cells = (module) => hexCells(module.width, module.height, module.anchor, module.area);
    const snap = findHexSnap(cells(desired), cells(movedToolbox));
    assert.ok(snap, "test placement must be within snapping range");
    const desiredCell = firstCell(desired);
    await dragTo(placeholderHost, placeholder, {
      x: desiredCell.x + snap.dx, y: desiredCell.y + snap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "placeholder to join toolbox");
    assert.deepEqual((await modules(toolboxHost)).map((module) => module.id), ["toolbox", placeholder.id]);
    assert.deepEqual((await controls(toolboxHost)).map((item) => item.action),
      ["minimize", "maximize", "close", "split"]);
    await toolboxHost.webContents.executeJavaScript(`document.querySelector('[data-action="split"]').click()`);
    await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
      window !== main && window !== toolboxHost && window.isVisible()), "placeholder to split from toolbox");
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main && window !== toolboxHost);
    [placeholder] = await modules(placeholderHost);
    assert.deepEqual((await controls(toolboxHost)).map((item) => item.action),
      ["minimize", "maximize", "close"]);
    await invoke(toolboxHost, "splitModule", "toolbox");
    assert.equal(toolboxHost.isDestroyed(), false);
    assert.deepEqual((await modules(toolboxHost)).map((module) => module.id), ["toolbox"]);
    await sleep(2100);
    const [remainingToolbox] = await modules(toolboxHost);
    const rejoin = {
      ...placeholder,
      ...shiftLayout(placeholder,
        remainingToolbox.area.x - placeholder.area.x,
        remainingToolbox.area.y - placeholder.area.y - placeholder.height),
    };
    const rejoinSnap = findHexSnap(cells(rejoin), cells(remainingToolbox));
    assert.ok(rejoinSnap, "test rejoin must be within snapping range");
    const rejoinPoint = firstCell(rejoin);
    await dragTo(placeholderHost, placeholder, {
      x: rejoinPoint.x + rejoinSnap.dx, y: rejoinPoint.y + rejoinSnap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "placeholder to rejoin toolbox");
    await invoke(toolboxHost, "toggleMaximize");
    assert.equal((await modules(toolboxHost))[0].maximized, true);
    await invoke(toolboxHost, "toggleMaximize");
    console.log("ok placeholder joins and maximizes with a standalone toolbox");

    const formation = await modules(toolboxHost);
    [lead] = await modules(main);
    const delta = {
      x: lead.area.x + lead.area.width - formation[0].area.x,
      y: lead.area.y + 260 - formation[0].area.y,
    };
    const movingCells = formation.flatMap(cells).map((cell) => ({
      ...cell, x: cell.x + delta.x, y: cell.y + delta.y,
    }));
    const formationSnap = findHexSnap(movingCells, cells(lead));
    assert.ok(formationSnap, "test formation must be within snapping range");
    const formationPoint = firstCell(formation[0]);
    await dragTo(toolboxHost, formation[0], {
      x: formationPoint.x + delta.x + formationSnap.dx,
      y: formationPoint.y + delta.y + formationSnap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "formation to join main");
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main", "toolbox", placeholder.id]);
    const restored = startingModules(
      path.join(folder, "data", "window-state.json"),
      { main: { width: 700, height: 500 }, toolbox: { width: 280, height: 240 } },
      { minimum: { width: 200, height: 150 }, workAreas: [workArea], primary: workArea },
    );
    assert.deepEqual(restored.modules.map((module) => module.id), ["main", "toolbox", placeholder.id]);
    console.log("ok a toolbox and placeholder snap together onto main");

    await invoke(main, "splitModule", "toolbox");
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "toolbox to split from main");
    const separateToolbox = BrowserWindow.getAllWindows().find((window) => window !== main);
    await invoke(main, "splitModule", placeholder.id);
    await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
      window !== main && window !== separateToolbox && window.isVisible()), "placeholder to split from main");
    placeholderHost = BrowserWindow.getAllWindows().find((window) =>
      window !== main && window !== separateToolbox);
    [placeholder] = await modules(placeholderHost);
    let [separateToolboxModule] = await modules(separateToolbox);
    const separatePoint = firstCell(separateToolboxModule);
    await dragTo(separateToolbox, separateToolboxModule, {
      x: separatePoint.x + workArea.x + workArea.width - separateToolboxModule.width - 20 -
        separateToolboxModule.area.x,
      y: separatePoint.y + workArea.y + workArea.height - separateToolboxModule.height - 20 -
        separateToolboxModule.area.y,
    });
    [separateToolboxModule] = await modules(separateToolbox);
    const closeGroupPosition = {
      ...placeholder,
      ...shiftLayout(placeholder,
        separateToolboxModule.area.x - placeholder.area.x,
        separateToolboxModule.area.y - placeholder.area.y - placeholder.height),
    };
    const closeGroupSnap = findHexSnap(cells(closeGroupPosition), cells(separateToolboxModule));
    assert.ok(closeGroupSnap, "test group must be within snapping range");
    const closeGroupPoint = firstCell(closeGroupPosition);
    await sleep(2100);
    await dragTo(placeholderHost, placeholder, {
      x: closeGroupPoint.x + closeGroupSnap.dx,
      y: closeGroupPoint.y + closeGroupSnap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "independent group to form");
    assert.deepEqual((await modules(separateToolbox)).map((module) => module.id), ["toolbox", placeholder.id]);
    await invoke(separateToolbox, "updateModuleContent", "toolbox", { text: "saved toolbox group" });
    const savedGroup = await modules(separateToolbox);
    await separateToolbox.webContents.executeJavaScript(`document.querySelector('[data-action="close"]').click()`);
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "independent group to close");
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main"]);
    assert.equal(main.isDestroyed(), false);
    console.log("ok closing a secondary group closes its host without closing main");
    const mainBeforeMove = (await modules(main))[0];
    const mainBeforeMoveCell = firstCell(mainBeforeMove);
    await dragTo(main, mainBeforeMove, { x: mainBeforeMoveCell.x + 10, y: mainBeforeMoveCell.y + 10 });
    await invoke(main, "openToolbox");
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "closed toolbox formation to reopen");
    const reopenedGroup = BrowserWindow.getAllWindows().find((window) => window !== main);
    const groupLayouts = (list) => list.map(({ id, area, anchor, content }) => ({ id, area, anchor, content }));
    assert.deepEqual(groupLayouts(await modules(reopenedGroup)), groupLayouts(savedGroup));
    await invoke(main, "openToolbox");
    assert.equal(BrowserWindow.getAllWindows().length, 2);
    await invoke(reopenedGroup, "toggleMaximize");
    await reopenedGroup.webContents.executeJavaScript(`document.querySelector('[data-action="close"]').click()`);
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "maximized toolbox formation to close");
    await invoke(main, "openToolbox");
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "maximized toolbox formation to reopen");
    const maximizedGroup = BrowserWindow.getAllWindows().find((window) => window !== main);
    assert.equal((await modules(maximizedGroup))[0].maximized, true);
    await invoke(maximizedGroup, "toggleMaximize");
    assert.deepEqual(groupLayouts(await modules(maximizedGroup)), groupLayouts(savedGroup));
    await maximizedGroup.webContents.executeJavaScript(`document.querySelector('[data-action="close"]').click()`);
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "restored toolbox formation to close");
    console.log("ok toolbox reopens its group, contents, and maximized/restore layouts without duplicates");
    app.exit(0);
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });
}
