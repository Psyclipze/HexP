import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { attachModule, maximizeFormation } from "../electron/formation.js";
import { saveHosts, savedHostModules, savedModule, startingHosts, startingModules } from "../electron/host-state.js";
import { loadGroupState, saveGroupState, saveWindowState } from "../electron/window-state.js";
import { HEX_RADIUS, HEX_WIDTH } from "../ui/honeycomb.js";
import { createLabeledInput, createTextTool } from "../ui/text-tools.js";

const workArea = { x: 0, y: 0, width: 1600, height: 900 };
const screens = { minimum: { width: 200, height: 150 }, workAreas: [workArea], primary: workArea };
const placeholderScreens = {
  ...screens,
  placeholderMinimum: { width: HEX_WIDTH, height: Math.ceil(2 * HEX_RADIUS) },
};
const sizes = { main: { width: 640, height: 400 }, toolbox: { width: 400, height: 320 } };
const main = { id: "main", area: { x: 200, y: 150, width: 640, height: 400 }, anchor: { x: 0, y: 0 } };
const pair = () => attachModule([main], { id: "toolbox", ...sizes.toolbox })
  .map(({ id, area, anchor }) => ({ id, area, anchor }));

function stateFile(context) {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-state-"));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  return path.join(folder, "window-state.json");
}

test("with nothing saved only main starts, centred", (context) => {
  const { modules, maximized } = startingModules(stateFile(context), sizes, screens);
  assert.deepEqual(modules, [{ id: "main", area: { x: 480, y: 250, width: 640, height: 400 }, anchor: { x: 0, y: 0 } }]);
  assert.equal(maximized, false);
});

test("a joined formation reopens where it was", (context) => {
  const file = stateFile(context);
  saveHosts(file, [{ modules: pair(), restore: null }]);
  assert.deepEqual(startingModules(file, sizes, screens).modules, pair());
});

test("a saved placeholder module reopens with its layout", (context) => {
  const file = stateFile(context);
  const modules = [
    ...pair(),
    {
      id: "placeholder-1",
      area: { x: 1240, y: 150, width: 240, height: 240 },
      anchor: { x: 0, y: 0 },
    },
  ];
  saveHosts(file, [{ modules, restore: null }]);
  const reopened = startingModules(file, sizes, screens).modules;
  assert.equal(reopened.some((module) => module.id === "placeholder-1"), true);
  assert.deepEqual(
    reopened.find((module) => module.id === "placeholder-1").area,
    modules[2].area,
  );
});

test("a one-cell standalone placeholder reopens when its host was left open", (context) => {
  const file = stateFile(context);
  const placeholder = {
    id: "placeholder-small",
    area: { x: 500, y: 300, ...placeholderScreens.placeholderMinimum },
    anchor: { x: 0, y: 0 },
    content: { placeholder: true },
  };
  saveHosts(file, [
    { modules: [main], restore: null },
    { modules: [placeholder], restore: null },
  ], { rememberOpenHosts: true });

  const reopened = startingHosts(file, sizes, placeholderScreens);
  assert.equal(reopened.length, 2);
  assert.deepEqual(reopened[1].modules[0].area, placeholder.area);
});

test("module content is saved and restored with its window layout", (context) => {
  const file = stateFile(context);
  const modules = pair().map((module) => ({
    ...module,
    content: { text: `${module.id} draft` },
  }));
  saveHosts(file, [{ modules, restore: null }]);
  assert.deepEqual(startingModules(file, sizes, screens).modules, modules);
});

test("owned tools persist with current content even while the formation is maximized", (context) => {
  const file = stateFile(context);
  const restore = pair();
  const modules = maximizeFormation(restore, workArea).map((module) => ({
    ...module,
    content: { tools: [
      { id: "control-close", type: "button", action: "close", position: { q: 1, r: 2 } },
      { id: `button-${module.id}`, type: "button", action: null, position: { q: 2, r: 2 } },
    ] },
  }));
  saveHosts(file, [{ modules, restore }]);
  const reopened = startingModules(file, sizes, screens).modules;
  assert.deepEqual(reopened.map((module) => module.content), modules.map((module) => module.content));
  assert.deepEqual(reopened.map((module) => module.area), restore.map((module) => module.area));
});

test("independently created input tools in two modules retain their values and groups on reopen", (context) => {
  const file = stateFile(context);
  const modules = pair().map((module) => ({
    ...module,
    content: {
      textTools: module.id === "main"
        ? createLabeledInput("label-main", "input-main", "main-group", { q: 1, r: 2 }, "Name", "first")
        : [createTextTool("input", "input-toolbox", { q: 1, r: 2 }, "second")],
    },
  }));
  saveHosts(file, [{ modules, restore: null }]);
  const reopened = startingModules(file, sizes, screens).modules;
  assert.deepEqual(reopened.map((module) => module.content), modules.map((module) => module.content));
});

test("a maximized formation is saved with the layouts to go back to", (context) => {
  const file = stateFile(context);
  saveHosts(file, [{ modules: maximizeFormation(pair(), workArea), restore: pair() }]);
  const { modules, maximized } = startingModules(file, sizes, screens);
  assert.equal(maximized, true);
  assert.deepEqual(modules, pair());
});

test("a formation from a missing display is centred and stays joined", (context) => {
  const file = stateFile(context);
  const away = pair().map((module) => ({ ...module, area: { ...module.area, x: module.area.x + 5000 } }));
  saveHosts(file, [{ modules: away, restore: null }]);
  const [lead, toolbox] = startingModules(file, sizes, screens).modules;
  assert.deepEqual([lead.area.x, lead.area.y], [480, 250]);
  assert.equal(toolbox.area.x - lead.area.x, away[1].area.x - away[0].area.x);
});

test("a detached or closed toolbox is not reopened at start but keeps its place", (context) => {
  const file = stateFile(context);
  saveHosts(file, [{ modules: pair(), restore: null }]);
  const toolbox = { id: "toolbox", area: { x: 900, y: 500, width: 400, height: 320 }, anchor: { x: 0, y: 0 } };
  saveHosts(file, [{ modules: [main], restore: null }, { modules: [toolbox], restore: null }]);
  assert.deepEqual(loadGroupState(file), []);
  saveHosts(file, [{ modules: [main], restore: null }]);
  assert.deepEqual(startingModules(file, sizes, screens).modules, [main]);
  assert.deepEqual(savedModule(file, "toolbox", sizes.toolbox, screens).module, toolbox);
});

test("state saved by the separate-window app is read", (context) => {
  const file = stateFile(context);
  const [lead, toolbox] = pair();
  const layout = ({ area, anchor }) => ({ area, anchor, maximized: false });
  saveWindowState(file, "main", layout(lead));
  saveGroupState(file, [{
    id: "main",
    members: [
      { id: "main", position: { q: 0, r: 0 }, layout: layout(lead) },
      { id: "toolbox", position: { q: 16, r: 0 }, layout: layout(toolbox) },
    ],
  }]);
  assert.deepEqual(startingModules(file, sizes, screens).modules, pair());
});

const toolboxGroup = () => pair().map((module, index) => ({
  ...module,
  id: index === 0 ? "toolbox" : "placeholder-1",
  content: { text: index === 0 ? "toolbox draft" : "", placeholder: index === 1 },
}));

test("a closed secondary formation survives later saves and opens through any member", (context) => {
  const file = stateFile(context);
  const modules = toolboxGroup();
  saveHosts(file, [{ modules: [main], restore: null }, { modules, restore: null }]);
  saveHosts(file, [{ modules: [main], restore: null }]);
  saveHosts(file, [{ modules: [{ ...main, area: { ...main.area, x: 250 } }], restore: null }]);
  for (const id of ["toolbox", "placeholder-1"]) {
    assert.deepEqual(savedHostModules(file, id, sizes, screens), { modules, maximized: false });
  }
  assert.deepEqual(startingModules(file, sizes, screens).modules.map((module) => module.id), ["main"]);
});

test("splitting or joining replaces old saved membership without duplicate modules", (context) => {
  const file = stateFile(context);
  const modules = toolboxGroup();
  saveHosts(file, [{ modules: [main], restore: null }, { modules, restore: null }]);
  saveHosts(file, [
    { modules: [main], restore: null },
    ...modules.map((module) => ({ modules: [module], restore: null })),
  ]);
  assert.deepEqual(loadGroupState(file), []);
  assert.deepEqual(savedHostModules(file, "toolbox", sizes, screens).modules, [modules[0]]);
  const joined = [main, ...modules.map((module) => ({
    ...module, area: { ...module.area, x: module.area.x + 700 },
  }))];
  saveHosts(file, [{ modules: joined, restore: null }]);
  assert.equal(loadGroupState(file).length, 1);
  assert.deepEqual(startingModules(file, sizes, screens).modules, joined);
});

test("a maximized secondary formation restores its anchor and follows it from a missing display", (context) => {
  const file = stateFile(context);
  const modules = toolboxGroup();
  saveHosts(file, [{ modules: maximizeFormation(modules, workArea), restore: modules }]);
  assert.deepEqual(savedHostModules(file, "toolbox", sizes, screens), { modules, maximized: true });
  const away = modules.map((module) => ({ ...module, area: { ...module.area, x: module.area.x + 5000 } }));
  saveHosts(file, [{ modules: away, restore: null }]);
  const reopened = savedHostModules(file, "toolbox", sizes, screens).modules;
  assert.deepEqual([reopened[0].area.x, reopened[0].area.y], [480, 250]);
  assert.equal(reopened[1].area.x - reopened[0].area.x, modules[1].area.x - modules[0].area.x);
  assert.deepEqual(reopened.map((module) => module.content), modules.map((module) => module.content));
});

test("opening toolbox as a secondary member keeps the original formation anchor", (context) => {
  const file = stateFile(context);
  const modules = toolboxGroup().reverse();
  saveHosts(file, [{ modules, restore: null }]);
  assert.deepEqual(savedHostModules(file, "toolbox", sizes, screens), { modules, maximized: false });
});

test("shutdown restores exactly the open hosts, including groups and standalone placeholders", (context) => {
  const file = stateFile(context);
  const group = toolboxGroup();
  const standalone = { ...group[1], id: "placeholder-standalone" };
  saveHosts(file, [
    { modules: [main], restore: null },
    { modules: group, restore: null },
    { modules: [standalone], restore: null },
  ], { rememberOpenHosts: true });
  assert.deepEqual(startingHosts(file, sizes, screens), [
    { modules: [main], maximized: false },
    { modules: group, maximized: false },
    { modules: [standalone], maximized: false },
  ]);
  saveGroupState(file, loadGroupState(file),
    ["main", "toolbox", "placeholder-1", "placeholder-standalone", "toolbox"]);
  saveHosts(file, [{ modules: [main], restore: null }]);
  assert.deepEqual(startingHosts(file, sizes, screens).map((host) =>
    host.modules.map((module) => module.id)), [
    ["main"], ["toolbox", "placeholder-1"], ["placeholder-standalone"],
  ], "routine saves must retain the snapshot and members must not open duplicate hosts");
  saveHosts(file, [{ modules: [main], restore: null }], { rememberOpenHosts: true });
  assert.deepEqual(startingHosts(file, sizes, screens), [{ modules: [main], maximized: false }]);
  assert.deepEqual(savedHostModules(file, "toolbox", sizes, screens).modules, group);
});

test("startup preserves independent maximized hosts and old files start with main only", (context) => {
  const file = stateFile(context);
  const group = toolboxGroup();
  saveHosts(file, [{ modules: group, restore: null }, { modules: [main], restore: null }]);
  assert.deepEqual(startingHosts(file, sizes, screens), [{ modules: [main], maximized: false }]);
  saveHosts(file, [
    { modules: [main], restore: null },
    { modules: maximizeFormation(group, workArea), restore: group },
  ], { rememberOpenHosts: true });
  assert.deepEqual(startingHosts(file, sizes, screens), [
    { modules: [main], maximized: false }, { modules: group, maximized: true },
  ]);
});
