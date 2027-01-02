import { HEX_RADIUS, HEX_WIDTH, screenToGrid } from "./honeycomb.js";
import { textToolsFit } from "./text-tools.js";

export function defaultButtonTools(module) {
  const actions = module.content?.placeholder === true || module.id.startsWith("placeholder-")
    ? ["close"]
    : module.id === "main" ? ["toolbox", "build", "minimize", "maximize", "close"]
    : ["minimize", "maximize", "close"];
  return actions.map((action) => ({ id: `control-${action}`, type: "button", action }));
}

export function validButtonTools(tools, module) {
  if (!Array.isArray(tools)) return false;
  const defaults = new Map(defaultButtonTools(module).map((tool) => [tool.id, tool.action]));
  const ids = new Set();
  return tools.every((tool) => {
    if (!tool || typeof tool.id !== "string" || !tool.id.trim() || ids.has(tool.id) ||
        tool.type !== "button" || (defaults.has(tool.id)
          ? tool.action !== defaults.get(tool.id)
          : tool.id.startsWith("control-") || tool.action !== null)) return false;
    ids.add(tool.id);
    return tool.position === undefined ||
      (Number.isSafeInteger(tool.position?.q) && Number.isSafeInteger(tool.position?.r));
  });
}

export function ownedButtonTools(module) {
  const saved = module.content?.tools ?? [];
  const defaults = defaultButtonTools(module);
  return [
    ...defaults.map((tool) => saved.find((item) => item.id === tool.id) ?? tool),
    ...saved.filter((tool) => !defaults.some((item) => item.id === tool.id)),
  ];
}

export function visibleButtonTools(module, primary, attached) {
  return ownedButtonTools(module).flatMap((tool) => {
    if (tool.action === null) return [tool];
    const placeholder = module.content?.placeholder === true || module.id.startsWith("placeholder-");
    if ((placeholder && attached) || (!placeholder && !primary)) {
      return tool.action === "close" ? [{ ...tool, action: "split" }] : [];
    }
    return [tool];
  });
}

export function toolCellPosition(module, cell) {
  return screenToGrid(cell, {
    x: module.offset.x + module.anchor.x + HEX_WIDTH / 2,
    y: module.offset.y + module.anchor.y + HEX_RADIUS,
  });
}

export function cellAt(cells, point) {
  return cells.find((cell) => {
    const x = Math.abs(point.x - cell.x);
    const y = Math.abs(point.y - cell.y);
    return x <= HEX_WIDTH / 2 && y <= HEX_RADIUS - x / Math.sqrt(3);
  });
}

export function buttonToolSlots(module, tools, cells, whole = cells) {
  if (!cells.length) return [];
  const predefined = tools.filter((tool) => tool.action !== null);
  const topRow = whole.filter((cell) => cell.y === whole[0]?.y).slice(-predefined.length);
  const overflow = predefined.length - topRow.length;
  const defaultCells = [
    ...whole.filter((cell) => cell.y !== whole[0]?.y).slice(0, overflow), ...topRow,
  ].map((cell) => cells.find((item) => Math.hypot(item.x - cell.x, item.y - cell.y) < 0.01));
  const occupied = new Set();
  const slots = new Map();
  for (const group of [predefined, tools.filter((tool) => tool.action === null)]) {
    for (const tool of group.filter((item) => item.position)) {
      const cell = cells.find((candidate) => {
        const position = toolCellPosition(module, candidate);
        return !occupied.has(candidate) && position.q === tool.position.q && position.r === tool.position.r;
      });
      if (cell) {
        occupied.add(cell);
        slots.set(tool.id, cell);
      }
    }
    for (const tool of group) {
      if (slots.has(tool.id)) continue;
      const preferred = defaultCells[predefined.indexOf(tool)];
      const cell = preferred && !occupied.has(preferred) ? preferred : cells.find((item) => !occupied.has(item));
      if (cell) {
        occupied.add(cell);
        slots.set(tool.id, cell);
      }
    }
  }
  return tools.flatMap((tool) => slots.has(tool.id) ? [{ tool, cell: slots.get(tool.id) }] : []);
}

export function textToolSlots(module, cells, occupiedCells = []) {
  const positions = cells.map((cell) => toolCellPosition(module, cell));
  const occupied = occupiedCells.map((cell) => toolCellPosition(module, cell));
  const tools = module.content?.textTools ?? [];
  const slots = [];
  const handled = new Set();
  for (const tool of tools) {
    if (handled.has(tool.id)) continue;
    const unit = tool.groupId === undefined ? [tool] : tools.filter((item) => item.groupId === tool.groupId);
    for (const member of unit) handled.add(member.id);
    if (!textToolsFit(unit, positions, occupied)) continue;
    for (const member of unit) {
      const memberCells = [];
      for (let offset = 0; offset < member.width; offset++) {
        const position = { q: member.position.q + offset, r: member.position.r };
        const index = positions.findIndex((item) => item.q === position.q && item.r === position.r);
        memberCells.push(cells[index]);
        occupied.push(position);
      }
      slots.push({ tool: member, cells: memberCells });
    }
  }
  return slots;
}

export function reservedTextToolCells(module, cells, excludedIds = []) {
  const tools = (module.content?.textTools ?? []).filter((tool) => !excludedIds.includes(tool.id));
  return cells.filter((cell) => {
    const position = toolCellPosition(module, cell);
    return tools.some((tool) => position.r === tool.position.r && position.q >= tool.position.q &&
      position.q - tool.position.q < tool.width);
  });
}

export function paletteToolCells(module, slots, cells) {
  if (module.id !== "toolbox") return [];
  const reserved = new Set(reservedTextToolCells(module, cells));
  const free = cells.filter((cell) => !reserved.has(cell) && !slots.some((slot) =>
    Math.hypot(slot.cell.x - cell.x, slot.cell.y - cell.y) < 0.01));
  return [...free.filter((cell) => cell.y === cells[0]?.y),
    ...free.filter((cell) => cell.y !== cells[0]?.y)].slice(0, 5);
}
