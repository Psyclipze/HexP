import assert from "node:assert/strict";
import test from "node:test";
import {
  attachModule, formationCells, formationShape, maximizeFormation, moveFormation, pageModules,
  resizeFormation, restoreForDrag,
} from "../electron/formation.js";
import { cornerAnchor, HEX_WIDTH, hexCells } from "../ui/honeycomb.js";

const workArea = { x: 0, y: 0, width: 1600, height: 900 };
const minimum = { width: 200, height: 150 };
const main = { id: "main", area: { x: 200, y: 150, width: 640, height: 400 }, anchor: { x: 0, y: 0 } };
const pair = () => attachModule([main], { id: "toolbox", width: 400, height: 320 });
const cellsOf = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area);
// The distance between the closest cells of the two modules, and how many pairs of cells touch.
const join = ([a, b]) => {
  const distances = cellsOf(a).flatMap((one) => cellsOf(b).map((other) => Math.hypot(one.x - other.x, one.y - other.y)));
  return {
    closest: Math.round(Math.min(...distances) * 100) / 100,
    contacts: distances.filter((distance) => distance < HEX_WIDTH + 1).length,
  };
};
const covers = (rects, x, y) => rects.some((rect) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height);

test("an attached module lies on the lead module's grid, level with its top, without overlap", () => {
  const modules = pair();
  const { closest, contacts } = join(modules);
  assert.equal(closest, HEX_WIDTH);
  assert.ok(contacts > 5, `only ${contacts} contacts`);
  assert.equal(cellsOf(modules[1])[0].y, cellsOf(modules[0])[0].y);
});

test("one shape covers every module and the join, and nothing further out", () => {
  const modules = pageModules(pair(), workArea, false);
  const cells = formationCells(modules);
  const shape = formationShape(modules, cells, workArea.width);
  for (const cell of cells) assert.ok(covers(shape, Math.floor(cell.x), Math.floor(cell.y)));
  const [, toolbox] = modules;
  // The row through the toolbox's second row of cells runs unbroken from main into the toolbox.
  const y = toolbox.offset.y + 54;
  assert.equal(shape.filter((rect) => rect.y === y).length, 1, "a gap at the join");
  assert.ok(!covers(shape, main.area.x - 10, y));
  assert.ok(!covers(shape, toolbox.offset.x + toolbox.width + 10, y));
  // Below the shorter toolbox, beside main, clicks fall through.
  assert.ok(!covers(shape, toolbox.offset.x + 100, main.area.y + main.area.height - 10));
});

test("moving keeps every module on the shared grid, also by fractions of a pixel", () => {
  const before = pair();
  const moved = moveFormation(before, 13.4, -7.25);
  assert.deepEqual(join(moved), join(before));
  for (const [index, module] of moved.entries()) {
    assert.ok(Math.abs(cellsOf(module)[0].x - cellsOf(before[index])[0].x - 13.4) < 1e-9);
    assert.ok(Number.isInteger(module.area.x) && Number.isInteger(module.area.y));
  }
});

test("resizing the formation resizes the lead module and keeps the other module and the join", () => {
  const before = pair();
  for (const [edges, dx, dy] of [[{ right: true }, 130, 0], [{ left: true }, -70, 0],
    [{ top: true }, 0, -140], [{ bottom: true, right: true }, 75, 80]]) {
    const [lead, toolbox] = resizeFormation(before, edges, dx, dy, minimum, workArea);
    assert.notDeepEqual(lead.area, before[0].area);
    assert.deepEqual([toolbox.area.width, toolbox.area.height], [400, 320]);
    // Main growing past the toolbox can add touching cells, but the join must not open or overlap.
    const after = join([lead, toolbox]);
    assert.equal(after.closest, HEX_WIDTH, JSON.stringify(edges));
    assert.ok(after.contacts >= join(before).contacts, JSON.stringify(edges));
  }
});

test("maximized, the modules fill the work area exactly without overlapping", () => {
  const maximized = maximizeFormation(pair(), workArea);
  const cells = formationCells(pageModules(maximized, workArea, true));
  const everywhere = hexCells(workArea.width, workArea.height, cornerAnchor(workArea.width), workArea, true);
  const key = ({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`;
  assert.deepEqual(cells.map(key).sort(), everywhere.map(key).sort());
});

test("a single detached module is marked maximized for its own restore control", () => {
  const [module] = pageModules([{
    id: "toolbox",
    area: { ...workArea },
    anchor: cornerAnchor(workArea.width),
  }], workArea, true);
  assert.equal(module.maximized, true);
});

test("a formation without main can resize and maximize its first module", () => {
  const modules = pair().map((module, index) => ({
    ...module,
    id: index === 0 ? "toolbox" : "placeholder-1",
  }));
  const resized = resizeFormation(modules, { right: true }, 80, 0, minimum, workArea);
  assert.notDeepEqual(resized[0].area, modules[0].area);
  assert.equal(join(resized).closest, HEX_WIDTH);

  const maximized = maximizeFormation(modules, workArea);
  const page = pageModules(maximized, workArea, true);
  assert.equal(page[0].maximized, true);
  assert.equal(page[1].maximized, false);
  const key = ({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`;
  const cells = formationCells(page).map(key).sort();
  const full = hexCells(workArea.width, workArea.height, cornerAnchor(workArea.width), workArea, true).map(key).sort();
  assert.deepEqual(cells, full);
  const restored = restoreForDrag(modules, maximized, "toolbox", { x: 1200, y: 90 });
  assert.equal(join(restored).closest, HEX_WIDTH);
});

test("dragging a maximized secondary module restores the formation around where it is docked", () => {
  const original = pair().map((module) => ({
    ...module,
    content: { text: module.id },
  }));
  const maximized = maximizeFormation(original, workArea);
  const restored = restoreForDrag(original, maximized, "toolbox", { x: 1500, y: 100 });
  assert.deepEqual(restored.map((module) => module.id), ["main", "toolbox"]);
  assert.equal(restored[1].content.text, "toolbox");
  assert.deepEqual(restored[1].area, { ...original[1].area, x: maximized[1].area.x, y: maximized[1].area.y });
  assert.deepEqual(join(restored), join(original));
});

test("dragging the maximized main module keeps the grabbed spot under the cursor", () => {
  const original = pair();
  const maximized = maximizeFormation(original, workArea);
  const [lead] = restoreForDrag(original, maximized, "main", { x: 1200, y: 90 });
  assert.deepEqual(lead.area, { x: 1200 - 480, y: 90 - 40, width: 640, height: 400 });
  assert.deepEqual(join(restoreForDrag(original, maximized, "main", { x: 1200, y: 90 })), join(original));
});
