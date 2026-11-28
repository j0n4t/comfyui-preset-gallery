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

/** @param {unknown} value @returns {boolean} */
function asTrue(value) {
  return value === true;
}

/** @param {unknown} value @returns {boolean} */
function asNotFalse(value) {
  return value !== false;
}

/** @param {unknown} value @returns {string} */
function asView(value) {
  return typeof value === "string" && ["small", "big", "list"].includes(value)
    ? value
    : "big";
}

/** @param {unknown} value @returns {GalleryHeightMode} */
function asHeightMode(value) {
  return value === "fixed" || value === "unlimited"
    ? value
    : /** @type {GalleryHeightMode} */ ("fit");
}

/** @param {unknown} value @returns {number} */
function asHeight(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 640;
}

/** @param {unknown} value @returns {GalleryPanelSizes} */
function asPanelSizes(value) {
  /** @type {GalleryPanelSizes} */
  const sizes = {};
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? /** @type {Record<string, unknown>} */ (value)
      : {};
  for (const key of /** @type {const} */ (["basket", "editor"])) {
    const size = Number(source[key]);
    if (Number.isFinite(size) && size > 0) sizes[key] = Math.round(size);
  }
  return sizes;
}

/**
 * @param {unknown} value
 * @returns {BasketTabDice}
 */
function asDiceOptions(value) {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? /** @type {Record<string, unknown>} */ (value)
      : {};
  const min = Number(source.min);
  const max = Number(source.max);
  const safeMin = Number.isFinite(min) && min > 0 ? Math.round(min) : 10;
  const requestedMax = Number.isFinite(max) && max > 0 ? Math.round(max) : 20;
  return {
    behavior: source.behavior === "overwrite" ? "overwrite" : "variants",
    onGeneration: source.onGeneration === true,
    onSeedChange: source.onSeedChange === true,
    min: safeMin,
    max: Math.max(safeMin, requestedMax),
  };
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
  disabledLibraries: {
    scope: "tab",
    fallback: () => [],
    validate: asIdList,
  },
  libraryOrder: {
    scope: "tab",
    fallback: () => [],
    validate: asIdList,
  },
  dice: {
    scope: "tab",
    fallback: () => asDiceOptions(null),
    validate: asDiceOptions,
  },
  view: { scope: "global", fallback: () => "big", validate: asView },
  grouped: { scope: "global", fallback: () => true, validate: asNotFalse },
  showHidden: { scope: "global", fallback: () => false, validate: asTrue },
  panelCollapsed: { scope: "global", fallback: () => false, validate: asTrue },
  galleryHidden: { scope: "global", fallback: () => false, validate: asTrue },
  collapsedFolders: {
    scope: "global",
    fallback: () => [],
    validate: asIdList,
  },
  excludedRollFolders: {
    scope: "global",
    fallback: () => [],
    validate: asIdList,
  },
  heightMode: {
    scope: "global",
    fallback: () => /** @type {GalleryHeightMode} */ ("fit"),
    validate: asHeightMode,
  },
  heightFixed: { scope: "global", fallback: () => 640, validate: asHeight },
  rememberPanelSizes: {
    scope: "global",
    fallback: () => false,
    validate: asTrue,
  },
  panelSizes: {
    scope: "global",
    fallback: () => /** @type {GalleryPanelSizes} */ ({}),
    validate: asPanelSizes,
  },
  qualifyChips: { scope: "global", fallback: () => true, validate: asNotFalse },
  showChipLibraryBadges: {
    scope: "global",
    fallback: () => true,
    validate: asNotFalse,
  },
  showGridLibraryBadges: {
    scope: "global",
    fallback: () => true,
    validate: asNotFalse,
  },
};

/**
 * @param {{ nodeId: string, storage?: Storage | null, getTabId?: () => string, fields?: Record<string, ScopeField> }} options
 * @returns {GalleryScopes}
 */
function createGalleryScopes(options) {
  const {
    nodeId,
    storage = defaultStorage(),
    getTabId,
    fields: extraFields,
  } = options;
  /** @type {Record<string, ScopeField>} */
  const fields = { ...SCOPE_FIELDS, ...(extraFields || {}) };
  /** @type {string | null} */
  let activeTabId = null;

  /** @param {string} name @returns {ScopeField} */
  function field(name) {
    const found = fields[name];
    if (!found) throw new Error(`Unknown scoped setting: ${name}`);
    return found;
  }

  /** @returns {string | null} */
  function getActiveTabId() {
    return activeTabId ?? getTabId?.() ?? null;
  }

  /** @param {string | null} id */
  function setActiveTabId(id) {
    activeTabId = id;
  }

  /** @param {string} name @returns {string} */
  function ownerId(name) {
    const scope = field(name).scope;
    if (scope === "global") return "global";
    if (scope === "node") return nodeId;
    const tabId = getActiveTabId();
    if (!tabId) throw new Error(`Scoped setting ${name} needs a tab id`);
    return `${nodeId}:${tabId}`;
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

  /**
   * Copy one tab's tab-scoped values into another, for a new tab that
   * inherits its settings and for a duplicated tab.
   * @param {string} fromTabId
   * @param {string} toTabId
   */
  function cloneTab(fromTabId, toTabId) {
    const from = readJson(
      STORAGE_KEYS.scoped("tab", `${nodeId}:${fromTabId}`),
      null,
      storage,
    );
    /** @type {Record<string, *>} */
    const payload = {};
    for (const [name, entry] of Object.entries(fields)) {
      if (
        entry.scope === "tab" &&
        from &&
        typeof from === "object" &&
        from[name] !== undefined
      ) {
        payload[name] = from[name];
      }
    }
    writeJson(STORAGE_KEYS.scoped("tab", `${nodeId}:${toTabId}`), payload, storage);
  }

  /** @param {string} tabId */
  function clearTab(tabId) {
    storage?.removeItem(STORAGE_KEYS.scoped("tab", `${nodeId}:${tabId}`));
  }

  return {
    nodeId,
    get,
    set,
    key,
    ownerId,
    getActiveTabId,
    setActiveTabId,
    cloneTab,
    clearTab,
  };
}

export { SCOPE_FIELDS, NODE_ID_PROPERTY, ensureNodeId, createGalleryScopes };
