import assert from "node:assert/strict";
import test from "node:test";
import { HEX_RADIUS, hexCells, hexMesh } from "../ui/honeycomb.js";
import { createTextTool } from "../ui/text-tools.js";

class Element {
  constructor() {
    this.attributes = {};
    this.children = [];
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.listeners = {};
    const classes = new Set();
    this.classList = {
      add(name) { classes.add(name); },
      contains(name) { return classes.has(name); },
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
    };
  }

  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  append(...children) { this.children.push(...children); }
  replaceChildren(fragment) { this.children = fragment.children; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  setPointerCapture() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
  preventDefault() {}
  stopPropagation() {}
  querySelector(selector) {
    const child = selector.startsWith(".")
      ? this.children.find((element) => element.className === selector.slice(1))
      : this.children.find((element) => element.tagName === selector);
    if (child) return child;
    this.elements ??= {};
    return this.elements[selector] ??= new Element();
  }
  cloneNode() { return new Element(); }
  removeAttribute(name) { delete this.attributes[name]; }
  remove() { this.removed = true; }
}

test("a shared window draws its modules as one surface with their own buttons", async () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  const elements = new Map();
  const body = new Element();
  const added = [];
  body.append = (element) => added.push(element);
  const frames = [];
  const module = (id, x, width) =>
    ({
      id, width, height: 240, anchor: { x: 0, y: 0 }, offset: { x, y: 30 }, maximized: false,
      content: {},
    });
  // Even rows meet at x = 260; the odd rows of the toolbox start half a cell earlier to fill the join.
  const main = module("main", 20, 240);
  const toolbox = { ...module("toolbox", 240, 240), anchor: { x: 20, y: 0 } };
  let onLayout;
  const starts = [];
  const closed = [];
  const split = [];
  const updates = [];
  const toolDrags = [];
  const deleted = [];
  globalThis.document = {
    body,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element(),
  };
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  globalThis.cancelAnimationFrame = () => {};
  globalThis.window = {
    addEventListener() {},
    electronAPI: {
      onLayout: (callback) => { onLayout = callback; },
      onButtonToolPreview() {},
      getLayout: async () => ({ modules: [main, toolbox], buildMode: true }),
      drawn() {},
      prepareDrag() {},
      cancelDragPreparation() {},
      startDrag: (edges, id) => starts.push({ edges, id }),
      moveDrag() {},
      endDrag() {},
      closeWindow: () => closed.push("window"),
      closeModule: (id) => deleted.push(id),
      splitModule: (id) => split.push(id),
      joinModule() {},
      updateModuleContent: (id, content) => updates.push({ id, content }),
      editTextTool: (id, tool, text) => {
        updates.push({ id, tool, text });
        return Promise.resolve({ ok: true });
      },
      startPlaceholderDrag: () => toolDrags.push("start"),
      movePlaceholderDrag: () => toolDrags.push("move"),
      endPlaceholderDrag: () => toolDrags.push("end"),
      cancelPlaceholderDrag: () => toolDrags.push("cancel"),
    },
  };
  const pointer = (name, x, y, target) =>
    body.listeners[name]({ clientX: x, clientY: y, button: 0, pointerId: 1, target });
  const press = (x, y, target) => {
    const count = starts.length;
    pointer("pointerdown", x, y, target);
    if (starts.length === count) return null;
    body.listeners.lostpointercapture({ target: body });
    return starts.at(-1);
  };
  const edgeNames = ({ edges }) => Object.keys(edges).filter((edge) => edges[edge]);

  try {
    await import("../ui/renderer.js?two-modules");
    await Promise.resolve();
    const cells = [main, toolbox].flatMap(({ width, height, anchor, offset }) =>
      hexCells(width, height, anchor, offset));
    assert.equal(elements.get("honeycomb-cells").children.length, cells.length);

    // One set of host controls on main, and Split in the toolbox's corner.
    const buttons = added.filter((element) => element.listeners.click);
    assert.equal(buttons.length, 6);
    assert.ok(buttons.every((button) => !button.hidden && parseFloat(button.style.top) === 30));
    buttons[5].listeners.click();
    assert.deepEqual(split, ["toolbox"]);
    const toolboxContent = added.find((element) =>
      element.className === "module-content" && element.children.some((child) =>
        child.className === "placeholder-tool"));
    assert.ok(!toolboxContent.children.some((child) => child.tagName === "input"));
    const withInput = (module) => ({
      ...module, content: { textTools: [
        createTextTool("input", `${module.id}-input`, { q: 0, r: 2 }),
      ] },
    });
    onLayout({ modules: [withInput(main), withInput(toolbox)], buildMode: true });
    for (const id of ["main", "toolbox"]) {
      const element = added.find((item) => item.getAttribute("data-tool-id") === `${id}-input`);
      assert.ok(element && !element.hidden, `${id} input was not rendered`);
      const input = element.querySelector(".text-tool-body");
      input.value = `${id} draft`;
      input.listeners.input();
    }
    assert.deepEqual(updates, [
      { id: "main", tool: "main-input", text: "main draft" },
      { id: "toolbox", tool: "toolbox-input", text: "toolbox draft" },
    ]);
    const placeholderTool = toolboxContent.children.find((child) => child.className === "placeholder-tool");
    assert.equal(placeholderTool.title, "Placeholder");
    assert.equal(placeholderTool.getAttribute("aria-label"), "Add placeholder");
    assert.ok(!toolboxContent.children.some((child) => child.textContent === "Placeholder"),
      "the toolbox kept a separate placeholder label");
    const paletteCell = hexCells(toolbox.width, toolbox.height, toolbox.anchor, toolbox.offset)[0];
    assert.equal(parseFloat(placeholderTool.style.left), paletteCell.x - 20);
    assert.equal(parseFloat(placeholderTool.style.top), paletteCell.y - HEX_RADIUS);
    const toolTile = elements.get("honeycomb-cells").children.find((tile) => tile.classList.contains("tool-cell"));
    assert.ok(toolTile, "the tool was not integrated into an existing grid cell");
    assert.equal(toolTile.style.fill, "var(--tool-tint)");
    pointer("pointermove", paletteCell.x, paletteCell.y);
    for (let time = 16; frames.length && time < 3000; time += 16) frames.shift()(time);
    assert.ok(toolTile.style.fill.includes("var(--tool-tint)"), "hover tilt replaced the tool's green tint");
    const toolDown = () => placeholderTool.listeners.pointerdown({
      button: 0, pointerId: 1,
      preventDefault() {}, stopPropagation() {},
    });
    toolDown();
    assert.deepEqual(toolDrags, ["start"], "the module was not created at drag start");
    placeholderTool.listeners.pointermove({ stopPropagation() {} });
    placeholderTool.listeners.pointerup({
      stopPropagation() {},
    });
    placeholderTool.listeners.lostpointercapture({ stopPropagation() {} });
    assert.deepEqual(toolDrags, ["start", "move", "end"], "release created a second module or cancelled the drop");
    toolDown();
    placeholderTool.listeners.pointercancel({ stopPropagation() {} });
    placeholderTool.listeners.lostpointercapture({ stopPropagation() {} });
    assert.deepEqual(toolDrags.slice(-2), ["start", "cancel"]);
    toolDown();
    placeholderTool.listeners.lostpointercapture({ stopPropagation() {} });
    assert.deepEqual(toolDrags.slice(-2), ["start", "cancel"]);
    buttons[4].listeners.click();
    assert.deepEqual(closed, ["window"]);

    const y = main.offset.y + 150;
    assert.equal(press(250, y).id, "main");
    assert.deepEqual(edgeNames(starts.at(-1)), [], "the join resized from the main side");
    assert.equal(press(272, y).id, "toolbox");
    assert.deepEqual(edgeNames(starts.at(-1)), [], "the join resized from the toolbox side");
    assert.deepEqual(edgeNames(press(24, y)), ["left"]);
    assert.deepEqual(edgeNames(press(476, y)), ["right"]);
    assert.equal(press(100, 120, { closest: () => ({}) }), null, "typing in a module dragged the window");

    // The tilt under the pointer reaches the tiles of both modules, and adds no second outline.
    const paths = () => elements.get("honeycomb-cells").children.map((path) => path.getAttribute("d"));
    const flat = paths();
    pointer("pointermove", 260, y);
    for (let time = 16; frames.length && time < 3000; time += 16) frames.shift()(time);
    const moved = paths().flatMap((path, index) => (path === flat[index] ? [] : [cells[index].x]));
    assert.ok(moved.some((x) => x < 250) && moved.some((x) => x > 270), "the tilt stopped at the join");

    onLayout({ modules: [{ ...toolbox, detached: true, controlTransition: { id: 1, type: "detach" } }],
      buildMode: true });
    const toolboxControls = added.filter((element) => element.listeners.click && !element.removed);
    assert.deepEqual(toolboxControls.map((button) => button.title), ["Minimize", "Maximize", "Close"]);
    assert.ok(buttons[5].removed, "standalone module kept Split");
    assert.ok(toolboxControls.every((button) => button.classList.contains("control-flip-in")));
    assert.ok(added.some((element) => element.classList.contains("control-flip-ghost")));

    const closePosition = toolboxControls[2].style.left;
    onLayout({ modules: [main, { ...toolbox, controlTransition: { id: 2, type: "attach" } }], buildMode: true });
    const attachedToolbox = added.filter((element) => element.listeners.click && !element.removed &&
      element.getAttribute("data-module-id") === "toolbox");
    assert.deepEqual(attachedToolbox.map((button) => button.title), ["Split"]);
    assert.equal(attachedToolbox[0].style.left, closePosition);
    assert.ok(attachedToolbox[0].classList.contains("control-flip-in"));
    assert.ok(elements.get("honeycomb-cells").children.some((tile) =>
      tile.classList.contains("control-flip-tile")));

    onLayout({ modules: [main, toolbox], buildMode: false });
    const dragCount = toolDrags.length;
    toolDown();
    assert.equal(toolDrags.length, dragCount, "a tool drag started while build mode was off");
    const hiddenSplit = added.findLast((element) => !element.removed &&
      element.getAttribute("data-action") === "split");
    assert.equal(hiddenSplit.hidden, true);
    const splitX = parseFloat(hiddenSplit.style.left) + 20;
    assert.equal(press(splitX, parseFloat(hiddenSplit.style.top) + HEX_RADIUS).id, "toolbox",
      "hidden Split still intercepted dragging");
    assert.ok(added.some((element) => !element.removed &&
      element.classList.contains("control-flip-ghost")), "hiding controls did not flip their icons");

    onLayout({ modules: [main] });
    assert.ok(attachedToolbox.every((button) => button.removed), "closed module kept its buttons");
    assert.equal(elements.get("honeycomb-cells").children.length,
      hexCells(main.width, main.height, main.anchor, main.offset).length);

    const placeholder = {
      ...module("placeholder-1", 600, 40),
      height: Math.ceil(2 * HEX_RADIUS),
      content: { placeholder: true },
      offset: { x: 600, y: 30 },
      alertTransition: 1,
    };
    onLayout({ modules: [placeholder], buildMode: true });
    const placeholderControls = added.filter((button) => !button.removed &&
      button.getAttribute("data-module-id") === placeholder.id);
    assert.deepEqual(placeholderControls.map((button) => button.getAttribute("data-action")), ["close"]);
    assert.equal(placeholderControls[0].title, "Delete placeholder");
    assert.deepEqual(deleted, []);
    placeholderControls[0].listeners.click();
    assert.deepEqual(deleted, [placeholder.id]);
    assert.ok(elements.get("honeycomb-cells").children[0].classList.contains("module-alert"),
      "an alerted placeholder did not animate");
    assert.ok(elements.get("honeycomb-lines").children.every((line) => !line.classList.contains("module-alert")),
      "the alert changed the cell outlines");
    assert.equal(elements.get("honeycomb-cells").children[0].style["--module-alert-delay"], "0ms",
      "a single-cell alert was delayed");

    const largePlaceholder = { ...placeholder, width: 240, height: 240, alertTransition: 2 };
    onLayout({ modules: [main, largePlaceholder], buildMode: true });
    const largeCells = hexCells(240, 240, largePlaceholder.anchor, largePlaceholder.offset);
    const mainCellCount = hexCells(main.width, main.height, main.anchor, main.offset).length;
    const drawnCells = elements.get("honeycomb-cells").children;
    assert.ok(drawnCells.slice(0, mainCellCount).every((cell) => !cell.classList.contains("module-alert")),
      "the ripple alerted an unrelated module");
    const ripple = drawnCells.slice(mainCellCount).map((cell, index) => ({
      delay: parseFloat(cell.style["--module-alert-delay"]),
      distance: Math.hypot(largeCells[index].x - largePlaceholder.offset.x - 120,
        largeCells[index].y - largePlaceholder.offset.y - 120),
    })).sort((a, b) => a.distance - b.distance);
    assert.equal(ripple[0].delay, 0, "the ripple did not start at the centre");
    assert.equal(ripple.at(-1).delay, 240, "the ripple did not reach the outer cells in 240ms");
    assert.ok(ripple.every((cell, index) => index === 0 || cell.delay >= ripple[index - 1].delay),
      "the ripple did not travel outward");

    const anotherPlaceholder = { ...placeholder, id: "placeholder-2", offset: { x: 640, y: 30 } };
    onLayout({ modules: [placeholder, anotherPlaceholder], buildMode: true });
    const attachedPlaceholders = added.filter((button) => !button.removed &&
      [placeholder.id, anotherPlaceholder.id].includes(button.getAttribute("data-module-id")));
    assert.deepEqual(attachedPlaceholders.map((button) => button.getAttribute("data-action")), ["split", "split"]);
    assert.ok(placeholderControls[0].removed, "the anchor placeholder kept its standalone Delete control");
    attachedPlaceholders[0].listeners.click();
    assert.equal(split.at(-1), placeholder.id);

    onLayout({ modules: [placeholder], buildMode: true });
    const detachedPlaceholder = added.find((button) => !button.removed &&
      button.getAttribute("data-module-id") === placeholder.id);
    assert.equal(detachedPlaceholder.getAttribute("data-action"), "close");
    assert.equal(detachedPlaceholder.title, "Delete placeholder");

    onLayout({ modules: [main, placeholder], buildMode: true });
    const placeholderSplit = added.find((button) => !button.removed &&
      button.getAttribute("data-module-id") === placeholder.id);
    assert.equal(placeholderSplit.getAttribute("data-action"), "split");
    assert.equal(placeholderSplit.title, "Split");
    onLayout({ modules: [main, placeholder], buildMode: false });
    assert.equal(added.find((button) => !button.removed &&
      button.getAttribute("data-module-id") === placeholder.id).hidden, true);

    onLayout({ modules: [placeholder], buildMode: false });
    const hiddenPlaceholderClose = added.find((button) => !button.removed &&
      button.getAttribute("data-module-id") === placeholder.id);
    assert.equal(hiddenPlaceholderClose.hidden, true);
  } finally {
    Object.assign(globalThis, saved);
  }
});

test("window buttons and hover tilt work during layout changes", async () => {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  const elements = new Map();
  const body = new Element();
  let layout = {
    id: "main", width: 320, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 20, y: 30 }, maximized: false,
  };
  let onLayout;
  let started = 0;
  let startedEdges;
  let moved = 0;
  let ended = 0;
  let toolboxOpened = 0;
  let buildToggled = 0;
  const toolMenus = [];
  const toolMoves = [];
  let buildMode = false;
  let joinedBack = 0;
  let frameId = 0;
  let time = 0;
  const frames = new Map();
  const draw = () => onLayout({ modules: [layout], buildMode });
  globalThis.document = {
    body,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element(),
  };
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++frameId, callback);
    return frameId;
  };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  globalThis.window = {
    addEventListener() {},
    electronAPI: {
      onLayout: (callback) => { onLayout = callback; },
      onButtonToolPreview() {},
      getLayout: async () => ({ modules: [layout] }),
      drawn() {},
      prepareDrag() {},
      cancelDragPreparation() {},
      startDrag(edges) { started++; startedEdges = edges; draw(); },
      moveDrag() {
        moved++;
        layout = { ...layout, offset: { x: layout.offset.x + 10, y: layout.offset.y + 10 } };
        draw();
      },
      endDrag() { ended++; draw(); },
      openToolbox() { toolboxOpened++; },
      toggleBuildMode() { buildToggled++; buildMode = !buildMode; draw(); },
      joinModule() { joinedBack++; },
      showButtonToolMenu(module, tool) {
        toolMenus.push({ module, tool });
        return Promise.resolve({ ok: true });
      },
      moveButtonTool(module, tool, position) {
        toolMoves.push({ module, tool, position });
        return Promise.resolve({ ok: true });
      },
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
  const pointer = (name, x, y, button = 0) => body.listeners[name]({
    clientX: x, clientY: y, button, pointerId: 1, preventDefault() {},
  });
  const windowButtons = () => body.children.filter((element) => element.listeners.click && !element.removed);
  const left = (button) => parseFloat(button.style.left);
  const middle = (button) => parseFloat(button.style.top) + HEX_RADIUS;

  try {
    await import("../ui/renderer.js?one-module");
    await Promise.resolve();
    flush();
    let [toolbox, build, minimize] = windowButtons();
    assert.equal(toolbox.hidden, true, "toolbox should start as a plain hexagon");
    assert.equal(build.title, "Start build mode");
    assert.equal(left(build) - left(toolbox), 40);
    assert.equal(left(minimize) - left(build), 40);
    build.listeners.click();
    assert.equal(buildToggled, 1);
    [toolbox, build, minimize] = windowButtons();
    assert.equal(toolbox.hidden, false);
    assert.equal(build.getAttribute("aria-pressed"), "true");
    assert.equal(build.querySelector("use").getAttribute("href"), "#build-5");
    assert.ok(build.classList.contains("control-flip-in"));
    assert.ok(elements.get("honeycomb-cells").children.some((tile) =>
      tile.style.fill === "var(--build-tint)"), "active build hexagon is not tinted");
    pointer("pointerdown", left(toolbox) + 20, middle(toolbox));
    assert.equal(started, 0, "a button click started a drag");
    pointer("pointerup", left(toolbox) + 20, middle(toolbox));
    assert.equal(ended, 0, "a button click ended a drag");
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
    body.listeners.lostpointercapture({ target: body });
    assert.equal(ended, 1);
    assert.deepEqual(paths(), beforeRelease, "drag-end redraw lost the tilt");

    layout = { ...layout, width: 200 };
    draw();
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
    draw();
    pointer("pointerdown", left(build) + 2, middle(build));
    assert.equal(started, 2);
    assert.equal(startedEdges.left, true, "the leftmost control's exposed side must resize the window");
    pointer("pointerup", left(build) + 2, middle(build));
    body.listeners.lostpointercapture({ target: body });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const buildPosition = left(build);
    build.listeners.click();
    assert.equal(buildToggled, 2);
    const [hiddenToolbox, inactiveBuild] = windowButtons();
    assert.equal(hiddenToolbox.hidden, true);
    assert.equal(left(inactiveBuild), buildPosition);
    assert.equal(inactiveBuild.getAttribute("aria-pressed"), "false");
    assert.ok(!elements.get("honeycomb-cells").children.some((tile) =>
      tile.style.fill === "var(--build-tint)"));

    const menuPoint = { x: left(inactiveBuild) + 20, y: middle(inactiveBuild) };
    pointer("pointerdown", menuPoint.x, menuPoint.y, 2);
    pointer("pointermove", menuPoint.x + 2, menuPoint.y, 2);
    pointer("pointerup", menuPoint.x + 2, menuPoint.y, 2);
    assert.deepEqual(toolMenus, [{ module: "main", tool: "control-build" }],
      "a stationary right-click outside build mode did not request a tool menu");
    assert.equal(toolMoves.length, 0, "a right-click moved the tool");
    inactiveBuild.listeners.click();
    const activeBuild = windowButtons().find((button) => button.getAttribute("data-action") === "build");
    const activePoint = { x: left(activeBuild) + 20, y: middle(activeBuild) };
    const destination = hexCells(layout.width, layout.height, layout.anchor, layout.offset)[16];
    pointer("pointerdown", activePoint.x, activePoint.y, 2);
    pointer("pointermove", destination.x, destination.y, 2);
    pointer("pointerup", destination.x, destination.y, 2);
    assert.equal(toolMenus.length, 1, "a right-drag also requested a context menu");
    assert.equal(toolMoves.length, 1, "a right-drag did not move the tool");
    pointer("pointerdown", activePoint.x, activePoint.y, 2);
    body.listeners.pointercancel();
    assert.equal(toolMenus.length, 1, "cancelling a right-click opened a context menu");
    assert.equal(toolMoves.length, 1, "cancelling a right-click moved the tool");

    // A standalone toolbox has only the three window controls, not Split or Join.
    layout = { ...layout, id: "toolbox", detached: true };
    draw();
    const controls = windowButtons();
    assert.deepEqual(controls.map((button) => button.title), ["Minimize", "Maximize", "Close"]);
    assert.equal(joinedBack, 0);

    // Maximized, a module leaves the other module's cells free.
    const main = { id: "main", width: 400, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 30, y: 30 },
      maximized: true };
    const other = { id: "toolbox", width: 200, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 230, y: 30 },
      maximized: false };
    onLayout({ modules: [main, other] });
    const taken = hexCells(other.width, other.height, other.anchor, other.offset);
    const free = hexCells(main.width, main.height, main.anchor, main.offset, true)
      .filter((cell) => !taken.some((own) => Math.hypot(own.x - cell.x, own.y - cell.y) < 1));
    assert.equal(paths().length, free.length + taken.length);
  } finally {
    Object.assign(globalThis, saved);
  }
});
