import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createGalleryScopes,
  ensureNodeId,
  NODE_ID_PROPERTY,
  SCOPE_FIELDS,
} from "../../web/GalleryScopes.js";
import { STORAGE_KEYS } from "../../web/GalleryStorage.js";

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

test("scoped keys use their own namespace", () => {
  assert.equal(STORAGE_KEYS.scoped("node", "pg_1"), "pg:v2:node:pg_1");
  assert.equal(STORAGE_KEYS.scoped("tab", "pg_1:tab_2"), "pg:v2:tab:pg_1:tab_2");
});

test("node-scoped values are independent for two node owners", () => {
  const storage = fakeStorage();
  const a = createGalleryScopes({ nodeId: "pg_a", storage });
  const b = createGalleryScopes({ nodeId: "pg_b", storage });

  a.set("rawBasket", true);
  a.set("basketTabs", { tabs: [{ id: "tab_1" }], activeTabId: "tab_1" });

  assert.equal(a.get("rawBasket"), true);
  assert.equal(b.get("rawBasket"), false);
  assert.deepEqual(b.get("basketTabs"), null);
  assert.ok(storage.getItem("pg:v2:node:pg_a"));
  assert.equal(storage.getItem("pg:v2:node:pg_b"), null);
});

test("legacy and malformed values are ignored", () => {
  const storage = fakeStorage({
    [STORAGE_KEYS.rawBasket]: "true",
    [STORAGE_KEYS.basketTabs]: JSON.stringify({ tabs: [], activeTabId: null }),
    "pg:v2:node:pg_a": "not json",
  });
  const scopes = createGalleryScopes({ nodeId: "pg_a", storage });

  assert.equal(scopes.get("rawBasket"), false, "the old global key is ignored");
  assert.deepEqual(scopes.get("basketTabs"), null);
  assert.deepEqual(scopes.get("pins"), []);

  scopes.set("pins", ["a", 3]);
  assert.deepEqual(scopes.get("pins"), ["a"], "non-string ids are dropped");
});

test("the remaining display fields are global-scoped", () => {
  for (const name of [
    "view",
    "grouped",
    "showHidden",
    "panelCollapsed",
    "galleryHidden",
    "collapsedFolders",
    "excludedRollFolders",
    "heightMode",
    "heightFixed",
    "rememberPanelSizes",
    "panelSizes",
    "qualifyChips",
    "showChipLibraryBadges",
    "showGridLibraryBadges",
  ]) {
    assert.equal(SCOPE_FIELDS[name].scope, "global", name);
  }
});

test("the library and dice fields are tab-scoped", () => {
  assert.equal(SCOPE_FIELDS.disabledLibraries.scope, "tab");
  assert.equal(SCOPE_FIELDS.libraryOrder.scope, "tab");
  assert.equal(SCOPE_FIELDS.dice.scope, "tab");
});

const TAB_FIELD = {
  probe: {
    scope: "tab" as const,
    fallback: () => false,
    validate: (value: unknown) => value === true,
  },
};

test("tab-scoped values follow the active tab and stay isolated", () => {
  const storage = fakeStorage();
  const scopes = createGalleryScopes({
    nodeId: "pg_a",
    storage,
    fields: TAB_FIELD,
  });

  scopes.setActiveTabId("tab_1");
  scopes.set("probe", true);
  assert.equal(scopes.key("probe"), "pg:v2:tab:pg_a:tab_1");
  scopes.setActiveTabId("tab_2");
  assert.equal(scopes.get("probe"), false);
  scopes.setActiveTabId("tab_1");
  assert.equal(scopes.get("probe"), true);
});

test("tab owners are node-specific", () => {
  const storage = fakeStorage();
  const a = createGalleryScopes({ nodeId: "pg_a", storage, fields: TAB_FIELD });
  const b = createGalleryScopes({ nodeId: "pg_b", storage, fields: TAB_FIELD });
  a.setActiveTabId("tab_1");
  b.setActiveTabId("tab_1");

  a.set("probe", true);
  assert.equal(b.get("probe"), false);
});

test("cloneTab copies tab-scoped values, not node-scoped ones", () => {
  const storage = fakeStorage();
  const scopes = createGalleryScopes({
    nodeId: "pg_a",
    storage,
    fields: TAB_FIELD,
  });
  scopes.setActiveTabId("tab_1");
  scopes.set("probe", true);
  scopes.set("rawBasket", true);

  scopes.cloneTab("tab_1", "tab_2");
  scopes.setActiveTabId("tab_2");
  assert.equal(scopes.get("probe"), true);
  const copied = JSON.parse(storage.getItem("pg:v2:tab:pg_a:tab_2")!);
  assert.deepEqual(Object.keys(copied), ["probe"], "no node field is copied");
  assert.equal(
    scopes.get("rawBasket"),
    true,
    "node-scoped values stay shared across tabs",
  );
});

test("clearTab drops only that tab's values", () => {
  const storage = fakeStorage();
  const scopes = createGalleryScopes({
    nodeId: "pg_a",
    storage,
    fields: TAB_FIELD,
  });
  scopes.setActiveTabId("tab_1");
  scopes.set("probe", true);
  scopes.setActiveTabId("tab_2");
  scopes.set("probe", true);

  scopes.clearTab("tab_1");
  assert.equal(
    storage.getItem("pg:v2:tab:pg_a:tab_1"),
    null,
    "only the closed tab's blob is removed",
  );
  assert.equal(scopes.get("probe"), true);
  scopes.setActiveTabId("tab_1");
  assert.equal(scopes.get("probe"), false);
});

test("ensureNodeId stores one stable id per node", () => {
  const node: { properties?: Record<string, string> } = { properties: {} };
  const first = ensureNodeId(node);
  assert.equal(ensureNodeId(node), first);
  assert.equal(node.properties?.[NODE_ID_PROPERTY], first);
  assert.notEqual(ensureNodeId({ properties: {} }), first);
});
