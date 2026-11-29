import { test } from "node:test";
import assert from "node:assert/strict";
import "./dom-harness.ts";
import DuplicateBodyNotice from "../../web/DuplicateBodyNotice.js";

const { findBodyDuplicates } = DuplicateBodyNotice;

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

test("the name hint opens on hover or click and its links ask to open the key", () => {
  const wrapper = document.createElement("span");
  const opened: string[] = [];
  DuplicateBodyNotice.refreshNameHint(
    wrapper,
    { "a/thing": { preset: "shared" } },
    "shared",
    null,
    (key) => opened.push(key),
  );

  const popup = wrapper.querySelector<HTMLElement>(
    ".j0n4t-pg-duplicate-popup",
  );
  assert.ok(popup);
  assert.equal(popup.hidden, true);
  wrapper.dispatchEvent(new MouseEvent("mouseenter"));
  assert.equal(popup.hidden, false);
  wrapper.dispatchEvent(new MouseEvent("mouseleave"));
  assert.equal(popup.hidden, true);
  wrapper.querySelector<HTMLButtonElement>("button")?.click();
  assert.equal(popup.hidden, false);

  popup.querySelector<HTMLButtonElement>(".j0n4t-pg-duplicate-link")?.click();
  assert.deepEqual(opened, ["a/thing"]);
  assert.equal(popup.hidden, true);
});

