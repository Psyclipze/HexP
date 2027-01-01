import { app, screen } from "electron";
import { createRequire } from "node:module";
import path from "node:path";
import {
  cellShape, cornerAnchor, HEX_RADIUS, HEX_WIDTH, hexCells, hexCorners, hexShape, notched,
} from "../ui/honeycomb.js";
import { loadWindowState, placeArea, saveWindowState } from "./window-state.js";
import { resizedLength } from "./window-group.js";
import { applyPreview } from "./window-preview.js";

const native = createRequire(import.meta.url)("../build/Release/hex_blur.node");
const START_WIDTH = 1000;
const START_HEIGHT = 700;
const MIN_WIDTH = 200;
const MIN_HEIGHT = 150;

// Shows the honeycomb, blurs what is behind its cells and handles moving and resizing.
// The window itself always covers the screen's work area, because changing a see-through window's
// bounds flickers. Only the honeycomb inside it moves and resizes; the rest is invisible and click-through.
// The name is what the window's position and size are remembered under.
// onChange is called when the cells have been redrawn or the window is minimized or restored, so that
// a group can bring its shared blur up to date.
// getFormation returns the cells of the other group members, in screen coordinates, and whether the
// group fills the screen. A maximized window leaves room for those cells.
export function applyHoneycomb(window, name, defaultSize = { width: START_WIDTH, height: START_HEIGHT },
  onChange = () => {}, getFormation = () => ({ neighbours: [], maximized: false })) {
  const handle = window.getNativeWindowHandle();
  const { webContents } = window;
  const stateFile = path.join(app.getPath("userData"), "window-state.json");
  const saved = loadWindowState(stateFile, name, MIN_WIDTH, MIN_HEIGHT);
  // The honeycomb's rectangle in screen coordinates.
  let area = placeArea(saved?.area, screen.getAllDisplays().map((display) => display.workArea),
    screen.getPrimaryDisplay().workArea, defaultSize);
  let anchor = saved?.anchor ?? { x: 0, y: 0 };
  // The area and anchor to go back to, while maximized.
  let restore = null;
  let drag = null;
  let blurPoints = null;
  let shape = [];
  // The blur points and shape of the cells that the page has drawn.
  let drawn = null;
  // The windows whose blur this one draws, and whether another one draws this window's.
  let borrowed = [];
  let lent = false;
  // The part of the window the honeycomb takes up, shown as its taskbar thumbnail.
  let honeycombRect = null;
  const preview = applyPreview(window, native, () => honeycombRect);

  // Windows' own maximize would do nothing, as the window already covers the work area.
  // Maximized, the cells are cut off at the edges so that they fill the whole rectangle.
  const fillDisplay = () => {
    area = { ...screen.getDisplayMatching(area).workArea };
    anchor = cornerAnchor(area.width);
  };
  const maximize = () => {
    restore = { area, anchor };
    fillDisplay();
  };
  const save = () => saveWindowState(stateFile, name,
    { ...(restore ?? { area, anchor }), maximized: restore !== null });


  // The other members' cells are passed on in window coordinates.
  const formation = () => {
    const bounds = window.getBounds();
    const { neighbours, maximized } = getFormation();
    return {
      neighbours: neighbours.map(({ x, y }) => ({ x: x - bounds.x, y: y - bounds.y })),
      formationMaximized: maximized,
    };
  };
  const layout = () => {
    const bounds = window.getBounds();
    return {
      width: area.width,
      height: area.height,
      anchor,
      offset: { x: area.x - bounds.x, y: area.y - bounds.y },
      maximized: restore !== null,
      ...formation(),
    };
  };
  // The shape limits where clicks land and also what is blurred. While dragging it stays open, so it
  // cannot clip a honeycomb that the page has not redrawn yet.
  const applyShape = () => {
    const { width, height } = window.getBounds();
    const rects = drag
      ? [{ x: 0, y: 0, width, height }]
      : [...shape, ...borrowed.flatMap((other) => other.getDrawn()?.shape ?? [])];
    window.setShape(notched(rects, width - 1, height - 1));
  };
  const drawBlur = () => {
    if (!drawn) return;
    const parts = lent ? [] : [drawn, ...borrowed.map((other) => other.getDrawn()).filter(Boolean)];
    native.update(handle, Float32Array.from(parts.flatMap((part) => [...part.points])), 6);
  };
  const update = () => {
    const { width, height, offset, maximized, neighbours } = layout();
    const bounds = window.getBounds();
    const scale = screen.getDisplayMatching(bounds).scaleFactor;
    const taken = maximized ? neighbours : [];
    const cells = hexCells(width, height, anchor, offset, maximized)
      .filter((cell) => !taken.some((other) => Math.hypot(other.x - cell.x, other.y - cell.y) < HEX_RADIUS));
    const points = cells.flatMap((cell) => hexCorners(cell).flat());
    blurPoints = Float32Array.from(points, (value) => value * scale);
    const whole = { ...offset, width, height };
    if (!maximized) shape = hexShape(width, height, anchor, offset);
    else if (!taken.length) shape = [whole];
    else {
      // Cut-off cells reach past the area.
      shape = cellShape(cells, whole.y, whole.y + height - 1).map((rect) => {
        const x = Math.max(rect.x, whole.x);
        return { ...rect, x, width: Math.min(rect.x + rect.width, whole.x + width) - x };
      }).filter((rect) => rect.width > 0);
    }
    applyShape();
    if (!drag && cells.length) {
      const xs = cells.map((cell) => cell.x);
      const ys = cells.map((cell) => cell.y);
      const x = Math.max(0, maximized ? whole.x : Math.floor(Math.min(...xs) - HEX_WIDTH / 2));
      const y = Math.max(0, maximized ? whole.y : Math.floor(Math.min(...ys) - HEX_RADIUS));
      const right = maximized ? whole.x + width : Math.ceil(Math.max(...xs) + HEX_WIDTH / 2);
      const bottom = maximized ? whole.y + height : Math.ceil(Math.max(...ys) + HEX_RADIUS);
      honeycombRect = { x, y, width: Math.min(bounds.width, right) - x, height: Math.min(bounds.height, bottom) - y };
    }
    webContents.send("honeycomb-layout", layout());
  };
  const coverDisplay = (display) => {
    const bounds = window.getBounds();
    if (["x", "y", "width", "height"].every((key) => bounds[key] === display.workArea[key])) return;
    window.setBounds(display.workArea);
  };
  const onDisplayChange = () => {
    if (restore) fillDisplay();
    coverDisplay(screen.getDisplayMatching(area));
    update();
  };

  // Moves the cells by any distance. The area stays in whole pixels and the anchor takes up the rest.
  const shift = (dx, dy) => {
    const place = (position, start, delta) => {
      const origin = position + start + delta;
      const next = Math.round(origin - Math.round(start));
      return [next, origin - next];
    };
    const [x, anchorX] = place(area.x, anchor.x, dx);
    const [y, anchorY] = place(area.y, anchor.y, dy);
    area = { ...area, x, y };
    anchor = { x: anchorX, y: anchorY };
    coverDisplay(screen.getDisplayMatching(area));
    update();
  };
  const applyLayout = (savedLayout) => {
    if (!savedLayout) return false;
    const workAreas = screen.getAllDisplays().map((display) => display.workArea);
    const primary = screen.getPrimaryDisplay().workArea;
    area = placeArea(savedLayout.area, workAreas, primary, defaultSize);
    anchor = savedLayout.anchor ?? { x: 0, y: 0 };
    restore = savedLayout.maximized ? { area, anchor } : null;
    if (savedLayout.maximized) fillDisplay();
    coverDisplay(screen.getDisplayMatching(area));
    update();
    save();
    onChange();
    return true;
  };
  const moveTo = (next) => {
    if (!next || ![next.x, next.y].every(Number.isFinite)) return;
    shift(next.x - area.x, next.y - area.y);
  };

  const toggleMaximize = () => {
    if (restore) {
      ({ area, anchor } = restore);
      restore = null;
    } else {
      maximize();
    }
    coverDisplay(screen.getDisplayMatching(area));
    update();
    save();
  };

  // Windows cannot resize see-through windows itself, so follow the cursor here. The rules limit how
  // the edges of a grouped window move.
  const startDrag = (edges, rules = {}) => {
    drag = { edges, rules, cursor: screen.getCursorScreenPoint(), area, anchor };
    update();
  };
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    update();
    // Saved right away, because stopping the app from VS Code does not close the window first.
    save();
  };
  const moveDrag = () => {
    if (!drag) return;
    const point = screen.getCursorScreenPoint();
    if (restore) {
      if (point.x === drag.cursor.x && point.y === drag.cursor.y) return;
      // Dragging a maximized window away restores its size, with the grabbed spot still under the cursor.
      if (!Object.values(drag.edges).some(Boolean)) {
        const { width, height } = restore.area;
        const x = Math.round(drag.cursor.x - (drag.cursor.x - drag.area.x) / drag.area.width * width);
        const y = Math.round(drag.cursor.y - (drag.cursor.y - drag.area.y) / drag.area.height * height);
        anchor = restore.anchor;
        drag = { ...drag, area: { x, y, width, height }, anchor };
      }
      restore = null;
    }
    const display = screen.getDisplayNearestPoint(point);
    coverDisplay(display);
    // Keeping the grabbed spot on screen means the honeycomb can always be grabbed again.
    const { workArea } = display;
    const dx = Math.min(workArea.x + workArea.width - 1, Math.max(workArea.x, point.x)) - drag.cursor.x;
    const dy = Math.min(workArea.y + workArea.height - 1, Math.max(workArea.y, point.y)) - drag.cursor.y;
    const { left, right, top, bottom } = drag.edges;
    let { x, y, width, height } = drag.area;
    if (!left && !right && !top && !bottom) {
      area = { x: x + dx, y: y + dy, width, height };
      update();
      return;
    }
    const { rules } = drag;
    if (right) width = resizedLength(width, dx, MIN_WIDTH, rules.right);
    if (bottom) height = resizedLength(height, dy, MIN_HEIGHT, rules.bottom);
    if (left) {
      const next = resizedLength(width, -dx, MIN_WIDTH, rules.left);
      x += width - next;
      width = next;
    }
    if (top) {
      const next = resizedLength(height, -dy, MIN_HEIGHT, rules.top);
      y += height - next;
      height = next;
    }
    // Moving the left or top edge must not drag the cells along with it.
    anchor = {
      x: drag.anchor.x - (x - drag.area.x),
      y: drag.anchor.y - (y - drag.area.y),
    };
    area = { x, y, width, height };
    update();
  };

  const controller = {
    raise: () => window.moveTop(),
    minimize: () => window.minimize(),
    restore: () => window.restore(),
    isMinimized: () => window.isMinimized(),
    getArea: () => ({ ...area }),
    // While maximized, the area and anchor are the ones to go back to.
    getLayout: () => {
      const saved = restore ?? { area, anchor };
      return { area: { ...saved.area }, anchor: { ...saved.anchor }, maximized: restore !== null };
    },
    applyLayout,
    moveTo,
    // The whole cells, in screen coordinates.
    getCells: () => hexCells(area.width, area.height, anchor, area),
    isMaximized: () => restore !== null,
    toggleMaximize,
    startDrag,
    moveDrag,
    endDrag,
    redraw: update,
    refreshFormation: () => webContents.send("honeycomb-formation", formation()),
    shift,
    save,
    handle,
    getBounds: () => window.getBounds(),
    getDrawn: () => drawn,
    canShare: () => !window.isMinimized(),
    share: (others, isLent) => {
      borrowed = others;
      lent = isLent;
      applyShape();
      drawBlur();
      native.keepBelow(handle, borrowed.map((other) => other.handle));
    },
  };

  if (saved?.maximized) maximize();
  coverDisplay(screen.getDisplayMatching(area));
  update();
  screen.on("display-metrics-changed", onDisplayChange);
  window.on("closed", () => {
    screen.removeListener("display-metrics-changed", onDisplayChange);
    native.remove(handle);
  });
  webContents.ipc.handle("honeycomb-layout", layout);
  // The blur follows once the page is about to show the same cells, so they move together.
  webContents.ipc.on("honeycomb-drawn", () => {
    drawn = { points: blurPoints, shape };
    drawBlur();
    onChange();
    if (!drag) preview.refresh();
  });
  window.on("minimize", onChange);
  window.on("restore", onChange);
  return controller;
}
