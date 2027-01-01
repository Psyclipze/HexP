import { gridToScreen } from "./window-group.js";

const clone = (value) => structuredClone(value);

function requireId(id, type) {
  if (typeof id !== "string" || !id.trim()) throw new TypeError(`${type} requires a non-empty identity`);
}

function requirePosition(position) {
  if (!position || !Number.isInteger(position.q) || !Number.isInteger(position.r)) {
    throw new TypeError("Module positions require integer grid coordinates");
  }
}

function requireLayout(layout) {
  const { area, anchor } = layout ?? {};
  if (!area || ![area.x, area.y, area.width, area.height].every(Number.isSafeInteger) ||
      area.width <= 0 || area.height <= 0 ||
      !anchor || ![anchor.x, anchor.y].every(Number.isFinite)) {
    throw new TypeError("Module layouts require a positive integer area and a finite anchor");
  }
}

// Host, formation and module identities and module contents are independent of Electron windows and
// rendering. A transfer changes membership and position, not the module record or its content.
export function createModuleModel() {
  const hosts = new Map();
  const formations = new Map();
  const modules = new Map();

  const hostSnapshot = (host) => ({ id: host.id, formationIds: [...host.formationIds] });
  const formationSnapshot = (formation) => ({
    id: formation.id,
    hostId: formation.hostId,
    origin: { ...formation.origin },
    moduleIds: [...formation.moduleIds],
  });
  const moduleSnapshot = (module) => clone(module);
  const positionOccupied = (formation, position, exceptId) =>
    [...formation.moduleIds].some((id) => id !== exceptId &&
      modules.get(id).position.q === position.q && modules.get(id).position.r === position.r);

  return {
    createHost(id) {
      requireId(id, "Host");
      if (hosts.has(id)) throw new Error(`Host already exists: ${id}`);
      const host = { id, formationIds: new Set() };
      hosts.set(id, host);
      return hostSnapshot(host);
    },

    createFormation(id, hostId, origin = { x: 0, y: 0 }) {
      requireId(id, "Formation");
      if (formations.has(id)) throw new Error(`Formation already exists: ${id}`);
      requireId(hostId, "Host");
      const host = hosts.get(hostId);
      if (!host) throw new Error(`Unknown host: ${hostId}`);
      if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
        throw new TypeError("Formation origins require finite screen coordinates");
      }
      const formation = { id, hostId, origin: { x: origin.x, y: origin.y }, moduleIds: new Set() };
      formations.set(id, formation);
      host.formationIds.add(id);
      return formationSnapshot(formation);
    },

    addModule({ id, formationId, position, layout, ownerId = id, content = {}, detached = false }) {
      requireId(id, "Module");
      requireId(ownerId, "Module owner");
      if (typeof detached !== "boolean") throw new TypeError("Module detached state must be boolean");
      if (modules.has(id)) throw new Error(`Module already exists: ${id}`);
      const formation = formations.get(formationId);
      if (!formation) throw new Error(`Unknown formation: ${formationId}`);
      requirePosition(position);
      requireLayout(layout);
      if (positionOccupied(formation, position)) {
        throw new Error(`Module position is occupied: ${position.q},${position.r}`);
      }
      const module = {
        id,
        ownerId,
        formationId,
        position: { q: position.q, r: position.r },
        layout: clone(layout),
        content: clone(content),
        detached,
      };
      modules.set(id, module);
      formation.moduleIds.add(id);
      return moduleSnapshot(module);
    },

    transferModule(id, formationId, position, layout, detached) {
      const module = modules.get(id);
      if (!module) throw new Error(`Unknown module: ${id}`);
      const target = formations.get(formationId);
      if (!target) throw new Error(`Unknown formation: ${formationId}`);
      requirePosition(position);
      if (layout !== undefined) requireLayout(layout);
      if (detached !== undefined && typeof detached !== "boolean") {
        throw new TypeError("Module detached state must be boolean");
      }
      if (positionOccupied(target, position, id)) {
        throw new Error(`Module position is occupied: ${position.q},${position.r}`);
      }
      const previous = formations.get(module.formationId);
      previous.moduleIds.delete(id);
      target.moduleIds.add(id);
      module.formationId = formationId;
      module.position = { q: position.q, r: position.r };
      if (layout !== undefined) module.layout = clone(layout);
      if (detached !== undefined) module.detached = detached;
      return moduleSnapshot(module);
    },

    setFormationOrigin(id, origin) {
      const formation = formations.get(id);
      if (!formation) throw new Error(`Unknown formation: ${id}`);
      if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
        throw new TypeError("Formation origins require finite screen coordinates");
      }
      formation.origin = { x: origin.x, y: origin.y };
      return formationSnapshot(formation);
    },

    setModulePlacement(id, position, layout, detached) {
      const module = modules.get(id);
      if (!module) throw new Error(`Unknown module: ${id}`);
      requirePosition(position);
      requireLayout(layout);
      if (detached !== undefined && typeof detached !== "boolean") {
        throw new TypeError("Module detached state must be boolean");
      }
      const formation = formations.get(module.formationId);
      if (positionOccupied(formation, position, id)) {
        throw new Error(`Module position is occupied: ${position.q},${position.r}`);
      }
      module.position = { q: position.q, r: position.r };
      module.layout = clone(layout);
      if (detached !== undefined) module.detached = detached;
      return moduleSnapshot(module);
    },

    setModuleLayout(id, layout) {
      const module = modules.get(id);
      if (!module) throw new Error(`Unknown module: ${id}`);
      requireLayout(layout);
      module.layout = clone(layout);
      return moduleSnapshot(module);
    },

    setModuleContent(id, content) {
      const module = modules.get(id);
      if (!module) throw new Error(`Unknown module: ${id}`);
      module.content = clone(content);
      return moduleSnapshot(module);
    },

    removeModule(id) {
      const module = modules.get(id);
      if (!module) return false;
      formations.get(module.formationId).moduleIds.delete(id);
      modules.delete(id);
      return true;
    },

    getHost(id) {
      const host = hosts.get(id);
      return host ? hostSnapshot(host) : null;
    },

    getFormation(id) {
      const formation = formations.get(id);
      return formation ? formationSnapshot(formation) : null;
    },

    getModule(id) {
      const module = modules.get(id);
      return module ? moduleSnapshot(module) : null;
    },

    getModuleScreenPosition(id) {
      const module = modules.get(id);
      if (!module) return null;
      const { origin } = formations.get(module.formationId);
      return gridToScreen(module.position, origin);
    },

    deleteFormation(id) {
      const formation = formations.get(id);
      if (!formation) return false;
      if (formation.moduleIds.size) throw new Error(`Formation is not empty: ${id}`);
      hosts.get(formation.hostId).formationIds.delete(id);
      formations.delete(id);
      return true;
    },

    deleteHost(id) {
      const host = hosts.get(id);
      if (!host) return false;
      if (host.formationIds.size) throw new Error(`Host still has formations: ${id}`);
      hosts.delete(id);
      return true;
    },
  };
}
