import RollManager from "./RollManager.js";
import { derivedFor } from "./CacheDerived.js";
// Bound as names, not reached through `PresetLogic`: the module-level index
// builders below call these while the object is still being built.
import {
  getPresetFolder,
  getPresetName,
  getPresetColor,
  toTitleCase,
} from "./PresetDisplay.js";

const VAR_REGEX = /\{([^{}:]+)(?::((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*))?\}/g;
const DEFAULT_LIBRARY_ID = "main";

/**
 * The strings parseTokens matches against, longest first so the greedy scan
 * prefers the most specific match. Pure function of `cache`.
 * @param {PresetCache} cache
 * @returns {ChipCandidate[]}
 */
function buildCandidates(cache) {
  /** @type {ChipCandidate[]} */
  const candidates = [];

  const keys = Object.getOwnPropertyNames(cache);
  for (const key of keys) {
    const item = cache[key];
    if (item?.preset && item.preset.trim()) {
      const wrappedPreset = PresetLogic.getWrappedPreset(
        key,
        item.preset,
        cache,
      );
      if (wrappedPreset) {
        candidates.push({
          matchStr: wrappedPreset,
          lowerMatchStr: wrappedPreset.toLowerCase(),
          key,
          item,
        });
      }

      const trimmedPreset = item.preset.trim();
      if (trimmedPreset && trimmedPreset !== wrappedPreset) {
        candidates.push({
          matchStr: trimmedPreset,
          lowerMatchStr: trimmedPreset.toLowerCase(),
          key,
          item,
        });
      }
    }
    if (key && key.trim()) {
      const trimmedKey = key.trim();
      candidates.push({
        matchStr: trimmedKey,
        lowerMatchStr: trimmedKey.toLowerCase(),
        key,
        item,
      });
    }
  }

  /** @type {Map<string, ChipCandidate>} */
  const byMatchStr = new Map();
  for (const cand of candidates) {
    if (!cand.matchStr || !cand.matchStr.trim()) continue;
    if (!byMatchStr.has(cand.matchStr) || cand.item) {
      byMatchStr.set(cand.matchStr, cand);
    }
  }
  return Array.from(byMatchStr.values()).sort(
    (a, b) => b.matchStr.length - a.matchStr.length,
  );
}

/**
 * Groups candidates by their first character, keeping `buildCandidates`'
 * longest-first order inside each bucket.
 *
 * The walk in `parseTokens` tests `lowerVal.startsWith(cand.lowerMatchStr, i)`
 * for every candidate at every position, against the whole input lowercased
 * once. A candidate whose first character cannot match `lowerVal[i]` cannot
 * match at all, so bucketing removes those comparisons without changing which
 * candidate wins: the buckets are a partition of the same list and the relative
 * order within a bucket is the list's own order, so the first candidate to
 * match at a position is still the first one in the whole list.
 *
 * Measured on a 4.5 KB basket text with 1301 candidates: the comparison loop
 * goes from ~30 ms to ~1.4 ms, and the whole walk drops by ~75%.
 *
 * Candidates with no `matchStr` are dropped here - they could never match, and
 * `buildCandidates` already filters them out of the list.
 *
 * @param {ChipCandidate[]} candidates
 * @returns {Map<string, ChipCandidate[]>}
 */
function bucketCandidatesByFirstChar(candidates) {
  /** @type {Map<string, ChipCandidate[]>} */
  const buckets = new Map();
  for (const cand of candidates) {
    if (!cand.matchStr) continue;
    const first = cand.lowerMatchStr[0];
    let bucket = buckets.get(first);
    if (!bucket) {
      bucket = [];
      buckets.set(first, bucket);
    }
    bucket.push(cand);
  }
  return buckets;
}

/**
 * True when `group` is a contiguous run of segments in a folder path. A middle
 * segment (`b` in `a/b/c`) is a group name like any prefix or suffix.
 * @param {string} folder
 * @param {string} group
 * @returns {boolean}
 */
function folderHasGroup(folder, group) {
  if (!folder || !group) return false;
  const segments = folder.toLowerCase().split("/");
  const wanted = group.toLowerCase().split("/");
  for (let i = 0; i <= segments.length - wanted.length; i++) {
    if (wanted.every((segment, j) => segments[i + j] === segment)) return true;
  }
  return false;
}

/**
 * Maps every group name that could be asked for to the keys it matches, in
 * cache order. Every contiguous run of a folder's segments is a group name,
 * which is enumerated once per key so later lookups become map hits.
 *
 * Order is preserved exactly: keys are appended in `Object.keys` order, and
 * that order decides which preset a roll selects.
 *
 * @param {PresetCache} cache
 * @returns {Map<string, string[]>}
 */
function buildGroupIndex(cache) {
  /** @type {Map<string, string[]>} */
  const index = new Map();

  for (const key of Object.keys(cache)) {
    const item = cache[key];
    if (!item?.preset) continue;
    // Config entries carry presets but are not group members.
    if (
      key.startsWith("_/config/append") ||
      key.startsWith("_/config/prepend")
    ) {
      continue;
    }

    const segments = getPresetFolder(key).toLowerCase().split("/");
    if (segments.length === 1 && segments[0] === "") continue; // folderless

    // A Set so a repeated segment (`a/a`) cannot add the key twice.
    /** @type {Set<string>} */
    const groups = new Set();
    for (let start = 0; start < segments.length; start++) {
      for (let end = start + 1; end <= segments.length; end++) {
        groups.add(segments.slice(start, end).join("/"));
      }
    }

    for (const group of groups) {
      let keys = index.get(group);
      if (!keys) {
        keys = [];
        index.set(group, keys);
      }
      keys.push(key);
    }
  }
  return index;
}

/**
 * Maps every cache key to the library that owns its entry. A winner's own copy
 * is reachable under a hidden `lib#key` alias; a plain key without one belongs
 * to the default library, as it does in a hand-built cache.
 * @param {PresetCache} cache
 * @returns {Map<string, string>}
 */
function buildOwnerIndex(cache) {
  /** @type {Map<string, string>} */
  const owners = new Map();
  for (const key of Object.getOwnPropertyNames(cache)) {
    const split = PresetLogic.splitQualifiedKey(key);
    if (!split.libraryId) continue;
    const desc = Object.getOwnPropertyDescriptor(cache, key);
    if (desc && !desc.enumerable) owners.set(split.key, split.libraryId);
  }
  for (const key of Object.getOwnPropertyNames(cache)) {
    const split = PresetLogic.splitQualifiedKey(key);
    owners.set(
      key,
      split.libraryId ?? owners.get(split.key) ?? DEFAULT_LIBRARY_ID,
    );
  }
  return owners;
}

/**
 * Maps every string that names a cache entry to that entry, for
 * findPresetMatch.
 *
 * Deliberately separate from the chip lookup `ChipProjection` builds, which
 * cannot be reused here:
 *
 * - it includes keys whose entry has no preset; the scan skips them.
 *
 * Both indexes are first-wins now, so a shared body resolves to the same entry
 * in a chip and in its tooltip. In a real library 1133 strings are claimed more
 * than once, which is why the tie-break matters.
 *
 * It returns two maps: the exact one, and the same strings lowercased.
 * `findPresetMatch` tries the exact map first, so nothing that resolves today
 * changes, and falls back to the lowercased one so a key typed in another case
 * still resolves.
 *
 * @param {PresetCache} cache
 * @returns {{ exact: Map<string, ChipLookupEntry>, lower: Map<string, ChipLookupEntry> }}
 */
function buildPresetMatchIndex(cache) {
  /** @type {Map<string, ChipLookupEntry>} */
  const exact = new Map();
  /** @type {Map<string, ChipLookupEntry>} */
  const lower = new Map();

  const keys = Object.getOwnPropertyNames(cache);
  for (const key of keys) {
    const item = cache[key];
    if (!item || !item.preset) continue;

    const wrapped = PresetLogic.getWrappedPreset(key, item.preset, cache);
    // All three name the same entry, so their order within it does not matter;
    // `has` is what makes an earlier entry win over a later one.
    for (const matchStr of [key.trim(), item.preset.trim(), wrapped]) {
      if (!matchStr) continue;
      if (!exact.has(matchStr)) {
        exact.set(matchStr, { foundKey: key, foundItem: item });
      }
      const lowerStr = matchStr.toLowerCase();
      if (!lower.has(lowerStr)) {
        lower.set(lowerStr, { foundKey: key, foundItem: item });
      }
    }
  }
  return { exact, lower };
}

/**
 * Maps every string `resolveVariantKey` can be asked for to the key it
 * resolves to: each key's own lowercased form, and its lowercased preset name
 * (the last path segment).
 *
 * The scan this replaces walked every key until one matched either, so entries
 * are inserted **first-wins** - 29 strings in the synthetic fixture and 32 in a
 * real library are claimed by more than one key, so the tie-break decides the
 * answer rather than being a corner case.
 *
 * The scan's third clause (`lowerK.startsWith(lowerGroup + "/") &&
 * presetName === lowerVal`) could never decide anything: it also requires
 * `presetName === lowerVal`, which the second clause already covered. So the
 * result never depended on `groupName`, and this index does not take one.
 *
 * Unlike `buildPresetMatchIndex`, entries with no preset are included: the scan
 * never checked for one.
 *
 * @param {PresetCache} cache
 * @returns {Map<string, string>}
 */
function buildVariantKeyIndex(cache) {
  /** @type {Map<string, string>} */
  const index = new Map();

  const keys = Object.getOwnPropertyNames(cache);
  for (const key of keys) {
    const lowerKey = key.toLowerCase();
    if (lowerKey && !index.has(lowerKey)) index.set(lowerKey, key);

    const name = getPresetName(key).toLowerCase();
    if (name && !index.has(name)) index.set(name, key);
  }
  return index;
}

const PresetLogic = {
  // 1. Centralize constants
  WEIGHT_REGEX: /^\((.+?):([-+]?[0-9]*\.?[0-9]+)\)$/,
  NESTED_BRACES_PATTERN: "(?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*",

  // 2. Centralize Regex Escaping
  escapeRegExp: (/** @type {string} */ str) =>
    str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),

  /**
   * Splits a cache key into its optional library qualifier and its own path.
   *
   * A merged cache files every entry a library displaced under
   * `libraryId#key`, so the qualifier is part of the key namespace. The plain
   * path is what the folder, name and group helpers want: `socks#wear/sock`
   * is `wear/sock` from the `socks` library.
   *
   * A leading `#` is not a qualifier - there is no library to name - and a key
   * with no `#` at all is returned whole.
   *
   * @param {string} value
   * @returns {{libraryId: string | null, key: string}}
   */
  splitQualifiedKey: (/** @type {string} */ value) => {
    const raw = typeof value === "string" ? value : "";
    const idx = raw.indexOf("#");
    if (idx <= 0) return { libraryId: null, key: raw };
    return { libraryId: raw.slice(0, idx), key: raw.slice(idx + 1) };
  },

  // 3. Centralize Weight Parsing
  parseWeight: (/** @type {string} */ str) => {
    const match = str?.match(PresetLogic.WEIGHT_REGEX);
    return match
      ? {
          isWeighted: true,
          core: match[1],
          weight: parseFloat(match[2]),
          weightStr: match[2],
        }
      : { isWeighted: false, core: str || "", weight: 1.0, weightStr: null };
  },

  // 4. Centralize Value Splitting (base value vs child modifiers)
  splitVariantValue: (/** @type {string} */ valStr) => {
    if (!valStr) return { baseVal: "", childVarsStr: "" };
    const bIdx = valStr.indexOf("{");
    return bIdx !== -1
      ? {
          baseVal: valStr.substring(0, bIdx).trim(),
          childVarsStr: valStr.substring(bIdx).trim(),
        }
      : { baseVal: valStr.trim(), childVarsStr: "" };
  },

  // 5. Centralize Dynamic Group Regex Creation
  createGroupRegex: (/** @type {string} */ groupName, flags = "gi") => {
    return new RegExp(
      `\\{\\s*${PresetLogic.escapeRegExp(groupName)}\\s*(?::(${PresetLogic.NESTED_BRACES_PATTERN}))?\\}`,
      flags,
    );
  },

  // 6. Centralize Root Group Nested Replacement
  replaceNestedRoot: (
    /** @type {string} */ sourceStr,
    /** @type {string} */ rootGroup,
    /** @type {string} */ group,
    /** @type {string} */ replacement,
  ) => {
    const rootRegex = PresetLogic.createGroupRegex(rootGroup);
    return sourceStr.replace(rootRegex, (match, rootVal) => {
      rootVal = rootVal || "";
      const childRegex = PresetLogic.createGroupRegex(group);
      rootVal = rootVal.match(childRegex)
        ? rootVal.replace(childRegex, replacement)
        : rootVal + replacement;
      return `{${rootGroup}:${rootVal}}`;
    });
  },

  /**
   * Recursively expands presets but leaves {group} variants intact.
   * @param {string} val - Template string to expand.
   * @param {PresetCache} cache - Preset cache lookup dictionary.
   * @param {Set<string>} [seen=new Set()] - Circular dependency tracking set.
   * @returns {string} Unrolled template string.
   */
  getUnrolledTemplate: (val, cache, seen = new Set()) => {
    if (!val) return "";

    const expandToken = (/** @type {string} */ tokenStr) => {
      const trimmed = tokenStr.trim();
      if (!trimmed) return "";

      const item = cache?.[trimmed];
      if (item && item.preset) {
        if (seen.has(trimmed)) return trimmed;
        const newSeen = new Set(seen);
        newSeen.add(trimmed);
        const wrappedPreset = PresetLogic.getWrappedPreset(
          trimmed,
          item.preset,
          cache,
        );
        return PresetLogic.getUnrolledTemplate(wrappedPreset, cache, newSeen);
      }
      return trimmed;
    };

    const keys = PresetLogic.splitPresets(val);
    const expanded = keys.map(expandToken);
    return expanded.filter(Boolean).join(", ").trim().replace(/\s+/g, " ");
  },

  /**
   * Evaluates and wraps a base string with any configured prepends or appends.
   * @param {string} key - Cache key used to determine the folder path.
   * @param {string} baseStr - The core text/preset to wrap.
   * @param {PresetCache} cache - Preset cache lookup dictionary.
   * @returns {string} Wrapped string.
   */
  getWrappedPreset: (key, baseStr, cache) => {
    if (!cache || !baseStr) return baseStr || "";
    const folder = getPresetFolder(key);
    const prependMatch = cache[`_/config/prepend/${folder}`]?.preset;
    const appendMatch = cache[`_/config/append/${folder}`]?.preset;

    if (prependMatch || appendMatch) {
      const pre = prependMatch ? `${prependMatch} ` : "";
      const app = appendMatch ? ` ${appendMatch}` : "";
      return `${pre}${baseStr}${app}`.trim();
    }
    return baseStr.trim();
  },

  /**
   * Splits comma-separated preset strings while preserving nested structures inside (), <>, and {}.
   * @param {string} str - Raw input string.
   * @returns {string[]} Tokens extracted.
   */
  splitPresets: (str) => {
    if (!str) return [];
    const tokens = [];
    let current = "";
    let depthParen = 0;
    let depthAngle = 0;
    let depthBrace = 0;

    for (let i = 0; i < str.length; i++) {
      const char = str[i];
      if (char === "(") depthParen++;
      else if (char === ")") depthParen = Math.max(0, depthParen - 1);
      else if (char === "<") depthAngle++;
      else if (char === ">") depthAngle = Math.max(0, depthAngle - 1);
      else if (char === "{") depthBrace++;
      else if (char === "}") depthBrace = Math.max(0, depthBrace - 1);

      if (
        char === "," &&
        depthParen === 0 &&
        depthAngle === 0 &&
        depthBrace === 0
      ) {
        tokens.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
    if (current.trim()) {
      tokens.push(current.trim());
    }
    return tokens.filter(Boolean);
  },

  /**
   * Finds cache keys matching a preset folder group name. A `lib#` qualifier
   * limits the matches to entries owned by that library.
   * @param {string} groupName - Target folder/group name, optionally qualified.
   * @param {PresetCache} [cache={}] - Cache lookup map.
   * @returns {string[]} Matching keys, in cache order.
   */
  getGroupMatches: (groupName, cache = {}) => {
    if (!cache || !groupName) return [];
    const derived = derivedFor(cache);
    if (!derived.groupIndex) derived.groupIndex = buildGroupIndex(cache);

    const split = PresetLogic.splitQualifiedKey(groupName);
    // A copy: callers sort it in place, and the index must survive that.
    const matches = (
      derived.groupIndex.get(split.key.toLowerCase()) || []
    ).slice();
    if (!split.libraryId) return matches;

    if (!derived.ownerIndex) derived.ownerIndex = buildOwnerIndex(cache);
    const libraryId = split.libraryId.toLowerCase();
    return matches.filter(
      (key) =>
        (derived.ownerIndex?.get(key) ?? DEFAULT_LIBRARY_ID).toLowerCase() ===
        libraryId,
    );
  },

  /**
   * Checks if a variant value represents a virtual null option to omit it.
   * @param {string} val - Variant value string.
   * @returns {boolean} True if virtual null ("none" or "null").
   */
  isVirtualNull: (val) => {
    if (!val) return false;
    const lower = val.trim().toLowerCase();
    return lower === "none" || lower === "null";
  },

  /**
   * Resolves a target variant key within the cache. An explicit value (a full
   * key, possibly `lib#`-qualified) always names its entry directly. Otherwise
   * `{group:value}` only considers presets in that group's folder path - a
   * preset with the same name elsewhere is not a variant of this group. With
   * no group name, the old global first-wins name index still applies.
   *
   * @param {string} groupName - Group context, optionally `lib#`-qualified.
   * @param {string} val - Variant value to match.
   * @param {PresetCache} [cache={}] - Cache lookup map.
   * @returns {string|null} Resolved key or null.
   */
  resolveVariantKey: (groupName, val, cache = {}) => {
    if (!val) return null;
    const groupSplit = PresetLogic.splitQualifiedKey(groupName || "");
    const valSplit = PresetLogic.splitQualifiedKey(val);

    if (cache[val]) return val;
    if (valSplit.libraryId && cache[valSplit.key]) return val;

    const derived = derivedFor(cache);
    const group = groupSplit.key.trim().toLowerCase().replace(/\s+/g, "_");
    if (!group) {
      if (!derived.variantKeyIndex) {
        derived.variantKeyIndex = buildVariantKeyIndex(cache);
      }
      return derived.variantKeyIndex.get(val.toLowerCase()) ?? null;
    }

    if (!derived.groupVariantIndexes) derived.groupVariantIndexes = new Map();
    const library = groupSplit.libraryId?.toLowerCase();
    const indexKey = library ? `${library}#${group}` : group;
    let index = derived.groupVariantIndexes.get(indexKey);
    if (!index) {
      if (library && !derived.ownerIndex) {
        derived.ownerIndex = buildOwnerIndex(cache);
      }
      index = new Map();
      for (const key of Object.getOwnPropertyNames(cache)) {
        if (
          key.startsWith("_/config/prepend") ||
          key.startsWith("_/config/append")
        ) {
          continue;
        }
        if (
          library &&
          (derived.ownerIndex?.get(key) ?? DEFAULT_LIBRARY_ID).toLowerCase() !==
            library
        ) {
          continue;
        }
        if (!folderHasGroup(getPresetFolder(key), group)) continue;
        const lowerKey = key.toLowerCase();
        if (!index.has(lowerKey)) index.set(lowerKey, key);
        const name = getPresetName(key).toLowerCase();
        if (name && !index.has(name)) index.set(name, key);
      }
      derived.groupVariantIndexes.set(indexKey, index);
    }
    return (
      index.get(val.toLowerCase()) ??
      (valSplit.libraryId
        ? index.get(valSplit.key.toLowerCase())
        : null) ??
      null
    );
  },

  getAllVariants: (
    /** @type {string} */ text,
    /** @type {PresetCache | undefined} */ cache,
    rootGroup = "",
  ) => {
    /** @type {ChipVariantData[]}  */
    let results = [];
    let m;
    const localRegex = new RegExp(VAR_REGEX);
    while ((m = localRegex.exec(text)) !== null) {
      const groupRaw = m[1].trim();
      const groupName = groupRaw.toLowerCase().replace(/\s+/g, "_");
      const valStr = m[2] ? m[2].trim() : "";

      const { baseVal, childVarsStr } = PresetLogic.splitVariantValue(valStr);

      results.push({
        groupRaw,
        groupName,
        val: baseVal,
        childVarsStr,
        rootGroup: rootGroup || groupName,
        isSub: !!rootGroup,
      });

      if (baseVal && !PresetLogic.isVirtualNull(baseVal)) {
        const resolvedKey =
          PresetLogic.resolveVariantKey(groupName, baseVal, cache) || baseVal;
        const item = cache?.[resolvedKey];
        if (item && item.preset) {
          let childTemplate = item.preset;
          if (childVarsStr) {
            const childRegex = new RegExp(VAR_REGEX);
            let cm;
            while ((cm = childRegex.exec(childVarsStr)) !== null) {
              const cName = cm[1].trim();
              const cVal = cm[2] || "";
              const replaceRegex = PresetLogic.createGroupRegex(cName);
              childTemplate = childTemplate.replace(
                replaceRegex,
                `{${cName}${cVal ? ":" + cVal : ""}}`,
              );
            }
          }
          const childResults = PresetLogic.getAllVariants(
            childTemplate,
            cache,
            rootGroup || groupName,
          );
          results = results.concat(childResults);
        }
      }
    }
    return results;
  },

  /**
   * Recursively expands `{group:value}` syntax and references within templates.
   * @param {string} val - Template string to expand.
   * @param {PresetCache} cache - Preset cache lookup dictionary.
   * @param {Set<string>} [seen=new Set()] - Circular dependency tracking set.
   * @param {RollManager|null} [rollManager=null] - Dynamic roll state tracer.
   * @returns {string} Fully expanded prompt text.
   */
  expandRecursively: (val, cache, seen = new Set(), rollManager = null) => {
    if (!val) return "";

    const expandText = (/** @type {string} */ str) => {
      if (!str) return "";
      return str.replace(
        VAR_REGEX,
        (
          /** @type {any} */ match,
          /** @type {string} */ gName,
          /** @type {string} */ sVal,
        ) => {
          const groupName = gName.trim().toLowerCase().replace(/\s+/g, "_");
          const selectedRaw = sVal ? sVal.trim() : "";

          if (selectedRaw) {
            if (rollManager) {
              rollManager.counts[groupName] =
                (rollManager.counts[groupName] || 0) + 1;
            }

            const { baseVal, childVarsStr } =
              PresetLogic.splitVariantValue(selectedRaw);

            if (PresetLogic.isVirtualNull(baseVal)) {
              return "";
            }
            const selectedKey =
              PresetLogic.resolveVariantKey(groupName, baseVal, cache) ||
              baseVal;
            const item = cache?.[selectedKey];
            if (item && item.preset) {
              // A preset that references its own variant would reintroduce the
          // same token under the folder wrapper and duplicate its text.
          if (seen.has(selectedKey)) return baseVal;
              const newSeen = new Set(seen);
              newSeen.add(selectedKey);
              let wrappedPreset = PresetLogic.getWrappedPreset(
                selectedKey,
                item.preset,
                cache,
              );

              if (childVarsStr) {
                const childRegex = new RegExp(VAR_REGEX.source, "g");
                let cm;
                while ((cm = childRegex.exec(childVarsStr)) !== null) {
                  const cName = cm[1].trim();
                  const cVal = cm[2] || "";
                  const replaceRegex = PresetLogic.createGroupRegex(cName);
                  wrappedPreset = wrappedPreset.replace(
                    replaceRegex,
                    `{${cName}${cVal ? ":" + cVal : ""}}`,
                  );
                }
              }

              return PresetLogic.expandRecursively(
                wrappedPreset,
                cache,
                newSeen,
                rollManager,
              );
            }
            return baseVal;
          }

          const matches = PresetLogic.getGroupMatches(groupName, cache);
          if (matches.length > 0) {
            const pickedKey = rollManager
              ? rollManager.getRoll(groupName, matches)
              : matches[Math.floor(Math.random() * matches.length)];

            if (seen.has(pickedKey)) return pickedKey;
            const newSeen = new Set(seen);
            newSeen.add(pickedKey);
            const wrappedPreset = PresetLogic.getWrappedPreset(
              pickedKey,
              cache[pickedKey].preset || "",
              cache,
            );
            return PresetLogic.expandRecursively(
              wrappedPreset,
              cache,
              newSeen,
              rollManager,
            );
          }
          return match;
        },
      );
    };

    const expandToken = (/** @type {string} */ tokenStr) => {
      const trimmed = tokenStr.trim();
      if (!trimmed) return "";

      const split = PresetLogic.splitQualifiedKey(trimmed);
      const item =
        cache?.[trimmed] || (split.libraryId ? cache?.[split.key] : null);
      if (item && item.preset) {
        if (seen.has(trimmed)) return trimmed;
        const newSeen = new Set(seen);
        newSeen.add(trimmed);
        const wrappedPreset = PresetLogic.getWrappedPreset(
          trimmed,
          item.preset,
          cache,
        );
        return expandText(
          PresetLogic.expandRecursively(
            wrappedPreset,
            cache,
            newSeen,
            rollManager,
          ),
        );
      }
      // A token is usually one preset or one variant, but a user can type a bare
      // key alongside them - `({pose} prop/furn/sofa:1.15)`. Braces are handled
      // by expandText; the bare key has to be resolved here or it passes through
      // raw. Only whole whitespace-separated words are considered, so plain text
      // is never mistaken for a key.
      return expandText(PresetLogic.expandEmbeddedKeys(trimmed, cache));
    };

    const keys = PresetLogic.splitPresets(val);
    const expanded = keys.map(expandToken);
    return expanded.filter(Boolean).join(", ").trim().replace(/\s+/g, " ");
  },

  /**
   * Resolves whole words of `str` that are cache keys, leaving everything else
   * untouched. Used for tokens that mix a variant with a bare key, such as
   * `({pose} prop/furn/sofa:1.15)`, where the key is not the whole token and so
   * is never reached by the per-token lookup.
   *
   * Only non-recursive: the resolved preset's own body is left for the caller's
   * existing expansion pass, which tracks `seen` and applies folder wrapping.
   * @param {string} str - Token text.
   * @param {PresetCache} [cache] - Preset cache lookup dictionary.
   * @returns {string} Token with resolvable words replaced.
   */
  expandEmbeddedKeys: (str, cache = {}) => {
    if (!str || !cache) return str;
    return str.replace(/\S+/g, (/** @type {string} */ word) => {
      const item = cache[word];
      if (!item || !item.preset) return word;
      return item.preset;
    });
  },

  /**
   * Parses a string token to extract tag info, variant list, or cache match.
   * @param {string} text - Raw token text.
   * @param {PresetCache} [cache] - Preset cache.
   * @returns {ParsedChipDetails} Parsed metadata.
   */
  parseChipDetails: (text, cache) => {
    if (!text)
      return { variants: [], tag: null, presetMatch: null, trimmed: "" };
    const trimmed = text.trim();

    const variants = Array.from(trimmed.matchAll(VAR_REGEX)).map((m) => ({
      full: m[0],
      groupRaw: m[1].trim(),
      groupName: m[1].trim().toLowerCase().replace(/\s+/g, "_"),
      val: m[2] ? m[2].trim() : "",
    }));

    const tagMatch = trimmed.match(/^<(.+?)>$/);
    let tag = null;
    if (tagMatch) {
      const parts = tagMatch[1].split(/[:;]/);
      if (parts[0].match(/lora|lyco/) || parts.length === 2) {
        const val = parts.pop()?.trim() || "";
        const label = parts.pop()?.trim() || "";
        tag = {
          label,
          val,
          isBoolean: /^(true|false)$/i.test(val),
          isNumeric: !isNaN(Number(val)) && val !== "",
        };
      }
    }

    return {
      variants,
      tag,
      presetMatch: PresetLogic.findPresetMatch(trimmed, cache),
      trimmed,
    };
  },

  /**
   * Resolves metadata (title and thumbnail) for single tokens within complex segment prompts.
   * @param {string} token - Inner text token.
   * @param {PresetCache} cache - Cache object.
   * @param {RollManager|null} rollManager - Dynamic roll state tracer.
   * @returns {PresetSegment} Resolved title and image filename.
   */
  resolvePresetSegment: (token, cache, rollManager) => {
    if (!token) return { title: "", filename: null };
    const parsed = PresetLogic.parseChipDetails(token, cache);

    if (parsed.presetMatch && !/^\{/.test(token)) {
      return {
        title: toTitleCase(getPresetName(parsed.presetMatch.key)),
        filename: parsed.presetMatch.item?.filename || null,
      };
    }
    if (parsed.tag) {
      return { title: parsed.tag.label, filename: null };
    }
    if (parsed.variants.length > 0) {
      /** @type {string|null} */
      let filename = null;
      const title = token.replace(VAR_REGEX, (full, g1, sVal) => {
        const groupRaw = g1.trim();
        const groupName = groupRaw.toLowerCase().replace(/\s+/g, "_");

        const valStr = sVal ? sVal.trim() : "";
        const { baseVal, childVarsStr } = PresetLogic.splitVariantValue(valStr);

        if (baseVal && PresetLogic.isVirtualNull(baseVal)) {
          return "";
        }

        const resolvedKey = baseVal
          ? PresetLogic.resolveVariantKey(groupName, baseVal, cache)
          : rollManager?.getRoll(groupName);

        if (resolvedKey && cache) {
          if (!filename && cache[resolvedKey]?.filename) {
            filename = cache[resolvedKey].filename;
          }
        }
        const baseTitle =
          resolvedKey && cache
            ? toTitleCase(getPresetName(resolvedKey))
            : baseVal
              ? toTitleCase(baseVal)
              : toTitleCase(groupRaw);

        let childTitles = [];
        if (childVarsStr) {
          const childRegex = new RegExp(VAR_REGEX.source, "g");
          let cm;
          while ((cm = childRegex.exec(childVarsStr)) !== null) {
            const cName = cm[1].trim();
            const cVal = cm[2] ? cm[2].trim() : "";
            let childBaseVal = cVal;
            const cbIdx = childBaseVal.indexOf("{");
            if (cbIdx !== -1) {
              childBaseVal = childBaseVal.substring(0, cbIdx).trim();
            }

            if (childBaseVal && !PresetLogic.isVirtualNull(childBaseVal)) {
              const childResKey =
                PresetLogic.resolveVariantKey(cName, childBaseVal, cache) ||
                childBaseVal;
              childTitles.push(toTitleCase(getPresetName(childResKey)));
            } else if (!childBaseVal) {
              const childRoll = rollManager?.getRoll(
                cName.toLowerCase().replace(/\s+/g, "_"),
              );
              if (childRoll) {
                childTitles.push(toTitleCase(getPresetName(childRoll)));
              }
            }
          }
        }

        if (childTitles.length > 0) {
          return childTitles.join(" ") + " " + baseTitle;
        }

        return baseTitle;
      });
      return { title, filename };
    }
    return { title: token, filename: null };
  },

  /**
   * Prepends a chip's final evaluated value to its tooltip.
   *
   * The tooltip header names the preset and its body. When the chip as the user
   * wrote it evaluates to something else, that value is the useful half and goes
   * on top: a `(preset:weight)` is something the preset body cannot name, and a
   * `{group}` roll resolves through the rolled preset so the value is the only
   * place the roll shows up at all. A preset whose body already is the value,
   * or a tag with no preset at all, would only repeat what the tooltip shows.
   * @param {string} tooltipTitle - Tooltip built from the preset header.
   * @param {string} joinedStr - The chip text as the user wrote it.
   * @param {string} chipExpanded - The evaluated chip text, weight included.
   * @param {boolean} [alwaysShow=false] - Show the value even when the header body is it; a `{group}` roll has no other place to appear.
   * @returns {string} Tooltip with the evaluated value where it adds anything.
   */
  withEvaluatedValue: (
    tooltipTitle,
    joinedStr,
    chipExpanded,
    alwaysShow = false,
  ) => {
    // A plain key or preset body that already is the value would only repeat
    // the header. Anything else - a weight, a preset that expands past its own
    // body, a roll - is the missing half and goes on top.
    const repeatsHeader =
      !alwaysShow &&
      (chipExpanded === joinedStr ||
        tooltipTitle.endsWith(`\n${chipExpanded}`));
    return repeatsHeader ? tooltipTitle : `${chipExpanded}\n\n${tooltipTitle}`;
  },

  /**
   * Processes input chip data and returns non-DOM pure calculated state.
   * @param {ChipGroupInput} chipData - Raw chip group input.
   * @param {PresetCache} [cache={}] - Preset cache map.
   * @param {RollManager} [rollManager] - Dynamic roll tracker state.
   * @param {import("./PresetSession.js").default} [session] - Session, whose `ownerOfKey` qualifies the tooltip key.
   * @returns {ProcessedChip} Evaluated chip pure data structure.
   */
  parseBasketChip: (
    chipData,
    cache = {},
    rollManager = new RollManager(),
    session = undefined,
  ) => {
    const { styleKey: rawStyleKey, item, subArray } = chipData;
    const isDisabled = PresetLogic.isTildeDisabled(rawStyleKey);
    let joinedStr = subArray.join(", ");
    let styleKey = rawStyleKey;
    if (isDisabled) {
      // A tilde-disabled chip has tildes on both ends: unwrap them here so the
      // rest of parseBasketChip runs against the plain token. This must happen
      // before weight parsing and before any variant/tag resolution, which
      // cannot see past the surrounding tildes.
      styleKey = PresetLogic.unwrapTilde(styleKey);
      joinedStr = PresetLogic.unwrapTilde(joinedStr);
    }
    const wMatch = joinedStr.match(/^\((.+?):([-+]?[0-9]*\.?[0-9]+)\)$/);
    let { core: coreStr, weight: weightVal } =
      PresetLogic.parseWeight(joinedStr);

    // A chip owned by another library shows its qualifier, the way the grid does.
    // It applies to the resolved cache key, never to a wrapped or weighted chip text.
    // `ownerOfKey` is called as a method: it reads `this.keyOwners`.
    const owner = session?.ownerOfKey(styleKey);
    const qualify = (/** @type {string} */ key) =>
      owner && owner !== "main" && !key.includes("#") ? `${owner}#${key}` : key;

    if (cache && item && coreStr === styleKey) {
      const baseContent = item.preset || styleKey;
      const wrappedContent = PresetLogic.getWrappedPreset(
        styleKey,
        baseContent,
        cache,
      );

      if (wrappedContent !== baseContent.trim()) {
        coreStr = wrappedContent;
        joinedStr = weightVal !== null ? `(${coreStr}:${weightVal})` : coreStr;
      }
    }

    const beforeCounts = rollManager.cloneCounts();
    const chipExpandedCore = PresetLogic.expandRecursively(
      coreStr,
      cache,
      new Set(),
      rollManager,
    );
    const chipExpanded = wMatch
      ? `(${chipExpandedCore}:${wMatch[2]})`
      : chipExpandedCore;

    const rolledInfo = [];
    for (const [group, endCount] of Object.entries(rollManager.counts)) {
      const start = beforeCounts[group] || 0;
      for (let k = start; k < endCount; k++) {
        const rolledKey = rollManager.peekRoll(group, k);
        if (rolledKey) {
          rolledInfo.push(
            `🎲 ${toTitleCase(group.split("_")[0])}: ${getPresetName(rolledKey)}`,
          );
        }
      }
    }
    const rolledText =
      rolledInfo.length > 0
        ? `\n\nRolled Variants:\n${rolledInfo.join("\n")}`
        : "";

    const parsed = PresetLogic.parseChipDetails(chipExpandedCore, cache);
    let presetMatch = parsed.presetMatch;

    if (!presetMatch) {
      const varMatch = coreStr.match(
        /^\{([^{}:]+)(?::((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*))?\}$/,
      );
      if (varMatch) {
        const groupName = varMatch[1].trim().toLowerCase().replace(/\s+/g, "_");
        const val = varMatch[2] ? varMatch[2].trim() : "";

        let baseVal = val;
        const bIdx = val.indexOf("{");
        if (bIdx !== -1) {
          baseVal = val.substring(0, bIdx).trim();
        }

        const resolvedKey = baseVal
          ? PresetLogic.resolveVariantKey(groupName, baseVal, cache)
          : rollManager.peekRoll(groupName, beforeCounts[groupName] || 0);

        if (resolvedKey && cache[resolvedKey]) {
          presetMatch = { key: resolvedKey, item: cache[resolvedKey] };
        }
      }
    }

    let cleanLabel, bgImage, color, tooltipTitle, evalId;

    const tokens =
      coreStr.match(
        /<[^>]*>|\{[^{}:]+(?::(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)?\}|\S+/g,
      ) || [];
    let segmentedLabels = null;
    let segmentImg = null;
    let segmentTitles = [];

    if (tokens.length > 0 && tokens.some((t) => /[{<]/.test(t))) {
      segmentedLabels = [];
      const tempTracer = new RollManager(rollManager.rolls).restoreCounts(
        beforeCounts,
      );

      for (const token of tokens) {
        const seg = PresetLogic.resolvePresetSegment(token, cache, tempTracer);
        segmentedLabels.push(seg.title);
        segmentTitles.push(seg.title);
        if (!segmentImg && seg.filename) {
          segmentImg = seg.filename;
        }
      }
    }

    if (presetMatch) {
      evalId = presetMatch.key;
      const matchItem = presetMatch.item;

      if (segmentTitles.length === 1 && /^\\{[^{}:]+/.test(coreStr)) {
        cleanLabel = segmentTitles[0];
      } else {
        cleanLabel = toTitleCase(getPresetName(evalId));
      }

      bgImage = segmentImg || matchItem?.filename || null;
      color = getPresetColor(evalId, cache);
      const titleHeader = `${toTitleCase(getPresetName(evalId))} [${qualify(evalId)}]`;
      const presetBody = matchItem?.preset || evalId;
      tooltipTitle = `${titleHeader}\n${presetBody}`;
    } else {
      evalId = chipExpandedCore;

      const displayKey = PresetLogic.unwrapTilde(coreStr);

      if (segmentTitles.length > 0) {
        cleanLabel = segmentTitles.join(" ");
      } else {
        cleanLabel = item ? toTitleCase(getPresetName(styleKey)) : coreStr;
      }

      if (parsed.tag) cleanLabel = parsed.tag.label;

      bgImage = segmentImg || item?.filename || null;
      color = getPresetColor(styleKey, cache);
      const titleHeader = `${toTitleCase(getPresetName(displayKey))} [${qualify(displayKey)}]`;
      const presetBody =
        item?.preset || (cache[displayKey]?.preset ?? chipExpandedCore);
      // A tilde-disabled chip (e.g. ~Scenery/Hills~) is still a real preset
      // match, so it shows the same header and resolved preset body as an
      // enabled chip. Any other chip with no cache item keeps the raw chip
      // text as its tooltip.
      const hasItem = item != null || PresetLogic.isTildeDisabled(styleKey);
      tooltipTitle = hasItem ? `${titleHeader}\n${presetBody}` : joinedStr;
    }

    tooltipTitle = `${tooltipTitle}${rolledText}`;
    // A virtual null omits the chip entirely, so there is no evaluated value
    // to show: the tooltip falls back to the raw chip text rather than a blank.
    if (chipExpanded.trim() === "" && joinedStr.trim() !== "") {
      tooltipTitle = joinedStr;
    } else {
      // A `{group}` roll resolves through the rolled preset, so its evaluated
      // value equals that preset's body and the header cannot name the roll - it
      // is the one case where the value has to be shown even so.
      tooltipTitle = PresetLogic.withEvaluatedValue(
        tooltipTitle,
        joinedStr,
        chipExpanded,
        rolledInfo.length > 0,
      );
    }

    const tempManager = new RollManager();
    const basePreset =
      item?.preset ||
      PresetLogic.expandRecursively(styleKey, cache, new Set(), tempManager);
    const hasMoreVar = /\{[^{}:]+(?::[^{}]+)?\}/.test(coreStr + basePreset);

    return {
      joinedStr,
      evalId,
      cleanLabel,
      bgImage,
      color,
      tooltipTitle,
      chipExpanded,
      chipExpandedCore,
      chipData,
      weightVal,
      segmentedLabels,
      hasMoreVar,
      tag: presetMatch ? null : parsed.tag,
    };
  },

  /**
   * Evaluates whether string input directly matches a cache key or preset string.
   * @param {string} text - Plain text input.
   * @param {PresetCache} [cache] - Preset cache map.
   * @returns {PresetMatch | null} Preset key and item if matched.
   */
  findPresetMatch: (text, cache) => {
    if (!text || !cache) return null;
    const trimmed = text.trim();
    if (!trimmed) return null;

    if (cache[trimmed]) {
      return { key: trimmed, item: cache[trimmed] };
    }

    const split = PresetLogic.splitQualifiedKey(trimmed);
    if (split.libraryId && cache[split.key]) {
      return { key: trimmed, item: cache[split.key] };
    }

    const derived = derivedFor(cache);
    if (!derived.presetMatchIndex || !derived.presetMatchIndexLower) {
      const indexes = buildPresetMatchIndex(cache);
      derived.presetMatchIndex = indexes.exact;
      derived.presetMatchIndexLower = indexes.lower;
    }
    const exactIndex =
      /** @type {Map<string, ChipLookupEntry>} */ (derived.presetMatchIndex);
    const lowerIndex =
      /** @type {Map<string, ChipLookupEntry>} */ (derived.presetMatchIndexLower);
    const hit =
      exactIndex.get(trimmed) ||
      (split.libraryId ? exactIndex.get(split.key) : null) ||
      lowerIndex.get(trimmed.toLowerCase()) ||
      (split.libraryId ? lowerIndex.get(split.key.toLowerCase()) : null);
    return hit ? { key: hit.foundKey, item: hit.foundItem } : null;
  },

  /**
   * Parses metadata from base64 data URL strings.
   * @param {string} dataUrl - Raw image base64 URL.
   * @returns {DataURLParseResult | null} Extension and base64 payload.
   */
  parseDataURL: (dataUrl) => {
    if (!dataUrl || !dataUrl.startsWith("data:")) return null;
    const matches = dataUrl.match(
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i,
    );
    if (!matches) return null;
    let ext = matches[1].toLowerCase();
    if (ext === "jpeg") ext = "jpg";
    return { ext, base64: matches[2] };
  },

  /**
   * Lexically parses tokens from a string prompt input.
   * @param {string} val - Prompt raw string.
   * @param {PresetCache|null} [cache=null] - Cache object.
   * @param {string|null} [ignorePreset=null] - Preset key to ignore during expansion.
   * @returns {ParsedToken[]} Array of token positions and metadata.
   */
  parseTokens: (val, cache = null, ignorePreset = null) => {
    /** @type {ParsedToken[]} */
    const tokens = [];
    if (!val) return tokens;

    // The walk matches case-insensitively, so it runs against the input
    // lowercased once rather than lowering either side per comparison.
    const lowerVal = val.toLowerCase();

    /** @type {Map<string, ChipCandidate[]>|null} */
    let candidatesByFirstChar = null;
    if (cache) {
      const derived = derivedFor(cache);
      if (!derived.candidatesByFirstChar) {
        derived.candidatesByFirstChar = bucketCandidatesByFirstChar(
          buildCandidates(cache),
        );
      }
      candidatesByFirstChar = derived.candidatesByFirstChar;
    }

    const isValidBoundary = (
      /** @type {number} */ startIdx,
      /** @type {number} */ endIdx,
    ) => {
      for (let i = startIdx - 1; i >= 0; i--) {
        if (val[i] === ",") break;
        if (!/\s/.test(val[i])) return false;
      }
      for (let i = endIdx; i < val.length; i++) {
        if (val[i] === ",") break;
        if (!/\s/.test(val[i])) return false;
      }
      return true;
    };

    let idx = 0;
    while (idx < val.length) {
      const startIdx = idx;
      let matched = null;

      const startBucket = candidatesByFirstChar?.get(lowerVal[idx]);
      if (startBucket) {
        for (const cand of startBucket) {
          if (lowerVal.startsWith(cand.lowerMatchStr, idx)) {
            if (
              (ignorePreset && cand.key?.endsWith(ignorePreset)) ||
              cand.matchStr === ignorePreset
            )
              continue;
            if (isValidBoundary(idx, idx + cand.matchStr.length)) {
              matched = cand;
              break;
            }
          }
        }
      }

      if (!matched) {
        const varMatch = val
          .slice(idx)
          .match(/^\{[^{}]+(?::(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)?\}/i);
        if (varMatch) {
          matched = {
            matchStr: varMatch[0],
            lowerMatchStr: varMatch[0].toLowerCase(),
            isVar: true,
          };
        } else {
          const tagMatch = val.slice(idx).match(/^<[^<>]+>/i);
          if (tagMatch) {
            matched = {
            matchStr: tagMatch[0],
            lowerMatchStr: tagMatch[0].toLowerCase(),
            isTag: true,
          };
          }
        }
      }

      if (matched && matched.matchStr.length > 0) {
        tokens.push({
          start: idx,
          end: idx + matched.matchStr.length,
          // The text as typed, not the candidate's stored spelling: a
          // case-insensitive match must not rewrite what the user wrote.
          text: val.slice(startIdx, startIdx + matched.matchStr.length),
          key: matched.key,
          item: matched.item,
          isTag: matched.isTag,
        });
        idx += matched.matchStr.length;
      } else {
        if (val[idx] === ",") {
          tokens.push({
            start: idx,
            end: idx + 1,
            text: ",",
            isDelimiter: true,
          });
          idx += 1;
        } else {
          let endPlain = idx + 1;
          while (endPlain < val.length) {
            if (val[endPlain] === ",") break;

            let foundNextMatch = false;
            if (
              val[endPlain] === "<" &&
              /^<[^<>]+/i.test(val.slice(endPlain))
            ) {
              foundNextMatch = true;
            } else if (
              val[endPlain] === "{" &&
              /^\{[^{}]+(?::(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)?\}/.test(
                val.slice(endPlain),
              )
            ) {
              foundNextMatch = true;
            } else {
              const plainBucket = candidatesByFirstChar?.get(lowerVal[endPlain]);
              if (plainBucket) {
                for (const cand of plainBucket) {
                  if (lowerVal.startsWith(cand.lowerMatchStr, endPlain)) {
                    if (
                      cand.key === ignorePreset ||
                      cand.matchStr === ignorePreset
                    )
                      continue;
                    if (
                      isValidBoundary(endPlain, endPlain + cand.matchStr.length)
                    ) {
                      foundNextMatch = true;
                      break;
                    }
                  }
                }
              }
            }

            if (foundNextMatch) break;
            endPlain++;
          }

          const plainText = val.slice(idx, endPlain);
          tokens.push({
            start: idx,
            end: idx + plainText.length,
            text: plainText,
            isPlainText: true,
          });
          idx = endPlain;
        }
      }

      if (idx <= startIdx) {
        idx = startIdx + 1;
      }
    }

    return tokens;
  },

  /**
   * Resolves standard MIME-type for explicit image extensions.
   * @param {string} ext - Extension string.
   * @returns {string} Matching MIME-type string.
   */
  getMimeType: (ext) => {
    const e = ext.toLowerCase();
    if (e === "jpg" || e === "jpeg") return "image/jpeg";
    if (e === "png") return "image/png";
    if (e === "webp") return "image/webp";
    if (e === "gif") return "image/gif";
    return "image/png";
  },

  /**
   * Returns true if the token is a tilde-disabled wildcard, i.e. it is wrapped
   * on both sides by a `~`. Disabled chips are stored as `~key~` in the raw
   * selection and are omitted from the final prompt.
   * @param {string} token - A raw token from the selection array.
   * @returns {boolean}
   */
  isTildeDisabled: (token) => {
    return (
      typeof token === "string" && token.startsWith("~") && token.endsWith("~")
    );
  },

  /**
   * Strips one layer of surrounding tildes from a tilde-wrapped token. A token
   * that is not wrapped is returned unchanged.
   * @param {string} token - A raw token from the selection array.
   * @returns {string}
   */
  unwrapTilde: (token) => {
    return typeof token === "string" &&
      token.startsWith("~") &&
      token.endsWith("~")
      ? token.slice(1, -1)
      : token;
  },
};

export default PresetLogic;
