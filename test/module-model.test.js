import assert from "node:assert/strict";
import test from "node:test";
import { createModuleModel } from "../electron/module-model.js";
import { gridToScreen } from "../electron/hex-grid.js";

const layout = { area: { x: 10, y: 20, width: 400, height: 320 }, anchor: { x: 0.25, y: -0.5 } };
const setup = () => {
  const model = createModuleModel();
  model.createHost("shared");
  model.createHost("detached");
  model.createFormation("main-formation", "shared", { x: -120.5, y: 40.25 });
  model.createFormation("toolbox-formation", "detached", { x: -300.25, y: -80.5 });
  model.addModule({
    id: "main",
    formationId: "main-formation",
    position: { q: 0, r: 0 },
    layout,
    content: { draft: "main text" },
  });
  return model;
};

test("module identity, owner, layout and live content survive a host transfer", () => {
  const model = setup();
  const before = model.getModule("main");
  model.setModuleContent("main", { draft: "typed in main", selection: [4, 4] });
  model.transferModule("main", "toolbox-formation", { q: -2, r: 3 }, undefined, true);
  const after = model.getModule("main");
  assert.equal(after.id, before.id);
  assert.equal(after.ownerId, before.ownerId);
  assert.equal(after.formationId, "toolbox-formation");
  assert.deepEqual(after.position, { q: -2, r: 3 });
  assert.deepEqual(after.layout, before.layout);
  assert.deepEqual(after.content, { draft: "typed in main", selection: [4, 4] });
  assert.equal(after.detached, true);
  assert.deepEqual(model.getFormation("main-formation").moduleIds, []);
  assert.deepEqual(model.getFormation("toolbox-formation").moduleIds, ["main"]);
  model.setModulePlacement("main", { q: -1, r: 2 }, layout, false);
  assert.equal(model.getModule("main").detached, false);
});

test("module state snapshots cannot mutate model contents", () => {
  const model = setup();
  const returned = model.getModule("main");
  returned.content.draft = "not saved";
  returned.layout.area.x = 500;
  assert.equal(model.getModule("main").content.draft, "main text");
  assert.equal(model.getModule("main").layout.area.x, 10);
});

test("module screen positions use the host-independent axial origin", () => {
  const model = setup();
  model.transferModule("main", "toolbox-formation", { q: -2, r: 3 });
  assert.deepEqual(model.getModuleScreenPosition("main"),
    gridToScreen({ q: -2, r: 3 }, { x: -300.25, y: -80.5 }));
});

test("failed transfers leave membership unchanged and reject collisions", () => {
  const model = setup();
  model.addModule({
    id: "toolbox",
    formationId: "toolbox-formation",
    position: { q: 1, r: -1 },
    layout,
  });
  assert.throws(() => model.transferModule("main", "toolbox-formation", { q: 1, r: -1 }),
    /position is occupied/);
  assert.throws(() => model.transferModule("main", "missing", { q: 0, r: 0 }), /Unknown formation/);
  assert.equal(model.getModule("main").formationId, "main-formation");
  assert.deepEqual(model.getFormation("main-formation").moduleIds, ["main"]);
  assert.deepEqual(model.getFormation("toolbox-formation").moduleIds, ["toolbox"]);
});

test("model validates identities, placement, origins and serializable content", () => {
  const model = setup();
  assert.throws(() => model.addModule({
    id: "bad",
    formationId: "main-formation",
    position: { q: 0.5, r: 0 },
    layout,
  }), /integer grid coordinates/);
  assert.throws(() => model.createFormation("bad", "shared", { x: NaN, y: 0 }), /finite screen coordinates/);
  assert.throws(() => model.setModuleContent("main", () => {}), /could not be cloned|structuredClone/i);
});

test("tile groups and holes support overlap and explicit ownership", () => {
  const model = setup();
  model.setModuleTiles("main", {
    groups: [
      { id: "content", positions: [{ q: 0, r: 0 }, { q: 1, r: 0 }], layer: 0 },
      { id: "switch", positions: [{ q: 0, r: 0 }], layer: 1, visible: true },
    ],
    holes: [{ q: 2, r: 0 }],
  });
  model.addModule({
    id: "navigation",
    formationId: "main-formation",
    position: { q: 0, r: 0 },
    layout,
    allowOverlap: true,
    tiles: {
      groups: [{ id: "controls", positions: [{ q: 0, r: 0 }], layer: 2 }],
      holes: [],
    },
  });

  assert.deepEqual(model.getTileOwners("main-formation", { q: 0, r: 0 }), [
    { moduleId: "main", groupId: "content", layer: 0 },
    { moduleId: "main", groupId: "switch", layer: 1 },
    { moduleId: "navigation", groupId: "controls", layer: 2 },
  ]);
  assert.deepEqual(model.getTileOwners("main-formation", { q: 2, r: 0 }), []);
  assert.equal(model.getModule("navigation").allowOverlap, true);
});

test("tile definitions validate groups and holes", () => {
  const model = setup();
  assert.throws(() => model.setModuleTiles("main", {
    groups: [{ id: "bad", positions: [{ q: 0.5, r: 0 }] }],
    holes: [],
  }), /integer grid coordinates/);
  assert.throws(() => model.setModuleTiles("main", {
    groups: [
      { id: "repeat", positions: [] },
      { id: "repeat", positions: [] },
    ],
    holes: [],
  }), /unique identities/);
  assert.throws(() => model.setModuleTiles("main", { groups: null, holes: [] }), /groups and holes arrays/);
});
