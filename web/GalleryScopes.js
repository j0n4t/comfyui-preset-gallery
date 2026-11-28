import {
  STORAGE_KEYS,
  defaultStorage,
  readJson,
  writeJson,
} from "./GalleryStorage.js";

/**
 * The property ComfyUI saves with the node. A numeric node id is only unique
 * inside one graph, so two open workflows would otherwise share a basket.
 */
const NODE_ID_PROPERTY = "pgInstanceId";

/** @returns {string} */
function newId() {
  return `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * @param {any} node
 * @returns {string} the node's stable id, created on first use when there is a node
 */
function ensureNodeId(node) {
  if (!node) return newId();
  node.properties = node.properties || {};
  if (!node.properties[NODE_ID_PROPERTY]) {
    node.properties[NODE_ID_PROPERTY] = newId();
  }
  return node.properties[NODE_ID_PROPERTY];
}

/** @param {unknown} value @returns {string[]} */
function asIdList(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === "string")
    : [];
}

/**
 * One entry per setting: its scope, its default and what a stored value must
 * look like to be used. Changing `scope` here moves the value without touching
 * the component that reads it.
 * @typedef {{scope: "global" | "node" | "tab", fallback: () => any, validate: (value: any) => any}} ScopeField
 */

/** @type {Record<string, ScopeField>} */
const SCOPE_FIELDS = {
  basketTabs: {
    scope: "node",
    fallback: () => null,
    validate: (value) =>
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Array.isArray(value.tabs)
        ? value
        : null,
  },
  rawBasket: {
    scope: "node",
    fallback: () => false,
    validate: (value) => value === true,
  },
  pins: {
    scope: "node",
    fallback: () => [],
    validate: asIdList,
  },
};

/**
 * @param {{ nodeId: string, storage?: Storage | null, getTabId?: () => string }} options
 * @returns {GalleryScopes}
 */
function createGalleryScopes({ nodeId, storage = defaultStorage(), getTabId }) {
  /** @param {string} name @returns {ScopeField} */
  function field(name) {
    const found = SCOPE_FIELDS[name];
    if (!found) throw new Error(`Unknown scoped setting: ${name}`);
    return found;
  }

  /** @param {string} name @returns {string} */
  function ownerId(name) {
    const scope = field(name).scope;
    if (scope === "global") return "global";
    if (scope === "node") return nodeId;
    if (!getTabId) throw new Error(`Scoped setting ${name} needs a tab id`);
    return getTabId();
  }

  /** @param {string} name @returns {string} */
  function key(name) {
    return STORAGE_KEYS.scoped(field(name).scope, ownerId(name));
  }

  /** @param {string} name @returns {*} */
  function get(name) {
    const entry = field(name);
    const blob = readJson(key(name), undefined, storage);
    const saved = blob && typeof blob === "object" && !Array.isArray(blob)
      ? blob[name]
      : undefined;
    const value = entry.validate(saved);
    return value === undefined ? entry.fallback() : value;
  }

  /** @param {string} name @param {*} value */
  function set(name, value) {
    const entry = field(name);
    const blobKey = STORAGE_KEYS.scoped(entry.scope, ownerId(name));
    const saved = readJson(blobKey, {}, storage);
    const blob =
      saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    writeJson(blobKey, { ...blob, [name]: value }, storage);
  }

  return { nodeId, get, set, key, ownerId };
}

export { SCOPE_FIELDS, NODE_ID_PROPERTY, ensureNodeId, createGalleryScopes };
