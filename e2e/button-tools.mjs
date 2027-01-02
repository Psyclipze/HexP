// Run with .\node_modules\.bin\electron.cmd e2e\button-tools.mjs.
import { app, BrowserWindow, Menu, screen } from "electron";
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
    const menus = [];
    const originalPopup = Menu.prototype.popup;
    Menu.prototype.popup = function () { menus.push(this); };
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
    assert.equal(menus.length, 0, "right-dragging opened a context menu");
    await drag(main, movedCentre, { x: movedCentre.x + 2, y: movedCentre.y });
    assert.equal(menus.length, 1, "a simple right-click did not open exactly one menu");
    assert.equal(menus[0].items[0].enabled, false, "a predefined tool could be removed");
    menus[0].items[0].click(menus[0].items[0], main);
    assert.ok((await tools(main, "main")).some((tool) => tool.id === "control-minimize"));
    const fixedPalette = await centre(main, ".button-tool");
    await drag(main, fixedPalette, fixedPalette);
    assert.equal(menus.length, 2, "a stationary Button palette click did not open a menu");
    assert.equal(menus[1].items[0].enabled, false, "the predefined Button palette could be removed");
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
    await drag(main, await centre(main, buttonSelector), ownerCells[50]);
    assert.deepEqual((await tools(main, "main")).find((tool) => tool.id === genericId).position,
      toolCellPosition(owner, ownerCells[50]), "a custom button could not be moved");
    const genericSelector = `[data-tool-id="${genericId}"]`;
    const genericCentre = await centre(main, genericSelector);
    await drag(main, genericCentre, genericCentre);
    const removalMenu = menus.at(-1);
    assert.equal(removalMenu.items[0].label, "Remove tool");
    assert.equal(removalMenu.items[0].enabled, true, "a custom tool could not be removed");
    await invoke(main, "toggleBuildMode");
    removalMenu.items[0].click(removalMenu.items[0], main);
    assert.ok((await tools(main, "main")).some((tool) => tool.id === genericId),
      "a stale menu removed a tool after build mode ended");
    await drag(main, genericCentre, genericCentre);
    assert.equal(menus.at(-1).items[0].enabled, false, "removal was enabled outside build mode");
    await invoke(main, "toggleBuildMode");
    await drag(main, genericCentre, genericCentre);
    menus.at(-1).items[0].click(menus.at(-1).items[0], main);
    await waitFor(async () => !(await tools(main, "main")).some((tool) => tool.id === genericId), "tool removal");
    assert.equal(await main.webContents.executeJavaScript(
      `document.querySelector(${JSON.stringify(genericSelector)}) === null`), true, "the removed tool remained visible");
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
    Menu.prototype.popup = originalPopup;
    console.log("ok tool drags, context menus, protected controls, removal, and restart persistence");
    await invoke(main, "closeWindow");
    app.exit(0);
  }).catch((error) => { console.error(error); app.exit(1); });
}
