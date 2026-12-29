import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadWindowState, placeArea, saveWindowState } from "../electron/window-state.js";

test("each window gets back its own position, size and grid", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "window-state.json");
  const main = { area: { x: -500, y: 20, width: 640, height: 400 }, anchor: { x: -30, y: 7.25 }, maximized: false };
  const other = { area: { x: 10, y: 10, width: 300, height: 200 }, anchor: { x: 0, y: 0 }, maximized: true };

  assert.equal(loadWindowState(file, "main", 200, 150), null);
  saveWindowState(file, "main", main);
  saveWindowState(file, "other", other);
  assert.deepEqual(loadWindowState(file, "main", 200, 150), main);
  assert.deepEqual(loadWindowState(file, "other", 200, 150), other);

  t.mock.method(console, "error", () => {});
  writeFileSync(file, "not json");
  assert.equal(loadWindowState(file, "main", 200, 150), null);
  saveWindowState(file, "main", { ...main, area: { ...main.area, width: 10 } });
  assert.equal(loadWindowState(file, "main", 200, 150), null);
});

test("a window saved on a screen that is gone is centred, keeping its size", () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const second = { x: 1920, y: 0, width: 1920, height: 1040 };
  const saved = { x: 2200, y: 100, width: 800, height: 600 };
  const start = { width: 1000, height: 700 };

  assert.deepEqual(placeArea(saved, [primary, second], primary, start), saved);
  assert.deepEqual(placeArea(saved, [primary], primary, start), { x: 560, y: 220, width: 800, height: 600 });
  assert.deepEqual(placeArea(undefined, [primary], primary, start), { x: 460, y: 170, width: 1000, height: 700 });
});
