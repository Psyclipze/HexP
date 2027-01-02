function validPosition(position) {
  return Number.isSafeInteger(position?.q) && Number.isSafeInteger(position?.r);
}

function validWidth(width) {
  return Number.isSafeInteger(width) && width > 0;
}

export function createTextTool(type, id, position, text = "") {
  const tool = { id, type, position: { ...position }, width: type === "label" ? 1 : 4, text };
  if (!validTextTools([tool])) throw new TypeError("Invalid text tool");
  return tool;
}

export function createLabeledInput(labelId, inputId, groupId, position, labelText = "", inputText = "") {
  const label = { ...createTextTool("label", labelId, position, labelText), groupId };
  const input = {
    ...createTextTool("input", inputId, { q: position.q + label.width, r: position.r }, inputText),
    groupId,
  };
  const tools = [label, input];
  if (!validTextTools(tools)) throw new TypeError("Invalid labeled input");
  return tools;
}

export function validTextTools(tools) {
  if (!Array.isArray(tools)) return false;
  const ids = new Set();
  const groups = new Map();
  for (const tool of tools) {
    if (!tool || typeof tool.id !== "string" || !tool.id.trim() || ids.has(tool.id) ||
        !["label", "input"].includes(tool.type) || !validPosition(tool.position) ||
        !validWidth(tool.width) || typeof tool.text !== "string" ||
        (tool.groupId !== undefined && (typeof tool.groupId !== "string" || !tool.groupId.trim()))) {
      return false;
    }
    ids.add(tool.id);
    if (tool.groupId !== undefined) {
      const members = groups.get(tool.groupId) ?? [];
      members.push(tool);
      groups.set(tool.groupId, members);
    }
  }
  for (const members of groups.values()) {
    const label = members.find((tool) => tool.type === "label");
    const input = members.find((tool) => tool.type === "input");
    if (members.length !== 2 || !label || !input || label.position.r !== input.position.r ||
        label.position.q + label.width !== input.position.q) return false;
  }
  return true;
}

export function textToolsFit(tools, available, occupied = []) {
  if (!validTextTools(tools) || !Array.isArray(available) || !Array.isArray(occupied)) return false;
  const key = ({ q, r }) => `${q},${r}`;
  const free = new Set(available.map(key));
  const taken = new Set(occupied.map(key));
  for (const tool of tools) {
    if (tool.width > available.length) return false;
    for (let offset = 0; offset < tool.width; offset++) {
      const cell = key({ q: tool.position.q + offset, r: tool.position.r });
      if (!free.has(cell) || taken.has(cell)) return false;
      taken.add(cell);
    }
  }
  return true;
}

export function resizeTextTool(tools, id, width) {
  if (!validTextTools(tools) || !validWidth(width)) throw new TypeError("Invalid text tool or width");
  const tool = tools.find((item) => item.id === id);
  if (!tool) throw new Error(`Unknown text tool: ${id}`);
  const difference = width - tool.width;
  const result = tools.map((item) => {
    if (item.id === id) return { ...item, width };
    if (tool.groupId !== undefined && tool.type === "label" &&
        item.groupId === tool.groupId && item.type === "input") {
      return { ...item, position: { ...item.position, q: item.position.q + difference } };
    }
    return item;
  });
  if (!validTextTools(result)) throw new RangeError("Resizing would exceed valid grid coordinates");
  return result;
}

export function splitTextTools(tools, groupId) {
  if (!validTextTools(tools)) throw new TypeError("Invalid text tools");
  if (typeof groupId !== "string" || !tools.some((tool) => tool.groupId === groupId)) {
    throw new Error("Unknown text tool group");
  }
  return tools.map((tool) => {
    if (tool.groupId !== groupId) return tool;
    const { groupId: _groupId, ...independent } = tool;
    return independent;
  });
}
