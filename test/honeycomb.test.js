import assert from "node:assert/strict";
import test from "node:test";
import {
  cellShape, cornerAnchor, HEX_RADIUS, HEX_WIDTH, HOVER_DEPTH, hexCells, hexHoverDepth, hexMesh, notched,
} from "../ui/honeycomb.js";

const shapeOf = (width, height) => cellShape(hexCells(width, height), -1, height);

test("tile corners are shared with touching neighbours but not distant tiles", () => {
  const cells = hexCells(240, 180);
  const { tiles, corners } = hexMesh(cells);
  assert.equal(tiles.length, cells.length);
  const shared = corners.find((corner) => corner.tiles.length === 3);
  assert.ok(shared, "expected a three-tile junction");
  assert.ok(shared.tiles.every((tile) => tile.corners.includes(shared)));
  assert.ok(tiles.some((tile) => !tile.corners.includes(shared)));
  assert.ok(corners.some((corner) => corner.tiles.length === 1), "expected an outside corner");
});

test("shared corners stay connected with a shifted grid", () => {
  const cells = hexCells(240, 180, { x: 13, y: 29 }, { x: 71, y: 53 });
  const { corners } = hexMesh(cells);
  assert.ok(corners.some((corner) => corner.tiles.length === 3));
  assert.ok(corners.every((corner) => corner.tiles.length <= 3));
});

test("hover presses shared corners locally while keeping the outside silhouette fixed", () => {
  const { corners } = hexMesh(hexCells(240, 180));
  const shared = corners.find((corner) => corner.tiles.length === 3);
  const boundary = corners.find((corner) => corner.tiles.length < 3);
  assert.equal(hexHoverDepth(shared, shared), HOVER_DEPTH);
  const nearby = hexHoverDepth(shared, { x: shared.x + HEX_WIDTH / 2, y: shared.y });
  assert.ok(nearby > 0 && nearby < HOVER_DEPTH);
  assert.equal(hexHoverDepth(shared, { x: shared.x + HEX_WIDTH * 2, y: shared.y }), 0);
  assert.equal(hexHoverDepth(boundary, boundary), 0);
});

test("a ring can press corners shared by two tiles while keeping its outer corners fixed", () => {
  const { corners } = hexMesh([{ x: 100, y: 100 }, { x: 140, y: 100 }]);
  const shared = corners.find((corner) => corner.tiles.length === 2);
  const outside = corners.find((corner) => corner.tiles.length === 1);
  assert.equal(hexHoverDepth(shared, shared, 2), HOVER_DEPTH);
  assert.equal(hexHoverDepth(outside, outside, 2), 0);
});

test("a maximized honeycomb covers the rectangle, with a whole cell in the top-right corner", () => {
  for (const [width, height] of [[1920, 1040], [3440, 1392], [215, 160]]) {
    const cells = hexCells(width, height, cornerAnchor(width), undefined, true);
    const covered = (x, y) => cells.some((cell) => {
      const dx = Math.abs(x - cell.x);
      return dx <= HEX_WIDTH / 2 && Math.abs(y - cell.y) <= HEX_RADIUS - dx / Math.sqrt(3) + 0.001;
    });
    for (let x = 0; x <= width; x += 5) {
      for (const y of [0, 1, height - 1, height]) assert.ok(covered(x, y), `gap at ${x},${y} of ${width}x${height}`);
    }
    for (let y = 0; y <= height; y += 5) {
      for (const x of [0, width]) assert.ok(covered(x, y), `gap at ${x},${y} of ${width}x${height}`);
    }
    assert.ok(hexCells(width, height, cornerAnchor(width)).some((cell) =>
      Math.abs(cell.x + HEX_WIDTH / 2 - width) < 0.01 && Math.abs(cell.y - HEX_RADIUS) < 0.01));
  }
});

test("the window shape has no holes where rows of cells interlock", () => {
  const rects = shapeOf(640, 400);
  for (const cell of hexCells(640, 400)) {
    const x = Math.round(cell.x);
    const y = Math.floor(cell.y);
    for (let offset = -10; offset <= 10; offset++) {
      assert.ok(rects.some((rect) => rect.y === y + offset && x >= rect.x && x < rect.x + rect.width),
        `missing pixel ${x},${y + offset}`);
    }
  }
  // Between two neighbouring cells in the band shared with the next row.
  const [first, second] = hexCells(640, 400);
  const x = Math.round((first.x + second.x) / 2);
  const y = Math.floor(first.y + 17);
  assert.ok(rects.some((rect) => rect.y === y && x >= rect.x && x < rect.x + rect.width));
});

test("the window shape leaves room for the outer half of the outline", () => {
  const rects = shapeOf(640, 400);
  const covers = (x, y) => rects.some((rect) => rect.y === y && x >= rect.x && x < rect.x + rect.width);
  const [first] = hexCells(640, 400);
  assert.ok(covers(Math.floor(first.x - 20) - 1, Math.floor(first.y)), "left side is clipped");
  assert.ok(covers(Math.floor(first.x), Math.round(first.y - 23.1) - 1), "top tip is clipped");
});

test("cells stay put on screen when the left or top edge is dragged", () => {
  // Growing by 30 px to the left and 50 px upwards moves the anchor by the same amounts.
  const after = hexCells(670, 450, { x: 30, y: 50 });
  for (const cell of hexCells(640, 400)) {
    assert.ok(after.some(({ x, y }) => Math.abs(x - cell.x - 30) < 0.01 && Math.abs(y - cell.y - 50) < 0.01));
  }
  assert.ok(after.some(({ y }) => y < 50), "no row was added above");
});

test("the window region is never a plain rectangle", () => {
  const rects = notched([{ x: 0, y: 0, width: 100, height: 50 }], 99, 49);
  assert.ok(rects.length > 1);
  const covers = (x, y) => rects.filter((rect) =>
    x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height).length;
  for (let y = 0; y < 50; y++) {
    for (let x = 0; x < 100; x++) assert.equal(covers(x, y), x === 99 && y === 49 ? 0 : 1, `pixel ${x},${y}`);
  }
  const apart = [{ x: 0, y: 0, width: 10, height: 10 }];
  assert.deepEqual(notched(apart, 50, 50), apart);
});
