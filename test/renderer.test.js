import assert from "node:assert/strict";
import test from "node:test";
import { HEX_RADIUS, hexCells, hexMesh } from "../ui/honeycomb.js";

class Element {
  constructor() {
    this.attributes = {};
    this.children = [];
    this.style = {};
    this.listeners = {};
    this.classList = { toggle() {} };
  }

  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  append(child) { this.children.push(child); }
  replaceChildren(fragment) { this.children = fragment.children; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  setPointerCapture() {}
  querySelector(selector) {
    this.elements ??= {};
    return this.elements[selector] ??= new Element();
  }
}

test("window buttons and hover tilt work during layout changes", async () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  const elements = new Map();
  const body = new Element();
  let layout = { width: 320, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 20, y: 30 }, maximized: false };
  let onLayout;
  let started = 0;
  let startedEdges;
  let moved = 0;
  let ended = 0;
  let toolboxOpened = 0;
  let separateOpened = 0;
  let frameId = 0;
  let time = 0;
  const frames = new Map();
  globalThis.document = {
    body,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element(),
  };
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++frameId, callback);
    return frameId;
  };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  globalThis.window = {
    location: { search: "?window=main" },
    electronAPI: {
      onLayout: (callback) => { onLayout = callback; },
      getLayout: async () => layout,
      drawn() {},
      startDrag(edges) { started++; startedEdges = edges; onLayout(layout); },
      moveDrag() {
        moved++;
        layout = { ...layout, offset: { x: layout.offset.x + 10, y: layout.offset.y + 10 } };
        onLayout(layout);
      },
      endDrag() { ended++; onLayout(layout); },
      openToolbox() { toolboxOpened++; },
      separateWindow() { separateOpened++; },
    },
  };
  const flush = () => {
    for (let count = 0; frames.size && count < 100; count++) {
      const callbacks = [...frames.values()];
      frames.clear();
      time += 16;
      for (const callback of callbacks) callback(time);
    }
    assert.equal(frames.size, 0, "hover animation did not settle");
  };
  const paths = () => elements.get("honeycomb-cells").children.map((path) => path.getAttribute("d"));
  const points = (path) => path.slice(1, -1).split("L").map((pair) => pair.split(",").map(Number));
  const pointer = (name, x, y) => body.listeners[name]({ clientX: x, clientY: y, button: 0, pointerId: 1 });

  try {
    await import("../ui/renderer.js");
    flush();
    const toolbox = elements.get("toolbox-button");
    const separator = elements.get("separator-button");
    const minimize = elements.get("minimize-button");
    assert.equal(toolbox.hidden, false);
    assert.equal(separator.hidden, true);
    assert.equal(parseFloat(minimize.style.left) - parseFloat(toolbox.style.left), 40);
    pointer("pointerdown", parseFloat(toolbox.style.left) + 20, parseFloat(toolbox.style.top) + HEX_RADIUS);
    assert.equal(started, 0, "toolbox button started a drag");
    toolbox.listeners.click();
    assert.equal(toolboxOpened, 1);
    const flat = paths();
    pointer("pointermove", 160, 120);
    flush();
    const hovered = paths();
    assert.notDeepEqual(hovered, flat);

    pointer("pointerdown", 160, 120);
    assert.equal(started, 1);
    assert.deepEqual(paths(), hovered, "drag-start redraw lost the tilt");

    pointer("pointermove", 170, 130);
    assert.equal(moved, 1);
    const translated = paths();
    for (let i = 0; i < hovered.length; i++) {
      const before = points(hovered[i]);
      const after = points(translated[i]);
      for (let j = 0; j < before.length; j++) {
        assert.ok(Math.abs(after[j][0] - before[j][0] - 10) < 0.001);
        assert.ok(Math.abs(after[j][1] - before[j][1] - 10) < 0.001);
      }
    }
    flush();
    const beforeRelease = paths();
    body.listeners.lostpointercapture();
    assert.equal(ended, 1);
    assert.deepEqual(paths(), beforeRelease, "drag-end redraw lost the tilt");

    layout = { ...layout, width: 200 };
    onLayout(layout);
    const resizedMesh = hexMesh(hexCells(layout.width, layout.height, layout.anchor, layout.offset));
    const resizedPaths = paths();
    for (const corner of resizedMesh.corners.filter((entry) => entry.tiles.length < 3)) {
      for (const tile of corner.tiles) {
        const [x, y] = points(resizedPaths[resizedMesh.tiles.indexOf(tile)])[tile.corners.indexOf(corner)];
        assert.ok(Math.abs(x - corner.x) < 0.001);
        assert.ok(Math.abs(y - corner.y) < 0.001, "new outside corner moved");
      }
    }
    body.listeners.pointerleave();
    flush();
    const mesh = hexMesh(hexCells(layout.width, layout.height, layout.anchor, layout.offset));
    for (const [index, path] of paths().entries()) {
      for (const [corner, [x, y]] of points(path).entries()) {
        assert.ok(Math.abs(x - mesh.tiles[index].corners[corner].x) < 0.001);
        assert.ok(Math.abs(y - mesh.tiles[index].corners[corner].y) < 0.001);
      }
    }
    layout = { ...layout, anchor: { x: 1, y: 0 } };
    onLayout(layout);
    pointer("pointerdown", parseFloat(toolbox.style.left) + 2, parseFloat(toolbox.style.top) + HEX_RADIUS);
    assert.equal(started, 2);
    assert.equal(startedEdges.left, true, "toolbox's exposed left side must resize the window");

    body.listeners.lostpointercapture();
    frames.clear();
    elements.clear();
    body.listeners = {};
    layout = { width: 200, height: 240, anchor: { x: 1, y: 0 }, offset: { x: 20, y: 30 }, maximized: false };
    window.location.search = "?window=toolbox";
    await import("../ui/renderer.js?toolbox");
    flush();
    const secondaryToolbox = elements.get("toolbox-button");
    const secondarySeparator = elements.get("separator-button");
    const secondaryMinimize = elements.get("minimize-button");
    assert.equal(secondaryToolbox.hidden, true);
    assert.equal(secondarySeparator.hidden, false);
    assert.equal(parseFloat(secondaryMinimize.style.left) - parseFloat(secondarySeparator.style.left), 40);
    assert.equal(typeof secondarySeparator.listeners.click, "function", "separator must activate");
    secondarySeparator.listeners.click();
    assert.equal(separateOpened, 1);
    pointer("pointerdown", parseFloat(secondarySeparator.style.left) + 20,
      parseFloat(secondarySeparator.style.top) + HEX_RADIUS);
    assert.equal(started, 2, "separator placeholder started a drag");
    pointer("pointerdown", parseFloat(secondarySeparator.style.left) + 2,
      parseFloat(secondarySeparator.style.top) + HEX_RADIUS);
    assert.equal(started, 3);
    assert.equal(startedEdges.left, true, "separator's exposed left side must resize the window");

    body.listeners.lostpointercapture();
    frames.clear();
    elements.clear();
    body.listeners = {};
    window.location.search = "?window=another-window";
    await import("../ui/renderer.js?another-window");
    flush();
    assert.equal(elements.get("toolbox-button").hidden, true);
    assert.equal(elements.get("separator-button").hidden, false);

    // Another window of the group along the right side makes that side the join.
    const joined = hexCells(200, 240, { x: 0, y: 0 }, { x: 230, y: 30 });
    onLayout({ width: 200, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 30, y: 30 }, maximized: false,
      neighbours: joined });
    pointer("pointerdown", 222, 150);
    assert.equal(Object.values(startedEdges).some(Boolean), false, "the join resized");
    body.listeners.lostpointercapture();
    pointer("pointerdown", 34, 150);
    assert.equal(startedEdges.left, true, "the outer side no longer resizes");
    body.listeners.lostpointercapture();

    // Maximized, the page leaves the other window's cells free.
    onLayout({ width: 400, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 30, y: 30 }, maximized: true,
      neighbours: joined });
    assert.equal(paths().length, hexCells(400, 240, { x: 0, y: 0 }, { x: 30, y: 30 }, true)
      .filter((cell) => !joined.some((other) => Math.hypot(other.x - cell.x, other.y - cell.y) < 1)).length);
  } finally {
    Object.assign(globalThis, saved);
  }
});
