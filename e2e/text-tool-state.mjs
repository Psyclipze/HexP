// Run with .\node_modules\.bin\electron.cmd e2e\text-tool-state.mjs.
// Exercises text-tool interaction, IPC and persistence with isolated user data.
import { app, BrowserWindow, screen } from "electron";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attachModule } from "../electron/formation.js";
import { saveHosts } from "../electron/host-state.js";
import { gridToScreen, HEX_RADIUS, HEX_WIDTH, moduleCells, ROW_HEIGHT, screenToGrid } from "../ui/honeycomb.js";
import { buttonToolSlots, paletteToolCells, toolCellPosition, visibleButtonTools } from "../ui/module-tools.js";

if (!process.env.E2E_FOLDER) {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-text-tools-"));
  let result;
  for (const reopen of ["", "1"]) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit", timeout: 60000,
      env: { ...process.env, E2E_FOLDER: folder, E2E_TEXT_REOPEN: reopen },
    });
    if (result.error || result.status !== 0) break;
  }
  if (!result.error && result.status === 0) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit", timeout: 60000,
      env: { ...process.env, E2E_FOLDER: path.join(folder, "legacy"), E2E_TEXT_MIGRATE: "1" },
    });
  }
  if (!result.error && result.status === 0) {
    result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      stdio: "inherit", timeout: 60000,
      env: { ...process.env, E2E_FOLDER: path.join(folder, "blocked"), E2E_TEXT_BLOCKED: "1" },
    });
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  if (result.error) console.error(result.error);
  app.exit(result.error || result.status === null ? 1 : result.status);
} else {
  const data = path.join(process.env.E2E_FOLDER, "data");
  mkdirSync(data, { recursive: true });
  app.setPath("userData", data);
  let cursor = { x: 0, y: 0 };
  app.whenReady().then(() => {
    screen.getCursorScreenPoint = () => ({ ...cursor });
    if (process.env.E2E_TEXT_REOPEN) return;
    const { workArea } = screen.getPrimaryDisplay();
    if (workArea.width < 1200 || workArea.height < 800) throw new Error("Requires a 1200 x 800 work area");
    let modules = attachModule([{
      id: "main",
      area: { x: workArea.x + 100, y: workArea.y + 100, width: 600, height: 400 },
      anchor: { x: 0, y: 0 },
    }], { id: "toolbox", width: 280, height: 240 });
    if (process.env.E2E_TEXT_MIGRATE) {
      modules = modules.map((module) => ({ ...module, content: { text: `${module.id} legacy` } }));
    }
    if (process.env.E2E_TEXT_BLOCKED) {
      modules = modules.map((module) => {
        if (module.id !== "main") return module;
        const pageModule = { id: module.id, width: module.area.width, height: module.area.height,
          anchor: module.anchor, offset: { x: module.area.x, y: module.area.y } };
        const textTools = moduleCells(pageModule, [], false)
          .map((cell) => toolCellPosition(pageModule, cell))
          .filter((position) => position.q % 4 === 0)
          .map((position, index) => ({ id: `block-${index}`, type: "label", position, width: 1, text: "" }));
        return { ...module, content: { text: "blocked legacy", textTools } };
      });
    }
    saveHosts(path.join(data, "window-state.json"), [{ modules, restore: null }]);
  });
  await import("../electron/main.js");
  app.whenReady().then(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    for (let i = 0; i < 100 && !BrowserWindow.getAllWindows()[0]?.isVisible(); i++) await sleep(50);
    const host = BrowserWindow.getAllWindows()[0];
    assert.ok(host?.isVisible(), "main window did not appear");
    const invoke = (method, ...args) => host.webContents.executeJavaScript(
      `window.electronAPI.${method}(${args.map(JSON.stringify).join(",")})`);
    const modules = async () => (await invoke("getLayout")).modules;
    const tools = async (id) => (await modules()).find((module) => module.id === id).content.textTools;
    const pointIn = (window, selector) => window.webContents.executeJavaScript(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) throw new Error("Missing element: " + ${JSON.stringify(selector)});
      const rect = element.getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    })()`);
    const point = (selector) => pointIn(host, selector);
    const mouseIn = async (window, type, where, button = "left", modifiers = []) => {
      const bounds = window.getBounds();
      cursor = { x: bounds.x + where.x, y: bounds.y + where.y };
      window.webContents.sendInputEvent({ type, ...where, button, clickCount: 1, modifiers });
      await sleep(100);
    };
    const mouse = (type, where, button, modifiers) => mouseIn(host, type, where, button, modifiers);
    const click = async (selector, button = "left") => {
      const where = await point(selector);
      await mouse("mouseDown", where, button);
      await mouse("mouseUp", where, button);
    };
    if (process.env.E2E_TEXT_MIGRATE) {
      for (const module of ["main", "toolbox"]) {
        assert.equal((await tools(module)).find((tool) => tool.type === "input").text, `${module} legacy`);
        assert.equal(await host.webContents.executeJavaScript(
          `document.querySelector('input[aria-label="${module} input"]').value`), `${module} legacy`);
      }
      console.log("ok legacy sample inputs migrate without losing text");
      app.exit(0);
      return;
    }
    if (process.env.E2E_TEXT_BLOCKED) {
      let main = (await modules()).find((module) => module.id === "main");
      assert.equal(main.content.text, "blocked legacy", "legacy text was lost when no row fit");
      assert.equal(main.content.textTools.some((tool) => tool.type === "input"), false);
      await invoke("toggleMaximize");
      await sleep(350);
      main = (await modules()).find((module) => module.id === "main");
      assert.equal(main.content.text, undefined);
      assert.equal(main.content.textTools.find((tool) => tool.type === "input")?.text, "blocked legacy",
        "legacy text did not migrate when the module gained space");
      console.log("ok blocked legacy text is retained and migrates when space returns");
      app.exit(0);
      return;
    }
    if (!process.env.E2E_TEXT_REOPEN) {
      assert.equal(await host.webContents.executeJavaScript(
        `document.querySelectorAll(".text-tool-input").length`), 0, "test inputs were preinstalled");
      assert.equal((await invoke("createTextTool", "main", "input", { q: 1, r: 2 })).ok, false);
      await invoke("toggleBuildMode");
      await sleep(100);
      const addFromPalette = async (kind, moduleId, position) => {
        const module = (await modules()).find((item) => item.id === moduleId);
        const target = gridToScreen(position, {
          x: module.offset.x + module.anchor.x + HEX_WIDTH / 2,
          y: module.offset.y + module.anchor.y + HEX_RADIUS,
        });
        const from = await point(`.text-palette-${kind}`);
        const to = { x: Math.round(target.x), y: Math.round(target.y) };
        await mouse("mouseDown", from, "right");
        await mouse("mouseMove", to, "right", ["rightButtonDown"]);
        const preview = await host.webContents.executeJavaScript(`(() => {
          const element = document.querySelector(".tool-drag-preview");
          return element && { width: element.getBoundingClientRect().width,
            invalid: element.classList.contains("tool-drag-invalid") };
        })()`);
        assert.deepEqual(preview, {
          width: (kind === "labeled-input" ? 5 : kind === "input" ? 4 : 1) * HEX_WIDTH,
          invalid: false,
        }, "palette preview did not show the full valid tool footprint");
        await mouse("mouseUp", to, "right");
        await sleep(200);
      };
      await addFromPalette("labeled-input", "main", { q: 1, r: 2 });
      await addFromPalette("input", "toolbox", { q: 0, r: 2 });
      const mainInput = { ids: (await tools("main")).map((tool) => tool.id) };
      const toolboxInput = { ids: (await tools("toolbox")).map((tool) => tool.id) };
      assert.equal(mainInput.ids.length, 2, "labeled input was not added from the toolbox");
      assert.equal(toolboxInput.ids.length, 1, "input was not added to the toolbox module");
      const inputSelector = `[data-tool-id="${mainInput.ids[1]}"] input`;
      await mouse("mouseMove", { x: 10, y: 10 });
      await sleep(500);
      const inputRect = await host.webContents.executeJavaScript(`(() => {
        const rect = document.querySelector(${JSON.stringify(inputSelector)}).getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      })()`);
      const captureRect = { x: Math.floor(inputRect.x) - 8, y: Math.floor(inputRect.y) - 8,
        width: Math.ceil(inputRect.width) + 16, height: Math.ceil(inputRect.height) + 16 };
      const masked = await host.webContents.capturePage(captureRect);
      await host.webContents.executeJavaScript(`document.querySelector("#honeycomb-lines").removeAttribute("mask")`);
      await sleep(100);
      const unmasked = await host.webContents.capturePage(captureRect);
      await host.webContents.executeJavaScript(`(() => {
        const lines = document.querySelector("#honeycomb-lines");
        lines.setAttribute("mask", "url(#grid-line-mask)");
        lines.style.visibility = "hidden";
      })()`);
      await sleep(100);
      const noLines = await host.webContents.capturePage(captureRect);
      await host.webContents.executeJavaScript(`document.querySelector("#honeycomb-lines").style.visibility = ""`);
      const maskedPixels = masked.toBitmap();
      const unmaskedPixels = unmasked.toBitmap();
      const noLinePixels = noLines.toBitmap();
      const size = masked.getSize();
      let restoredInside = 0;
      let maskedInside = 0;
      let visibleOutside = 0;
      for (let y = 0; y < size.height; y++) {
        for (let x = 0; x < size.width; x++) {
          const px = captureRect.x + (x + 0.5) * captureRect.width / size.width;
          const py = captureRect.y + (y + 0.5) * captureRect.height / size.height;
          const inside = px >= inputRect.x + 1 && px <= inputRect.x + inputRect.width - 1 &&
            py >= inputRect.y + 1 && py <= inputRect.y + inputRect.height - 1;
          const outside = px < inputRect.x - 2 || px > inputRect.x + inputRect.width + 2 ||
            py < inputRect.y - 2 || py > inputRect.y + inputRect.height + 2;
          const offset = (y * size.width + x) * 4;
          const different = (other) => [0, 1, 2, 3].some((channel) =>
            Math.abs(maskedPixels[offset + channel] - other[offset + channel]) > 2);
          if (inside && different(unmaskedPixels)) restoredInside++;
          if (inside && different(noLinePixels)) maskedInside++;
          if (outside && different(noLinePixels)) visibleOutside++;
        }
      }
      assert.ok(restoredInside > 5, "no grid lines were found behind the input without the mask");
      assert.equal(maskedInside, 0, "grid lines remained visible behind the input");
      assert.ok(visibleOutside > 5, "grid lines outside the input were hidden");
      assert.equal(await host.webContents.executeJavaScript(
        `getComputedStyle(document.querySelector(${JSON.stringify(inputSelector)})).backgroundColor`),
      "rgba(0, 0, 0, 0.35)", "input transparency changed");
      await mouse("mouseMove", {
        x: Math.round(inputRect.x + inputRect.width / 2),
        y: Math.round(inputRect.y + inputRect.height / 2),
      });
      await sleep(450);
      const hover = await host.webContents.executeJavaScript(`(() => {
        const input = document.querySelector(${JSON.stringify(inputSelector)});
        const label = document.querySelector(${JSON.stringify(`[data-tool-id="${mainInput.ids[0]}"]`)});
        const cutout = document.querySelector(${JSON.stringify(`#grid-line-cutouts [data-mask-tool-id="${mainInput.ids[1]}"]`)});
        const rect = input.getBoundingClientRect();
        return { depth: new DOMMatrix(getComputedStyle(input.parentElement).transform).m42,
          labelDepth: new DOMMatrix(getComputedStyle(label).transform).m42,
          height: rect.height,
          delta: Math.max(Math.abs(rect.left - Number(cutout.getAttribute("x"))),
            Math.abs(rect.top - Number(cutout.getAttribute("y"))),
            Math.abs(rect.width - Number(cutout.getAttribute("width"))),
            Math.abs(rect.height - Number(cutout.getAttribute("height")))) };
      })()`);
      assert.ok(hover.depth > 0.5, `the input did not move with the grid: ${hover.depth}`);
      assert.ok(Math.abs(hover.depth - hover.labelDepth) < 0.01, "label and input moved by different amounts");
      assert.ok(Math.abs(hover.height - inputRect.height) < 0.05, "hover distorted the input");
      assert.ok(hover.delta < 0.05, `the grid-line cutout did not follow hover: ${hover.delta}`);
      const hoveredModule = (await modules()).find((item) => item.id === "main");
      const hoverOrigin = {
        x: hoveredModule.offset.x + hoveredModule.anchor.x + HEX_WIDTH / 2,
        y: hoveredModule.offset.y + hoveredModule.anchor.y + HEX_RADIUS,
      };
      const hoveredTools = hoveredModule.content.textTools.filter((tool) => mainInput.ids.includes(tool.id));
      const centers = hoveredTools.flatMap((tool) => Array.from({ length: tool.width }, (_, index) =>
        gridToScreen({ q: tool.position.q + index, r: tool.position.r }, hoverOrigin)));
      const readGridDepths = () => host.webContents.executeJavaScript(`(() => {
        const centers = ${JSON.stringify(centers)};
        const paths = [...document.querySelectorAll("#honeycomb-lines path")]
          .map((path) => (path.getAttribute("d").match(/-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?/gi) || []).map(Number));
        return centers.map((center) => {
          const path = paths.find((points) => Math.abs(points[0] - center.x) < 0.05 &&
            Math.abs(points[1] - (center.y - ${HEX_RADIUS})) < 5);
          if (!path) throw new Error("Missing text-tool cell outline");
          const flatY = [center.y - ${HEX_RADIUS}, center.y - ${HEX_RADIUS / 2},
            center.y + ${HEX_RADIUS / 2}, center.y + ${HEX_RADIUS},
            center.y + ${HEX_RADIUS / 2}, center.y - ${HEX_RADIUS / 2}];
          return flatY.map((y, index) => path[index * 2 + 1] - y);
        });
      })()`);
      const checkGridDepths = async () => {
        const depth = await host.webContents.executeJavaScript(`new DOMMatrix(getComputedStyle(
          document.querySelector(${JSON.stringify(inputSelector)}).parentElement).transform).m42`);
        for (const depths of await readGridDepths()) {
          for (const cornerDepth of depths) {
            assert.ok(Math.abs(cornerDepth - depth) < 0.05,
              `text tool left its moving grid cell: field ${depth}, corner ${cornerDepth}`);
          }
        }
      };
      await checkGridDepths();
      for (const fraction of [0.1, 0.9, 0.5]) {
        await mouse("mouseMove", {
          x: Math.round(inputRect.x + inputRect.width * fraction),
          y: Math.round(inputRect.y + inputRect.height / 2),
        });
        await checkGridDepths();
      }
      await mouse("mouseMove", { x: 10, y: 10 });
      await sleep(500);
      await checkGridDepths();
      const assertCutoutMatches = async (window, toolId) => {
        const difference = await window.webContents.executeJavaScript(`(() => {
          const input = document.querySelector(${JSON.stringify(`[data-tool-id="${toolId}"] input`)});
          const cutout = document.querySelector(${JSON.stringify(`#grid-line-cutouts [data-mask-tool-id="${toolId}"]`)});
          const rect = input.getBoundingClientRect();
          return Math.max(Math.abs(rect.left - Number(cutout.getAttribute("x"))),
            Math.abs(rect.top - Number(cutout.getAttribute("y"))),
            Math.abs(rect.width - Number(cutout.getAttribute("width"))),
            Math.abs(rect.height - Number(cutout.getAttribute("height"))));
        })()`);
        assert.ok(difference < 0.05, `input cutout is out of sync: ${difference}`);
      };
      const assertInputInsideCells = async (moduleId, toolId) => {
        const module = (await modules()).find((item) => item.id === moduleId);
        const tool = module.content.textTools.find((item) => item.id === toolId);
        const center = gridToScreen(tool.position, {
          x: module.offset.x + module.anchor.x + HEX_WIDTH / 2,
          y: module.offset.y + module.anchor.y + HEX_RADIUS,
        });
        const bounds = await host.webContents.executeJavaScript(`(() => {
          const input = document.querySelector(${JSON.stringify(`[data-tool-id="${toolId}"] input`)});
          const rect = input.getBoundingClientRect();
          const style = getComputedStyle(input);
          const depth = new DOMMatrix(getComputedStyle(input.parentElement).transform).m42;
          const outline = style.outlineStyle === "none" ? 0 :
            Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
          return { left: rect.left - outline, right: rect.right + outline,
            top: rect.top - outline, bottom: rect.bottom + outline,
            depth, focused: document.activeElement === input,
            focusVisible: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0 };
        })()`);
        if (bounds.focused) assert.equal(bounds.focusVisible, true, "input lost its focus indicator");
        const tolerance = 0.05;
        assert.ok(bounds.left >= center.x - HEX_WIDTH / 2 - tolerance &&
          bounds.right <= center.x + (tool.width - 0.5) * HEX_WIDTH + tolerance &&
          bounds.top >= center.y + bounds.depth - HEX_RADIUS / 2 - tolerance &&
          bounds.bottom <= center.y + bounds.depth + HEX_RADIUS / 2 + tolerance,
        `${moduleId} input border or focus outline extends beyond its cells: ${JSON.stringify(bounds)}`);
      };
      const assertInputInsideMovingGrid = async (toolId) => {
        const module = (await modules()).find((item) => item.id === "main");
        const tool = module.content.textTools.find((item) => item.id === toolId);
        const origin = { x: module.offset.x + module.anchor.x + HEX_WIDTH / 2,
          y: module.offset.y + module.anchor.y + HEX_RADIUS };
        const cells = Array.from({ length: tool.width }, (_, index) =>
          gridToScreen({ q: tool.position.q + index, r: tool.position.r }, origin));
        const outside = await host.webContents.executeJavaScript(`(() => {
          const input = document.querySelector(${JSON.stringify(`[data-tool-id="${toolId}"] input`)});
          const rect = input.getBoundingClientRect();
          const paths = [...document.querySelectorAll("#honeycomb-lines path")]
            .map((path) => (path.getAttribute("d").match(/-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?/gi) || []).map(Number));
          const polygons = ${JSON.stringify(cells)}.map((cell) => {
            const path = paths.find((points) => Math.abs(points[0] - cell.x) < 0.05 &&
              Math.abs(points[1] - (cell.y - ${HEX_RADIUS})) < 5);
            if (!path) throw new Error("Missing input cell outline");
            return Array.from({ length: 6 }, (_, index) => [path[index * 2], path[index * 2 + 1]]);
          });
          const contains = ([x, y], polygon) => {
            let inside = false;
            for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
              const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
              if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
            }
            return inside;
          };
          const points = [];
          for (let i = 0; i <= 40; i++) {
            const fraction = i / 40;
            const x = rect.left + rect.width * fraction, y = rect.top + rect.height * fraction;
            points.push([x, rect.top], [x, rect.bottom], [rect.left, y], [rect.right, y]);
          }
          return points.filter((point) => !polygons.some((polygon) => contains(point, polygon)));
        })()`);
        assert.deepEqual(outside, [], `input ${toolId} crossed its moving cell outline`);
      };
      const neighborOne = await invoke("createTextTool", "main", "input", { q: 6, r: 2 });
      const neighborTwo = await invoke("createTextTool", "main", "input", { q: 10, r: 2 });
      assert.ok(neighborOne.ok && neighborTwo.ok, "could not place adjacent input tools");
      const depthsFor = (ids) => host.webContents.executeJavaScript(`(() => ${JSON.stringify(ids)}.map((id) =>
        new DOMMatrix(getComputedStyle(document.querySelector('[data-tool-id="' + id + '"]')).transform).m42))()`);
      await mouse("mouseMove", { x: Math.round(inputRect.x + 20), y: Math.round(inputRect.y + inputRect.height / 2) });
      await sleep(350);
      let neighborDepths = await depthsFor([mainInput.ids[1], neighborOne.ids[0], neighborTwo.ids[0]]);
      assert.ok(neighborDepths[0] > 0.5 && neighborDepths[1] < 0.05 && neighborDepths[2] < 0.05,
        `hover propagated to distant adjacent inputs: ${neighborDepths}`);
      for (const id of [mainInput.ids[1], neighborOne.ids[0], neighborTwo.ids[0]]) {
        await assertInputInsideMovingGrid(id);
      }
      const middlePoint = await point(`[data-tool-id="${neighborOne.ids[0]}"]`);
      await mouse("mouseMove", middlePoint);
      await sleep(350);
      neighborDepths = await depthsFor([mainInput.ids[1], neighborOne.ids[0], neighborTwo.ids[0]]);
      assert.ok(neighborDepths[1] > 0.5 && neighborDepths[0] < 0.05 && neighborDepths[2] < 0.05,
        `hover on the middle input propagated to its neighbors: ${neighborDepths}`);
      for (const id of [mainInput.ids[1], neighborOne.ids[0], neighborTwo.ids[0]]) {
        await assertInputInsideMovingGrid(id);
      }
      await mouse("mouseMove", {
        x: Math.round(inputRect.x + inputRect.width - 2),
        y: Math.round(inputRect.y + inputRect.height / 2),
      });
      for (const id of [mainInput.ids[1], neighborOne.ids[0], neighborTwo.ids[0]]) {
        await assertInputInsideMovingGrid(id);
      }
      assert.equal((await invoke("removeTextTool", "main", neighborOne.ids[0])).ok, true);
      assert.equal((await invoke("removeTextTool", "main", neighborTwo.ids[0])).ok, true);
      const smallInputs = [];
      for (const q of [-2, 2, 6]) {
        const created = await invoke("createTextTool", "main", "input", { q, r: 6 });
        assert.equal(created.ok, true);
        smallInputs.push(created.ids[0]);
        assert.equal((await invoke("resizeTextTool", "main", created.ids[0], 1)).ok, true);
      }
      assert.equal((await invoke("moveTextTool", "main", smallInputs[1], { q: -1, r: 6 })).ok, true);
      assert.equal((await invoke("moveTextTool", "main", smallInputs[2], { q: 0, r: 6 })).ok, true);
      await mouse("mouseMove", await point(`[data-tool-id="${smallInputs[0]}"]`));
      await sleep(350);
      const smallDepths = await depthsFor(smallInputs);
      assert.ok(smallDepths[0] > smallDepths[1] + 0.2 && smallDepths[1] > smallDepths[2] + 0.2,
        `hover did not diminish across neighboring one-cell inputs: ${smallDepths}`);
      for (const id of smallInputs) await assertInputInsideMovingGrid(id);
      await mouse("mouseMove", await point(`[data-tool-id="${smallInputs[2]}"]`));
      for (const id of smallInputs) await assertInputInsideMovingGrid(id);
      assert.equal((await invoke("moveTextTool", "main", smallInputs[2], { q: -2, r: 7 })).ok, true);
      await mouse("mouseMove", await point(`[data-tool-id="${smallInputs[0]}"]`));
      await sleep(350);
      for (const id of smallInputs) await assertInputInsideMovingGrid(id);
      for (const id of smallInputs) assert.equal((await invoke("removeTextTool", "main", id)).ok, true);
      const edgeInput = await invoke("createTextTool", "main", "input", { q: 0, r: 10 });
      assert.equal(edgeInput.ok, true, "could not place the boundary input");
      const edgeCenter = await point(`[data-tool-id="${edgeInput.ids[0]}"]`);
      await mouse("mouseMove", edgeCenter);
      await sleep(250);
      const edgeDepth = await host.webContents.executeJavaScript(`new DOMMatrix(getComputedStyle(
        document.querySelector(${JSON.stringify(`[data-tool-id="${edgeInput.ids[0]}"]`)})).transform).m42`);
      assert.equal(edgeDepth, 0, "an input moved outside the native grid boundary");
      await assertInputInsideCells("main", edgeInput.ids[0]);
      assert.equal((await invoke("removeTextTool", "main", edgeInput.ids[0])).ok, true);
      assert.equal((await invoke("createTextTool", "main", "input", { q: 2, r: 2 })).ok, false);
      assert.equal((await invoke("moveButtonTool", "main", "control-minimize", { q: 1, r: 2 })).ok, false);
      assert.equal((await invoke("resizeTextTool", "main", mainInput.ids[0], 1000)).ok, false);
      await sleep(300);
      host.focus();
      for (const [module, text] of [["main", "first"], ["toolbox", "second"]]) {
        await click(`input[aria-label="${module} input"]`);
        assert.equal(await host.webContents.executeJavaScript(
          `document.activeElement?.getAttribute("aria-label")`), `${module} input`, `${module} input did not focus`);
        if (module === "main") {
          const focusStyle = await host.webContents.executeJavaScript(`(() => {
            const input = getComputedStyle(document.activeElement);
            const label = getComputedStyle(document.querySelector(${JSON.stringify(`[data-tool-id="${mainInput.ids[0]}"] .text-tool-body`)}));
            const reference = document.createElement("span");
            reference.style.color = "rgb(from rgb(15, 40, 35) calc(r * 3) calc(g * 3) calc(b * 3))";
            document.body.append(reference);
            const expectedColor = getComputedStyle(reference).color;
            reference.remove();
            return { color: input.outlineColor, width: input.outlineWidth, offset: input.outlineOffset,
              label: label.backgroundColor, expectedColor };
          })()`);
          assert.equal(focusStyle.color, focusStyle.expectedColor, "focus does not use the label hue");
          assert.equal(focusStyle.width, "1px");
          assert.equal(focusStyle.offset, "-2px");
          assert.equal(focusStyle.label, "rgba(15, 40, 35, 0.6)");
        }
        await assertInputInsideCells(module, module === "main" ? mainInput.ids[1] : toolboxInput.ids[0]);
        for (const character of text) host.webContents.sendInputEvent({ type: "char", keyCode: character });
        await sleep(200);
        assert.equal((await tools(module)).find((tool) => tool.type === "input").text, text,
          `${module} input value was not saved`);
      }
      const handle = `[data-tool-id="${mainInput.ids[0]}"] .text-tool-resize`;
      const from = await point(handle);
      await mouse("mouseDown", from);
      await mouse("mouseMove", { x: from.x + 40, y: from.y }, "left", ["leftButtonDown"]);
      await assertCutoutMatches(host, mainInput.ids[1]);
      const resizeDepth = await host.webContents.executeJavaScript(`new DOMMatrix(getComputedStyle(
        document.querySelector(${JSON.stringify(`[data-tool-id="${mainInput.ids[1]}"]`)})).transform).m42`);
      assert.equal(resizeDepth, 0, "the resized tool was not aligned with the stationary grid");
      await mouse("mouseUp", { x: from.x + 40, y: from.y });
      await sleep(200);
      assert.equal((await tools("main"))[0].width, 2, "label resize handle did not change its width");
      const grouped = await tools("main");
      assert.equal(grouped[1].position.q, grouped[0].position.q + grouped[0].width);
      const inputHandle = `[data-tool-id="${mainInput.ids[1]}"] .text-tool-resize`;
      const inputFrom = await point(inputHandle);
      await mouse("mouseDown", inputFrom);
      await mouse("mouseMove", { x: inputFrom.x + 40, y: inputFrom.y }, "left", ["leftButtonDown"]);
      await assertCutoutMatches(host, mainInput.ids[1]);
      await mouse("mouseUp", { x: inputFrom.x + 40, y: inputFrom.y });
      await sleep(200);
      assert.equal((await tools("main"))[1].width, 5, "input resize handle did not change its width");
      await assertInputInsideCells("main", mainInput.ids[1]);
      assert.equal((await invoke("resizeTextTool", "toolbox", toolboxInput.ids[0], 1)).ok, true);
      await click('input[aria-label="toolbox input"]');
      assert.equal(await host.webContents.executeJavaScript(
        `document.activeElement?.getAttribute("aria-label")`), "toolbox input");
      await assertInputInsideCells("toolbox", toolboxInput.ids[0]);
      assert.equal((await invoke("resizeTextTool", "toolbox", toolboxInput.ids[0], 4)).ok, true);
      await assertInputInsideCells("toolbox", toolboxInput.ids[0]);
      await click(`[data-tool-id="${mainInput.ids[0]}"]`, "right");
      await sleep(450);
      await click('[data-grid-menu-action="edit-label"]');
      for (let i = 0; i < 50 && !await host.webContents.executeJavaScript(
        `document.activeElement?.classList.contains("text-tool-label-editor")`); i++) await sleep(50);
      assert.equal(await host.webContents.executeJavaScript(
        `document.activeElement?.classList.contains("text-tool-label-editor")`), true, "label editor did not focus");
      for (const character of "Name") host.webContents.sendInputEvent({ type: "char", keyCode: character });
      host.webContents.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
      host.webContents.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
      await sleep(500);
      assert.equal((await tools("main"))[0].text, "Name");
      await click(`[data-tool-id="${mainInput.ids[0]}"]`, "right");
      await sleep(450);
      await click('[data-grid-menu-action="split"]');
      await sleep(450);
      assert.equal((await tools("main")).every((tool) => tool.groupId === undefined), true);
      const beforeMove = (await tools("main"))[1];
      const module = (await modules()).find((item) => item.id === "main");
      const origin = {
        x: module.offset.x + module.anchor.x + HEX_WIDTH / 2,
        y: module.offset.y + module.anchor.y + HEX_RADIUS,
      };
      const inputCenter = await point(`[data-tool-id="${mainInput.ids[1]}"]`);
      const fromInput = { x: inputCenter.x + 5, y: inputCenter.y };
      const toInput = { x: fromInput.x, y: Math.round(fromInput.y + ROW_HEIGHT) };
      const startGrid = screenToGrid(fromInput, origin);
      const endGrid = screenToGrid(toInput, origin);
      await mouse("mouseDown", fromInput, "right");
      await mouse("mouseMove", toInput, "right", ["rightButtonDown"]);
      await mouse("mouseUp", toInput, "right");
      await sleep(200);
      assert.deepEqual((await tools("main"))[1].position, {
        q: beforeMove.position.q + endGrid.q - startGrid.q,
        r: beforeMove.position.r + endGrid.r - startGrid.r,
      }, "moving the input did not retain the grabbed offset");
      await addFromPalette("label", "main", { q: 0, r: 4 });
      const standalone = (await tools("main")).find((tool) => !mainInput.ids.includes(tool.id));
      assert.equal(standalone?.type, "label", "standalone label was not added");
      const inputAfterMove = (await tools("main")).find((tool) => tool.id === mainInput.ids[1]);
      const snapTo = gridToScreen({ q: inputAfterMove.position.q - 1, r: inputAfterMove.position.r }, origin);
      const labelFrom = await point(`[data-tool-id="${standalone.id}"]`);
      await mouse("mouseDown", labelFrom, "right");
      await mouse("mouseMove", { x: Math.round(snapTo.x), y: Math.round(snapTo.y) }, "right", ["rightButtonDown"]);
      await mouse("mouseUp", { x: Math.round(snapTo.x), y: Math.round(snapTo.y) }, "right");
      await sleep(200);
      const snapped = await tools("main");
      const snappedLabel = snapped.find((tool) => tool.id === standalone.id);
      const snappedInput = snapped.find((tool) => tool.id === mainInput.ids[1]);
      assert.ok(snappedLabel.groupId && snappedLabel.groupId === snappedInput.groupId,
        "label and input did not snap into a group");
      assert.equal((await invoke("splitTextTool", "main", standalone.id)).ok, true);
      await sleep(200);
      await click(`[data-tool-id="${standalone.id}"]`, "right");
      await sleep(450);
      await click('[data-grid-menu-action="remove"]');
      await sleep(450);
      assert.equal((await tools("main")).some((tool) => tool.id === standalone.id), false);
      await addFromPalette("label", "main", {
        q: inputAfterMove.position.q - 1, r: inputAfterMove.position.r,
      });
      const createdAdjacent = (await tools("main")).find((tool) => !mainInput.ids.includes(tool.id));
      const inputAfterSnap = (await tools("main")).find((tool) => tool.id === mainInput.ids[1]);
      assert.ok(createdAdjacent?.groupId && createdAdjacent.groupId === inputAfterSnap.groupId,
        "a new adjacent label did not join the input");
      assert.equal((await invoke("splitTextTool", "main", createdAdjacent.id)).ok, true);
      assert.equal((await invoke("removeTextTool", "main", createdAdjacent.id)).ok, true);
      await invoke("splitModule", "toolbox");
      for (let i = 0; i < 100 && BrowserWindow.getAllWindows().length < 2; i++) await sleep(50);
      const detached = BrowserWindow.getAllWindows().find((window) => window !== host);
      assert.ok(detached, "toolbox did not detach");
      for (let i = 0; i < 100 && !detached.isVisible(); i++) await sleep(50);
      const detachedState = await detached.webContents.executeJavaScript(`(() => {
        const input = document.querySelector('input[aria-label="toolbox input"]');
        return { value: input?.value, hidden: input?.parentElement.hidden };
      })()`);
      const detachedLayout = await detached.webContents.executeJavaScript("window.electronAPI.getLayout()");
      assert.equal(detachedLayout.modules[0].content.textTools[0].text, "second", "split lost the saved value");
      const detachedModule = detachedLayout.modules[0];
      const detachedCells = moduleCells(detachedModule, [], false);
      const detachedButtons = buttonToolSlots(detachedModule, visibleButtonTools(detachedModule, true, false), detachedCells);
      const detachedPalette = paletteToolCells(detachedModule, detachedButtons, detachedCells);
      assert.deepEqual(detachedState, { value: "second", hidden: false },
        `split did not render the saved value; tool ${JSON.stringify(detachedModule.content.textTools[0])}, ` +
        `cells ${JSON.stringify(detachedCells.map((cell) => toolCellPosition(detachedModule, cell)))}, ` +
        `occupied ${JSON.stringify([...detachedButtons.map((slot) => slot.cell), ...detachedPalette]
          .map((cell) => toolCellPosition(detachedModule, cell)))}`);
      await assertCutoutMatches(detached, toolboxInput.ids[0]);
      assert.equal(await host.webContents.executeJavaScript(
        `document.querySelector(${JSON.stringify(`#grid-line-cutouts [data-mask-tool-id="${toolboxInput.ids[0]}"]`)})`), null,
      "the source host retained a stale input cutout");
      const detachedPaletteInput = await pointIn(detached, ".text-palette-input");
      const mainModule = (await modules()).find((item) => item.id === "main");
      const mainTarget = gridToScreen({ q: 0, r: 6 }, {
        x: mainModule.offset.x + mainModule.anchor.x + HEX_WIDTH / 2,
        y: mainModule.offset.y + mainModule.anchor.y + HEX_RADIUS,
      });
      const mainBounds = host.getBounds();
      const detachedBounds = detached.getBounds();
      const detachedTarget = {
        x: Math.round(mainTarget.x + mainBounds.x - detachedBounds.x),
        y: Math.round(mainTarget.y + mainBounds.y - detachedBounds.y),
      };
      await mouseIn(detached, "mouseDown", detachedPaletteInput, "right");
      await mouseIn(detached, "mouseMove", detachedTarget, "right", ["rightButtonDown"]);
      assert.equal(await host.webContents.executeJavaScript(
        `document.querySelector(".tool-drag-preview")?.getBoundingClientRect().width`), 4 * HEX_WIDTH,
      "the destination did not show the full cross-host preview");
      await mouseIn(detached, "mouseUp", detachedTarget, "right");
      await sleep(250);
      const crossHost = (await tools("main")).find((tool) => !mainInput.ids.includes(tool.id));
      assert.equal(crossHost?.type, "input", "detached toolbox did not add an input to main");
      await assertCutoutMatches(host, crossHost.id);
      assert.equal((await invoke("removeTextTool", "main", crossHost.id)).ok, true);
      assert.equal(await host.webContents.executeJavaScript(
        `document.querySelector(${JSON.stringify(`#grid-line-cutouts [data-mask-tool-id="${crossHost.id}"]`)})`), null,
      "removing an input left a grid-line cutout");
      await detached.webContents.executeJavaScript(`window.electronAPI.joinModule("toolbox")`);
      for (let i = 0; i < 100 && BrowserWindow.getAllWindows().length !== 1; i++) await sleep(50);
      assert.equal(BrowserWindow.getAllWindows().length, 1, "toolbox did not rejoin");
      await sleep(200);
      assert.equal(await host.webContents.executeJavaScript(
        `document.querySelector('input[aria-label="toolbox input"]').value`), "second");
      await assertCutoutMatches(host, toolboxInput.ids[0]);
      console.log("ok palette tools, text editing, resize, split, and attach/detach");
    } else {
      const main = await tools("main");
      const toolbox = await tools("toolbox");
      assert.deepEqual(main.map((tool) => tool.text), ["Name", "first"]);
      assert.deepEqual(main.map((tool) => tool.width), [2, 5]);
      assert.equal(main.every((tool) => tool.groupId === undefined), true);
      assert.equal(toolbox[0].text, "second");
      for (const [module, text] of [["main", "first"], ["toolbox", "second"]]) {
        assert.equal(await host.webContents.executeJavaScript(
          `document.querySelector('input[aria-label="${module} input"]').value`), text);
      }
      console.log("ok text-tool state and split survive restart");
    }
    app.exit(0);
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });
}
