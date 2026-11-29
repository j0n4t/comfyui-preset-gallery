/**
 * The tab-selection modal used by both basket tab IO flows. Export and import
 * differ only in title, button label and what the caller does with the chosen
 * indexes, so the checkbox list and its validation live here once.
 */
import PresetDOM from "./PresetDOM.js";

/**
 * @param {typeof import("./ModalUtils.js").default} ModalUtils
 * @param {Array<{title?: string}>} tabs
 * @param {{title: string, action: string}} options
 * @returns {Promise<number[] | null>} checked indexes, or null when cancelled
 */
async function pickTabs(ModalUtils, tabs, options) {
  const rows = tabs
    .map(
      (tab, index) => `
      <label style="display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer;">
        <input type="checkbox" data-tab-index="${index}" checked />
        <span>${PresetDOM.escapeHTML(tab.title || `Tab ${index + 1}`)}</span>
      </label>
    `,
    )
    .join("");

  /** @type {number[]} */
  let selected = [];
  /** @type {HTMLElement | null} */
  let modalRef = null;
  const confirmed = await ModalUtils.show({
    title: options.title,
    expand: true,
    content: `
      <div style="max-height: 300px; overflow-y: auto;">
        ${rows}
      </div>
    `,
    buttons: [
      { text: "Cancel", closeOnFinish: true, callback: () => null },
      {
        text: options.action,
        isDefault: true,
        closeOnFinish: true,
        callback: () => {
          selected = [];
          modalRef
            ?.querySelectorAll("input[type=checkbox]")
            .forEach((checkbox) => {
              const input = /** @type {HTMLInputElement} */ (checkbox);
              if (!input.checked) return;
              const index = Number(input.dataset.tabIndex);
              if (index >= 0 && index < tabs.length) selected.push(index);
            });
          return true;
        },
      },
    ],
    onOpen: (modal) => {
      modalRef = modal;
    },
  });

  return confirmed ? selected : null;
}

export default pickTabs;
export { pickTabs };
