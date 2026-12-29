import { app, screen } from "electron";
import { createRequire } from "node:module";
import path from "node:path";
import { cornerAnchor, HEX_RADIUS, HEX_WIDTH, hexCells, hexCorners, hexShape } from "../ui/honeycomb.js";
import { loadWindowState, placeArea, saveWindowState } from "./window-state.js";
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
export function applyHoneycomb(window, name, defaultSize = { width: START_WIDTH, height: START_HEIGHT }) {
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

  const layout = () => {
    const bounds = window.getBounds();
    return {
      width: area.width,
      height: area.height,
      anchor,
      offset: { x: area.x - bounds.x, y: area.y - bounds.y },
      maximized: restore !== null,
    };
  };
  const update = () => {
    const { width, height, offset, maximized } = layout();
    const bounds = window.getBounds();
    const scale = screen.getDisplayMatching(bounds).scaleFactor;
    const cells = hexCells(width, height, anchor, offset, maximized);
    const points = cells.flatMap((cell) => hexCorners(cell).flat());
    blurPoints = Float32Array.from(points, (value) => value * scale);
    const whole = { ...offset, width, height };
    // The shape only limits where clicks land. While dragging it stays open, so it cannot clip a
    // honeycomb that the page has not redrawn yet.
    window.setShape(drag
      ? [{ x: 0, y: 0, width: bounds.width, height: bounds.height }]
      : maximized ? [whole] : hexShape(width, height, anchor, offset));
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
    native.update(handle, blurPoints, 6);
    if (!drag) preview.refresh();
  });
  webContents.ipc.on("toggle-maximize", () => {
    if (restore) {
      ({ area, anchor } = restore);
      restore = null;
    } else {
      maximize();
    }
    coverDisplay(screen.getDisplayMatching(area));
    update();
    save();
  });

  // Windows cannot resize see-through windows itself, so follow the cursor here.
  webContents.ipc.on("drag-start", (_event, edges) => {
    drag = { edges, cursor: screen.getCursorScreenPoint(), area, anchor };
    update();
  });
  webContents.ipc.on("drag-end", () => {
    if (!drag) return;
    drag = null;
    update();
    // Saved right away, because stopping the app from VS Code does not close the window first.
    save();
  });
  webContents.ipc.on("drag-move", () => {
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
    if (right) width = Math.max(MIN_WIDTH, width + dx);
    if (bottom) height = Math.max(MIN_HEIGHT, height + dy);
    if (left) {
      const next = Math.max(MIN_WIDTH, width - dx);
      x += width - next;
      width = next;
    }
    if (top) {
      const next = Math.max(MIN_HEIGHT, height - dy);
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
  });
}
