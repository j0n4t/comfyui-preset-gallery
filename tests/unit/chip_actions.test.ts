import { test } from "node:test";
import assert from "node:assert/strict";
import "./dom-harness.ts";
import ChipActions from "../../web/ChipActions.js";

const CACHE: PresetCache = {
  "faces/portrait": { preset: "portrait, solo" },
};

function makeChip(id: string, preset?: string): HTMLElement {
  const chip = document.createElement("div");
  chip.dataset.id = id;
  if (preset !== undefined) chip.dataset.preset = preset;
  return chip;
}

function makeEnv() {
  const inpPreset = document.createElement("input");
  const inpName = document.createElement("input");
  document.body.append(inpPreset, inpName);
  let collapsed: boolean | null = null;
  let inputs = 0;
  inpPreset.addEventListener("input", () => inputs++);
  const context = {
    cache: CACHE,
    setPanelCollapseState: (value: boolean) => {
      collapsed = value;
    },
    editor: {
      clearFields: () => {},
      dom: { inpPreset, inpName },
      rawPresetManager: null,
    },
  } as unknown as GalleryContext;
  const located: string[] = [];
  const basket = {
    locatePreset: (key: string) => located.push(key),
  } as unknown as import("../../web/PresetBasket.js").default;
  return {
    context,
    basket,
    inpPreset,
    inpName,
    located,
    state: () => ({ collapsed, inputs }),
  };
}

test("locate resolves the evaluated chip text to its cache key", () => {
  const env = makeEnv();
  ChipActions.locatePreset(
    env.context,
    env.basket,
    makeChip("raw/chip-token", "portrait, solo"),
  );
  assert.deepEqual(env.located, ["faces/portrait"]);
});

test("locate falls back to the chip's own key when the text does not resolve", () => {
  const env = makeEnv();
  ChipActions.locatePreset(
    env.context,
    env.basket,
    makeChip("missing/key", "not in the cache"),
  );
  assert.deepEqual(env.located, ["missing/key"]);
});

test("create seeds the editor from the cached preset body and a clean name", () => {
  const env = makeEnv();
  ChipActions.createPreset(
    env.context,
    makeChip("(faces/portrait:1.2)", "portrait, solo"),
  );
  assert.equal(env.inpPreset.value, "portrait, solo");
  assert.equal(env.inpName.value, "portrait");
  assert.deepEqual(env.state(), { collapsed: false, inputs: 1 });
  assert.equal(document.activeElement, env.inpPreset);
});

test("create uses the raw key when the chip has no cached body", () => {
  const env = makeEnv();
  ChipActions.createPreset(env.context, makeChip("missing/some key!"));
  assert.equal(env.inpPreset.value, "missing/some key!");
  assert.equal(env.inpName.value, "some_key");
});
