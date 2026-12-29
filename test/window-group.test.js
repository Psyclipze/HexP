import assert from "node:assert/strict";
import test from "node:test";
import {
  AXIAL_NEIGHBOURS,
  createWindowGroupModel,
  findHexSnap,
  gridToScreen,
  roundGridPosition,
  screenToGrid,
  SNAP_DISTANCE,
} from "../electron/window-group.js";
import { HEX_WIDTH, hexCells } from "../ui/honeycomb.js";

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

test("group membership, layout ownership, moves and detach preserve identity", () => {
  const model = createWindowGroupModel();
  model.createGroup("main-toolbox");
  model.addMember("main-toolbox", {
    id: "main",
    position: { q: 0, r: 0 },
    layout: { area: { x: 10, y: 20, width: 640, height: 400 }, anchor: { x: 0, y: 0 } },
    owner: "browser",
  });
  model.addMember("main-toolbox", {
    id: "toolbox",
    position: { q: 1, r: 0 },
    layout: { area: { x: 650, y: 20, width: 400, height: 350 }, anchor: { x: 0, y: 0 } },
  });

  assert.deepEqual(model.getGroup("main-toolbox"), {
    id: "main-toolbox",
    memberIds: ["main", "toolbox"],
  });
  assert.equal(model.getMember("toolbox").owner, "toolbox");
  assert.equal(model.moveMember("toolbox", { q: 2, r: -1 }).id, "toolbox");
  model.setMemberLayout("main", { area: { x: -100, y: 20, width: 700, height: 420 }, anchor: { x: 3, y: 4 } });
  assert.deepEqual(model.getMember("main").layout.anchor, { x: 3, y: 4 });

  assert.throws(() => model.moveMember("main", { q: 2, r: -1 }), /occupied/i);
  model.moveGroup("main-toolbox", { q: -1, r: 1 });
  assert.deepEqual(model.getMember("main").position, { q: -1, r: 1 });

  const detached = model.detachMember("toolbox");
  assert.equal(detached.groupId, null);
  assert.equal(model.getMember("toolbox").id, "toolbox");
  assert.equal(model.removeMember("main"), true);
  assert.equal(model.getMember("main"), null);
});

test("a close or separation removes only the selected member", () => {
  const model = createWindowGroupModel();
  model.createGroup("g");
  model.addMember("g", { id: "main", position: { q: 0, r: 0 } });
  model.addMember("g", { id: "toolbox", position: { q: 1, r: 0 } });
  model.detachMember("toolbox");
  assert.deepEqual(model.getGroup("g").memberIds, ["main"]);
  assert.ok(model.getMember("toolbox"));
  model.removeMember("main");
  assert.deepEqual(model.getGroup("g").memberIds, []);
  assert.equal(model.getMember("toolbox").groupId, null);
});

test("a detached member can deliberately rejoin without changing identity", () => {
  const model = createWindowGroupModel();
  model.createGroup("g");
  model.addMember("g", { id: "toolbox", position: { q: 1, r: 0 } });
  model.detachMember("toolbox");
  model.addMember("g", { id: "toolbox", position: { q: 0, r: 1 } });
  assert.equal(model.getMember("toolbox").id, "toolbox");
  assert.equal(model.getMember("toolbox").groupId, "g");
  assert.deepEqual(model.getMember("toolbox").position, { q: 0, r: 1 });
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
