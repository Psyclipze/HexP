// Run with .\node_modules\.bin\electron.cmd e2e\button-tools.mjs.
import { app, BrowserWindow, screen } from "electron";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attachModule } from "../electron/formation.js";
import { saveHosts } from "../electron/host-state.js";
import { hexCells } from "../ui/honeycomb.js";
import { toolCellPosition } from "../ui/module-tools.js";

if (!process.env.E2E_FOLDER) {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-button-tools-"));
  let result;
  for (const reopen of ["", "1"]) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit", timeout: 60000,
      env: { ...process.env, E2E_FOLDER: folder, E2E_BUTTON_REOPEN: reopen },
    });
    if (result.error || result.status !== 0) break;
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  if (result.error) console.error(result.error);
  app.exit(result.error || result.status === null ? 1 : result.status);
} else {
  const data = path.join(process.env.E2E_FOLDER, "data");
  mkdirSync(data, { recursive: true });
  app.setPath("userData", data);
  let cursor;
  app.whenReady().then(() => {
    const { workArea } = screen.getPrimaryDisplay();
    if (workArea.width < 1200 || workArea.height < 800) throw new Error("Requires a 1200 x 800 work area");
    cursor = { x: workArea.x + 100, y: workArea.y + 100 };
    screen.getCursorScreenPoint = () => ({ ...cursor });
    if (!process.env.E2E_BUTTON_REOPEN) {
      saveHosts(path.join(data, "window-state.json"), [{
        modules: attachModule([{
          id: "main", area: { ...cursor, width: 600, height: 400 }, anchor: { x: 0, y: 0 },
        }], { id: "toolbox", width: 280, height: 240 }), restore: null,
      }]);
    }
  });
  await import("../electron/main.js");
  app.whenReady().then(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (condition, description) => {
      for (let i = 0; i < 100; i++) {
        if (await condition()) return;
        await sleep(50);
      }
      throw new Error(`Timed out waiting for ${description}`);
    };
    await waitFor(() => BrowserWindow.getAllWindows()[0]?.isVisible(), "main");
    let main = BrowserWindow.getAllWindows()[0];
    const layout = (window) => window.webContents.executeJavaScript("window.electronAPI.getLayout()");
    const invoke = async (window, method, ...args) => {
      const result = await window.webContents.executeJavaScript(
        `window.electronAPI.${method}(${args.map(JSON.stringify).join(",")})`);
      await sleep(100);
      return result;
    };
    const centre = (window, selector) => window.webContents.executeJavaScript(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    const mouse = async (window, type, point) => {
      const bounds = window.getBounds();
      cursor = { x: Math.round(bounds.x + point.x), y: Math.round(bounds.y + point.y) };
      window.webContents.sendInputEvent({
        type, x: Math.round(point.x), y: Math.round(point.y), button: "right", clickCount: 1,
        ...(type === "mouseMove" ? { modifiers: ["rightButtonDown"] } : {}),
      });
      await sleep(100);
    };
    const drag = async (window, start, end) => {
      await mouse(window, "mouseDown", start);
      await mouse(window, "mouseMove", end);
      await mouse(window, "mouseUp", end);
    };
    const tools = async (window, id) => (await layout(window)).modules.find((module) => module.id === id).content.tools;
    if (process.env.E2E_BUTTON_REOPEN) {
      await waitFor(() => BrowserWindow.getAllWindows().length === 2 &&
        BrowserWindow.getAllWindows().every((window) => window.isVisible()), "saved hosts");
      for (const window of BrowserWindow.getAllWindows()) {
        if ((await layout(window)).modules.some((module) => module.id === "main")) main = window;
      }
      const saved = await tools(main, "main");
      assert.deepEqual(saved.find((tool) => tool.id === "control-minimize").position, { q: 9, r: 4 });
      assert.equal(saved.filter((tool) => tool.action === null).length, 1,
        "the removed tool returned after restart");
      const toolbox = BrowserWindow.getAllWindows().find((window) => window !== main);
      assert.equal((await tools(toolbox, "toolbox")).find((tool) => tool.id === "control-close").position.r, 3);
      assert.equal((await layout(main)).buildMode, false);
      console.log("ok owned tools and moved controls reopen in their original modules");
      app.exit(0);
      return;
    }
    const original = await layout(main);
    await invoke(main, "toggleBuildMode");
    const regionContains = (point) => {
      const handle = main.getNativeWindowHandle().readBigUInt64LE().toString();
      const scale = screen.getDisplayMatching(main.getBounds()).scaleFactor;
      const x = Math.round(point.x * scale);
      const y = Math.round(point.y * scale);
      const script = "Add-Type -Name Region -Namespace MenuTest -MemberDefinition '" +
        '[DllImport("gdi32.dll")] public static extern System.IntPtr CreateRectRgn(int l,int t,int r,int b); ' +
        '[DllImport("user32.dll")] public static extern int GetWindowRgn(System.IntPtr h,System.IntPtr r); ' +
        '[DllImport("gdi32.dll")] public static extern bool PtInRegion(System.IntPtr r,int x,int y); ' +
        '[DllImport("gdi32.dll")] public static extern bool DeleteObject(System.IntPtr r); ' +
        `'; $r=[MenuTest.Region]::CreateRectRgn(0,0,0,0); try { ` +
        `if ([MenuTest.Region]::GetWindowRgn([IntPtr]${handle},$r) -lt 2) { throw 'No window region' }; ` +
        `[MenuTest.Region]::PtInRegion($r,${x},${y}) } finally { [MenuTest.Region]::DeleteObject($r) | Out-Null }`;
      const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { encoding: "utf8" });
      if (result.status !== 0) throw new Error(result.stderr || "Could not read the native window region");
      return result.stdout.trim() === "True";
    };
    const topControl = await centre(main, '[data-module-id="main"][data-action="close"]');
    const outsidePoint = { x: topControl.x + 26, y: topControl.y - 34.6410161514 + 5 };
    const captureMenuPoint = async () => {
      const image = await main.webContents.capturePage({
        x: Math.round(outsidePoint.x) - 2, y: Math.round(outsidePoint.y) - 2, width: 4, height: 4,
      });
      return image.toBitmap();
    };
    assert.equal(regionContains(outsidePoint), false, "test point was already inside the base grid");
    const beforeMenu = await captureMenuPoint();
    await drag(main, topControl, topControl);
    await waitFor(() => main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu-ring-tile").length === 6'), "edge context ring");
    const ringPaths = await main.webContents.executeJavaScript(
      '[...document.querySelectorAll(".grid-context-menu-ring-tile")].map((path) => path.getAttribute("d"))');
    assert.ok(ringPaths.every((path) => path && !path.includes("NaN")), "ring contained invalid SVG paths");
    assert.equal(regionContains(outsidePoint), true, "edge menu was clipped by the native window region");
    await sleep(450);
    assert.notDeepEqual(await captureMenuPoint(), beforeMenu, "edge menu did not paint outside the base grid");
    const emptyRingPoint = await main.webContents.executeJavaScript(`(() => {
      const box = document.querySelectorAll(".grid-context-menu-ring-tile")[2].getBBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`);
    for (const type of ["mouseDown", "mouseUp"]) {
      main.webContents.sendInputEvent({
        type, x: Math.round(emptyRingPoint.x), y: Math.round(emptyRingPoint.y), button: "left", clickCount: 1,
      });
    }
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu").length'), 1,
      "clicking an empty menu cell activated the underlying grid");
    main.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    const exitAnimation = await main.webContents.executeJavaScript(`(() => {
      const ring = document.querySelector(".grid-context-menu-ring.grid-context-menu-closing");
      const animation = ring?.getAnimations()[0];
      if (!animation) return null;
      animation.pause();
      animation.currentTime = 180;
      const matrix = new DOMMatrix(getComputedStyle(ring).transform);
      const result = { scale: Math.hypot(matrix.a, matrix.b),
        angle: Math.atan2(matrix.b, matrix.a) * 180 / Math.PI };
      animation.play();
      return result;
    })()`);
    assert.ok(exitAnimation && exitAnimation.scale > 0.1 && exitAnimation.scale < 1 && exitAnimation.angle < -1,
      `ring did not shrink and rotate on dismissal: ${JSON.stringify(exitAnimation)}`);
    await waitFor(() => main.webContents.executeJavaScript(
      '!document.querySelector(".grid-context-menu")'), "edge menu dismissal");
    assert.equal(regionContains(outsidePoint), false, "dismissing the menu did not restore the native region");
    await drag(main, topControl, topControl);
    const earlyExit = await main.webContents.executeJavaScript(`(() => {
      const ring = document.querySelector(".grid-context-menu-ring");
      const animation = ring.getAnimations()[0];
      animation.pause();
      animation.currentTime = 100;
      const before = new DOMMatrix(getComputedStyle(ring).transform);
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      const after = new DOMMatrix(getComputedStyle(ring).transform);
      return Math.hypot(before.a - after.a, before.b - after.b);
    })()`);
    assert.ok(earlyExit < 0.02, `closing during entrance caused a visible jump: ${earlyExit}`);
    await waitFor(() => main.webContents.executeJavaScript(
      '!document.querySelector(".grid-context-menu")'), "interrupted entrance dismissal");
    await drag(main, topControl, topControl);
    await main.webContents.executeJavaScript("window.electronAPI.toggleBuildMode()");
    await waitFor(() => main.webContents.executeJavaScript(
      '!!document.querySelector(".grid-context-menu-ring.grid-context-menu-closing")'),
    "menu exit after layout redraw");
    await waitFor(() => main.webContents.executeJavaScript(
      '!document.querySelector(".grid-context-menu")'), "redrawn menu dismissal");
    await invoke(main, "toggleBuildMode");
    const owner = (await layout(main)).modules.find((module) => module.id === "main");
    const ownerCells = hexCells(owner.width, owner.height, owner.anchor, owner.offset);
    const target = ownerCells.find((cell) => {
      const position = toolCellPosition(owner, cell);
      return position.q === 9 && position.r === 4;
    });
    const minimizeSelector = '[data-module-id="main"][data-tool-id="control-minimize"]';
    await drag(main, await centre(main, minimizeSelector), target);
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === "control-minimize").position,
      { q: 9, r: 4 });
    assert.equal(main.isMinimized(), false, "right-drag activated Minimize");
    assert.deepEqual((await layout(main)).modules.map(({ offset, width, height }) => ({ offset, width, height })),
      original.modules.map(({ offset, width, height }) => ({ offset, width, height })),
    "moving a tool moved or resized the formation");
    const movedCentre = await centre(main, minimizeSelector);
    assert.ok(Math.hypot(movedCentre.x - target.x, movedCentre.y - target.y) < 1);
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu").length'), 0,
      "right-dragging opened a context menu");
    await drag(main, movedCentre, { x: movedCentre.x + 2, y: movedCentre.y });
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu").length'), 1,
      "a simple right-click did not open exactly one grid menu");
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu-ring-tile").length'), 6,
      "the grid context menu was not a six-cell ring");
    const entrance = await main.webContents.executeJavaScript(`(() => {
      const ring = document.querySelector(".grid-context-menu-ring");
      const button = document.querySelector(".grid-context-menu");
      const animations = [ring, button].map((element) => element.getAnimations()[0]);
      if (animations.some((animation) => !animation)) return null;
      for (const animation of animations) { animation.pause(); animation.currentTime = 180; }
      const matrices = [ring, button].map((element) => new DOMMatrix(getComputedStyle(element).transform));
      const ringOrigin = getComputedStyle(ring).transformOrigin.split(" ").map(parseFloat);
      const buttonOrigin = getComputedStyle(button).transformOrigin.split(" ").map(parseFloat);
      const buttonLeft = parseFloat(button.style.left);
      const buttonTop = parseFloat(button.style.top);
      const result = {
        scale: Math.hypot(matrices[0].a, matrices[0].b),
        angle: Math.atan2(matrices[0].b, matrices[0].a) * 180 / Math.PI,
        buttonScale: Math.hypot(matrices[1].a, matrices[1].b),
        originError: Math.hypot(ringOrigin[0] - buttonLeft - buttonOrigin[0],
          ringOrigin[1] - buttonTop - buttonOrigin[1]),
      };
      for (const animation of animations) animation.finish();
      return result;
    })()`);
    assert.ok(entrance && entrance.scale > 0.1 && entrance.scale < 1 && entrance.angle < -1,
      `ring did not rotate and grow from the center: ${JSON.stringify(entrance)}`);
    assert.ok(Math.abs(entrance.scale - entrance.buttonScale) < 0.001 && entrance.originError < 0.01,
      `Remove did not animate with the ring: ${JSON.stringify(entrance)}`);
    await sleep(500);
    await main.webContents.executeJavaScript(
      'document.body.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))');
    await sleep(500);
    const pathsBeforeHover = await main.webContents.executeJavaScript(`(() => ({
      lower: [...document.querySelectorAll("#honeycomb-cells path")].map((path) => path.getAttribute("d")),
      upper: [...document.querySelectorAll(".grid-context-menu-ring-tile")].map((path) => path.getAttribute("d")),
    }))()`);
    const hoverPoint = await main.webContents.executeJavaScript(`(() => {
      const box = document.querySelectorAll(".grid-context-menu-ring-tile")[2].getBBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`);
    main.webContents.sendInputEvent({
      type: "mouseMove", x: Math.round(hoverPoint.x), y: Math.round(hoverPoint.y),
    });
    await sleep(500);
    const pathsAfterHover = await main.webContents.executeJavaScript(`(() => ({
      lower: [...document.querySelectorAll("#honeycomb-cells path")].map((path) => path.getAttribute("d")),
      upper: [...document.querySelectorAll(".grid-context-menu-ring-tile")].map((path) => path.getAttribute("d")),
      cutouts: [...document.querySelectorAll(".grid-context-menu-cutouts path")].map((path) => path.getAttribute("d")),
    }))()`);
    assert.deepEqual(pathsAfterHover.lower, pathsBeforeHover.lower, "hovering the ring moved the lower grid");
    assert.notDeepEqual(pathsAfterHover.upper, pathsBeforeHover.upper, "hovering the ring did not move its tiles");
    assert.deepEqual(pathsAfterHover.cutouts, pathsAfterHover.upper, "hover detached the shadow mask from the ring");
    const removeHover = await main.webContents.executeJavaScript(`(() => {
      const box = document.querySelector(".grid-context-menu").getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`);
    main.webContents.sendInputEvent({
      type: "mouseMove", x: Math.round(removeHover.x), y: Math.round(removeHover.y),
    });
    await sleep(500);
    const pathsAtRemove = await main.webContents.executeJavaScript(`(() => ({
      lower: [...document.querySelectorAll("#honeycomb-cells path")].map((path) => path.getAttribute("d")),
      upper: [...document.querySelectorAll(".grid-context-menu-ring-tile")].map((path) => path.getAttribute("d")),
    }))()`);
    assert.deepEqual(pathsAtRemove.lower, pathsBeforeHover.lower, "hovering Remove moved the lower grid");
    assert.notDeepEqual(pathsAtRemove.upper, pathsAfterHover.upper, "hovering Remove did not move the upper ring");
    await main.webContents.executeJavaScript(
      'document.body.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }))');
    await sleep(500);
    const ringCenters = await main.webContents.executeJavaScript(`(() =>
      [...document.querySelectorAll(".grid-context-menu-ring-tile")].map((path) => {
        const box = path.getBBox();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }))()`);
    const captureRect = { x: Math.floor(movedCentre.x - 85), y: Math.floor(movedCentre.y - 85),
      width: 170, height: 170 };
    const withShadow = await main.webContents.capturePage(captureRect);
    await main.webContents.executeJavaScript(
      'document.querySelector(".grid-context-menu-shadows").style.visibility = "hidden"');
    await sleep(100);
    const withoutShadow = await main.webContents.capturePage(captureRect);
    await main.webContents.executeJavaScript(
      'document.querySelector(".grid-context-menu-shadows").style.visibility = ""');
    const beforePixels = withoutShadow.toBitmap();
    const afterPixels = withShadow.toBitmap();
    const size = withShadow.getSize();
    assert.deepEqual(size, withoutShadow.getSize());
    let upperChanged = 0;
    let lowerChanged = 0;
    let outsideChanged = 0;
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        const offset = (y * size.width + x) * 4;
        if (beforePixels.subarray(offset, offset + 4).equals(afterPixels.subarray(offset, offset + 4))) continue;
        const point = { x: captureRect.x + (x + 0.5) * captureRect.width / size.width,
          y: captureRect.y + (y + 0.5) * captureRect.height / size.height };
        const insideUpper = ringCenters.some((cell) => {
          const dx = Math.abs(point.x - cell.x);
          const dy = Math.abs(point.y - cell.y);
          return dx < 16 && dy < 40 / Math.sqrt(3) - dx / Math.sqrt(3) - 4;
        });
        const insideLower = ownerCells.some((cell) => {
          const dx = Math.abs(point.x - cell.x);
          const dy = Math.abs(point.y - cell.y);
          return dx <= 22 && dy <= 40 / Math.sqrt(3) - dx / Math.sqrt(3) + 2;
        });
        if (insideUpper) upperChanged++;
        else if (insideLower) lowerChanged++;
        else outsideChanged++;
      }
    }
    assert.equal(upperChanged, 0, `shadows darkened ${upperChanged} pixels inside upper-layer cells`);
    assert.ok(lowerChanged > 20, `the lower grid had too few shadowed pixels: ${lowerChanged}`);
    assert.equal(outsideChanged, 0, `shadows affected ${outsideChanged} pixels outside the lower grid`);
    assert.equal(await main.webContents.executeJavaScript(`(() => {
      const menu = document.querySelector(".grid-context-menu");
      const ring = document.querySelector(".grid-context-menu-ring-tile");
      return Boolean(menu && ring && menu.style.left && ring.getAttribute("d"));
    })()`), true,
      "the hovering ring and Remove control were not both visible");
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelector(".grid-context-menu").disabled'), true,
      "a predefined tool could be removed");
    await main.webContents.executeJavaScript('document.querySelector(".grid-context-menu").click()');
    assert.ok((await tools(main, "main")).some((tool) => tool.id === "control-minimize"));
    const fixedPalette = await centre(main, ".button-tool");
    await drag(main, fixedPalette, fixedPalette);
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu").length'), 1,
      "a stationary Button palette click did not open or replace one grid menu");
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelector(".grid-context-menu").disabled'), true,
      "the predefined Button palette could be removed");
    assert.equal((await tools(main, "main")).filter((tool) => tool.action === null).length, 0,
      "a stationary palette click created a tool");
    const toolboxOwner = (await layout(main)).modules.find((module) => module.id === "toolbox");
    const toolboxCells = hexCells(toolboxOwner.width, toolboxOwner.height, toolboxOwner.anchor, toolboxOwner.offset);
    await drag(main, movedCentre, toolboxCells[10]);
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === "control-minimize").position,
      { q: 9, r: 4 }, "a tool transferred to a different module");
    await drag(main, movedCentre, await centre(main, '[data-module-id="main"][data-action="close"]'));
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === "control-minimize").position,
      { q: 9, r: 4 }, "an occupied-cell drop overwrote another tool");
    await mouse(main, "mouseDown", movedCentre);
    await mouse(main, "mouseMove", ownerCells[20]);
    main.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    await mouse(main, "mouseUp", ownerCells[20]);
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === "control-minimize").position,
      { q: 9, r: 4 }, "Escape did not cancel tool movement");
    assert.ok(await main.webContents.executeJavaScript(
      'document.querySelector(".button-tool use").getAttribute("href") === "#button-5"'));
    await drag(main, await centre(main, ".button-tool"), ownerCells[30]);
    assert.equal((await tools(main, "main")).filter((tool) => tool.action === null).length, 1,
      "the Button palette did not create an owned tool");
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelector("[data-action=button]").title'), "Button (unassigned)");
    await invoke(main, "toggleMaximize");
    const maximizedClose = await centre(main, '[data-module-id="main"][data-action="close"]');
    await drag(main, maximizedClose, maximizedClose);
    await waitFor(() => main.webContents.executeJavaScript(
      'document.querySelectorAll(".grid-context-menu-ring-tile").length === 6'), "maximized context ring");
    assert.equal(await main.webContents.executeJavaScript(`(() => {
      const paths = [...document.querySelectorAll(".grid-context-menu-ring-tile")];
      return paths.every((path) => {
        const box = path.getBBox();
        return box.x >= 0 && box.y >= 0 &&
          box.x + box.width <= innerWidth && box.y + box.height <= innerHeight;
      });
    })()`), true, "the ring extended beyond the work area when maximized");
    main.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    await invoke(main, "toggleMaximize");
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === "control-minimize").position,
      { q: 9, r: 4 });
    const splitSelector = '[data-module-id="toolbox"][data-tool-id="control-close"]';
    const splitTarget = toolboxCells.find((cell) => toolCellPosition(toolboxOwner, cell).r === 3);
    await drag(main, await centre(main, splitSelector), splitTarget);
    await invoke(main, "splitModule", "toolbox");
    await waitFor(() => BrowserWindow.getAllWindows().length === 2 &&
      BrowserWindow.getAllWindows().every((window) => window.isVisible()), "toolbox to split");
    const toolbox = BrowserWindow.getAllWindows().find((window) => window !== main);
    const movedClose = (await tools(toolbox, "toolbox")).find((tool) => tool.id === "control-close");
    assert.equal(movedClose.position.r, 3, "Split lost the tool's position");
    assert.ok(await toolbox.webContents.executeJavaScript(
      'document.querySelector("[data-tool-id=control-close]").dataset.action === "close"'));
    const palettePoint = await centre(toolbox, ".button-tool");
    assert.ok(await toolbox.webContents.executeJavaScript(`(() => {
      const element = document.elementFromPoint(${palettePoint.x}, ${palettePoint.y});
      return element?.closest(".button-tool") !== null;
    })()`), "the detached Button palette cell is covered");
    await mouse(toolbox, "mouseDown", palettePoint);
    assert.equal(await toolbox.webContents.executeJavaScript(
      'document.querySelectorAll(".tool-drag-preview").length'), 0, "a palette click started dragging before movement");
    await mouse(toolbox, "mouseMove", ownerCells[40]);
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelectorAll(".tool-drag-preview").length'), 1, "the destination did not show a preview");
    await mouse(toolbox, "mouseUp", ownerCells[40]);
    assert.equal((await tools(main, "main")).filter((tool) => tool.action === null).length, 2,
      "a detached toolbox could not add a button to another host");
    assert.equal(BrowserWindow.getAllWindows().length, 2, "adding a tool created a native window");
    const foreignMove = await invoke(toolbox, "moveButtonTool", "main", "control-minimize", { q: 1, r: 2 });
    assert.equal(foreignMove.ok, false, "a different host moved another module's tool");
    const foreignMenu = await invoke(toolbox, "showButtonToolMenu", "main", "control-minimize");
    assert.equal(foreignMenu.ok, false, "a different host opened another module's tool menu");
    await mouse(toolbox, "mouseDown", await centre(toolbox, ".button-tool"));
    toolbox.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
    await mouse(toolbox, "mouseUp", ownerCells[50]);
    assert.equal((await tools(main, "main")).filter((tool) => tool.action === null).length, 2,
      "cancelling a palette drag created a button");
    const buttonSelector = '[data-module-id="main"][data-action="button"]';
    const genericId = await main.webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(buttonSelector)}).dataset.toolId`);
    await drag(main, await centre(main, buttonSelector), ownerCells[0]);
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === genericId).position,
      toolCellPosition(owner, ownerCells[0]), "a custom button could not be moved");
    const genericSelector = `[data-tool-id="${genericId}"]`;
    const genericCentre = await centre(main, genericSelector);
    await drag(main, genericCentre, genericCentre);
    const removalMenu = await main.webContents.executeJavaScript(`(() => {
      const menu = document.querySelector(".grid-context-menu");
      return menu ? { label: menu.title, enabled: !menu.disabled, className: menu.className } : null;
    })()`);
    assert.equal(removalMenu?.label, "Remove tool");
    assert.equal(removalMenu?.enabled, true, "a custom tool could not be removed");
    await main.webContents.executeJavaScript(
      'window.__staleGridMenu = document.querySelector(".grid-context-menu")');
    await invoke(main, "toggleBuildMode");
    await main.webContents.executeJavaScript('window.__staleGridMenu.click()');
    assert.ok((await tools(main, "main")).some((tool) => tool.id === genericId),
      "a stale menu removed a tool after build mode ended");
    await drag(main, genericCentre, genericCentre);
    assert.equal(await main.webContents.executeJavaScript(
      'document.querySelector(".grid-context-menu").disabled'), true,
      "removal was enabled outside build mode");
    await invoke(main, "toggleBuildMode");
    await drag(main, genericCentre, genericCentre);
    const removePoint = await centre(main, ".grid-context-menu");
    assert.ok(removePoint.y < genericCentre.y, "Remove was not above the top-edge tool");
    const shapeCalls = [];
    const originalSetShape = main.setShape.bind(main);
    main.setShape = (rectangles) => {
      shapeCalls.push(rectangles);
      return originalSetShape(rectangles);
    };
    for (const type of ["mouseDown", "mouseUp"]) {
      main.webContents.sendInputEvent({
        type, x: Math.round(removePoint.x), y: Math.round(removePoint.y), button: "left", clickCount: 1,
      });
    }
    await waitFor(() => main.webContents.executeJavaScript(
      '!!document.querySelector(".tool-removal-ghost")'), "tool removal flip");
    assert.equal(await main.webContents.executeJavaScript(
      '!!document.querySelector(".grid-context-menu-ring.grid-context-menu-closing")'), true,
      "removing a tool did not animate the menu out");
    const flip = await main.webContents.executeJavaScript(`(() => {
      const ghost = document.querySelector(".tool-removal-ghost");
      const animation = ghost.getAnimations()[0];
      animation.pause();
      animation.currentTime = 90;
      const matrix = new DOMMatrix(getComputedStyle(ghost).transform);
      animation.play();
      return matrix.a;
    })()`);
    assert.ok(flip > 0 && flip < 1, `removed tool did not flip away: ${flip}`);
    await waitFor(async () => !(await tools(main, "main")).some((tool) => tool.id === genericId), "tool removal");
    await waitFor(() => main.webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(genericSelector)}) === null`), "removed tool redraw");
    assert.ok(shapeCalls.length && shapeCalls.every((rectangles) => rectangles.some((rect) =>
      removePoint.x >= rect.x && removePoint.x < rect.x + rect.width &&
      removePoint.y >= rect.y && removePoint.y < rect.y + rect.height)),
    "the menu was clipped by a native shape update while animating out");
    await waitFor(() => main.webContents.executeJavaScript(
      '!document.querySelector(".tool-removal-ghost, .grid-context-menu")'), "removal animation to finish");
    main.setShape = originalSetShape;
    assert.equal((await tools(main, "main")).filter((tool) => tool.action === null).length, 1);
    for (const type of ["mouseDown", "mouseUp"]) {
      main.webContents.sendInputEvent({
        type, x: Math.round(target.x), y: Math.round(target.y), button: "left", clickCount: 1,
      });
      await sleep(100);
    }
    assert.equal(main.isMinimized(), true, "the moved Minimize button no longer worked");
    main.restore();
    await sleep(100);
    await invoke(main, "toggleBuildMode");
    const rejected = await invoke(main, "moveButtonTool", "main", "control-minimize", { q: 1, r: 2 });
    assert.equal(rejected.ok, false, "tool editing was allowed outside build mode");
    console.log("ok tool drags, context menus, protected controls, removal, and restart persistence");
    await invoke(main, "closeWindow");
    app.exit(0);
  }).catch((error) => { console.error(error); app.exit(1); });
}
