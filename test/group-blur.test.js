import assert from "node:assert/strict";
import { test } from "node:test";
import { shareBlur } from "../electron/group-blur.js";

const member = ({ x = 0, able = true } = {}) => {
  const self = {
    canShare: () => able,
    getBounds: () => ({ x, y: 0, width: 800, height: 600 }),
    share: (borrowed, lent) => Object.assign(self, { borrowed, lent }),
  };
  return self;
};

test("one window draws the blur of the others", () => {
  const members = [member(), member()];
  assert.equal(shareBlur(members), members[0]);
  assert.deepEqual(members[0].borrowed, [members[1]]);
  assert.equal(members[0].lent, false);
  assert.equal(members[1].lent, true);
});

test("members that cannot share and other-display windows keep their own blur", () => {
  const members = [member({ able: false }), member(), member({ x: 800 })];
  assert.equal(shareBlur(members), null);
  for (const each of members) {
    assert.deepEqual(each.borrowed, []);
    assert.equal(each.lent, false);
  }
});
