// Shared by the main process (window shape and blur) and the page (cell outlines), so they always line up.
export const HEX_WIDTH = 40;
export const HEX_RADIUS = HEX_WIDTH / Math.sqrt(3);
export const ROW_HEIGHT = HEX_RADIUS * 1.5;
export const HOVER_DEPTH = 4;
export const HEX_FIT_SLACK = 0.51;
const HOVER_RADIUS = HEX_WIDTH * 1.5;

export function gridToScreen(position, origin = { x: 0, y: 0 }, scale = 1) {
  if (!position || !Number.isFinite(position.q) || !Number.isFinite(position.r)) {
    throw new TypeError("Grid positions require finite q and r coordinates");
  }
  if (!Number.isFinite(scale) || scale <= 0) throw new TypeError("Scale must be positive");
  return {
    x: origin.x + (HEX_WIDTH * (position.q + position.r / 2)) * scale,
    y: origin.y + (ROW_HEIGHT * position.r) * scale,
  };
}

export function screenToGrid(point, origin = { x: 0, y: 0 }, scale = 1) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new TypeError("Screen positions require finite x and y coordinates");
  }
  if (!Number.isFinite(scale) || scale <= 0) throw new TypeError("Scale must be positive");
  const r = (point.y - origin.y) / (ROW_HEIGHT * scale);
  const q = (point.x - origin.x) / (HEX_WIDTH * scale) - r / 2;
  return roundGridPosition({ q, r });
}

export function roundGridPosition(position) {
  if (!position || !Number.isFinite(position.q) || !Number.isFinite(position.r)) {
    throw new TypeError("Grid positions require finite q and r coordinates");
  }
  let q = Math.round(position.q);
  let r = Math.round(position.r);
  let s = Math.round(-position.q - position.r);
  const qDiff = Math.abs(q - position.q);
  const rDiff = Math.abs(r - position.r);
  const sDiff = Math.abs(s - (-position.q - position.r));
  if (qDiff > rDiff && qDiff > sDiff) q = -r - s;
  else if (rDiff > sDiff) r = -q - s;
  return { q: Object.is(q, -0) ? 0 : q, r: Object.is(r, -0) ? 0 : r };
}

// Pointy-top hexagons of an endless grid that fit inside the area, or with `partial` all that reach into it.
// The anchor is where the grid starts, relative to the area, so resizing can keep existing cells still while
// adding or removing others. The offset is where the area itself sits.
export function hexCells(width, height, anchor = { x: 0, y: 0 }, offset = { x: 0, y: 0 }, partial = false) {
  const cells = [];
  // Snapped windows have anchors between pixels, so cells may stick out by half a pixel.
  const slack = HEX_FIT_SLACK;
  const size = HEX_RADIUS * 2;
  // How far a cell may stick out of the area.
  const overX = partial ? HEX_WIDTH - 2 * slack : 0;
  const overY = partial ? size - 2 * slack : 0;
  for (let row = Math.ceil((-anchor.y - overY - slack) / ROW_HEIGHT);
    anchor.y + row * ROW_HEIGHT + size <= height + overY + slack; row++) {
    const start = anchor.x + Math.abs(row % 2) * HEX_WIDTH / 2;
    for (let column = Math.ceil((-start - overX - slack) / HEX_WIDTH);
      start + (column + 1) * HEX_WIDTH <= width + overX + slack; column++) {
      cells.push({
        row,
        x: offset.x + start + (column + 0.5) * HEX_WIDTH,
        y: offset.y + anchor.y + row * ROW_HEIGHT + HEX_RADIUS,
      });
    }
  }
  return cells;
}

// The cells a module shows. Maximized, it also takes those cut off at its edges and leaves the taken
// ones, which belong to other modules, free.
export function moduleCells({ width, height, anchor, offset, maximized }, taken = [], partial = maximized) {
  const cells = hexCells(width, height, anchor, offset, partial);
  if (!maximized) return cells;
  return cells.filter((cell) => !taken.some((other) => Math.hypot(other.x - cell.x, other.y - cell.y) < HEX_RADIUS));
}

// The anchor that puts a whole cell exactly in the top-right corner.
export function cornerAnchor(width) {
  return { x: width % HEX_WIDTH, y: 0 };
}

// Six [x, y] corners, clockwise from the top.
export function hexCorners({ x, y }) {
  const w = HEX_WIDTH / 2;
  const r = HEX_RADIUS;
  return [[x, y - r], [x + w, y - r / 2], [x + w, y + r / 2], [x, y + r], [x - w, y + r / 2], [x - w, y - r / 2]];
}

// Adjacent tiles share the same corner objects, including at a three-tile junction.
export function hexMesh(cells) {
  const corners = new Map();
  const tiles = cells.map((cell) => {
    const tile = { cell, corners: [] };
    tile.corners = hexCorners(cell).map(([x, y]) => {
      const key = `${x.toFixed(3)},${y.toFixed(3)}`;
      if (!corners.has(key)) corners.set(key, { x, y, tiles: [] });
      const corner = corners.get(key);
      corner.tiles.push(tile);
      return corner;
    });
    return tile;
  });
  return { tiles, corners: [...corners.values()] };
}

export function hexHoverDepth(corner, point, minimumTiles = 3) {
  // The outside corners must stay aligned with the window shape and blur.
  if (corner.tiles.length < minimumTiles) return 0;
  const dx = corner.x - point.x;
  const dy = corner.y - point.y;
  if (Math.abs(dx) >= HOVER_RADIUS || Math.abs(dy) >= HOVER_RADIUS) return 0;
  const distance = Math.hypot(dx, dy);
  return distance < HOVER_RADIUS ? HOVER_DEPTH * (1 + Math.cos(Math.PI * distance / HOVER_RADIUS)) / 2 : 0;
}

// Chromium browsers behind the app take a window with a plain rectangular region as opaque and stop
// painting, so one pixel is left out to keep the region from ever being one.
export function notched(rects, x, y) {
  return rects.flatMap((rect) => {
    if (x < rect.x || x >= rect.x + rect.width || y < rect.y || y >= rect.y + rect.height) return [rect];
    return [
      { x: rect.x, y: rect.y, width: rect.width, height: y - rect.y },
      { x: rect.x, y, width: x - rect.x, height: 1 },
      { x: x + 1, y, width: rect.x + rect.width - x - 1, height: 1 },
      { x: rect.x, y: y + 1, width: rect.width, height: rect.y + rect.height - y - 1 },
    ].filter((part) => part.width > 0 && part.height > 0);
  });
}

// One-pixel-high rectangles covering the union of the cells between the two pixel rows, with a pixel to
// spare on either side so the outer half of the outline is not clipped off.
export function cellShape(cells, first, last) {
  const shape = [];
  for (let y = first; y <= last; y++) {
    const covered = [];
    for (const cell of cells) {
      // Measured from the nearest of this pixel row and its neighbours.
      const dy = Math.max(0, Math.abs(y + 0.5 - cell.y) - 1);
      if (dy >= HEX_RADIUS) continue;
      const half = Math.min(HEX_WIDTH / 2, (HEX_RADIUS - dy) * Math.sqrt(3));
      covered.push({ from: Math.floor(cell.x - half) - 1, to: Math.ceil(cell.x + half) + 1 });
    }
    // Two rows of cells overlap in places, so sort before merging.
    const spans = [];
    for (const span of covered.sort((a, b) => a.from - b.from)) {
      const last = spans.at(-1);
      if (last && span.from <= last.to) last.to = Math.max(last.to, span.to);
      else spans.push(span);
    }
    for (const { from, to } of spans) shape.push({ x: from, y, width: to - from, height: 1 });
  }
  return shape;
}
