/**
 * Duplicate-body detection shared by the editor save and tab import flows.
 * Pure cache/string work: callers decide when to show the resulting notice.
 */
import PresetDOM from "./PresetDOM.js";


const DISPLAY_LIMIT = 3;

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

/**
 * A one-off notice naming the collisions. Chips typed as a shared body resolve
 * to the first key in cache order, so that key is named explicitly.
 * @param {string[]} duplicates
 * @returns {string | null} null when there is nothing to report
 */
function formatBodyNotice(duplicates) {
  if (!duplicates?.length) return null;
  const shown = duplicates.slice(0, DISPLAY_LIMIT).join(", ");
  const extra = duplicates.length - DISPLAY_LIMIT;
  const list = extra > 0 ? `${shown} and ${extra} more` : shown;
  return `Body also used by: ${list}. Chips typed as this body resolve to ${duplicates[0]} (first in cache).`;
}

const HINT_STYLES = /*css*/ `
  .j0n4t-pg-duplicate-hint { margin-top: 2px; font-size: 9px; color: #b8d8ff; }
  .j0n4t-pg-duplicate-hint[hidden] { display: none; }
  .j0n4t-pg-duplicate-hint summary { cursor: pointer; list-style: none; }
  .j0n4t-pg-duplicate-hint summary::before { content: "ℹ "; }
  .j0n4t-pg-duplicate-hint div { padding: 2px 0 0 14px; color: #ddd; }
`;

/**
 * Fills (or hides) an inline hint next to the text being edited. Keys are set
 * as text, never markup.
 * @param {HTMLElement} hint
 * @param {PresetCache} cache
 * @param {string} body
 * @param {string | null} [ownKey=null]
 * @returns {void}
 */
function refreshHint(hint, cache, body, ownKey = null) {
  PresetDOM.injectStyles("j0n4t-pg-duplicate-hint-styles", HINT_STYLES);
  const duplicates = findBodyDuplicates(cache, body, ownKey);
  const notice = formatBodyNotice(duplicates);
  if (!notice) {
    hint.hidden = true;
    hint.replaceChildren();
    return;
  }
  hint.hidden = false;
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Duplicate body — details";
  const text = document.createElement("div");
  text.textContent = notice;
  details.append(summary, text);
  hint.replaceChildren(details);
}

const DuplicateBodyNotice = {
  findBodyDuplicates,
  formatBodyNotice,
  refreshHint,
};

export default DuplicateBodyNotice;

export { findBodyDuplicates, formatBodyNotice, refreshHint };
