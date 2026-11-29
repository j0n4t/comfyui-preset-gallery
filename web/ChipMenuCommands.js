import PresetLogic from "./PresetLogic.js";
import ChipActions from "./ChipActions.js";
import ChipProjection from "./ChipProjection.js";
import RollManager from "./RollManager.js";

/**
 * Variant-editing and selection commands for the basket chip popup.
 *
 * This module owns everything the user can do to a chip's variant block through
 * the popup: pin/unpin, weight toggle/change, edit, swap, locate, create, delete,
 * variant-group selection and editing, re-roll, and the keyboard shortcuts that
 * trigger those actions.
 *
 * It does NOT render or position the popup (that stays in ChipMenuManager), and
 * it does not write the selection to the widget. Those pieces belong to the
 * popup container / basket mutation boundary so that a single edit still
 * produces exactly one Basket render (see docs/app-logic-refactor-plan.md).
 */
export default class ChipMenuCommands {
  /**
   * @param {import("./ChipMenuManager.js").default} manager
   * @param {GalleryContext} context
   * @param {import("./PresetBasket.js").default} delegateBasket
   */
  constructor(manager, context, delegateBasket) {
    this.manager = manager;
    this.context = context;
    this.basket = delegateBasket;
  }

  /**
   * @param {KeyboardEvent} e
   * @param {HTMLElement|null} activeChipMenuEl
   * @param {HTMLElement} popup
   */
  onKeyCommand(e, activeChipMenuEl, popup) {
    const target = /** @type {HTMLElement} */ (e.target);
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "c" &&
      target.tagName !== "INPUT" &&
      target.tagName !== "TEXTAREA"
    ) {
      e.preventDefault();
      e.stopPropagation();
      this.basket.copySelectedChips(activeChipMenuEl ?? undefined);
      return;
    }
    if (e.key === "Delete") {
      e.stopPropagation();
      e.preventDefault();
      const delEl = /** @type {HTMLElement} */ (
        popup.querySelector('[data-action="del"]')
      );
      if (delEl) delEl.click();
      return;
    }
    if (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA") {
      const keyMap = {
        p: "pin",
        s: "swap",
        e: "edit",
        l: "locate",
        c: "create",
        w: "toggle-weight",
        d: "disable",
      };
      const action =
        keyMap[/** @type {keyof typeof keyMap} */ (e.key.toLowerCase())];
      if (action) {
        e.stopPropagation();
        e.preventDefault();
        const actionEl = /** @type {HTMLElement} */ (
          popup.querySelector(`[data-action="${action}"]`)
        );
        if (actionEl) actionEl.click();
      }
    }
  }

  /**
   * @param {Event} e
   * @param {HTMLElement} actionEl
   * @param {HTMLElement} chipElement
   * @param {number} startIndex
   * @param {number} endIndex
   * @param {HTMLElement} popup
   * @returns {boolean} true when the popup should close with restoreFocus=false
   */
  onAction(e, actionEl, chipElement, startIndex, endIndex, popup) {
    e.stopPropagation();
    const action = actionEl.dataset.action;

    if (action === "pin") {
      const currentList = this.context.getSelectedArray();
      const rawToken = currentList.slice(startIndex, endIndex).join(", ");
      const pinned = ChipActions.togglePin(this.context, rawToken);
      chipElement.classList.toggle("pinned", pinned);
      actionEl.classList.toggle("active-pin", pinned);
      actionEl
        .querySelector("svg")
        ?.setAttribute("fill", pinned ? "currentColor" : "none");
      actionEl.title = pinned ? "Unpin" : "Pin";
      this.context.savePins();
      this.basket.saveCurrentState();
      return false;
    }

    if (action === "toggle-weight") {
      ChipActions.toggleWeightPanel(popup);
      return false;
    }

    if (action === "weight-minus" || action === "weight-plus") {
      ChipActions.adjustWeight(
        popup,
        action === "weight-plus" ? 0.05 : -0.05,
      );
      return false;
    }

    if (action === "edit") {
      ChipActions.editPreset(
        this.context,
        this.basket,
        chipElement,
        startIndex,
        endIndex,
      );
      return true;
    } else if (action === "swap") {
      ChipActions.swapPreset(
        this.context,
        this.basket,
        chipElement,
        startIndex,
        endIndex,
      );
      return true;
    } else if (action === "locate") {
      ChipActions.locatePreset(this.context, this.basket, chipElement);
      return true;
    } else if (action === "create") {
      ChipActions.createPreset(this.context, chipElement);
      return true;
    } else if (action === "del") {
      ChipActions.deleteSelection(this.context, startIndex, endIndex);
      return true;
    } else if (action === "disable") {
      const indexes = Array.from(
        { length: Math.max(0, endIndex - startIndex) },
        (_, i) => startIndex + i,
      );
      ChipActions.toggleDisabled(this.context, indexes);
      return false;
    }
    return true;
  }

  /**
   * @param {HTMLElement} chipElement
   * @param {HTMLElement} rerollBtn
   * @param {number} chipIndex
   * @param {string} group
   * @param {string} gIndex
   * @returns {boolean} true when the popup should close with restoreFocus=true
   */
  onReroll(chipElement, rerollBtn, chipIndex, group, gIndex) {
    ChipActions.rerollGroup(this.basket, chipIndex, group, gIndex);
    return true;
  }

  /**
   * @param {HTMLElement} chipElement
   * @param {HTMLElement} editVarBtn
   * @param {HTMLElement} popup
   */
  onEditVar(chipElement, editVarBtn, popup) {
    const group = editVarBtn.dataset.group;
    const gIndex = Number(editVarBtn.dataset.gindex);
    const inputEl = /** @type {HTMLInputElement} */ (
      popup.querySelector(
        `input.j0n4t-pg-var-input[data-group="${group}"][data-gindex="${gIndex}"]`,
      )
    );
    let rawVal = inputEl?.value;
    if (rawVal === "🚫 None (Omit)" || inputEl?.dataset.key === "none") return;
    let variantKey = this.manager._resolveInputValue(inputEl, rawVal);
    if (!variantKey) {
      const chipIndex = Number(chipElement.dataset.index);
      if (!isNaN(chipIndex)) {
        const activeList = this.context.getSelectedArray();
        const chipsData = ChipProjection.getGroupedChips(
          activeList,
          this.context.cache,
        );
        const tracer = new RollManager(this.context.rollManager.rolls);
        const targetGroup =
          group?.trim().toLowerCase().replace(/\s+/g, "_") || "";
        for (let i = 0; i < chipsData.length; i++) {
          const startCounts = tracer.cloneCounts();
          PresetLogic.expandRecursively(
            chipsData[i].styleKey,
            this.context.cache,
            new Set(),
            tracer,
          );
          if (i === chipIndex) {
            const targetRollIndex = (startCounts[targetGroup] || 0) + gIndex;
            variantKey = tracer.peekRoll(targetGroup, targetRollIndex);
            break;
          }
        }
      }
    }
    if (variantKey) {
      const presetMatch = PresetLogic.findPresetMatch(
        variantKey,
        this.context.cache,
      );
      if (presetMatch) variantKey = presetMatch.key;
      this.context.openEditorForPreset(variantKey, true);
    }
  }

  /**
   * @param {HTMLInputElement} inputEl  - the variant input (already on the popup)
   * @param {HTMLElement} chipElement
   * @returns {[string, boolean] | null} new style key + whether the core changed, or null if unchanged
   */
  onVariantChange(inputEl, chipElement) {
    const group = inputEl.dataset.group || "";
    const gIndex = Number(inputEl.dataset.gindex);
    const rootGroup = inputEl.dataset.rootGroup;
    const isSub = inputEl.dataset.issub === "true";
    const rawVal = inputEl.value;
    const selectedVal = this.manager._resolveInputValue(inputEl, rawVal);
    inputEl.dataset.key = selectedVal;

    const groupRegex = PresetLogic.createGroupRegex(group);
    const replacement = selectedVal
      ? `{${group}:${selectedVal}}`
      : `{${group}}`;

    const currentKey = chipElement.dataset.id || "";
    const currentPreset = chipElement.dataset.preset || "";
    const {
      core: activeCoreKey,
      isWeighted: isActiveWeighted,
      weightStr: activeWeight,
    } = PresetLogic.parseWeight(currentKey);
    const unrolled = PresetLogic.getUnrolledTemplate(
      activeCoreKey,
      this.context.cache,
    );

    /**
     * @param {string} str
     * @param {RegExp} regex
     * @param {string} replStr
     */
    const replaceNth = (str, regex, replStr) => {
      let matchCount = 0;
      return str.replace(
        regex,
        /** @param {string} match */ (match) => {
          if (matchCount === gIndex) {
            matchCount++;
            return replStr;
          }
          matchCount++;
          return match;
        },
      );
    };

    let newStyleKey = currentKey;
    let coreReplaced = false;

    if (currentKey.match(groupRegex)) {
      const attempt = replaceNth(currentKey, groupRegex, replacement);
      if (attempt !== currentKey) newStyleKey = attempt;
    }
    if (newStyleKey === currentKey && isSub && rootGroup) {
      newStyleKey = PresetLogic.replaceNestedRoot(
        currentKey,
        rootGroup,
        group,
        replacement,
      );
    }
    if (newStyleKey === currentKey && currentPreset.match(groupRegex)) {
      const attempt = replaceNth(currentPreset, groupRegex, replacement);
      if (attempt !== currentPreset) newStyleKey = attempt;
    }
    if (newStyleKey === currentKey && isSub && rootGroup) {
      const attempt = PresetLogic.replaceNestedRoot(
        currentPreset,
        rootGroup,
        group,
        replacement,
      );
      if (attempt !== currentPreset) newStyleKey = attempt;
    }
    if (newStyleKey === currentKey && unrolled.match(groupRegex)) {
      const attempt = replaceNth(unrolled, groupRegex, replacement);
      if (attempt !== unrolled) {
        newStyleKey = isActiveWeighted
          ? `(${attempt}:${activeWeight})`
          : attempt;
        coreReplaced = true;
      }
    }
    if (newStyleKey === currentKey) return null;

    chipElement.dataset.id = newStyleKey;
    chipElement.dataset.preset = coreReplaced ? "" : newStyleKey;
    return [newStyleKey, coreReplaced];
  }

  /**
   * @param {HTMLElement} chipElement
   * @param {HTMLInputElement} inputEl  - the weight input (already on the popup)
   * @returns {string | undefined} the new style key, or undefined when the value is invalid
   */
  onWeightChange(chipElement, inputEl) {
    let val = parseFloat(inputEl.value);
    if (isNaN(val)) return;
    const currentKey = chipElement.dataset.id || "";
    const { core: activeCoreKey } = PresetLogic.parseWeight(currentKey);
    const finalNewKey =
      val === 1.0
        ? activeCoreKey
        : `(${activeCoreKey}:${Number(val.toFixed(2))})`;
    chipElement.dataset.id = finalNewKey;
    return finalNewKey;
  }
}
