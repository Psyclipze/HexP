import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  getSavedGroupForMember,
  loadGroupState,
  loadWindowState,
  placeArea,
  saveGroupState,
  saveWindowState,
  validMemberLayout,
} from "../electron/window-state.js";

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

test("module content persists without changing old state files", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-content-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "window-state.json");
  const layout = {
    area: { x: 10, y: 20, width: 400, height: 350 },
    anchor: { x: 3, y: 4 },
    maximized: false,
  };

  saveWindowState(file, "toolbox", { ...layout, content: { text: "draft value" } });
  assert.deepEqual(loadWindowState(file, "toolbox", 200, 150), {
    ...layout,
    content: { text: "draft value" },
  });

  t.mock.method(console, "error", () => {});
  writeFileSync(file, JSON.stringify({
    toolbox: { ...layout.area, anchor: layout.anchor, maximized: false, content: "not an object" },
  }));
  assert.equal(loadWindowState(file, "toolbox", 200, 150), null);
});

test("invalid owned tools are rejected in standalone and grouped saved layouts", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-tools-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "window-state.json");
  const layout = {
    area: { x: 10, y: 20, width: 400, height: 350 },
    anchor: { x: 0, y: 0 }, maximized: false,
    content: { tools: [{ id: "control-close", type: "button", action: "minimize" }] },
  };
  const errors = t.mock.method(console, "error", () => {});
  saveWindowState(file, "main", layout);
  saveGroupState(file, [{
    id: "main", members: [{ id: "main", position: { q: 0, r: 0 }, layout }],
  }]);
  assert.equal(loadWindowState(file, "main", 200, 150), null);
  assert.deepEqual(loadGroupState(file), []);
  assert.equal(errors.mock.callCount(), 2);
});

test("invalid saved text tool groups are rejected in standalone and grouped layouts", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-text-tools-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "window-state.json");
  const layout = {
    area: { x: 10, y: 20, width: 400, height: 350 },
    anchor: { x: 0, y: 0 }, maximized: false,
    content: { textTools: [
      { id: "label", type: "label", position: { q: 0, r: 1 }, width: 1, text: "Name", groupId: "g" },
    ] },
  };
  const errors = t.mock.method(console, "error", () => {});
  saveWindowState(file, "main", layout);
  saveGroupState(file, [{ id: "main", members: [{ id: "main", position: { q: 0, r: 0 }, layout }] }]);
  assert.equal(loadWindowState(file, "main", 200, 150), null);
  assert.deepEqual(loadGroupState(file), []);
  assert.equal(errors.mock.callCount(), 2);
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

test("a small saved module stays in place when fully visible", () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const oneCell = { x: 220, y: 100, width: 40, height: 47 };

  assert.deepEqual(placeArea(oneCell, [primary], primary), oneCell);
  assert.deepEqual(
    placeArea({ ...oneCell, x: -20 }, [primary], primary),
    { x: 940, y: 497, width: 40, height: 47 },
  );
});

test("window groups persist separately while preserving existing window state", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-group-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "window-state.json");
  saveWindowState(file, "main", {
    area: { x: 0, y: 0, width: 640, height: 400 },
    anchor: { x: 0, y: 0 },
  });
  saveGroupState(file, [{
    id: "main",
    members: [
      { id: "main", position: { q: 0, r: 0 } },
      { id: "toolbox", position: { q: 1, r: 0 } },
    ],
  }]);

  assert.deepEqual(loadGroupState(file), [{
    id: "main",
    members: [
      { id: "main", position: { q: 0, r: 0 } },
      { id: "toolbox", position: { q: 1, r: 0 } },
    ],
  }]);
  assert.ok(loadWindowState(file, "main", 200, 150));
});

test("saved group members retain layout and invalid layouts are rejected", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-layout-group-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, "window-state.json");
  const layout = {
    area: { x: 10, y: 20, width: 400, height: 350 },
    anchor: { x: 3, y: 4 },
    maximized: false,
  };
  saveGroupState(file, [{
    id: "main",
    members: [
      { id: "main", position: { q: 0, r: 0 }, layout: null },
      { id: "toolbox", position: { q: 1, r: 0 }, layout },
    ],
  }]);

  assert.deepEqual(loadGroupState(file)[0].members[1].layout, layout);
  t.mock.method(console, "error", () => {});
  writeFileSync(file, JSON.stringify({
    __groups: [{
      id: "main",
      members: [{ id: "toolbox", position: { q: 0, r: 0 }, layout: false }],
    }],
  }));
  assert.deepEqual(loadGroupState(file), []);
});

test("a saved group is found by any of its members and malformed layouts are rejected", () => {
  const layout = {
    area: { x: 10, y: 20, width: 400, height: 350 },
    anchor: { x: 0, y: 0 },
    maximized: false,
  };
  const groups = [{
    id: "main",
    members: [
      { id: "main", position: { q: 0, r: 0 }, layout },
      { id: "toolbox", position: { q: 1, r: 0 }, layout },
    ],
  }];

  assert.equal(getSavedGroupForMember(groups, "toolbox"), groups[0]);
  assert.equal(getSavedGroupForMember(groups, "missing"), null);
  assert.equal(validMemberLayout(layout), true);
  assert.equal(validMemberLayout({ area: { x: 0, y: 0, width: 0, height: 350 }, anchor: { x: 0, y: 0 }, maximized: false }), false);
});
