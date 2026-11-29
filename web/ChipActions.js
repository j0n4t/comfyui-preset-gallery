/**
 * Chip actions shared by the menu's click handlers and the basket's keyboard
 * shortcuts. Both entry points act on the same chip, so the lookup and the
 * editor seeding have one implementation.
 */
import PresetLogic from "./PresetLogic.js";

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

const ChipActions = { locatePreset, createPreset };

export default ChipActions;

export { locatePreset, createPreset };
