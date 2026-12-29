import { HEX_WIDTH, ROW_HEIGHT } from "../ui/honeycomb.js";

// How far a released window may jump to join another one.
export const SNAP_DISTANCE = 40;
export const SEPARATION_GUARD_MS = 2000;
export const SEPARATION_DISTANCE = 96;

export const AXIAL_NEIGHBOURS = Object.freeze([
  Object.freeze({ q: 1, r: 0 }),
  Object.freeze({ q: 1, r: -1 }),
  Object.freeze({ q: 0, r: -1 }),
  Object.freeze({ q: -1, r: 0 }),
  Object.freeze({ q: -1, r: 1 }),
  Object.freeze({ q: 0, r: 1 }),
]);

export function gridToScreen(position, origin = { x: 0, y: 0 }, scale = 1) {
  if (!position || !Number.isFinite(position.q) || !Number.isFinite(position.r)) {
    throw new TypeError("Grid positions require finite q and r coordinates");
  }
  if (!Number.isFinite(scale) || scale <= 0) throw new TypeError("Scale must be positive");
  return {
    x: origin.x + (HEX_WIDTH * (position.q + position.r / 2)) * scale,
    y: origin.y + (ROW_HEIGHT * position.r) * scale,
  };
}

export function screenToGrid(point, origin = { x: 0, y: 0 }, scale = 1) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new TypeError("Screen positions require finite x and y coordinates");
  }
  if (!Number.isFinite(scale) || scale <= 0) throw new TypeError("Scale must be positive");
  const r = (point.y - origin.y) / (ROW_HEIGHT * scale);
  const q = (point.x - origin.x) / (HEX_WIDTH * scale) - r / 2;
  return roundGridPosition({ q, r });
}

export function roundGridPosition(position) {
  if (!position || !Number.isFinite(position.q) || !Number.isFinite(position.r)) {
    throw new TypeError("Grid positions require finite q and r coordinates");
  }
  let q = Math.round(position.q);
  let r = Math.round(position.r);
  let s = Math.round(-position.q - position.r);
  const qDiff = Math.abs(q - position.q);
  const rDiff = Math.abs(r - position.r);
  const sDiff = Math.abs(s - (-position.q - position.r));
  if (qDiff > rDiff && qDiff > sDiff) q = -r - s;
  else if (rDiff > sDiff) r = -q - s;
  return { q: Object.is(q, -0) ? 0 : q, r: Object.is(r, -0) ? 0 : r };
}

// The movement that puts the moving cells on the target's grid, next to it without overlapping.
// Both are lists of cell centres. It applies only if the windows can touch within the threshold.
// Zigzag edges can touch and still leave holes, so a place up to a tile further with fewer holes wins;
// otherwise the nearest one does. The offset is where the first moving cell ends up on the grid,
// counted from the first target cell.
export function findHexSnap(moving, target, threshold = SNAP_DISTANCE) {
  if (!moving.length || !target.length) return null;
  const origin = target[0];
  const occupied = new Set(target.map((cell) => positionKey(screenToGrid(cell, origin))));
  const shape = moving.map((cell) => screenToGrid(cell, moving[0]));
  const base = screenToGrid(moving[0], origin);
  const radius = threshold + HEX_WIDTH;
  const reach = Math.ceil(radius / ROW_HEIGHT) + 1;
  const neighbours = ({ q, r }) => AXIAL_NEIGHBOURS.map((side) => ({ q: q + side.q, r: r + side.r }));
  let touching = false;
  let best = null;
  for (let r = base.r - reach; r <= base.r + reach; r++) {
    for (let q = base.q - 2 * reach; q <= base.q + 2 * reach; q++) {
      const point = gridToScreen({ q, r }, origin);
      const dx = point.x - moving[0].x;
      const dy = point.y - moving[0].y;
      const distance = Math.hypot(dx, dy);
      if (distance > radius) continue;
      const cells = shape.map((cell) => ({ q: q + cell.q, r: r + cell.r }));
      if (cells.some((cell) => occupied.has(positionKey(cell)))) continue;
      const own = new Set(cells.map(positionKey));
      const seam = cells.flatMap(neighbours).filter((cell) => occupied.has(positionKey(cell)));
      if (!seam.length) continue;
      touching ||= distance <= threshold;
      // Empty places mostly surrounded by the two windows.
      const holes = new Set(seam.flatMap(neighbours).filter((cell) => {
        const key = positionKey(cell);
        if (occupied.has(key) || own.has(key)) return false;
        const around = neighbours(cell).map(positionKey);
        const mine = around.filter((other) => own.has(other)).length;
        return mine && mine + around.filter((other) => occupied.has(other)).length >= 4;
      }).map(positionKey)).size;
      if (!best || holes < best.holes || (holes === best.holes && distance < best.distance)) {
        best = { dx, dy, offset: { q, r }, holes, distance };
      }
    }
  }
  return touching ? best : null;
}

function positionKey(position) {
  return `${position.q},${position.r}`;
}

export function createWindowGroupModel() {
  const groups = new Map();
  const members = new Map();

  const memberGroup = (memberId) => {
    for (const [groupId, group] of groups) {
      if (group.members.has(memberId)) return groupId;
    }
    return null;
  };

  return {
    createGroup(groupId) {
      if (!groupId) throw new TypeError("A group identity is required");
      if (groups.has(groupId)) throw new Error(`Group already exists: ${groupId}`);
      groups.set(groupId, { id: groupId, members: new Map() });
      return this.getGroup(groupId);
    },

    getGroup(groupId) {
      const group = groups.get(groupId);
      if (!group) return null;
      return { id: group.id, memberIds: [...group.members.keys()] };
    },

    addMember(groupId, member) {
      const group = groups.get(groupId);
      if (!group) throw new Error(`Unknown group: ${groupId}`);
      if (!member?.id) throw new TypeError("A member identity is required");
      if (!member.position || !Number.isInteger(member.position.q) || !Number.isInteger(member.position.r)) {
        throw new TypeError("Member position must use integer grid coordinates");
      }
      const existing = members.get(member.id);
      if (existing) {
        const existingGroup = memberGroup(member.id);
        if (existingGroup && existingGroup !== groupId) {
          throw new Error(`Member already belongs to another group: ${member.id}`);
        }
        if (existingGroup === groupId) throw new Error(`Member already exists: ${member.id}`);
      }
      const key = positionKey(member.position);
      if ([...group.members.values()].some((entry) => positionKey(entry.position) === key)) {
        throw new Error(`Member position is occupied: ${key}`);
      }
      const record = existing
        ? {
            ...existing,
            position: { q: member.position.q, r: member.position.r },
            layout: member.layout ? structuredClone(member.layout) : existing.layout,
            owner: member.owner ?? existing.owner,
          }
        : {
            id: member.id,
            position: { q: member.position.q, r: member.position.r },
            layout: member.layout ? structuredClone(member.layout) : null,
            owner: member.owner ?? member.id,
          };
      members.set(member.id, record);
      group.members.set(member.id, record);
      return this.getMember(member.id);
    },

    getMember(memberId) {
      const member = members.get(memberId);
      if (!member) return null;
      return {
        id: member.id,
        position: { ...member.position },
        layout: member.layout ? structuredClone(member.layout) : null,
        owner: member.owner,
        groupId: memberGroup(memberId),
      };
    },

    setMemberLayout(memberId, layout) {
      const member = members.get(memberId);
      if (!member) throw new Error(`Unknown member: ${memberId}`);
      member.layout = structuredClone(layout);
      return this.getMember(memberId);
    },

    moveMember(memberId, position) {
      const member = members.get(memberId);
      if (!member) throw new Error(`Unknown member: ${memberId}`);
      if (!position || !Number.isInteger(position.q) || !Number.isInteger(position.r)) {
        throw new TypeError("Member position must use integer grid coordinates");
      }
      const groupId = memberGroup(memberId);
      if (!groupId) throw new Error(`Member is not in a group: ${memberId}`);
      const group = groups.get(groupId);
      const occupied = [...group.members.values()].some((entry) =>
        entry.id !== memberId && positionKey(entry.position) === positionKey(position));
      if (occupied) throw new Error(`Member position is occupied: ${positionKey(position)}`);
      member.position = { q: position.q, r: position.r };
      return this.getMember(memberId);
    },

    moveGroup(groupId, delta) {
      const group = groups.get(groupId);
      if (!group) throw new Error(`Unknown group: ${groupId}`);
      if (!delta || !Number.isInteger(delta.q) || !Number.isInteger(delta.r)) {
        throw new TypeError("A group move must use integer grid coordinates");
      }
      for (const member of group.members.values()) {
        member.position = { q: member.position.q + delta.q, r: member.position.r + delta.r };
      }
      return this.getGroup(groupId);
    },

    detachMember(memberId) {
      const member = members.get(memberId);
      if (!member) throw new Error(`Unknown member: ${memberId}`);
      const groupId = memberGroup(memberId);
      if (!groupId) return this.getMember(memberId);
      groups.get(groupId).members.delete(memberId);
      return this.getMember(memberId);
    },

    removeMember(memberId) {
      const member = members.get(memberId);
      if (!member) return false;
      const groupId = memberGroup(memberId);
      if (groupId) groups.get(groupId).members.delete(memberId);
      members.delete(memberId);
      return true;
    },

    deleteGroup(groupId) {
      const group = groups.get(groupId);
      if (!group) return false;
      for (const memberId of group.members.keys()) members.delete(memberId);
      groups.delete(groupId);
      return true;
    },

    memberGroup,
  };
}
