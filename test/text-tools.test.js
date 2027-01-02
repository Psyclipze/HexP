import assert from "node:assert/strict";
import test from "node:test";
import {
  createLabeledInput, createTextTool, resizeTextTool, splitTextTools, textToolsFit, validTextTools,
} from "../ui/text-tools.js";

const group = () => createLabeledInput("label", "input", "group", { q: -2, r: 1 }, "Name", "hello");
const row = (start, end) => Array.from({ length: end - start + 1 },
  (_, index) => ({ q: start + index, r: 1 }));

test("resizing either component keeps an attached input adjacent without changing text", () => {
  const tools = group();
  const resized = resizeTextTool(tools, "label", 3);
  assert.equal(resized[1].position.q, 1);
  assert.equal(resized[1].text, "hello");
  assert.equal(tools[1].position.q, -1);
  const inputResized = resizeTextTool(resized, "input", 2);
  assert.equal(inputResized[0].width, 3);
  assert.equal(inputResized[1].width, 2);
  assert.equal(validTextTools(inputResized), true);
});

test("placement rejects missing or occupied cells and accepts the group after resize", () => {
  const tools = resizeTextTool(group(), "label", 2);
  assert.equal(textToolsFit(tools, row(-2, 3)), true);
  assert.equal(textToolsFit(tools, row(-2, 2)), false);
  assert.equal(textToolsFit(tools, row(-2, 3), [{ q: 1, r: 1 }]), false);
  assert.equal(textToolsFit([
    { ...createTextTool("input", "wide", { q: -2, r: 1 }), width: Number.MAX_SAFE_INTEGER },
  ], row(-2, 3)), false);
});

test("splitting preserves positions and values, and rejects malformed groups", () => {
  const split = splitTextTools(group(), "group");
  assert.deepEqual(split.map(({ groupId }) => groupId), [undefined, undefined]);
  assert.deepEqual(split.map(({ text }) => text), ["Name", "hello"]);
  assert.equal(validTextTools(split), true);
  assert.equal(validTextTools([group()[0]]), false);
  assert.equal(validTextTools([group()[0], { ...group()[1], position: { q: 0, r: 1 } }]), false);
  assert.throws(() => resizeTextTool(group(), "input", 0), /Invalid/);
});
