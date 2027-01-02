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
import { HEX_RADIUS, HEX_WIDTH, hexCells } from "../ui/honeycomb.js";

const placeholderMinimum = { width: HEX_WIDTH, height: Math.ceil(2 * HEX_RADIUS) };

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
    const mouse = async (window, type, point, held = false) => {
      cursor = { x: Math.round(point.x), y: Math.round(point.y) };
      const bounds = window.getBounds();
      window.webContents.sendInputEvent({
        type, x: cursor.x - bounds.x, y: cursor.y - bounds.y, button: "left", clickCount: 1,
        ...(held ? { modifiers: ["leftButtonDown"] } : {}),
      });
      await sleep(100);
    };
    const buttonCenter = async (window, selector) => {
      const point = await window.webContents.executeJavaScript(`(() => {
        const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      })()`);
      const bounds = window.getBounds();
      return { x: bounds.x + point.x, y: bounds.y + point.y };
    };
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
    const resizeToOneCell = async (window, module) => {
      const { workArea } = screen.getPrimaryDisplay();
      cursor = { x: workArea.x + 600, y: workArea.y + 600 };
      await invoke(window, "startDrag", { right: true, bottom: true }, module.id);
      cursor = { x: workArea.x, y: workArea.y };
      await invoke(window, "moveDrag");
      await invoke(window, "endDrag");
      return (await modules(window))[0];
    };
    const resizeTo = async (window, module, width, height) => {
      const { workArea } = screen.getPrimaryDisplay();
      const start = { x: workArea.x + 100, y: workArea.y + 100 };
      cursor = start;
      await invoke(window, "startDrag", { right: true, bottom: true }, module.id);
      cursor = { x: start.x + width - module.width, y: start.y + height - module.height };
      await invoke(window, "moveDrag");
      await invoke(window, "endDrag");
      return (await modules(window))[0];
    };

    if (process.env.E2E_SESSION_REOPEN) {
      await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
        BrowserWindow.getAllWindows().every((window) => window.isVisible()), "all shutdown hosts to reopen");
      const { workArea } = screen.getPrimaryDisplay();
      const expected = startingHosts(path.join(folder, "data", "window-state.json"),
        { main: { width: 700, height: 500 }, toolbox: { width: 280, height: 240 } },
        {
          minimum: { width: 200, height: 150 }, placeholderMinimum,
          workAreas: [workArea], primary: workArea,
        });
      const buildModeExpected = expected.some((host) =>
        host.modules.length === 1 && host.modules[0].id.startsWith("placeholder-"));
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
        const layout = await window.webContents.executeJavaScript("window.electronAPI.getLayout()");
        assert.equal(layout.buildMode, buildModeExpected);
        if (saved.modules.length === 1 && saved.modules[0].id.startsWith("placeholder-")) {
          assert.deepEqual(
            [saved.modules[0].area.width, saved.modules[0].area.height],
            [placeholderMinimum.width, placeholderMinimum.height],
            "a one-cell standalone placeholder did not retain its saved size",
          );
          assert.ok(layout.modules[0].alertTransition, "restored standalone placeholder did not request an alert");
          assert.ok(await window.webContents.executeJavaScript(
            `document.querySelector("#honeycomb-cells .module-alert") !== null`),
          "restored standalone placeholder did not flash red");
        }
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
      const standalone = BrowserWindow.getAllWindows().find((window) => window !== main && window !== reopened);
      assert.ok(standalone, "the standalone placeholder host was not created");
      let [standalonePlaceholder] = await modules(standalone);
      standalonePlaceholder = await resizeToOneCell(standalone, standalonePlaceholder);
      assert.deepEqual(
        [standalonePlaceholder.width, standalonePlaceholder.height],
        [placeholderMinimum.width, placeholderMinimum.height],
      );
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
      const paletteMouse = (type, point, held = type === "mouseMove") => mouse(paletteHost, type, point, held);
      const paletteAppearance = () => paletteHost.webContents.executeJavaScript(`(() => {
        const tool = document.querySelector(".placeholder-tool");
        const tile = document.querySelector("#honeycomb-cells .tool-cell");
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        context.fillStyle = getComputedStyle(tile).fill;
        context.fillRect(0, 0, 1, 1);
        return {
          fill: [...context.getImageData(0, 0, 1, 1).data],
          background: getComputedStyle(tool).backgroundColor,
          before: getComputedStyle(tool, "::before").content,
        };
      })()`);
      const palettePoint = await buttonCenter(paletteHost, ".placeholder-tool");
      await paletteMouse("mouseMove", {
        x: palettePoint.x, y: palettePoint.y + HEX_RADIUS + 20,
      }, false);
      await sleep(300);
      const restingAppearance = await paletteAppearance();
      assert.equal(restingAppearance.before, "none", "the placeholder tool still displays a plus");
      assert.ok(restingAppearance.fill[1] > restingAppearance.fill[0],
        "the placeholder tool lost its green tint while the module was hovered");
      await paletteMouse("mouseMove", palettePoint, false);
      await sleep(300);
      const hoveringAppearance = await paletteAppearance();
      assert.ok(hoveringAppearance.fill[1] > hoveringAppearance.fill[0],
        "the placeholder tool lost its green tint while hovered");
      assert.notEqual(hoveringAppearance.background, restingAppearance.background,
        "hovering the placeholder tool did not brighten it");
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
      const pressedAppearance = await paletteAppearance();
      assert.ok(pressedAppearance.fill[1] > pressedAppearance.fill[0],
        "the placeholder tool lost its green tint during a drag");
      assert.notEqual(pressedAppearance.background, hoveringAppearance.background,
        "pressing the placeholder tool did not strengthen its tint");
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
      await invoke(main, "splitModule", liveModule.id);
      await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
        window !== main && window !== paletteHost && window.isVisible()), "palette placeholder to split");
      const splitPalettePlaceholder = BrowserWindow.getAllWindows().find((window) =>
        window !== main && window !== paletteHost);
      await invoke(splitPalettePlaceholder, "closeWindow");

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
      assert.equal((await main.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode, true,
        "build mode ended with an unattached placeholder");
      assert.ok(await livePlaceholder.webContents.executeJavaScript(
        `document.querySelector("#honeycomb-cells .module-alert") !== null`),
      "an unattached placeholder did not flash red");
      await paletteHost.webContents.executeJavaScript(
        `document.querySelector(".placeholder-tool").dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }))`);
      await waitFor(() => BrowserWindow.getAllWindows().length === 2, "cancelled module drag to be removed");
      await invoke(main, "toggleBuildMode");
      assert.equal((await main.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode, false);
      await invoke(main, "closeModule", "toolbox");
      console.log("ok palette drag creates under the cursor, follows it, drops freely, snaps directly, and cancels");
      app.exit(0);
      return;
    }
    let [lead] = await modules(main);
    const minimizePoint = await buttonCenter(main, '[data-action="minimize"]');
    await mouse(main, "mouseMove", minimizePoint);
    await mouse(main, "mouseDown", minimizePoint);
    await mouse(main, "mouseMove", { x: minimizePoint.x + 30, y: minimizePoint.y + 20 }, true);
    await mouse(main, "mouseUp", { x: minimizePoint.x + 30, y: minimizePoint.y + 20 });
    const [draggedLead] = await modules(main);
    assert.equal(draggedLead.area.x, lead.area.x + 30, "dragging the minimize button did not move the host");
    assert.equal(draggedLead.area.y, lead.area.y + 20);
    assert.equal(main.isMinimized(), false, "dragging the minimize button also minimized the host");
    await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "placeholder window");
    let placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    let [placeholder] = await modules(placeholderHost);
    assert.deepEqual((await controls(placeholderHost)).map((item) => item.action), ["close"]);
    await invoke(placeholderHost, "toggleMaximize");
    await invoke(placeholderHost, "minimizeWindow");
    assert.equal((await modules(placeholderHost))[0].maximized, false);
    assert.equal(placeholderHost.isMinimized(), false);
    placeholder = await resizeToOneCell(placeholderHost, placeholder);
    assert.deepEqual([placeholder.width, placeholder.height], [40, 47]);
    assert.equal(hexCells(placeholder.width, placeholder.height, placeholder.anchor, placeholder.area).length, 1,
      "a placeholder could not be resized down to one cell");
    let cell = firstCell(placeholder);
    const resizeStrip = { x: cell.x + 18, y: cell.y };
    await mouse(placeholderHost, "mouseMove", resizeStrip);
    await mouse(placeholderHost, "mouseDown", resizeStrip);
    await mouse(placeholderHost, "mouseUp", resizeStrip);
    assert.equal(placeholderHost.isDestroyed(), false, "clicking the resize strip deleted the placeholder");
    await mouse(placeholderHost, "mouseMove", cell);
    await mouse(placeholderHost, "mouseDown", cell);
    await mouse(placeholderHost, "mouseMove", { x: cell.x + 60, y: cell.y + 30 }, true);
    await mouse(placeholderHost, "mouseUp", { x: cell.x + 60, y: cell.y + 30 });
    let [movedPlaceholder] = await modules(placeholderHost);
    assert.equal(movedPlaceholder.area.x, placeholder.area.x + 60, "dragging Delete did not move the cell");
    assert.equal(movedPlaceholder.area.y, placeholder.area.y + 30);
    assert.equal(placeholderHost.isDestroyed(), false, "dragging Delete also deleted the placeholder");
    placeholder = movedPlaceholder;
    const edgePoint = (module, edge) => {
      const cells = hexCells(module.width, module.height, module.anchor, module.area);
      const horizontal = edge === "left" || edge === "right";
      const sign = edge === "left" || edge === "top" ? -1 : 1;
      const coordinate = horizontal ? "x" : "y";
      const outer = cells.reduce((best, item) =>
        sign * item[coordinate] > sign * best[coordinate] ? item : best);
      return {
        x: outer.x + (horizontal ? sign * 18 : 0),
        y: outer.y + (horizontal ? 0 : sign * (HEX_RADIUS - 2)),
      };
    };
    for (const edge of ["left", "right", "top", "bottom"]) {
      const horizontal = edge === "left" || edge === "right";
      const sign = edge === "left" || edge === "top" ? -1 : 1;
      const point = edgePoint(placeholder, edge);
      const outward = { x: point.x + (horizontal ? sign * 60 : 12), y: point.y + (horizontal ? 12 : sign * 60) };
      await mouse(placeholderHost, "mouseMove", point);
      await mouse(placeholderHost, "mouseDown", point);
      await mouse(placeholderHost, "mouseMove", outward, true);
      await mouse(placeholderHost, "mouseUp", outward);
      [movedPlaceholder] = await modules(placeholderHost);
      const dimension = horizontal ? "width" : "height";
      const otherDimension = horizontal ? "height" : "width";
      assert.ok(movedPlaceholder[dimension] > placeholder[dimension],
        `the one-cell placeholder could not grow from its ${edge} edge`);
      assert.equal(movedPlaceholder[otherDimension], placeholder[otherDimension],
        `a ${edge}-edge resize changed the other dimension`);

      const enlargedEdge = edgePoint(movedPlaceholder, edge);
      const inward = {
        x: enlargedEdge.x - (horizontal ? sign * 300 : 0),
        y: enlargedEdge.y - (horizontal ? 0 : sign * 300),
      };
      await mouse(placeholderHost, "mouseMove", enlargedEdge);
      await mouse(placeholderHost, "mouseDown", enlargedEdge);
      await mouse(placeholderHost, "mouseMove", inward, true);
      await mouse(placeholderHost, "mouseUp", inward);
      [placeholder] = await modules(placeholderHost);
      assert.equal(hexCells(placeholder.width, placeholder.height, placeholder.anchor, placeholder.area).length, 1,
        `shrinking from the ${edge} did not retain exactly one visible cell`);
    }
    placeholder = await resizeTo(placeholderHost, placeholder, 240, 240);
    [lead] = await modules(main);
    const released = {
      ...placeholder,
      ...shiftLayout(placeholder,
        lead.area.x + lead.area.width - 10 - placeholder.area.x,
        lead.area.y - 110 - placeholder.area.y),
    };
    const releaseCell = firstCell(released);
    await invoke(main, "toggleBuildMode");
    assert.equal((await placeholderHost.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode,
      true, "build mode ended with a standalone placeholder");
    assert.ok((await modules(placeholderHost))[0].alertTransition,
      "a failed build-mode exit did not request a placeholder alert");
    assert.ok(await placeholderHost.webContents.executeJavaScript(
      `document.querySelector("#honeycomb-cells .module-alert") !== null`),
    "a failed build-mode exit did not flash the placeholder red");
    const alertAppearance = await placeholderHost.webContents.executeJavaScript(`(() => {
      const alert = document.querySelector("#honeycomb-cells .module-alert");
      const animation = alert?.getAnimations().find((item) => item.animationName === "module-alert-glow");
      if (!animation) return null;
      animation.pause();
      const timing = animation.effect.getTiming();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d");
      const sample = (time) => {
        animation.currentTime = timing.delay + time;
        const style = getComputedStyle(alert);
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = style.fill;
        context.fillRect(0, 0, 1, 1);
        return { color: [...context.getImageData(0, 0, 1, 1).data], filter: style.filter };
      };
      const normal = sample(0);
      const peak = sample(timing.duration / 2);
      const end = sample(timing.duration * timing.iterations);
      document.documentElement.style.setProperty("--window-tint", "rgba(20, 20, 28, 0.3)");
      const customNormal = sample(0);
      const customPeak = sample(timing.duration / 2);
      document.documentElement.style.removeProperty("--window-tint");
      animation.play();
      const ripple = [...document.querySelectorAll("#honeycomb-cells .module-alert")].map((cell) => {
        const wave = cell.getAnimations().find((item) => item.animationName === "module-alert-glow");
        const delay = wave.effect.getTiming().delay;
        wave.pause();
        wave.currentTime = timing.duration / 2;
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = getComputedStyle(cell).fill;
        context.fillRect(0, 0, 1, 1);
        const red = context.getImageData(0, 0, 1, 1).data[0];
        wave.play();
        return { delay, red };
      }).sort((a, b) => a.delay - b.delay);
      return {
        iterations: timing.iterations, duration: timing.duration, normal, peak, end, customNormal, customPeak, ripple,
        alertedOutlines: document.querySelectorAll("#honeycomb-lines .module-alert").length,
      };
    })()`);
    assert.ok(alertAppearance, "the placeholder alert did not animate");
    assert.equal(alertAppearance.iterations, 3, "the placeholder alert did not pulse three times");
    assert.equal(alertAppearance.duration, 600, "the placeholder alert was not slowed down");
    assert.ok(Math.abs(alertAppearance.peak.color[3] - 255 * 0.28) <= 1,
      "the alert did not raise the default peak opacity to 28%");
    assert.deepEqual(alertAppearance.end.color, alertAppearance.normal.color,
      "the alert did not restore the normal tint after all three pulses");
    assert.deepEqual(alertAppearance.peak.color.slice(0, 3), [255, 0, 0],
      "the alert did not use maximum red");
    assert.deepEqual(alertAppearance.customPeak.color.slice(0, 3), [255, 0, 0],
      "the alert did not use maximum red with a customized tint opacity");
    assert.equal(alertAppearance.ripple[0].delay, 0, "the ripple did not start immediately");
    assert.equal(alertAppearance.ripple.at(-1).delay, 240, "the ripple did not reach the outer cells in 240ms");
    assert.ok(alertAppearance.ripple[0].red > alertAppearance.ripple.at(-1).red,
      "the cells pulsed together instead of rippling");
    assert.ok(Math.abs(alertAppearance.customPeak.color[3] - 255 * 0.44) <= 1,
      "the alert did not raise a customized 30% tint to 44% at its peak");
    assert.ok(alertAppearance.customPeak.color[3] > alertAppearance.peak.color[3]);
    assert.equal(alertAppearance.peak.filter, "none", "the alert added a shadow or filter");
    assert.equal(alertAppearance.alertedOutlines, 0, "the alert changed the cell outlines");
    [placeholder] = await modules(placeholderHost);
    await dragTo(placeholderHost, placeholder, { x: releaseCell.x - 10, y: releaseCell.y });
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "placeholder to join main");
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main", placeholder.id]);
    assert.deepEqual((await controls(main)).map((item) => item.action),
      ["toolbox", "build", "minimize", "maximize", "close", "split"]);
    assert.equal((await controls(main)).filter((item) => item.module === placeholder.id).length, 1);
    await invoke(main, "closeModule", placeholder.id);
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main", placeholder.id],
      "an attached placeholder was deleted without splitting");
    const joinedCell = firstCell((await modules(main))[1]);
    assert.ok(Math.hypot(joinedCell.x - releaseCell.x, joinedCell.y - releaseCell.y) < 25,
      "placeholder jumped away from its release point");
    console.log("ok placeholder dragged onto main joins the shared host");

    await invoke(main, "toggleBuildMode");
    assert.deepEqual((await controls(main)).map((item) => item.action),
      ["build", "minimize", "maximize", "close"]);
    await invoke(main, "closeModule", placeholder.id);
    assert.deepEqual((await modules(main)).map((module) => module.id), ["main", placeholder.id],
      "a placeholder was removed outside build mode");
    await invoke(main, "splitModule", placeholder.id);
    assert.equal(BrowserWindow.getAllWindows().length, 1, "Split worked outside build mode");
    await invoke(main, "toggleBuildMode");
    await sleep(400);
    const splitPoint = await buttonCenter(main, `[data-module-id="${placeholder.id}"][data-action="split"]`);
    await mouse(main, "mouseMove", splitPoint);
    await mouse(main, "mouseDown", splitPoint);
    await mouse(main, "mouseUp", splitPoint);
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "placeholder to split");
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    [placeholder] = await modules(placeholderHost);
    assert.deepEqual((await controls(placeholderHost)).map((item) => item.action), ["close"]);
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

    const rejoinedSplitPoint = await buttonCenter(main, `[data-module-id="${placeholder.id}"][data-action="split"]`);
    await mouse(main, "mouseMove", rejoinedSplitPoint);
    await mouse(main, "mouseDown", rejoinedSplitPoint);
    await mouse(main, "mouseUp", rejoinedSplitPoint);
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "rejoined placeholder to split");
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    const deletePoint = await buttonCenter(placeholderHost, `[data-module-id="${placeholder.id}"][data-action="close"]`);
    await mouse(placeholderHost, "mouseMove", deletePoint);
    await mouse(placeholderHost, "mouseDown", deletePoint);
    await mouse(placeholderHost, "mouseUp", deletePoint);
    await waitFor(() => BrowserWindow.getAllWindows().length === 1 &&
      modules(main).then((list) => list.length === 1), "standalone placeholder Delete control");
    [lead] = await modules(main);
    const { workArea } = screen.getPrimaryDisplay();
    const mainPoint = firstCell(lead);
    await dragTo(main, lead, {
      x: mainPoint.x + workArea.x + 20 - lead.area.x,
      y: mainPoint.y + workArea.y + 20 - lead.area.y,
    });

    await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2 &&
      BrowserWindow.getAllWindows().every((window) => window.isVisible()), "first placeholder-only host");
    const placeholderGroup = BrowserWindow.getAllWindows().find((window) => window !== main);
    const [anchorPlaceholder] = await modules(placeholderGroup);
    const anchorCell = firstCell(anchorPlaceholder);
    await dragTo(placeholderGroup, anchorPlaceholder, {
      x: anchorCell.x + workArea.x + workArea.width - 280 - anchorPlaceholder.area.x,
      y: anchorCell.y + workArea.y + 60 - anchorPlaceholder.area.y,
    });
    const [positionedAnchor] = await modules(placeholderGroup);
    await invoke(main, "placePlaceholder", null, { x: 1100, y: 700 });
    await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
      BrowserWindow.getAllWindows().every((window) => window.isVisible()), "second placeholder-only host");
    const secondPlaceholderHost = BrowserWindow.getAllWindows().find((window) =>
      window !== main && window !== placeholderGroup);
    const [secondPlaceholder] = await modules(secondPlaceholderHost);
    const pairPosition = {
      ...secondPlaceholder,
      ...shiftLayout(secondPlaceholder,
        positionedAnchor.area.x - secondPlaceholder.area.x,
        positionedAnchor.area.y + positionedAnchor.height - 10 - secondPlaceholder.area.y),
    };
    const pairCells = (module) => hexCells(module.width, module.height, module.anchor, module.area);
    const pairSnap = findHexSnap(pairCells(pairPosition), pairCells(positionedAnchor));
    assert.ok(pairSnap, "placeholder-only group must be within snapping range");
    const pairPoint = firstCell(pairPosition);
    await dragTo(secondPlaceholderHost, secondPlaceholder, {
      x: pairPoint.x + pairSnap.dx, y: pairPoint.y + pairSnap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "placeholder-only group to form");
    assert.deepEqual((await controls(placeholderGroup)).map((item) => item.action), ["split", "split"]);
    await invoke(placeholderGroup, "toggleMaximize");
    await invoke(placeholderGroup, "splitModule", secondPlaceholder.id);
    await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
      BrowserWindow.getAllWindows().every((window) => window.isVisible()), "maximized secondary placeholder to split");
    const detachedSecond = BrowserWindow.getAllWindows().find((window) =>
      window !== main && window !== placeholderGroup);
    const [remainingAnchor] = await modules(placeholderGroup);
    assert.equal(remainingAnchor.maximized, false, "remaining placeholder anchor stayed maximized");
    assert.deepEqual([remainingAnchor.width, remainingAnchor.height],
      [anchorPlaceholder.width, anchorPlaceholder.height]);
    const [detachedSecondModule] = await modules(detachedSecond);
    const rejoinPairPosition = {
      ...detachedSecondModule,
      ...shiftLayout(detachedSecondModule,
        remainingAnchor.area.x - detachedSecondModule.area.x,
        remainingAnchor.area.y + remainingAnchor.height - 10 - detachedSecondModule.area.y),
    };
    const rejoinPairSnap = findHexSnap(pairCells(rejoinPairPosition), pairCells(remainingAnchor));
    assert.ok(rejoinPairSnap, "placeholder-only group must be able to reform");
    const rejoinPairPoint = firstCell(rejoinPairPosition);
    await sleep(2100);
    await dragTo(detachedSecond, detachedSecondModule, {
      x: rejoinPairPoint.x + rejoinPairSnap.dx, y: rejoinPairPoint.y + rejoinPairSnap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "placeholder-only group to reform");
    await invoke(placeholderGroup, "toggleMaximize");
    assert.equal((await modules(placeholderGroup))[0].maximized, true);
    const anchorSplitPoint = await buttonCenter(placeholderGroup,
      `[data-module-id="${anchorPlaceholder.id}"][data-action="split"]`);
    await mouse(placeholderGroup, "mouseMove", anchorSplitPoint);
    await mouse(placeholderGroup, "mouseDown", anchorSplitPoint);
    await mouse(placeholderGroup, "mouseUp", anchorSplitPoint);
    await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
      BrowserWindow.getAllWindows().every((window) => window.isVisible()), "placeholder anchor to split");
    const detachedAnchor = BrowserWindow.getAllWindows().find((window) =>
      window !== main && window !== placeholderGroup);
    assert.deepEqual((await controls(detachedAnchor)).map((item) => item.action), ["close"]);
    assert.deepEqual((await controls(placeholderGroup)).map((item) => item.action), ["close"]);
    const [remainingPlaceholder] = await modules(placeholderGroup);
    assert.equal(remainingPlaceholder.maximized, false, "remaining standalone placeholder stayed maximized");
    assert.deepEqual([remainingPlaceholder.width, remainingPlaceholder.height],
      [secondPlaceholder.width, secondPlaceholder.height]);
    await invoke(detachedAnchor, "closeWindow");
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "detached anchor to close");
    await invoke(main, "toggleBuildMode");
    assert.equal((await main.webContents.executeJavaScript("window.electronAPI.getLayout()")).buildMode, true,
      "build mode ended while the remaining placeholder was standalone");
    assert.ok((await modules(placeholderGroup))[0].alertTransition,
      "the remaining standalone placeholder was not alerted");
    await invoke(placeholderGroup, "closeWindow");
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, "standalone placeholders to close");

    await invoke(main, "openToolbox");
    await waitFor(() => BrowserWindow.getAllWindows().some((window) => window !== main && window.isVisible()),
      "toolbox window");
    let toolboxHost = BrowserWindow.getAllWindows().find((window) => window !== main);
    const [toolbox] = await modules(toolboxHost);
    const toolboxPoint = firstCell(toolbox);
    await dragTo(toolboxHost, toolbox, {
      x: toolboxPoint.x + workArea.x + workArea.width - toolbox.width - 20 - toolbox.area.x,
      y: toolboxPoint.y + workArea.y + workArea.height - toolbox.height - 20 - toolbox.area.y,
    });
    const [movedToolbox] = await modules(toolboxHost);
    const toolCellUi = await toolboxHost.webContents.executeJavaScript(`(() => {
      const rect = document.querySelector(".placeholder-tool").getBoundingClientRect();
      return {
        title: document.querySelector(".placeholder-tool").title,
        palette: document.querySelector(".tool-palette"),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      };
    })()`);
    const toolboxBounds = toolboxHost.getBounds();
    const toolboxFirstCell = firstCell(movedToolbox);
    assert.equal(toolCellUi.title, "Placeholder");
    assert.equal(toolCellUi.palette, null, "the toolbox retained a separate palette label");
    assert.ok(Math.abs(toolCellUi.rect.x - (toolboxFirstCell.x - toolboxBounds.x - HEX_WIDTH / 2)) < 1);
    assert.ok(Math.abs(toolCellUi.rect.y - (toolboxFirstCell.y - toolboxBounds.y - HEX_RADIUS)) < 1);
    assert.equal(toolCellUi.rect.width, HEX_WIDTH);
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
    await invoke(toolboxHost, "splitModule", placeholder.id);
    await waitFor(() => BrowserWindow.getAllWindows().some((window) =>
      window !== main && window !== toolboxHost && window.isVisible()), "placeholder to split from toolbox");
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main && window !== toolboxHost);
    [placeholder] = await modules(placeholderHost);
    assert.deepEqual((await controls(toolboxHost)).map((item) => item.action),
      ["minimize", "maximize", "close"]);
    assert.deepEqual((await controls(placeholderHost)).map((item) => item.action), ["close"]);
    await invoke(toolboxHost, "splitModule", "toolbox");
    assert.equal(toolboxHost.isDestroyed(), false);
    assert.deepEqual((await modules(toolboxHost)).map((module) => module.id), ["toolbox"]);
    await sleep(2100);
    let [remainingToolbox] = await modules(toolboxHost);
    const toolboxNearPlaceholder = {
      ...remainingToolbox,
      ...shiftLayout(remainingToolbox,
        placeholder.area.x - remainingToolbox.area.x,
        placeholder.area.y + placeholder.height - 10 - remainingToolbox.area.y),
    };
    const anchorSnap = findHexSnap(cells(toolboxNearPlaceholder), cells(placeholder));
    assert.ok(anchorSnap, "toolbox must be within snapping range of the placeholder anchor");
    const anchorToolboxPoint = firstCell(toolboxNearPlaceholder);
    await dragTo(toolboxHost, remainingToolbox, {
      x: anchorToolboxPoint.x + anchorSnap.dx, y: anchorToolboxPoint.y + anchorSnap.dy,
    });
    await waitFor(() => BrowserWindow.getAllWindows().length === 2, "toolbox to join placeholder anchor");
    const placeholderAnchorHost = placeholderHost;
    assert.deepEqual((await modules(placeholderAnchorHost)).map((item) => item.id), [placeholder.id, "toolbox"]);
    assert.deepEqual((await controls(placeholderAnchorHost)).map((item) => item.action),
      ["split", "minimize", "maximize", "close"]);
    await invoke(placeholderAnchorHost, "toggleMaximize");
    const anchorSplit = await buttonCenter(placeholderAnchorHost,
      `[data-module-id="${placeholder.id}"][data-action="split"]`);
    const anchorBounds = placeholderAnchorHost.getBounds();
    const splitHit = await placeholderAnchorHost.webContents.executeJavaScript(`(() => {
      const element = document.elementFromPoint(${anchorSplit.x - anchorBounds.x}, ${anchorSplit.y - anchorBounds.y});
      return { module: element?.closest("[data-module-id]")?.dataset.moduleId,
        action: element?.closest("[data-action]")?.dataset.action, tag: element?.tagName };
    })()`);
    assert.deepEqual([splitHit.module, splitHit.action], [placeholder.id, "split"],
      "the maximized placeholder Split control is covered or outside the viewport: " + JSON.stringify(splitHit));
    await mouse(placeholderAnchorHost, "mouseMove", anchorSplit);
    await mouse(placeholderAnchorHost, "mouseDown", anchorSplit);
    await mouse(placeholderAnchorHost, "mouseUp", anchorSplit);
    await waitFor(() => BrowserWindow.getAllWindows().length === 3 &&
      BrowserWindow.getAllWindows().every((window) => window.isVisible()), "maximized placeholder anchor to split");
    toolboxHost = placeholderAnchorHost;
    placeholderHost = BrowserWindow.getAllWindows().find((window) => window !== main && window !== toolboxHost);
    assert.deepEqual((await modules(toolboxHost)).map((item) => item.id), ["toolbox"]);
    assert.equal((await modules(toolboxHost))[0].maximized, true, "remaining toolbox lost maximize state");
    assert.deepEqual((await controls(placeholderHost)).map((item) => item.action), ["close"]);
    assert.deepEqual(
      [(await modules(placeholderHost))[0].width, (await modules(placeholderHost))[0].height],
      [placeholder.width, placeholder.height],
      "splitting a maximized placeholder anchor did not restore its size",
    );
    await invoke(toolboxHost, "toggleMaximize");
    [remainingToolbox] = await modules(toolboxHost);
    [placeholder] = await modules(placeholderHost);
    await sleep(2100);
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
    const textTool = await separateToolbox.webContents.executeJavaScript(
      `window.electronAPI.createTextTool("toolbox", "input", { q: 0, r: 2 })`);
    assert.equal(textTool.ok, true, textTool.error);
    const edited = await separateToolbox.webContents.executeJavaScript(
      `window.electronAPI.editTextTool("toolbox", ${JSON.stringify(textTool.ids[0])}, "saved toolbox group")`);
    assert.equal(edited.ok, true, edited.error);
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
