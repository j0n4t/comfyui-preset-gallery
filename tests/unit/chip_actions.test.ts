import { test } from "node:test";
import assert from "node:assert/strict";
import "./dom-harness.ts";
import ChipActions from "../../web/ChipActions.js";
import RollManager from "../../web/RollManager.js";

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


function makeSelectionEnv(
  list: string[],
  pinned: string[] = [],
  cache: PresetCache = CACHE,
) {
  const pins = new Set(pinned);
  const calls = {
    writes: [] as string[][],
    transferred: [] as [string, string][],
    opened: [] as [string, boolean | undefined][],
    spawned: [] as unknown[][],
    rerolled: [] as unknown[][],
  };
  const inpPreset = document.createElement("input");
  const inpName = document.createElement("input");
  const context = {
    cache,
    pinnedChips: pins,
    rollManager: new RollManager(),
    getSelectedArray: () => [...list],
    updateWidgetValue: (arr: string[]) => {
      calls.writes.push([...arr]);
      list.length = 0;
      list.push(...arr);
    },
    transferPin: (oldKey: string, newKey: string) => {
      calls.transferred.push([oldKey, newKey]);
      if (pins.has(oldKey)) {
        pins.delete(oldKey);
        pins.add(newKey);
      }
    },
    setPanelCollapseState: () => {},
    openEditorForPreset: (key: string, focus?: boolean) =>
      calls.opened.push([key, focus]),
    editor: {
      clearFields: () => {},
      dom: { inpPreset, inpName },
      rawPresetManager: null,
    },
  } as unknown as GalleryContext;
  const basket = {
    inlineEditorManager: {
      spawn: (...args: unknown[]) => calls.spawned.push(args),
    },
    reRollChipGroup: (...args: unknown[]) => calls.rerolled.push(args),
  } as unknown as import("../../web/PresetBasket.js").default;
  return { context, basket, calls, pins, list };
}

test("edit opens a cached preset and edits an uncached chip inline with its weight", () => {
  const cached = makeSelectionEnv(["faces/portrait"]);
  ChipActions.editPreset(cached.context, cached.basket, makeChip("faces/portrait"), 0, 1);
  assert.deepEqual(cached.calls.opened, [["faces/portrait", true]]);
  assert.deepEqual(cached.calls.spawned, []);

  const inline = makeSelectionEnv([]);
  const chip = makeChip("(missing/raw:1.5)", "evaluated text");
  ChipActions.editPreset(inline.context, inline.basket, chip, 0, 1);
  assert.deepEqual(inline.calls.spawned, [[chip, "(evaluated text:1.5)", 0, 1]]);
});

test("swap seeds an inline edit with the preset body and keeps the weight", () => {
  const env = makeSelectionEnv(["faces/portrait"]);
  const chip = makeChip("(faces/portrait:1.5)");
  ChipActions.swapPreset(env.context, env.basket, chip, 0, 1);
  assert.deepEqual(env.calls.spawned, [[chip, "(portrait, solo:1.5)", 0, 1]]);
});

test("delete removes only the requested span", () => {
  const env = makeSelectionEnv(["a", "b", "c"]);
  ChipActions.deleteSelection(env.context, 1, 2);
  assert.deepEqual(env.calls.writes, [["a", "c"]]);
});

test("disable renames the token and carries its pin with it", () => {
  const env = makeSelectionEnv(["faces/portrait"], ["faces/portrait"]);
  ChipActions.toggleDisabled(env.context, [0]);
  assert.deepEqual(env.list, ["~faces/portrait~"]);
  assert.deepEqual(env.calls.transferred, [["faces/portrait", "~faces/portrait~"]]);
  assert.deepEqual([...env.pins], ["~faces/portrait~"]);
});

test("pin toggle is idempotent on the raw token", () => {
  const env = makeSelectionEnv([]);
  assert.equal(ChipActions.togglePin(env.context, "faces/portrait"), true);
  assert.equal(ChipActions.togglePin(env.context, "faces/portrait"), false);
});

test("setPin applies an explicit state for a whole selection", () => {
  const env = makeSelectionEnv([], ["faces/portrait"]);
  assert.equal(ChipActions.setPin(env.context, "faces/portrait", false), false);
  assert.equal(ChipActions.setPin(env.context, "scenery/hills", true), true);
  assert.equal(ChipActions.togglePin(env.context, "faces/portrait"), true);
});

test("deleteSpans removes several spans in one widget write", () => {
  const env = makeSelectionEnv(["a", "b", "c", "d", "e"]);
  ChipActions.deleteSpans(env.context, [
    { start: 3, end: 4 },
    { start: 1, end: 2 },
  ]);
  assert.deepEqual(env.list, ["a", "c", "e"]);
  assert.equal(env.calls.writes.length, 1);
});

test("weight helpers toggle the panel and step the input", () => {
  const popup = document.createElement("div");
  const modifier = document.createElement("div");
  modifier.className = "j0n4t-pg-weight-modifier";
  modifier.style.display = "none";
  const input = document.createElement("input");
  input.className = "j0n4t-pg-weight-input";
  input.value = "1.20";
  modifier.appendChild(input);
  popup.appendChild(modifier);
  document.body.append(popup);

  ChipActions.toggleWeightPanel(popup);
  assert.equal(modifier.style.display, "flex");
  assert.equal(document.activeElement, input);
  let changes = 0;
  input.addEventListener("change", () => changes++);
  ChipActions.adjustWeight(popup, 0.05);
  assert.equal(input.value, "1.25");
  assert.equal(changes, 1);
});

test("reroll delegates to the basket that owns the roll state", () => {
  const env = makeSelectionEnv([]);
  ChipActions.rerollGroup(env.basket, 2, "faces", "0");
  assert.deepEqual(env.calls.rerolled, [[2, "faces", "0"]]);
});


test("a roll window covers only the target chip's replayed rolls", () => {
  const cache: PresetCache = {
    "color/red": { preset: "red" },
    "color/blue": { preset: "blue" },
  };
  const env = makeSelectionEnv(["{color}", "{color}"], [], cache);
  const first = ChipActions.getVariantRollWindow(env.context, 0, "color");
  const second = ChipActions.getVariantRollWindow(env.context, 1, " color ");

  assert.ok(first && second);
  assert.deepEqual([first.start, first.end], [0, 1]);
  assert.deepEqual([second.start, second.end], [1, 2]);
  assert.equal(second.group, "color");
  assert.equal(
    ChipActions.getVariantRollWindow(env.context, 5, "color"),
    null,
    "a chip outside the list has no window",
  );
  assert.equal(
    ChipActions.getVariantRollWindow(env.context, 0, "my group")?.group,
    "my_group",
  );
});
