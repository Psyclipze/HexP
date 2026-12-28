import { HEX_RADIUS, HEX_WIDTH, hexCells, hexCorners } from "./honeycomb.js";

const lines = document.getElementById("honeycomb-lines");
// Which icons from index.html the window buttons use: 1, 4, 5 or 6.
const ICON_STYLE = 5;
// In the order they sit at the right end of the top row.
const buttons = ["minimize", "maximize", "close"].map((name) => document.getElementById(`${name}-button`));
const [minimizeButton, maximizeButton, closeButton] = buttons;
// How far in from the outline an edge can be grabbed. The sides are zigzags, so they need more than top and bottom.
const SIDE_GRAB = HEX_WIDTH / 2 + 8;
const END_GRAB = 20;
const CORNER_GRAB = 48;
// How wide the resize strip is along a window button's outer edges.
const BUTTON_BORDER = 7;
// Directions from a cell to its six neighbours.
const SIDES = [0, 60, 120, 180, 240, 300].map((degrees) => {
  const angle = degrees * Math.PI / 180;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
let outline = null;
// Each window button's cell, with the sides of that cell that have no neighbour.
let buttonCells = [];
let dragging = false;

function setIcon(button, name) {
  button.querySelector("use").setAttribute("href", `#${name}-${ICON_STYLE}`);
}

function drawHoneycomb({ width, height, anchor, offset, maximized }) {
  // Maximized, this includes the cells cut off at the edges.
  const cells = hexCells(width, height, anchor, offset, maximized);
  const whole = hexCells(width, height, anchor, offset);
  const w = HEX_WIDTH / 2;
  const r = HEX_RADIUS;
  lines.setAttribute("d", cells.map((cell) => `M${hexCorners(cell).join("L")}z`).join(""));
  requestAnimationFrame(() => window.electronAPI.drawn());
  setIcon(maximizeButton, maximized ? "restore" : "max");
  maximizeButton.title = maximized ? "Restore" : "Maximize";
  maximizeButton.setAttribute("aria-label", maximizeButton.title);
  if (!whole.length) return;

  const xs = cells.map((cell) => cell.x);
  const ys = cells.map((cell) => cell.y);
  outline = maximized
    ? { left: offset.x, right: offset.x + width, top: offset.y, bottom: offset.y + height }
    : {
      left: Math.min(...xs) - w,
      right: Math.max(...xs) + w,
      top: Math.min(...ys) - r,
      bottom: Math.max(...ys) + r,
    };

  // Cells come row by row from the top, left to right.
  const topRow = whole.filter(({ y }) => y === whole[0].y).slice(-buttons.length);
  buttonCells = topRow.map((cell, index) => {
    const button = buttons[buttons.length - topRow.length + index];
    Object.assign(button.style, {
      left: `${cell.x - w}px`,
      top: `${cell.y - r}px`,
      width: `${HEX_WIDTH}px`,
      height: `${r * 2}px`,
    });
    const outerSides = SIDES.filter((side) => !cells.some((other) =>
      Math.hypot(other.x - cell.x - side.x * HEX_WIDTH, other.y - cell.y - side.y * HEX_WIDTH) < 1));
    return { button, cell, outerSides };
  });
}

// The window button under the point, and whether the point is on the resize strip along its outer edges.
function buttonAt(x, y) {
  for (const { button, cell, outerSides } of buttonCells) {
    // How far the point is inside the cell, measured from one of its sides.
    const depth = (side) => HEX_WIDTH / 2 - (x - cell.x) * side.x - (y - cell.y) * side.y;
    if (SIDES.some((side) => depth(side) < 0)) continue;
    return { button, resize: outerSides.some((side) => depth(side) < BUTTON_BORDER) };
  }
  return null;
}

function edgesAt(x, y) {
  const over = buttonAt(x, y);
  if (over?.resize) return { left: false, right: over.button === closeButton, top: true, bottom: false };
  const near = (side, end) => ({
    left: x < outline.left + side,
    right: x > outline.right - side,
    top: y < outline.top + end,
    bottom: y > outline.bottom - end,
  });
  const edges = near(SIDE_GRAB, END_GRAB);
  const corner = near(CORNER_GRAB, CORNER_GRAB);
  if (edges.left || edges.right) Object.assign(edges, { top: corner.top, bottom: corner.bottom });
  else if (edges.top || edges.bottom) Object.assign(edges, { left: corner.left, right: corner.right });
  return edges;
}

function cursorFor({ left, right, top, bottom }) {
  if ((left && top) || (right && bottom)) return "nwse-resize";
  if ((right && top) || (left && bottom)) return "nesw-resize";
  if (left || right) return "ew-resize";
  if (top || bottom) return "ns-resize";
  return "default";
}

// Set by hand because the buttons move from under the pointer, and their resize strips must not highlight.
function highlight(button) {
  for (const other of buttons) other.classList.toggle("hover", other === button);
}

// The button to press at this point, if the point is not on a resize strip.
function pressableAt(x, y) {
  const over = buttonAt(x, y);
  return over && !over.resize ? over.button : null;
}

document.body.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !outline || pressableAt(event.clientX, event.clientY)) return;
  dragging = true;
  document.body.setPointerCapture(event.pointerId);
  window.electronAPI.startDrag(edgesAt(event.clientX, event.clientY));
});
document.body.addEventListener("pointermove", (event) => {
  const pressable = dragging ? null : pressableAt(event.clientX, event.clientY);
  highlight(pressable);
  if (dragging) window.electronAPI.moveDrag();
  else if (outline) {
    document.body.style.cursor = pressable ? "default" : cursorFor(edgesAt(event.clientX, event.clientY));
  }
});
document.body.addEventListener("pointerleave", () => highlight(null));
document.body.addEventListener("lostpointercapture", () => {
  dragging = false;
  window.electronAPI.endDrag();
});

setIcon(minimizeButton, "min");
setIcon(closeButton, "close");
for (const [button, action] of [
  [minimizeButton, "minimizeWindow"],
  [maximizeButton, "toggleMaximize"],
  [closeButton, "closeWindow"],
]) {
  button.addEventListener("click", () => {
    highlight(null);
    window.electronAPI[action]();
  });
}
window.electronAPI.onLayout(drawHoneycomb);
window.electronAPI.getLayout().then(drawHoneycomb);

