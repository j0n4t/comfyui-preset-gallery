/**
 * Suggestion sources shared by every preset picker: raw text, the inline chip
 * editor, the search field, the chip-menu variant inputs and the folder field.
 *
 * These functions only turn a cache plus the text at the cursor into ranked
 * matches (or an HTML string for a row). Each caller still owns its
 * AutocompleteManager, its selection handler and its popup classes, so the
 * syntax rules live in one place without flattening the different commit
 * behaviours into one callback.
 */
import PresetDOM from "./PresetDOM.js";
import PresetDisplay from "./PresetDisplay.js";
import PresetLogic from "./PresetLogic.js";

/**
 * @typedef {Object} TokenContext
 * @property {"group" | "variant" | "preset"} kind Which syntax the cursor sits in.
 * @property {string} group Group name, optionally `lib#`-qualified (variant only).
 * @property {string} query The text to complete.
 */

/**
 * The preset keys a plain token should offer, including a typed `lib#` alias
 * spelling and excluding the preset being edited.
 * @param {PresetCache} cache
 * @param {string} query
 * @param {string | null} [ignorePreset=null]
 * @returns {SearchResult[]}
 */
function getPresetMatches(cache, query, ignorePreset = null) {
  const normalized = (query || "").trim().toLowerCase();
  if (!normalized) return [];
  return PresetDisplay.getTopMatches(
    PresetDisplay.getVisibleKeys(cache, normalized),
    normalized,
    (key) => PresetDisplay.getSearchBlob(key, cache[key]),
    cache,
    ignorePreset,
  );
}

/**
 * Variant group names to offer inside `{...}`. A `lib#` qualifier is kept on
 * the returned value and filters the groups through the same owner rule the
 * chip-menu picker and variant rolls use.
 * @param {PresetCache} cache
 * @param {string} query
 * @returns {SearchResult[]}
 */
function getGroupMatches(cache, query) {
  const { libraryId, key } = PresetLogic.splitQualifiedKey((query || "").trim());
  const folderQuery = key.toLowerCase();
  if (!folderQuery) return [];

  const folders = PresetDisplay.getAllPresetFolders(cache).filter(Boolean);
  // A qualified group offers only folders with presets owned by that library;
  // an unknown library therefore offers nothing instead of every folder.
  const candidates = libraryId
    ? folders.filter(
        (folder) =>
          PresetLogic.getGroupMatches(`${libraryId}#${folder}`, cache).length >
          0,
      )
    : folders;
  const matches = PresetDisplay.getTopMatches(
    candidates,
    folderQuery,
    (folder) => folder.replace(/_/g, " "),
  );
  if (!libraryId) return matches;
  return matches.map(({ item, ...match }) => ({
    ...match,
    item: `${libraryId}#${item}`,
  }));
}

/**
 * The values to offer after `{group:`. The group may carry a `lib#` qualifier,
 * which limits the values to that library's presets.
 * @param {PresetCache} cache
 * @param {string} group
 * @param {string} query
 * @param {{includeVirtualNulls?: boolean}} [options={}]
 * @returns {SearchResult[]}
 */
function getVariantMatches(cache, group, query, options = {}) {
  const presetKeys = PresetLogic.getGroupMatches(group, cache);
  const virtualNulls =
    options.includeVirtualNulls === false
      ? []
      : ["none", "null"].filter(
          (value) =>
            !presetKeys.some(
              (key) => PresetDisplay.getPresetName(key).toLowerCase() === value,
            ),
        );
  return PresetDisplay.getTopMatches(
    [...virtualNulls, ...presetKeys],
    (query || "").trim().toLowerCase(),
    (key) => PresetDisplay.getSearchBlob(key, cache[key]),
    cache,
  );
}

/**
 * Locates the token under the cursor: a group name, a value inside a group, or
 * a plain preset token.
 * @param {string} text
 * @param {number | null | undefined} cursor
 * @returns {TokenContext}
 */
function getTokenContext(text, cursor) {
  const before = (text || "").substring(0, cursor ?? (text || "").length);
  const lastOpen = before.lastIndexOf("{");
  const lastClose = before.lastIndexOf("}");
  if (lastOpen !== -1 && lastOpen > lastClose) {
    const inner = before.substring(lastOpen + 1);
    const colon = inner.indexOf(":");
    if (colon === -1) {
      return { kind: "group", group: "", query: inner.trim().toLowerCase() };
    }
    return {
      kind: "variant",
      group: inner.substring(0, colon).trim().toLowerCase(),
      query: inner.substring(colon + 1).trim().toLowerCase(),
    };
  }
  const comma = before.lastIndexOf(",");
  const token = comma === -1 ? before : before.substring(comma + 1);
  return { kind: "preset", group: "", query: token.trim() };
}

/**
 * Suggestions for whichever token the cursor sits in. The plain-token case
 * carries the preset being edited so a chooser never offers it back.
 * @param {PresetCache} cache
 * @param {string} text
 * @param {number | null | undefined} cursor
 * @param {string | null} [ignorePreset=null]
 * @returns {SearchResult[]}
 */
function getMatchesForToken(cache, text, cursor, ignorePreset = null) {
  const token = getTokenContext(text, cursor);
  if (token.kind === "group") return getGroupMatches(cache, token.query);
  if (token.kind === "variant") {
    return getVariantMatches(cache, token.group, token.query);
  }
  return getPresetMatches(cache, token.query, ignorePreset);
}

/**
 * Row markup for a cache-key suggestion.
 * @param {string} match
 * @param {string} [metaClass]
 * @returns {string}
 */
function renderPresetMatch(match, metaClass = "j0n4t-pg-autocomplete-meta") {
  return `<span>${PresetDOM.escapeHTML(PresetDisplay.toTitleCase(PresetDisplay.getPresetName(match)))}</span><span class="${metaClass}">${PresetDOM.escapeHTML(match)}</span>`;
}

/**
 * Row markup for a variant-group suggestion. The qualifier is part of the
 * value inserted on selection, not part of the folder label shown to the user.
 * @param {string} match
 * @param {string} [metaClass]
 * @returns {string}
 */
function renderGroupMatch(match, metaClass = "j0n4t-pg-autocomplete-meta") {
  const folder = PresetLogic.splitQualifiedKey(match).key;
  return `<span>${PresetDOM.icons.folder} ${PresetDOM.escapeHTML(PresetDisplay.toTitleCase(folder))}</span><span class="${metaClass}">Variant Group</span>`;
}

const PresetAutocomplete = {
  getPresetMatches,
  getGroupMatches,
  getVariantMatches,
  getTokenContext,
  getMatchesForToken,
  renderPresetMatch,
  renderGroupMatch,
};

export default PresetAutocomplete;

export {
  getPresetMatches,
  getGroupMatches,
  getVariantMatches,
  getTokenContext,
  getMatchesForToken,
  renderPresetMatch,
  renderGroupMatch,
};
