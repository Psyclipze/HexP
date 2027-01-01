import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { attachModule, maximizeFormation } from "../electron/formation.js";
import { saveHosts, savedModule, startingModules } from "../electron/host-state.js";
import { loadGroupState, saveGroupState, saveWindowState } from "../electron/window-state.js";

const workArea = { x: 0, y: 0, width: 1600, height: 900 };
const screens = { minimum: { width: 200, height: 150 }, workAreas: [workArea], primary: workArea };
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
