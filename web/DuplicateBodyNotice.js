/**
 * Duplicate-body detection for the preset editor's ℹ icon next to the name
 * field. Detection is pure cache work; this module also owns the icon markup.
 */
import PresetDOM from "./PresetDOM.js";


/**
 * Other presets whose body is exactly the same text, case-insensitively.
 * Non-enumerable `lib#key` aliases name the same entry as their plain key, so
 * they are skipped; enumerable shadow copies are real presets and are kept.
 * @param {PresetCache} cache
 * @param {string} body
 * @param {string | null} [ownKey=null]
 * @returns {string[]} keys in cache order
 */
function findBodyDuplicates(cache, body, ownKey = null) {
  const normalized = (body || "").trim().toLowerCase();
  if (!normalized) return [];
  const keys = [];
  for (const key of Object.getOwnPropertyNames(cache)) {
    if (key === ownKey) continue;
    if (key.startsWith("_/config/")) continue;
    const descriptor = Object.getOwnPropertyDescriptor(cache, key);
    if (descriptor && !descriptor.enumerable) continue;
    const candidate = (cache[key]?.preset || "").trim().toLowerCase();
    if (candidate && candidate === normalized) keys.push(key);
  }
  return keys;
}

const HINT_STYLES = /*css*/ `
  .j0n4t-pg-duplicate-name-hint { display: inline-block; position: relative; }
  .j0n4t-pg-duplicate-name-hint[hidden] { display: none; }
  .j0n4t-pg-duplicate-btn { background: transparent; border: none; color: #b8d8ff; cursor: pointer; font-size: 11px; padding: 2px 4px; }
  .j0n4t-pg-duplicate-popup { position: absolute; top: calc(100% + 2px); right: 0; z-index: 10002; background: #1f1f1fe8; border: 1px solid #007acc; border-radius: 4px; padding: 4px 6px; min-width: 160px; max-width: 260px; max-height: 140px; overflow-y: auto; font-size: 9px; color: #ddd; box-shadow: 0 3px 10px rgba(0,0,0,0.5); }
  .j0n4t-pg-duplicate-popup[hidden] { display: none; }
  .j0n4t-pg-duplicate-link { display: block; background: transparent; border: none; color: #9fd0ff; cursor: pointer; padding: 1px 0; font-size: 9px; text-align: left; }
  .j0n4t-pg-duplicate-link:hover { text-decoration: underline; }
`;

/**
 * Small ℹ button beside the preset name. Hover or click opens a popup listing
 * the other keys; clicking one asks the caller to open that preset.
 * @param {HTMLElement} wrapper
 * @param {string[]} duplicates
 * @param {(key: string) => void} onOpen
 * @returns {void}
 */
function renderNameHint(wrapper, duplicates, onOpen) {
  PresetDOM.injectStyles("j0n4t-pg-duplicate-hint-styles", HINT_STYLES);
  if (!duplicates.length) {
    wrapper.hidden = true;
    wrapper.replaceChildren();
    return;
  }
  wrapper.hidden = false;
  let button = /** @type {HTMLButtonElement | null} */ (
    wrapper.querySelector("button.j0n4t-pg-duplicate-btn")
  );
  let popup = /** @type {HTMLElement | null} */ (
    wrapper.querySelector(".j0n4t-pg-duplicate-popup")
  );
  if (!button || !popup) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "j0n4t-pg-duplicate-btn";
    button.textContent = "ℹ";
    popup = document.createElement("div");
    popup.className = "j0n4t-pg-duplicate-popup";
    popup.hidden = true;
    wrapper.replaceChildren(button, popup);
    wrapper.addEventListener("mouseenter", () => {
      popupEl.hidden = false;
    });
    wrapper.addEventListener("mouseleave", () => {
      popupEl.hidden = true;
    });
    button.addEventListener("click", () => {
      popupEl.hidden = !popupEl.hidden;
    });
  }
  const popupEl = popup;
  popupEl.replaceChildren();
  const label = document.createElement("div");
  label.textContent = "duplicate body:";
  popupEl.appendChild(label);
  for (const key of duplicates) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "j0n4t-pg-duplicate-link";
    link.textContent = key;
    link.addEventListener("click", () => {
      popupEl.hidden = true;
      onOpen(key);
    });
    popupEl.appendChild(link);
  }
}

/**
 * Fills (or hides) the ℹ button beside the name field.
 * @param {HTMLElement} wrapper
 * @param {PresetCache} cache
 * @param {string} body
 * @param {string | null} ownKey
 * @param {(key: string) => void} onOpen
 * @returns {void}
 */
function refreshNameHint(wrapper, cache, body, ownKey, onOpen) {
  renderNameHint(wrapper, findBodyDuplicates(cache, body, ownKey), onOpen);
}

const DuplicateBodyNotice = {
  findBodyDuplicates,
  renderNameHint,
  refreshNameHint,
};

export default DuplicateBodyNotice;

export {
  findBodyDuplicates,
  renderNameHint,
  refreshNameHint,
};
