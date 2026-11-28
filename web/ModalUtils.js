import PresetDOM from "./PresetDOM.js";

/**
 * @typedef {Object} ModalButton
 * @property {string} text
 * @property {string} [className]
 * @property {() => void} [callback]
 * @property {boolean} [isDefault]
 * @property {boolean} [closeOnFinish]
 */

export default class ModalUtils {
  static MODAL_STYLES = /*css*/ `
    .j0n4t-pg-modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.65); backdrop-filter: blur(3px); z-index: 20000; display: flex; align-items: center; justify-content: center; }
    .j0n4t-pg-modal { background: #1f1f1f; border: 1px solid #007acc; border-radius: 8px; min-width: 200px; padding: 16px; box-shadow: 0 8px 24px rgba(0,0,0,0.6); font-family: sans-serif; display: flex; flex-direction: column; gap: 12px; color: #eee; max-height: 90vh; box-sizing: border-box; }
    .j0n4t-pg-modal-content { min-height: 0; overflow-y: auto; }
    .j0n4t-pg-modal-tree-field { min-height: 0; }
    /* Explorer-style picker: controls stay above one scrolling row list. */
    .j0n4t-pg-picker-viewport { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
    .j0n4t-pg-picker-viewport > .j0n4t-pg-selector-container { flex: 1; min-height: 0; }
    .j0n4t-pg-picker-list { display: flex; flex-direction: column; gap: 6px; flex: 1; min-height: 0; overflow-y: auto; }
    .j0n4t-pg-picker-list > .j0n4t-pg-bundle-group > .j0n4t-pg-tree-group-header { position: sticky; top: 0; z-index: 2; background: #141414; }
    .j0n4t-pg-picker-list .j0n4t-pg-selector-tree .j0n4t-pg-tree-group-header { position: sticky; top: var(--pg-picker-header-h, 36px); z-index: 1; background: #141414; }
    .j0n4t-pg-picker-export { --pg-picker-header-h: 24px; }
    .j0n4t-pg-modal-tree-list { height: 55vh; max-height: 560px; }
    .j0n4t-pg-modal.j0n4t-pg-modal-expand { width: 520px; max-width: 90vw; }
    .j0n4t-pg-modal h3 { margin: 0; font-size: 13px; font-weight: bold; color: #fff; display: flex; align-items: center; gap: 6px; }
    .j0n4t-pg-modal-row { display: flex; gap: 10px; width: 100%; }
    .j0n4t-pg-modal-field { display: flex; flex-direction: column; gap: 4px; font-size: 11px; }
    .j0n4t-pg-modal-field label { color: #aaa; font-weight: bold; }
    .j0n4t-pg-modal-field select { background: #111; border: 1px solid #444; color: #fff; padding: 6px; border-radius: 4px; font-size: 11px; outline: none; }
    .j0n4t-pg-modal-field select:focus { border-color: #007acc; }
    .j0n4t-pg-modal-field input:not([type="checkbox"]) { background: #111; border: 1px solid #444; color: #fff; padding: 6px; border-radius: 4px; font-size: 11px; outline: none; width: 100%; box-sizing: border-box; }
    .j0n4t-pg-modal-field input:focus { border-color: #007acc; }
    .j0n4t-pg-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  `;

  static injectStyles() {
    PresetDOM.injectStyles("j0n4t-pg-modal-styles", ModalUtils.MODAL_STYLES);
  }

  /**
   * Create and show a basic alert modal
   * @param {string} message - The message to display
   * @returns {Promise<any>} - Resolves when user clicks OK
   */
  static alert(message) {
    return ModalUtils.show({
      title: "Notice",
      content: `<div style="font-size: 11px; color: #ccc; line-height: 1.4;">${PresetDOM.escapeHTML(message)}</div>`,
      buttons: [{ text: "OK", isDefault: true, closeOnFinish: true }],
    });
  }

  /**
   * Create and show a confirmation modal
   * @param {string} message - The message to display
   * @returns {Promise<boolean>} - Resolves with true if user confirms, false if cancels
   */
  static async confirm(message) {
    const result = await ModalUtils.show({
      title: "Confirmation",
      content: `<div style="font-size: 11px; color: #ccc; line-height: 1.4;">${PresetDOM.escapeHTML(message)}</div>`,
      buttons: [
        { text: "Cancel", closeOnFinish: true, callback: () => false },
        {
          text: "Confirm",
          isDefault: true,
          closeOnFinish: true,
          callback: () => true,
        },
      ],
    });
    return result === true;
  }

  /**
   * Create and show a prompt modal with an input field
   * @param {string} title - The title of the modal
   * @param {string} defaultValue - The default value for the input field
   * @returns {Promise<string|null>} - Resolves with the input value if confirmed, or null if cancelled
   */
  static async prompt(title, defaultValue = "") {
    /** @type {HTMLInputElement | null} */
    let inputEl;
    const result = await ModalUtils.show({
      title,
      expand: true,
      content: `
        <div class="j0n4t-pg-modal-field">
          <input type="text" class="j0n4t-pg-modal-input" value="${PresetDOM.escapeHTML(defaultValue)}" />
        </div>
      `,
      buttons: [
        { text: "Cancel", closeOnFinish: true, callback: () => null },
        {
          text: "OK",
          isDefault: true,
          closeOnFinish: true,
          callback: () => (inputEl ? inputEl.value : null),
        },
      ],
      onOpen: (modal) => {
        inputEl = modal.querySelector(".j0n4t-pg-modal-input");
      },
    });
    return result ?? null;
  }

  /**
   * Create and show a generic modal with custom content
   * @param {Object} options - Modal configuration options
   * @param {string} options.title - The modal title
   * @param {string} options.content - The modal content HTML
   * @param {ModalButton[]} [options.buttons] - Array of button objects
   * @param {boolean} [options.expand] - Whether to expand a modal a little (only useful for ModalUtils.prompt)
   * @param {(modal: HTMLDivElement, overlay: HTMLDivElement) => void} [options.onOpen] - Optional callback executed when modal is opened
   * @returns {Promise<any>} - Resolves with the result from button callbacks
   */
  static show(options) {
    return new Promise((resolve) => {
      ModalUtils.injectStyles();
      const previouslyFocusedElement = /** @type {HTMLElement} */ (
        document.activeElement
      );

      const overlay = document.createElement("div");
      overlay.className = "j0n4t-pg-modal-overlay";
      const modal = document.createElement("div");
      modal.className = `j0n4t-pg-modal${options.expand ? " j0n4t-pg-modal-expand" : ""}`;

      const buttonsHTML = options.buttons
        ? options.buttons
            .map(
              (btn, idx) =>
                `<button type="button" data-index="${idx}" class="j0n4t-pg-btn${btn.className ? " " + btn.className : ""}" ${btn.isDefault ? 'style="background:#007acc;" data-default="true"' : ""}>
            ${PresetDOM.escapeHTML(btn.text)}
          </button>`,
            )
            .join("")
        : `<button type="button" class="j0n4t-pg-btn" style="background:#007acc;" data-default="true">OK</button>`;

      modal.innerHTML = `
        <h3>${PresetDOM.escapeHTML(options.title || "Modal")}</h3>
        <div class="j0n4t-pg-modal-content">${options.content}</div>
        <div class="j0n4t-pg-modal-actions">${buttonsHTML}</div>
      `;
      overlay.appendChild(modal);

      const cleanup = () => {
        document.removeEventListener("keydown", handleKeyDown);
        overlay.remove();
        if (
          previouslyFocusedElement &&
          typeof previouslyFocusedElement.focus === "function"
        ) {
          previouslyFocusedElement.focus();
        }
      };

      const handleKeyDown = (/** @type {KeyboardEvent} */ e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          const cancelBtn = options.buttons
            ? options.buttons.find(
                (b) => b.text.toLowerCase() === "cancel" || !b.isDefault,
              )
            : null;
          if (cancelBtn && cancelBtn.callback) {
            resolve(cancelBtn.callback());
          } else {
            resolve(null);
          }
          cleanup();
        } else if (e.key === "Enter" && !e.ctrlKey) {
          e.preventDefault();
          const defaultBtnEl = /** @type {HTMLElement} */ (
            modal.querySelector('button[data-default="true"]')
          );
          if (defaultBtnEl) defaultBtnEl.click();
        }
      };

      document.addEventListener("keydown", handleKeyDown);

      if (options.buttons) {
        options.buttons.forEach((button, index) => {
          const btnElement = modal.querySelector(
            `button[data-index="${index}"]`,
          );
          if (btnElement) {
            btnElement.addEventListener("click", () => {
              const result = button.callback ? button.callback() : undefined;
              if (button.closeOnFinish) cleanup();
              resolve(result);
            });
          }
        });
      } else {
        modal.querySelector(".j0n4t-pg-btn")?.addEventListener("click", () => {
          cleanup();
          resolve(true);
        });
      }

      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) {
          cleanup();
          resolve(null);
        }
      });

      document.body.appendChild(overlay);
      if (options.onOpen) {
        options.onOpen(modal, overlay);
      }

      requestAnimationFrame(() => {
        setTimeout(() => {
          const inputEl = modal.querySelector("input");
          if (inputEl) {
            inputEl.focus();
            inputEl.select();
          } else {
            const defaultBtnEl = /** @type {HTMLElement} */ (
              modal.querySelector('button[data-default="true"]')
            );
            if (defaultBtnEl) defaultBtnEl.focus();
          }
        }, 50);
      });
    });
  }
}
