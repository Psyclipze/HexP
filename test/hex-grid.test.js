import assert from "node:assert/strict";
import test from "node:test";
import {
  AXIAL_NEIGHBOURS,
  compareHexSnaps,
  dockOffset,
  findHexSnap,
  followResize,
  gridToScreen,
  memberSides,
  resizeLayout,
  resizedLength,
  resizeRules,
  roundGridPosition,
  screenToGrid,
  SNAP_DISTANCE,
} from "../electron/hex-grid.js";
import { cornerAnchor, HEX_RADIUS, HEX_WIDTH, hexCells, hexMesh, ROW_HEIGHT } from "../ui/honeycomb.js";

test("resizing preserves a visible cell when the minimum falls between grid cells", () => {
  const minimum = { width: HEX_WIDTH, height: Math.ceil(2 * HEX_RADIUS) };
  const layout = { area: { x: 100, y: 100, width: 240, height: 240 }, anchor: { x: 0, y: 0 } };
  for (const [edges, dx, dy] of [
    [{ left: true, top: true }, 200, 200],
    [{ right: true, bottom: true }, -200, -200],
    [{ left: true, bottom: true }, 200, -200],
    [{ right: true, top: true }, -200, 200],
  ]) {
    const result = resizeLayout(layout, edges, dx, dy, minimum);
    assert.ok(hexCells(result.area.width, result.area.height, result.anchor, result.area).length,
      `lost all cells while resizing ${JSON.stringify(edges)}`);
    assert.equal(result.area.x + result.anchor.x, layout.area.x + layout.anchor.x);
    assert.equal(result.area.y + result.anchor.y, layout.area.y + layout.anchor.y);
  }
});

test("grid coordinates preserve negative positions and round trip through screen space", () => {
  for (const position of [{ q: 0, r: 0 }, { q: -3, r: 2 }, { q: 4, r: -5 }]) {
    const point = gridToScreen(position, { x: -500, y: 100 }, 1.25);
    assert.deepEqual(screenToGrid(point, { x: -500, y: 100 }, 1.25), position);
  }
  assert.deepEqual(roundGridPosition({ q: 0.49, r: -0.49 }), { q: 0, r: 0 });
});

test("all six axial neighbour directions have distinct adjacent positions", () => {
  assert.equal(AXIAL_NEIGHBOURS.length, 6);
  assert.equal(new Set(AXIAL_NEIGHBOURS.map(({ q, r }) => `${q},${r}`)).size, 6);
  for (const direction of AXIAL_NEIGHBOURS) {
    assert.equal(direction.q + direction.r >= -1 && direction.q + direction.r <= 1, true);
  }
});

test("a window snaps onto the grid at any position along any side", () => {
  const cellsAt = (x, y, width = 320, height = 240) => hexCells(width, height, undefined, { x, y });
  const target = cellsAt(0, 0, 640, 400);
  const distances = (cells) => cells.flatMap((cell) => target.map((other) =>
    Math.hypot(cell.x - other.x, cell.y - other.y)));
  for (const [side, x, y] of [
    ["left", -335, 93], ["right", 655, -57], ["top", 211, -225], ["bottom", 137, 415],
  ]) {
    const moving = cellsAt(x, y);
    const snap = findHexSnap(moving, target);
    assert.ok(snap, `${side} did not snap`);
    assert.ok(Math.hypot(snap.dx, snap.dy) <= SNAP_DISTANCE + HEX_WIDTH);
    const apart = distances(moving.map((cell) => ({ x: cell.x + snap.dx, y: cell.y + snap.dy })));
    assert.ok(Math.abs(Math.min(...apart) - HEX_WIDTH) < 0.001, `${side} does not touch without overlap`);
  }
  assert.equal(findHexSnap(cellsAt(760, 0), target), null, "too far away");
  assert.equal(findHexSnap(cellsAt(150, 90), target), null, "dropped on top of the other window");
});

test("side by side windows interlock without holes", () => {
  const target = hexCells(320, 240);
  // The second position is one where just reaching the other window would leave holes.
  for (const x of [310, 345, -345]) {
    const moving = hexCells(320, 240, undefined, { x, y: 0 });
    const snap = findHexSnap(moving, target);
    const joined = [...target, ...moving.map((cell) => ({ x: cell.x + snap.dx, y: cell.y + snap.dy }))];
    for (const y of new Set(target.map((cell) => cell.y))) {
      const row = joined.filter((cell) => Math.abs(cell.y - y) < 0.001).map((cell) => cell.x).sort((a, b) => a - b);
      for (let i = 1; i < row.length; i++) {
        assert.ok(Math.abs(row[i] - row[i - 1] - HEX_WIDTH) < 0.001, `hole or overlap when dropped at ${x}`);
      }
    }
  }
});

test("snapping near a corner stays close to the release point on every side", () => {
  const target = hexCells(320, 240);
  for (const width of [240, 280]) {
    for (const [side, x, y] of [
      ["right", 310, -110], ["left", -width + 10, -110],
      ["bottom", -110, 230], ["top", -110, -230],
    ]) {
      const moving = hexCells(width, 240, undefined, { x, y });
      const snap = findHexSnap(moving, target);
      assert.ok(snap, `${side} did not snap`);
      assert.ok(snap.distance < 25, `${side} jumped ${snap.distance}px`);
      const moved = moving.map((cell) => ({ x: cell.x + snap.dx, y: cell.y + snap.dy }));
      const distances = moved.flatMap((cell) => target.map((other) => Math.hypot(cell.x - other.x, cell.y - other.y)));
      assert.ok(Math.abs(Math.min(...distances) - HEX_WIDTH) < 0.001, `${side} overlaps or does not touch`);
    }
  }
});

test("competing snap candidates balance distance and seam holes", () => {
  assert.ok(compareHexSnaps({ distance: 12, holes: 1 }, { distance: 56, holes: 0 }) < 0);
  assert.ok(compareHexSnaps({ distance: 36, holes: 0 }, { distance: 10, holes: 3 }) < 0);
});

test("snap movement stays within the threshold plus half a tile", () => {
  const target = hexCells(320, 240);
  for (let y = -160; y <= 240; y += 10) {
    for (const x of [300, 310, 320, 330, 340, 350]) {
      const snap = findHexSnap(hexCells(240, 240, undefined, { x, y }), target);
      if (snap) assert.ok(snap.distance <= SNAP_DISTANCE + HEX_WIDTH / 2 + 1e-9);
    }
  }
});

const cellsAt = (x, y, width = 320, height = 240) => hexCells(width, height, undefined, { x, y });
const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
const shifted = (cells, { dx, dy }) => cells.map((cell) => ({ x: cell.x + dx, y: cell.y + dy }));
// How close the nearest cells of two windows are: 40 means they touch without overlapping.
const closest = (a, b) => Math.min(...a.flatMap((one) =>
  b.map((other) => Math.hypot(one.x - other.x, one.y - other.y))));
const snapped = (moving, target) => shifted(moving, findHexSnap(moving, target));
const pairs = (a, b) => a.flatMap((one) =>
  b.filter((other) => Math.hypot(one.x - other.x, one.y - other.y) < HEX_WIDTH + 1)).length;

test("a window snaps just inside the threshold and stays put just outside it", () => {
  // The target's even rows end at 620, so a window at 640 touches it.
  const target = cellsAt(0, 0, 640, 400);
  assert.ok(findHexSnap(cellsAt(640 + SNAP_DISTANCE - 1, 0), target));
  assert.equal(findHexSnap(cellsAt(640 + SNAP_DISTANCE + 1, 0), target), null);
});

test("snapped windows share tile corners along the join", () => {
  const main = cellsAt(100, 100, 400, 320);
  for (const other of [snapped(cellsAt(505, 130), main), snapped(cellsAt(130, 400), main)]) {
    const own = new Set(main);
    const across = hexMesh([...main, ...other]).corners.filter((corner) =>
      new Set(corner.tiles.map((tile) => own.has(tile.cell))).size === 2);
    assert.ok(across.length > 4, "the join has no shared corners");
    assert.ok(across.every((corner) => corner.tiles.length <= 3));
    assert.ok(across.some((corner) => corner.tiles.length === 3));
  }
});

test("a member follows the edge it lies beyond and the join stays as it was", () => {
  const before = cellsAt(100, 100, 400, 320);
  const right = snapped(cellsAt(505, 130), before);
  const bottom = snapped(cellsAt(130, 400), before);
  for (const [other, edges, rules] of [
    [right, { right: 3 }, { right: HEX_WIDTH }],
    [right, { left: 2 }, {}],
    [bottom, { bottom: 2 }, { bottom: 2 * ROW_HEIGHT }],
    [right, { right: -2 }, { right: HEX_WIDTH }],
  ]) {
    for (const [edge, count] of Object.entries(edges)) {
      const along = edge === "left" || edge === "right";
      const step = rules[edge] ?? (along ? HEX_WIDTH : 2 * ROW_HEIGHT);
      const size = resizedLength(along ? 400 : 320, count * step, 150, { step });
      const grown = size - (along ? 400 : 320);
      const anchor = { x: edge === "left" ? grown : 0, y: 0 };
      const after = hexCells(along ? size : 400, along ? 320 : size, anchor,
        { x: 100 - (edge === "left" ? grown : 0), y: 100 });
      const move = followResize(before, after, other);
      const moved = shifted(other, move);
      assert.ok(Math.abs(closest(after, moved) - HEX_WIDTH) < 0.001, `${edge} ${count}: gap or overlap`);
      assert.equal(pairs(after, moved), pairs(before, other), `${edge} ${count}: the join changed`);
    }
  }
});

test("a member left behind by a shrinking main window slides along the join", () => {
  const before = cellsAt(100, 100, 400, 520);
  const other = snapped(cellsAt(505, 420, 240, 180), before);
  const after = cellsAt(100, 100, 400, resizedLength(520, -8 * ROW_HEIGHT, 150, { step: 2 * ROW_HEIGHT }));
  const moved = shifted(other, followResize(before, after, other));
  assert.ok(Math.abs(closest(after, moved) - HEX_WIDTH) < 0.001);
});

test("a grouped edge resizes in whole steps and keeps its member on the screen", () => {
  const lead = cellsAt(100, 100, 400, 320);
  const other = snapped(cellsAt(505, 130), lead);
  const rules = resizeRules(lead, [other], { x: 0, y: 0, width: 1000, height: 1040 });
  assert.deepEqual(Object.keys(rules), ["right"]);
  assert.equal(rules.right.step, HEX_WIDTH);
  assert.equal(resizedLength(400, 19, 200, rules.right), 400);
  assert.equal(resizedLength(400, 21, 200, rules.right), 440);
  assert.equal(resizedLength(400, -1000, 200, rules.right), 200);
  const grown = resizedLength(400, 5000, 200, rules.right) - 400;
  assert.ok(Math.max(...other.map((cell) => cell.x)) + grown + HEX_WIDTH / 2 <= 1000 + 0.51);
  assert.ok(grown + HEX_WIDTH > rules.right.room, "stopped too early");
  assert.equal(resizedLength(400, 137, 200), 537);
  // Two rows at a time keep the rows' offset, whatever the fraction of a pixel.
  for (let count = -2; count <= 4; count++) {
    const height = resizedLength(320, count * 2 * ROW_HEIGHT, 150, { step: 2 * ROW_HEIGHT });
    assert.equal(new Set(cellsAt(0, 0, 400, height).map((cell) => cell.row)).size,
      new Set(cellsAt(0, 0, 400, 320).map((cell) => cell.row)).size + 2 * count);
  }
});

test("on maximizing, a member docks at its side of the screen on the main window's grid", () => {
  const lead = cellsAt(600, 300, 400, 320);
  const full = hexCells(workArea.width, workArea.height, cornerAnchor(workArea.width), workArea);
  for (const [side, x, y] of [["right", 1005, 330], ["left", 270, 330], ["top", 640, 60], ["bottom", 640, 595]]) {
    const other = snapped(cellsAt(x, y), lead);
    assert.equal(memberSides(lead, other)[side], true, `${side} not recognised`);
    const docked = shifted(other, dockOffset(lead, other, full[0], workArea));
    const xs = docked.map((cell) => cell.x);
    const ys = docked.map((cell) => cell.y);
    assert.ok(Math.min(...xs) >= 20 - 0.51 && Math.max(...xs) <= 1900 + 0.51, `${side} off screen`);
    assert.ok(Math.min(...ys) >= HEX_RADIUS - 0.51 && Math.max(...ys) <= 1040 - HEX_RADIUS + 0.51);
    const gap = { right: 1900 - Math.max(...xs), left: Math.min(...xs) - 20, top: Math.min(...ys) - HEX_RADIUS,
      bottom: 1040 - HEX_RADIUS - Math.max(...ys) }[side];
    assert.ok(gap < 2 * ROW_HEIGHT, `${side} not at the edge: ${gap}`);
    for (const cell of docked) {
      assert.ok(full.some((one) => Math.hypot(one.x - cell.x, one.y - cell.y) < 0.001), `${side} off the grid`);
    }
    if (side === "top") assert.ok(Math.max(...xs) <= 1900 - 4 * HEX_WIDTH + 0.51, "covers the buttons");
  }
});
