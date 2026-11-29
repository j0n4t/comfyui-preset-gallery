import { test } from "node:test";
import assert from "node:assert/strict";
import "./dom-harness.ts";
import DuplicateBodyNotice from "../../web/DuplicateBodyNotice.js";

const { findBodyDuplicates, formatBodyNotice } = DuplicateBodyNotice;

test("duplicate bodies match case-insensitively and skip the key being saved", () => {
  const cache: PresetCache = {
    "a/thing": { preset: " Shared Body " },
    "b/thing": { preset: "shared body" },
    "c/thing": { preset: "other text" },
  };
  assert.deepEqual(
    findBodyDuplicates(cache, "SHARED BODY", "a/thing"),
    ["b/thing"],
  );
});

test("config entries and hidden aliases are not reported as presets", () => {
  const cache: PresetCache = {
    "a/thing": { preset: "shared body" },
    "_/config/append/a": { preset: "shared body" },
  };
  Object.defineProperty(cache, "main#a/thing", {
    value: cache["a/thing"],
    enumerable: false,
  });
  assert.deepEqual(findBodyDuplicates(cache, "shared body", "new/thing"), [
    "a/thing",
  ]);
});

test("an enumerable shadow copy is a real duplicate", () => {
  const cache: PresetCache = {
    "a/thing": { preset: "shared body" },
    "socks#a/thing": { preset: "shared body" },
  };
  assert.deepEqual(findBodyDuplicates(cache, "shared body"), [
    "a/thing",
    "socks#a/thing",
  ]);
});

test("an empty body has no duplicates", () => {
  assert.deepEqual(
    findBodyDuplicates({ "a/thing": { preset: "x" } }, "   "),
    [],
  );
});

test("refreshHint shows details only while a duplicate exists", () => {
  const hint = document.createElement("div");
  const cache: PresetCache = {
    "a/thing": { preset: "shared" },
    "b/thing": { preset: "shared" },
  };
  DuplicateBodyNotice.refreshHint(hint, cache, "unique", "new/thing");
  assert.equal(hint.hidden, true);

  DuplicateBodyNotice.refreshHint(hint, cache, "SHARED", "new/thing");
  assert.equal(hint.hidden, false);
  assert.equal(
    hint.querySelector("summary")?.textContent,
    "Duplicate body — details",
  );
  assert.ok(hint.textContent?.includes("a/thing, b/thing"));

  DuplicateBodyNotice.refreshHint(hint, cache, "", "new/thing");
  assert.equal(hint.hidden, true);
  assert.equal(hint.childElementCount, 0);
});

test("the notice lists keys, names the first claimant and caps long lists", () => {
  assert.equal(formatBodyNotice([]), null);
  assert.equal(
    formatBodyNotice(["a/thing", "b/thing"]),
    "Body also used by: a/thing, b/thing. Chips typed as this body resolve to a/thing (first in cache).",
  );
  const notice = formatBodyNotice([
    "a/thing",
    "b/thing",
    "c/thing",
    "d/thing",
  ]);
  assert.ok(notice?.includes("a/thing, b/thing, c/thing and 1 more"));
  assert.ok(notice?.includes("resolve to a/thing"));
});
