/**
 * Chip actions shared by the menu's click handlers and the basket's keyboard
 * shortcuts. Both entry points act on the same chip, so the lookup and the
 * editor seeding have one implementation.
 */
import PresetLogic from "./PresetLogic.js";
import ChipProjection from "./ChipProjection.js";
import RollManager from "./RollManager.js";

/**
 * Locates the preset a chip came from. The evaluated text in `data-preset`
 * resolves to a cache key when possible; otherwise the chip's own key is used.
 * @param {GalleryContext} context
 * @param {import("./PresetBasket.js").default} basket
 * @param {HTMLElement} chipElement
 * @returns {void}
 */
function locatePreset(context, basket, chipElement) {
  const styleKey = chipElement.dataset.id || "";
  const { core: coreKey } = PresetLogic.parseWeight(styleKey);
  let locateKey = coreKey;
  const presetVal = chipElement.dataset.preset;
  if (presetVal) {
    const presetMatch = PresetLogic.findPresetMatch(presetVal, context.cache);
    if (presetMatch) locateKey = presetMatch.key;
  }
  basket.locatePreset(locateKey);
}

/**
 * Seeds the editor with a new preset made from the chip: its body (or its raw
 * key when it has no cached body) and a name derived from that key.
 * @param {GalleryContext} context
 * @param {HTMLElement} chipElement
 * @returns {void}
 */
function createPreset(context, chipElement) {
  const styleKey = chipElement.dataset.id || "";
  const { core: coreKey } = PresetLogic.parseWeight(styleKey);
  const item = context.cache[coreKey];
  context.setPanelCollapseState(false);
  context.editor.clearFields();
  context.editor.dom.inpPreset.value =
    item && item.preset ? item.preset : coreKey;
  context.editor.rawPresetManager?.updateHighlights();
  const cleanName = coreKey
    .replace(/^<(lora|lyco):/i, "")
    .replace(/>$/, "")
    .split(":")[0]
    .split("/")
    .pop()
    ?.replace(/[^a-zA-Z0-9\s-_]/g, "")
    .trim()
    .replace(/\s+/g, "_");
  if (cleanName) context.editor.dom.inpName.value = cleanName;
  context.editor.dom.inpPreset.dispatchEvent(new Event("input"));
  context.editor.dom.inpPreset.focus();
}

/**
 * Opens a cached preset in the editor; an uncached chip is edited inline using
 * its evaluated text, re-wrapped in the chip's weight when it has one.
 * @param {GalleryContext} context
 * @param {import("./PresetBasket.js").default} basket
 * @param {HTMLElement} chipElement
 * @param {number} startIndex
 * @param {number} endIndex
 * @returns {void}
 */
function editPreset(context, basket, chipElement, startIndex, endIndex) {
  const styleKey = chipElement.dataset.id || "";
  const {
    core: coreKey,
    weight: currentWeight,
    isWeighted,
  } = PresetLogic.parseWeight(styleKey);
  if (context.cache[coreKey]) {
    context.openEditorForPreset(coreKey, true);
    return;
  }
  const rawPreset = chipElement.dataset.preset;
  let editVal = styleKey;
  if (isWeighted && rawPreset) {
    editVal = `(${rawPreset}:${currentWeight})`;
  } else if (rawPreset) {
    editVal = rawPreset;
  }
  basket.inlineEditorManager.spawn(
    chipElement,
    editVal,
    startIndex,
    endIndex,
  );
}

/**
 * Replaces the chip's preset body with its evaluated text so it can be swapped
 * inline, keeping the chip's weight.
 * @param {GalleryContext} context
 * @param {import("./PresetBasket.js").default} basket
 * @param {HTMLElement} chipElement
 * @param {number} startIndex
 * @param {number} endIndex
 * @returns {void}
 */
function swapPreset(context, basket, chipElement, startIndex, endIndex) {
  const styleKey = chipElement.dataset.id || "";
  const {
    core: coreKey,
    weight: currentWeight,
    isWeighted,
  } = PresetLogic.parseWeight(styleKey);
  let val = context.cache[coreKey]?.preset || coreKey;
  if (isWeighted && val) val = `(${val}:${currentWeight})`;
  basket.inlineEditorManager.spawn(chipElement, val, startIndex, endIndex);
}

/**
 * Removes several token spans in one widget write. Spans are applied from the
 * end so earlier indexes stay valid.
 * @param {GalleryContext} context
 * @param {Array<{start: number, end: number}>} spans
 * @returns {void}
 */
function deleteSpans(context, spans) {
  const selections = context.getSelectedArray();
  let changed = false;
  for (const { start, end } of [...spans].sort((a, b) => b.start - a.start)) {
    if (start < 0 || start >= end || end > selections.length) continue;
    selections.splice(start, end - start);
    changed = true;
  }
  if (changed) context.updateWidgetValue(selections);
}

/**
 * Removes one selection span from the widget value.
 * @param {GalleryContext} context
 * @param {number} startIndex
 * @param {number} endIndex
 * @returns {void}
 */
function deleteSelection(context, startIndex, endIndex) {
  deleteSpans(context, [{ start: startIndex, end: endIndex }]);
}

/**
 * Toggles the disabled (tilde-wrapped) spelling of the given indexes. The pin
 * moves with each renamed token, whichever entry point asked for the toggle.
 * @param {GalleryContext} context
 * @param {number[]} indexes
 * @returns {void}
 */
function toggleDisabled(context, indexes) {
  const current = context.getSelectedArray();
  const next = [...current];
  for (const index of indexes) {
    if (index < 0 || index >= current.length) continue;
    const token = current[index];
    const changed = PresetLogic.isTildeDisabled(token)
      ? PresetLogic.unwrapTilde(token)
      : `~${token}~`;
    context.transferPin(token, changed);
    next[index] = changed;
  }
  context.updateWidgetValue(next);
}

/**
 * Sets a raw chip token's pinned state explicitly. Multi-select callers decide
 * the state for the whole selection before calling this per chip.
 * @param {GalleryContext} context
 * @param {string} rawToken
 * @param {boolean} pinned
 * @returns {boolean} true when the token is pinned afterwards
 */
function setPin(context, rawToken, pinned) {
  const pins = context.pinnedChips;
  if (!pins) return false;
  if (pinned) pins.add(rawToken);
  else pins.delete(rawToken);
  return pins.has(rawToken);
}

/**
 * Adds or removes a raw chip token from the pinned set.
 * @param {GalleryContext} context
 * @param {string} rawToken
 * @returns {boolean} true when the token is pinned after the toggle
 */
function togglePin(context, rawToken) {
  return setPin(context, rawToken, !context.pinnedChips?.has(rawToken));
}

/**
 * Shows or hides the weight modifier in a chip popup.
 * @param {HTMLElement} popup
 * @returns {void}
 */
function toggleWeightPanel(popup) {
  const modifier = /** @type {HTMLElement | null} */ (
    popup.querySelector(".j0n4t-pg-weight-modifier")
  );
  if (!modifier) return;
  modifier.style.display = modifier.style.display === "none" ? "flex" : "none";
  if (modifier.style.display === "flex") modifier.querySelector("input")?.focus();
}

/**
 * Steps the weight input in a chip popup and commits the change.
 * @param {HTMLElement} popup
 * @param {number} delta
 * @returns {void}
 */
function adjustWeight(popup, delta) {
  const input = /** @type {HTMLInputElement | null} */ (
    popup.querySelector(".j0n4t-pg-weight-input")
  );
  if (!input) return;
  const val = (parseFloat(input.value) || 1.0) + delta;
  input.value = String(Number(val.toFixed(2)));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Replays the rolls of the chips before `chipIndex` on a tracer, then returns
 * that chip's roll window for the group. Editing peeks inside it; rerolling
 * deletes from it. The real roll state is never touched by the walk.
 * @param {GalleryContext} context
 * @param {number} chipIndex
 * @param {string} [groupRaw]
 * @returns {{group: string, start: number, end: number, tracer: RollManager} | null}
 */
function getVariantRollWindow(context, chipIndex, groupRaw) {
  if (!Number.isFinite(chipIndex)) return null;
  const chipsData = ChipProjection.getGroupedChips(
    context.getSelectedArray(),
    context.cache,
  );
  const tracer = new RollManager(context.rollManager.rolls);
  const group = (groupRaw || "").trim().toLowerCase().replace(/\s+/g, "_");
  for (let i = 0; i < chipsData.length; i++) {
    const startCounts = tracer.cloneCounts();
    PresetLogic.expandRecursively(
      chipsData[i].styleKey,
      context.cache,
      new Set(),
      tracer,
    );
    if (i === chipIndex) {
      return {
        group,
        start: startCounts[group] || 0,
        end: tracer.getCount(group),
        tracer,
      };
    }
  }
  return null;
}

/**
 * Delegates a variant reroll to the basket that owns the roll state.
 * @param {import("./PresetBasket.js").default} basket
 * @param {number} chipIndex
 * @param {string} group
 * @param {string} gIndex
 * @returns {void}
 */
function rerollGroup(basket, chipIndex, group, gIndex) {
  basket.reRollChipGroup(chipIndex, group, gIndex);
}

const ChipActions = {
  locatePreset,
  createPreset,
  editPreset,
  swapPreset,
  deleteSelection,
  deleteSpans,
  toggleDisabled,
  setPin,
  togglePin,
  toggleWeightPanel,
  adjustWeight,
  getVariantRollWindow,
  rerollGroup,
};

export default ChipActions;

export {
  locatePreset,
  createPreset,
  editPreset,
  swapPreset,
  deleteSelection,
  deleteSpans,
  toggleDisabled,
  setPin,
  togglePin,
  toggleWeightPanel,
  adjustWeight,
  getVariantRollWindow,
  rerollGroup,
};
