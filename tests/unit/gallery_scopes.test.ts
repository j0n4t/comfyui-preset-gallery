import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createGalleryScopes,
  ensureNodeId,
  NODE_ID_PROPERTY,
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

test("ensureNodeId stores one stable id per node", () => {
  const node: { properties?: Record<string, string> } = { properties: {} };
  const first = ensureNodeId(node);
  assert.equal(ensureNodeId(node), first);
  assert.equal(node.properties?.[NODE_ID_PROPERTY], first);
  assert.notEqual(ensureNodeId({ properties: {} }), first);
});
