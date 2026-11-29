import { test } from "node:test";
import assert from "node:assert/strict";
import PresetSession from "../../web/PresetSession.js";
import PresetAutocomplete from "../../web/PresetAutocomplete.js";

function sessionCache(libraries: Record<string, PresetCache>) {
  const session = new PresetSession({ storage: null });
  session.setLibraries(
    Object.keys(libraries).map((id) => ({ id, name: id })),
    libraries,
  );
  return session.cache;
}

const MERGED = sessionCache({
  main: {
    "Faces/Portrait": { preset: "portrait" },
    "Wear/Cap": { preset: "cap" },
  },
  socks: {
    "Wear/Sock": { preset: "sock" },
  },
});

test("getPresetMatches keeps a hidden alias out of a plain query but offers its spelling when typed", () => {
  assert.deepEqual(
    PresetAutocomplete.getPresetMatches(MERGED, "portrait").map((m) => m.item),
    ["Faces/Portrait"],
  );
  assert.deepEqual(
    PresetAutocomplete.getPresetMatches(MERGED, "main#").map((m) => m.item),
    ["main#Faces/Portrait", "main#Wear/Cap"],
  );
});

test("getPresetMatches excludes the preset being edited and returns nothing for an empty query", () => {
  assert.deepEqual(
    PresetAutocomplete.getPresetMatches(
      MERGED,
      "portrait",
      "Faces/Portrait",
    ).map((m) => m.item),
    [],
  );
  assert.deepEqual(PresetAutocomplete.getPresetMatches(MERGED, "  "), []);
});

test("getGroupMatches lists folders through the ranked group ranker", () => {
  assert.deepEqual(
    PresetAutocomplete.getGroupMatches(MERGED, "fac").map((m) => m.item),
    ["Faces"],
  );
});

test("getGroupMatches scopes folders to the typed library and keeps the qualifier", () => {
  assert.deepEqual(
    PresetAutocomplete.getGroupMatches(MERGED, "socks#wea").map((m) => m.item),
    ["socks#Wear"],
  );
  assert.deepEqual(
    PresetAutocomplete.getGroupMatches(MERGED, "socks#fac").map((m) => m.item),
    [],
    "a library does not offer another library's folders",
  );
  assert.deepEqual(
    PresetAutocomplete.getGroupMatches(MERGED, "ghost#wea").map((m) => m.item),
    [],
    "an unknown library offers no groups",
  );
});

test("getGroupMatches ignores folders with no name", () => {
  const cache: PresetCache = { "Portrait": { preset: "portrait" } };
  assert.deepEqual(PresetAutocomplete.getGroupMatches(cache, "por"), []);
});

test("getVariantMatches uses the group's library rule for its values", () => {
  assert.deepEqual(
    PresetAutocomplete.getVariantMatches(MERGED, "wear", "cap").map(
      (m) => m.item,
    ),
    ["Wear/Cap"],
  );
  assert.deepEqual(
    PresetAutocomplete.getVariantMatches(MERGED, "socks#wear", "cap").map(
      (m) => m.item,
    ),
    [],
    "the socks group does not offer main's cap",
  );
  assert.deepEqual(
    PresetAutocomplete.getVariantMatches(MERGED, "socks#wear", "sock").map(
      (m) => m.item,
    ),
    ["Wear/Sock"],
  );
});

test("getVariantMatches offers virtual nulls unless the caller turns them off", () => {
  assert.deepEqual(
    PresetAutocomplete.getVariantMatches(MERGED, "wear", "no").map(
      (m) => m.item,
    ),
    ["none"],
  );
  assert.deepEqual(
    PresetAutocomplete.getVariantMatches(MERGED, "wear", "no", {
      includeVirtualNulls: false,
    }),
    [],
  );
});

test("getTokenContext reports the token syntax under the cursor", () => {
  assert.deepEqual(PresetAutocomplete.getTokenContext("{Fac", 4), {
    kind: "group",
    group: "",
    query: "fac",
  });
  assert.deepEqual(PresetAutocomplete.getTokenContext("{socks#wear:soc", 15), {
    kind: "variant",
    group: "socks#wear",
    query: "soc",
  });
  assert.deepEqual(PresetAutocomplete.getTokenContext("a, Faces/Por", 12), {
    kind: "preset",
    group: "",
    query: "Faces/Por",
  });
  assert.deepEqual(PresetAutocomplete.getTokenContext("", 0), {
    kind: "preset",
    group: "",
    query: "",
  });
});

test("getMatchesForToken routes each token kind to its own provider", () => {
  assert.deepEqual(
    PresetAutocomplete.getMatchesForToken(MERGED, "{Fac", 4).map((m) => m.item),
    ["Faces"],
  );
  assert.deepEqual(
    PresetAutocomplete.getMatchesForToken(MERGED, "{wear:soc", 9).map(
      (m) => m.item,
    ),
    ["Wear/Sock"],
  );
  assert.deepEqual(
    PresetAutocomplete.getMatchesForToken(MERGED, "{wear:no", 8).map(
      (m) => m.item,
    ),
    ["none"],
  );
  assert.deepEqual(
    PresetAutocomplete.getMatchesForToken(MERGED, "portrait", 8).map(
      (m) => m.item,
    ),
    ["Faces/Portrait"],
  );
  assert.deepEqual(
    PresetAutocomplete.getMatchesForToken(
      MERGED,
      "portrait",
      8,
      "Faces/Portrait",
    ),
    [],
  );
  assert.deepEqual(
    PresetAutocomplete.getMatchesForToken(MERGED, "socks#", 6).map(
      (m) => m.item,
    ),
    ["socks#Wear/Sock"],
  );
});

test("row renderers escape the key and let callers change the meta class", () => {
  assert.equal(
    PresetAutocomplete.renderPresetMatch("Faces/Portrait", "filter-meta"),
    '<span>Portrait</span><span class="filter-meta">Faces/Portrait</span>',
  );
  assert.ok(
    !PresetAutocomplete.renderPresetMatch("<img>").includes("<img>"),
    "keys are escaped before they become markup",
  );
  const group = PresetAutocomplete.renderGroupMatch("socks#Faces");
  assert.ok(group.includes("Faces</span>"), "the qualifier is not a label");
  assert.ok(!group.includes("Socks#"), "no qualified spelling in the label");
  assert.ok(group.includes("Variant Group"), "group rows say what they are");
});
