import assert from "node:assert/strict";
import test from "node:test";
import { hexCells, moduleCells } from "../ui/honeycomb.js";
import {
  buttonToolSlots, cellAt, ownedButtonTools, paletteToolCells, reservedTextToolCells, textToolSlots,
  toolCellPosition, validButtonTools, visibleButtonTools,
} from "../ui/module-tools.js";
import { createLabeledInput } from "../ui/text-tools.js";

const module = {
  id: "toolbox", width: 240, height: 240, anchor: { x: 0, y: 0 }, offset: { x: 100, y: 50 },
};
const cells = hexCells(module.width, module.height, module.anchor, module.offset);

test("moved controls retain ownership and identity when Close becomes Split", () => {
  const position = toolCellPosition(module, cells[12]);
  const saved = { ...module, content: { tools: [
    { id: "control-close", type: "button", action: "close", position },
    { id: "button-1", type: "button", action: null, position: toolCellPosition(module, cells[13]) },
  ] } };
  const attached = visibleButtonTools(saved, false, true);
  assert.deepEqual(attached.map(({ id, action }) => ({ id, action })), [
    { id: "control-close", action: "split" }, { id: "button-1", action: null },
  ]);
  assert.equal(buttonToolSlots(saved, attached, cells)[0].cell, cells[12]);
  assert.equal(buttonToolSlots(saved, visibleButtonTools(saved, true, false), cells)[2].cell, cells[12]);
  assert.equal(ownedButtonTools(saved).length, 4);
});

test("tool placement remains on-grid after a move and falls back visibly after shrinking", () => {
  const saved = { ...module, content: { tools: [
    { id: "control-close", type: "button", action: "close", position: toolCellPosition(module, cells.at(-1)) },
  ] } };
  const translated = { ...saved, offset: { x: 500, y: 200 } };
  const nextCells = hexCells(240, 240, translated.anchor, translated.offset);
  assert.equal(buttonToolSlots(translated, ownedButtonTools(saved), nextCells)[2].cell, nextCells.at(-1));
  const small = { ...saved, width: 40, height: 47 };
  const smallCells = hexCells(40, 47, small.anchor, small.offset);
  const slots = buttonToolSlots(small, visibleButtonTools(small, false, true), smallCells);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].cell, smallCells[0]);
  assert.deepEqual(saved.content.tools[0].position, toolCellPosition(module, cells.at(-1)));
  assert.equal(cellAt([cells[0]], { x: cells[0].x + 19, y: cells[0].y + 20 }), undefined);
});

test("default controls use whole cells rather than clipped maximized edge cells", () => {
  const maximized = { ...module, maximized: true };
  const shown = moduleCells(maximized);
  const slots = buttonToolSlots(maximized, ownedButtonTools(maximized), shown, cells);
  assert.ok(slots.every(({ cell }) => cells.some((item) => item.x === cell.x && item.y === cell.y)));
  assert.equal(new Set(slots.map(({ cell }) => cell)).size, 3);
});

test("shrinking to one cell keeps Delete accessible ahead of custom tools", () => {
  const small = { ...module, id: "placeholder-small", width: 40, height: 47, content: { placeholder: true } };
  const own = hexCells(40, 47, small.anchor, small.offset);
  small.content.tools = [{ id: "button-1", type: "button", action: null, position: { q: 0, r: 0 } }];
  const slots = buttonToolSlots(small, ownedButtonTools(small), own);
  assert.deepEqual(slots.map(({ tool }) => tool.id), ["control-close"]);
  assert.equal(small.content.tools.length, 1, "a temporarily hidden tool was deleted");
});

test("saved tools reject duplicate identities, invalid coordinates and altered predefined actions", () => {
  const tool = { id: "control-close", type: "button", action: "close", position: { q: -1, r: 2 } };
  assert.equal(validButtonTools([tool], module), true);
  assert.equal(validButtonTools([tool, tool], module), false);
  assert.equal(validButtonTools([{ ...tool, position: { q: 1.5, r: 2 } }], module), false);
  assert.equal(validButtonTools([{ ...tool, action: "minimize" }], module), false);
  assert.equal(validButtonTools([{ id: "button-1", type: "button", action: null }], module), true);
});

test("a grouped text tool disappears when it cannot fit and returns unchanged", () => {
  const saved = { ...module, content: {
    textTools: createLabeledInput("label", "input", "group", toolCellPosition(module, cells[12]), "Name", "draft"),
  } };
  const visible = textToolSlots(saved, cells);
  assert.deepEqual(visible.map(({ tool }) => tool.id), ["label", "input"]);
  const occupied = [visible[1].cells[0]];
  assert.deepEqual(textToolSlots(saved, cells, occupied), []);
  assert.equal(reservedTextToolCells(saved, cells).length, 5);
  assert.equal(reservedTextToolCells(saved, cells.slice(0, 14)).length, 2);
  assert.equal(saved.content.textTools[1].text, "draft");
  assert.deepEqual(textToolSlots(saved, cells).map(({ tool }) => tool.id), ["label", "input"]);
});

test("palette excludes control cells even when geometry came from a separate cell list", () => {
  const slots = buttonToolSlots(module, visibleButtonTools(module, true, false), cells);
  const separateCells = cells.map((cell) => ({ ...cell }));
  const palette = paletteToolCells(module, slots, separateCells);
  assert.equal(palette.length, 5);
  assert.ok(palette.every((cell) => !slots.some((slot) =>
    cell.x === slot.cell.x && cell.y === slot.cell.y)));
});

test("palette rearranges around saved text tools when more controls become visible", () => {
  const saved = { ...module, content: {
    textTools: createLabeledInput("label", "input", "group", toolCellPosition(module, cells[12]), "Name", "draft"),
  } };
  const slots = buttonToolSlots(saved, visibleButtonTools(saved, true, false), cells);
  const palette = paletteToolCells(saved, slots, cells);
  assert.equal(palette.length, 5);
  assert.ok(palette.every((cell) => !reservedTextToolCells(saved, cells).includes(cell)));
  assert.equal(textToolSlots(saved, cells, [...slots.map((slot) => slot.cell), ...palette]).length, 2);
});
