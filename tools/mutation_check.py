#!/usr/bin/env python3
"""Mutation probe: break each module, run its matching test file, expect failure.

This is the committed guard for the claim that the suite actually catches
broken assertions. It applies a mutation, runs the affected test file,
checks it fails, then restores the source via `git checkout`.

Usage: python tools/mutation_check.py
Exit 0 if every mutation was caught, 1 if any was missed.
"""

import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

# (file, exact text to mutate, replacement, test file that must fail)
MUTATIONS = [
    ("web/RollManager.js",
     "this.counts[group] = idx + 1;",
     "this.counts[group] = idx;",
     "tests/unit/roll_manager.test.ts"),
    # Prompt composition starts the roll counters from zero so the displayed
    # value and the queued prompt reach the same picks. Without the reset a
    # second composition advances the counters and draws a different variant.
    ("web/PresetSession.js",
     "    this.rollManager.resetCounts();\n",
     "",
     "tests/unit/preset_session.test.ts"),
    ("web/NestedPresetUtils.js",
     "if (!includeColors) continue;",
     "if (false) continue;",
     "tests/unit/nested_preset_utils.test.ts"),
    ("web/PresetLogic.js",
     "      if (\n"
     "        char === \",\" &&\n"
     "        depthParen === 0 &&\n"
     "        depthAngle === 0 &&\n"
     "        depthBrace === 0\n"
     "      ) {",
     "      if (char === \",\") {",
     "tests/unit/preset_logic.test.ts"),
    ("web/PngMetadata.js",
     '} else if (type === "zTXt") {',
     '} else if (type === "zTXt-off") {',
     "tests/unit/png_metadata.test.ts"),
    ("web/PresetGalleryAPI.js",
     "if (isAHidden !== isBHidden) {",
     "if (false) {",
     "tests/unit/preset_gallery_api.test.ts"),
    ("web/ExportUtils.js",
     "          summary.replacedCount++;\n"
     "        } else {",
     "          summary.sameCount++;\n"
     "        } else {",
     "tests/unit/export_utils.test.ts"),
    # The manifest names the zip layout "files"; handing back the export format
    # instead would store per-preset files under a json or yaml layout.
    ("web/ExportUtils.js",
     '    return format === "json" || format === "yaml" ? format : "files";',
     "    return format;",
     "tests/unit/library_bundle.test.ts"),
    # A manifest from another build is refused outright; reading it with this
    # build's layout would corrupt the restore.
    ("web/ExportUtils.js",
     "      manifest.version !== BUNDLE_VERSION ||",
     "      false ||",
     "tests/unit/library_bundle.test.ts"),
    # The zip layout stores one file per preset; routing it to the document
    # branch would write a single file per library instead.
    ("web/ExportUtils.js",
     '      if (layout === "files") {',
     "      if (false) {",
     "tests/unit/library_bundle.test.ts"),
    # skip has to leave an existing key alone, not overwrite it.
    ("web/ExportUtils.js",
     '        if (duplicateStrategy === "skip") {\n'
     "          continue;\n"
     '        } else if (duplicateStrategy === "keep_both") {',
     '        if (false) {\n'
     "          continue;\n"
     '        } else if (duplicateStrategy === "keep_both") {',
     "tests/unit/export_utils.test.ts"),
    # A document import is a write: without the normalization the same preset
    # can exist under both `Faces/Portrait` and `faces/portrait`.
    ("web/ExportUtils.js",
     '      const cleanKey = key.toLowerCase().replace(/ /g, "_");\n',
     "      const cleanKey = key;\n",
     "tests/unit/library_bundle.test.ts"),
    # A bundle export honours the picker: without the per-library selection the
    # whole library is written, and a library with nothing checked is still
    # listed in the manifest.
    ("web/ExportUtils.js",
     "          selectedKeysById ? selectedKeysById[library.id] ?? null : null,",
     "          null,",
     "tests/unit/library_bundle.test.ts"),
    ("web/ExportUtils.js",
     "      .filter(({ presets }) => Object.keys(presets).length > 0);",
     "      .filter(() => true);",
     "tests/unit/library_bundle.test.ts"),
    # A nested tree hands back its own box, not the wrapper: handing back the
    # wrapper would mount a per-library select-all row inside the bundle group.
    ("web/ExportUtils.js",
     "      element: nested ? treeBox : container,",
     "      element: container,",
     "tests/unit/export_utils.test.ts"),
    # The import writes the presets checked in the tree; a row with nothing
    # checked is reported and not written, not written as a no-op.
    ("web/ExportUtils.js",
     "          if (!row.selectedKeys.length) {",
     "          if (false) {",
     "tests/unit/library_bundle.test.ts"),
    # The picker's pencil renames the row through a prompt.
    ("web/ExportUtils.js",
     "        const typed = await ModalUtils.prompt(\"Library name\", pr.name);",
     "        const typed = pr.name;",
     "tests/unit/library_picker.test.ts"),
    # An unusable name is refused, not written.
    ("web/ExportUtils.js",
     "        if (!/^[A-Za-z0-9_-]+$/.test(clean)) {",
     "        if (false) {",
     "tests/unit/library_picker.test.ts"),
    # Renaming onto another row folds the two into one.
    ("web/ExportUtils.js",
     "      const target = pickerRows.find(\n"
     "        (other) => other !== pr && other.name === clean,\n"
     "      );",
     "      const target = null;",
     "tests/unit/library_picker.test.ts"),
    # The consequence line tells a new library from a merge.
    ("web/ExportUtils.js",
     "      if (!known) return `creates a new library · ${noun}`;",
     "      if (!known) return `merges into ${pr.name} · ${noun}`;",
     "tests/unit/library_picker.test.ts"),
    # Changing the switch re-applies the selection in every row: without the
    # loop a row keeps the checks it had under the previous strategy.
    ("web/ExportUtils.js",
     "        pr.tree?.applyDuplicateStrategy(strategyEl.value);",
     "        pr.tree?.applyDuplicateStrategy(\"overwrite\");",
     "tests/unit/library_picker.test.ts"),
    # The summary reads each destination's own cache; without it every row is
    # measured against an empty library and counts every preset as new.
    ("web/ExportUtils.js",
     "      const target = caches[row.name] ?? {};",
     "      const target = {};",
     "tests/unit/library_bundle.test.ts"),
    # Every selected row is written, not just the first: a bundle of two
    # libraries would leave the second one behind.
    ("web/ExportUtils.js",
     "    for (const row of result.rows) {",
     "    for (const row of [result.rows[0]]) {",
     "tests/unit/library_bundle.test.ts"),
    # The consequence line is import-only: export has nothing to merge on the
    # server, so a row there has nothing to report.
    ("web/ExportUtils.js",
     "      const consequenceHtml =\n"
     "        mode === \"import\"",
     "      const consequenceHtml =\n"
     "        true",
     "tests/unit/library_picker.test.ts"),
    # Export always writes one archive, even when only one library is left
    # checked; the scope chooser is gone, so there is no single-file path.
    ("web/PresetGallerySettings.js",
     "        await ExportUtils.exportLibraryBundle(",
     "        await ExportUtils.exportPresets(",
     "tests/unit/preset_gallery_settings.test.ts"),
    # A row with nothing checked is left out of the export, not written as a
    # library with no presets.
    ("web/PresetGallerySettings.js",
     "        const rows = (tree?.getRows() || []).filter(\n"
     "          (row) => row.selectedKeys.length > 0,\n"
     "        );",
     "        const rows = picker?.getRows() || [];",
     "tests/unit/preset_gallery_settings.test.ts"),
    # A shift-click toggles the dice mode; a flip that lands back on the same
    # value makes the toggle a no-op and a plain click would roll the old mode.
    ("web/PresetGallerySettings.js",
     "    this.diceBehavior =\n"
     "      this.diceBehavior === \"overwrite\" ? \"variants\" : \"overwrite\";\n",
     "    this.diceBehavior = \"variants\";\n",
     "tests/unit/preset_gallery_settings.test.ts"),
    # The modal is capped and its body scrolls, so a tall picker cannot push
    # the buttons off screen.
    ("web/ModalUtils.js",
     "max-height: 90vh; box-sizing: border-box; }",
     "box-sizing: border-box; }",
     "tests/unit/modal_utils.test.ts"),
    # The modal's text-input rule must not reach checkboxes: `width: 100%` on a
    # checkbox stretches it across the field, which is how the settings
    # checkboxes ended up 289px wide.
    ("web/ModalUtils.js",
     ".j0n4t-pg-modal-field input:not([type=\"checkbox\"]) {",
     ".j0n4t-pg-modal-field input {",
     "tests/unit/modal_utils.test.ts"),
    # The tab labels need 456px; at the old 420px modal they wrapped onto two
    # lines.
    ("web/ModalUtils.js",
     ".j0n4t-pg-modal.j0n4t-pg-modal-expand { width: 520px; max-width: 90vw; }",
     ".j0n4t-pg-modal.j0n4t-pg-modal-expand { width: 420px; max-width: 90vw; }",
     "tests/unit/modal_utils.test.ts"),
    # The dialog height is responsive: a fixed pixel height would be cramped on
    # a short viewport and wasted on a tall one.
    ("web/PresetGallerySettings.js",
     "height: 55vh ; min-height: 360px ; max-height: 560px ; overflow-y: auto ; }",
     "min-height: 360px ; overflow-y: auto ; }",
     "tests/unit/preset_gallery_settings.test.ts"),
    # The preset area scrolls; without it the whole tab grows with the library
    # count and the dialog stops being one size.
    ("web/PresetGallerySettings.js",
     ".j0n4t-pg-io-tree-field > div { flex: 1 ; min-height: 0 ; }",
     ".j0n4t-pg-io-tree-field > div { flex: 1 ; }",
     "tests/unit/preset_gallery_settings.test.ts"),
    # An expanded modal's class has to be the one the stylesheet styles: the
    # app once injected a second sheet under the same id, which silently won
    # and left the Settings dialog with no width rule at all.
    ("web/ModalUtils.js",
     ".j0n4t-pg-modal.j0n4t-pg-modal-expand { width: 520px; max-width: 90vw; }",
     ".j0n4t-pg-modal.j0n4t-pg-modal-large { width: 520px; max-width: 90vw; }",
     "tests/unit/modal_utils.test.ts"),
    # Collapse All has to reach inside the row's tree, not just hide the tree:
    # the folders and any preset's open details drawer or editor go with it.
    ("web/ExportUtils.js",
     "        pr.tree?.setAllCollapsed(allCollapsed);",
     "        void allCollapsed;",
     "tests/unit/library_picker.test.ts"),
    # A bulk check has to be one pass per row. Firing a change event per preset
    # re-ran the group scan per event - O(items x groups) - and blocked the
    # page on a large library.
    ("web/ExportUtils.js",
     "        pr.tree?.setAllChecked(masterCb.checked);",
     "        itemBoxes(itemsOf(pr)).forEach((cb) => {\n"
     "          cb.checked = masterCb.checked;\n"
     "          cb.dispatchEvent(new Event(\"change\"));\n"
     "        });",
     "tests/unit/library_picker.perf.test.ts"),
    # The group scan has to stay single-pass too: a per-group querySelectorAll
    # per change event is the same quadratic shape.
    ("web/ExportUtils.js",
     "      const totals = new Map();\n"
     "      const checkedByGroup = new Map();\n"
     "      itemCbs.forEach((cb) => {\n"
     "        const group = cb.dataset.group || \"\";\n"
     "        totals.set(group, (totals.get(group) || 0) + 1);\n"
     "        if (cb.checked) {\n"
     "          checkedByGroup.set(group, (checkedByGroup.get(group) || 0) + 1);\n"
     "        }\n"
     "      });",
     "      const totals = new Map();\n"
     "      const checkedByGroup = new Map();\n"
     "      groupCbs.forEach((gCb) => {\n"
     "        const gKey = gCb.dataset.group || \"\";\n"
     "        const groupItems = treeBox.querySelectorAll(\n"
     "          `.j0n4t-pg-item-cb[data-group=\"${CSS.escape(gKey)}\"]`,\n"
     "        );\n"
     "        totals.set(gKey, groupItems.length);\n"
     "        checkedByGroup.set(\n"
     "          gKey,\n"
     "          Array.from(groupItems).filter((c) => c.checked).length,\n"
     "        );\n"
     "      });",
     "tests/unit/library_picker.perf.test.ts"),
    # A folder move carries its own stored colour, found whatever case either
    # side spells it in - the old exact-key read lost it.
    ("web/ExportUtils.js",
     "            const carriedColorKey =\n"
     "              gKey === \"root_presets\"\n"
     "                ? null\n"
     "                : PresetDisplay.getFolderColorKey(presets, gKey);",
     "            const carriedColorKey =\n"
     "              gKey === \"root_presets\"\n"
     "                ? null\n"
     "                : presets[gKey] ? gKey : null;",
     "tests/unit/library_picker.test.ts"),
    ("web/ExportUtils.js",
     "          const carriedColorKey =\n"
     "            gKey === \"root_presets\"\n"
     "              ? null\n"
     "              : PresetDisplay.getFolderColorKey(presets, gKey);",
     "          const carriedColorKey =\n"
     "            gKey === \"root_presets\"\n"
     "              ? null\n"
     "              : presets[gKey] ? gKey : null;",
     "tests/unit/library_picker.test.ts"),
    # The export filter copies the folders a selection reaches, same lookup.
    ("web/ExportUtils.js",
     "          const colorKey = PresetDisplay.getFolderColorKey(presets, folder);",
     "          const colorKey = presets[folder] ? folder : null;",
     "tests/unit/export_utils.test.ts"),
    # The entry lookup falls back to a case-insensitive scan.
    ("web/PresetDisplay.js",
     "    Object.keys(cache).find(\n"
     "      (k) =>\n"
     "        k.toLowerCase() === folderPath.toLowerCase() &&\n"
     "        typeof cache[k]?.__color__ === \"string\",\n"
     "    ) ?? null",
     "    null",
     "tests/unit/library_picker.test.ts"),
    # A folder's colour comes from the same path walk the grid uses. The old
    # exact-key read missed a colour stored on a parent folder, or one spelled
    # in another case, and showed the default blue instead.
    ("web/ExportUtils.js",
     "        groupHex = PresetDisplay.getPresetColor(gKey, presets);",
     "        groupHex = presets[gKey]?.__color__ ?? \"#007acc\";",
     "tests/unit/export_utils.test.ts"),
    # The master checkbox drives every row.
    ("web/ExportUtils.js",
     "        pr.tree?.setAllChecked(masterCb.checked);",
     "        pr.tree?.setAllChecked(true);",
     "tests/unit/library_picker.test.ts"),
    # A move only exists when a picker is there to receive it.
    ("web/ExportUtils.js",
     "            if (!options.onMove) {",
     "            if (false) {",
     "tests/unit/export_utils.test.ts"),
    # A library qualifier with nothing before the # is not a move.
    ("web/ExportUtils.js",
     '          if (trimmed.startsWith("#")) {',
     "          if (false) {",
     "tests/unit/export_utils.test.ts"),
    # A tree that does not belong to a library cannot move one.
    ("web/ExportUtils.js",
     "          if (namedLibrary !== null && options.libraryId == null) {",
     "          if (false) {",
     "tests/unit/export_utils.test.ts"),
    # A move reports the keys that were checked, so they arrive checked.
    ("web/ExportUtils.js",
     "              if (checked) selectedKeys.push(newKey);",
     "              if (false) selectedKeys.push(newKey);",
     "tests/unit/library_picker.test.ts"),
    # The moved presets leave the library they came from.
    ("web/ExportUtils.js",
     "              if (presets[oldKey]) {\n"
     "                moved[newKey] = presets[oldKey];\n"
     "                delete presets[oldKey];\n"
     "              }",
     "              if (presets[oldKey]) {\n"
     "                moved[newKey] = presets[oldKey];\n"
     "              }",
     "tests/unit/library_picker.test.ts"),
    # A move that creates a row checks the keys it carried.
    ("web/ExportUtils.js",
     "            presets: move.presets,\n"
     "          },\n"
     "          new Set(move.selectedKeys),\n"
     "        );",
     "            presets: move.presets,\n"
     "          },\n"
     "          null,\n"
     "        );",
     "tests/unit/library_picker.test.ts"),
    # The case-insensitive fallback is what lets a key typed in another case
    # resolve; without it only the exact stored spelling works.
    ("web/PresetLogic.js",
     "      lowerIndex.get(trimmed.toLowerCase()) ||\n",
     "      null ||\n",
     "tests/unit/preset_logic.test.ts"),
    # The walk compares against the input lowercased once; comparing the raw
    # input instead only ever matches a lowercase spelling.
    ("web/PresetLogic.js",
     "    const lowerVal = val.toLowerCase();\n",
     "    const lowerVal = val;\n",
     "tests/unit/preset_logic.test.ts"),
    # A chip lookup falls back to the lowercased map for the same reason.
    ("web/ChipProjection.js",
     "        lookupIn(lookupMap, k) || lookupIn(lookupMapLower, k.toLowerCase());",
     "        lookupIn(lookupMap, k);",
     "tests/unit/chip_projection.test.ts"),
    # A folder colour is found through the lowercased folder index.
    ("web/PresetDisplay.js",
     "    const hit = lowerColors.get(parentPath.toLowerCase());",
     "    const hit = lowerColors.get(parentPath);",
     "tests/unit/preset_display.test.ts"),
    ("web/PresetEditor.js",
     "return uniqueKey !== editingPlainKey && !!cache[uniqueKey];",
     "return !!cache[uniqueKey];",
     "tests/unit/preset_editor.test.ts"),
    ("web/RawTextareaManager.js",
     "return (colonIdx === -1 ? inner : inner.slice(0, colonIdx)).trim();",
     "return inner;",
     "tests/unit/variant_color.test.ts"),
    # Tokens leave no trace unless the overlay is cleared; an empty input
    # must leave an empty layer, or a stale highlight could be confused with
    # real content by a later re-render.
    ("web/RawTextHighlighting.js",
     "this.highlightsEl.innerHTML = \"\";",
     "this.highlightsEl.innerHTML = \" \";",
     "tests/unit/raw_text_highlighting.test.ts"),
    # The negative-position clamp must snap back to 0; a negative offset would
    # send the tooltip pointer to the left of the line.
    ("web/RawTextHover.js",
     "if (pos < 0) return 0;",
     "if (pos < 0) return -1;",
     "tests/unit/raw_text_hover.test.ts"),
    # Constructor default wiring: ignorePreset must be preserved, not thrown
    # away to the empty string, so a raw-text autocomplete keeps the caller's
    # filter on subsequent edits.
    ("web/RawTextAutocomplete.js",
     "this.ignorePreset = ignorePreset || \"\";",
     "this.ignorePreset = \"\";",
     "tests/unit/raw_text_autocomplete.test.ts"),
    # A tab is a snapshot of the selection AND the pins and rolls in force. If
    # the snapshot stops carrying the pins, a tab saved from a pinned basket
    # comes back unpinned on the next switch or reload.
    ("web/PresetBasketTabs.js",
     "    tab.basket = [...basket];\n"
     "    tab.pins = this.context.pinnedChips\n"
     "      ? Array.from(this.context.pinnedChips)\n"
     "      : [];",
     "    tab.basket = [...basket];\n"
     "    tab.pins = [];",
     "tests/unit/preset_basket_tabs.test.ts"),
    # The saved active tab id decides which tab comes back. Falling back to the
    # first tab every time restores the wrong selection after a reload.
    ("web/PresetBasketTabs.js",
     "        parsed.activeTabId &&\n"
     "        parsed.tabs.some(\n"
     "          (/** @type {BasketTab} */ t) => t.id === parsed.activeTabId,\n"
     "        )\n"
     "          ? parsed.activeTabId\n"
     "          : parsed.tabs[0].id,",
     "        parsed.tabs[0].id,",
     "tests/unit/preset_basket_tabs.test.ts"),
    # Removing the active tab has to install the neighbour it falls back to, or
    # the widget keeps running the deleted tab's selection.
    ("web/PresetBasketTabs.js",
     "    this.activeTabId = null;\n"
     "    this.switchTo(next.id);",
     "    this.activeTabId = null;\n"
     "    this.persist();",
     "tests/unit/preset_basket_tabs.test.ts"),
    # Chips dropped on the active tab must reach the widget, not only the
    # snapshot - otherwise the prompt never changes.
    ("web/PresetBasketTabs.js",
     "    if (this.activeTabId === tabId) this.context.updateWidgetValue(tab.basket);",
     "    if (false) this.context.updateWidgetValue(tab.basket);",
     "tests/unit/preset_basket_tabs.test.ts"),
    # Rolling options live on the tab's scoped value, not in a global opt-in.
    ("web/GalleryScopes.js",
     "  dice: {\n    scope: \"tab\",",
     "  dice: {\n    scope: \"node\",",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/PresetGallerySettings.js",
     "    return this.context.scopes.get(\"dice\");",
     "    return { behavior: \"variants\", onGeneration: false, onSeedChange: false, min: 10, max: 20 };",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/PresetBasketTabs.js",
     "    this.context.reloadTabSettings();",
     "    // the dice button keeps the old tab mode",
     "tests/unit/preset_basket_tabs.test.ts"),
    # A range selection includes both ends.
    ("web/BasketSelectionController.js",
     "    for (\n"
     "      let index = Math.min(start, end);\n"
     "      index <= Math.max(start, end);\n"
     "      index++\n"
     "    ) {",
     "    for (\n"
     "      let index = Math.min(start, end);\n"
     "      index < Math.max(start, end);\n"
     "      index++\n"
     "    ) {",
     "tests/unit/basket_selection.test.ts"),
    # Shift-click selects from the anchor, not from the clicked chip, or the
    # range collapses to a single chip.
    ("web/BasketSelectionController.js",
     "      this.selectRange(this.anchor ?? index, index);",
     "      this.selectRange(index, index);",
     "tests/unit/basket_selection.test.ts"),
    # The clipboard payload is versioned: accepting another version's shape
    # would paste chips this build cannot resolve.
    ("web/BasketSelectionController.js",
     "      payload.version === 1 &&\n",
     "",
     "tests/unit/basket_selection.test.ts"),
    # Only image files are metadata sources; treating any file as one makes the
    # drop modal try to parse a text file.
    ("web/BasketDragDrop.js",
     "      if (file.type.startsWith(\"image/\")) return file;",
     "      return file;",
     "tests/unit/basket_drag_drop.test.ts"),

    # The perf/behaviour guards. Each of these must be caught by the test named
    # in the comment, or the guard is decorative.
    #
    # Chip grouping (`web/ChipProjection.js`). These pin the decisions that
    # decide which chip a user sees, so a silent change is a wrong basket.
    # A qualified token must keep its qualifier as the styleKey: resolving it to
    # the plain key points the chip at the other library's entry.
    ("web/ChipProjection.js",
     "        const resolvedStyleKey = qualifiedInput\n"
     "          ? coreJoined\n"
     "          : cached?.foundKey || subArray[0];",
     "        const resolvedStyleKey = cached?.foundKey || subArray[0];",
     "tests/unit/chip_projection.test.ts"),
    # Only a single token may collapse onto a preset; without the guard a run of
    # tokens that spells a preset body re-joins into the original preset chip,
    # undoing a spread.
    ("web/ChipProjection.js",
     "        len === 1\n"
     "          ? lookup(coreJoined) ||",
     "        true\n"
     "          ? lookup(coreJoined) ||",
     "tests/unit/chip_projection.test.ts"),
    # The lookup is keyed on the weight-stripped core, so a weighted chip
    # resolves to the preset underneath it rather than to its "(key:1.5)" text.
    ("web/ChipProjection.js",
     "      const { core: coreJoined } = PresetLogic.parseWeight(joined);",
     "      const coreJoined = joined;",
     "tests/unit/chip_projection.test.ts"),
    # The lookup must be memoised per cache: rebuilding it per call is the
    # cold-start cost the build budget measures.
    ("web/ChipProjection.js",
     "    if (!derived.lookupMap || !derived.lookupMapLower) {\n"
     "      const maps = buildLookupMap(cache);\n"
     "      derived.lookupMap = maps.exact;\n"
     "      derived.lookupMapLower = maps.lower;\n"
     "    }",
     "    if (true) {\n"
     "      const maps = buildLookupMap(cache);\n"
     "      derived.lookupMap = maps.exact;\n"
     "      derived.lookupMapLower = maps.lower;\n"
     "    }",
     "tests/unit/chip_projection.test.ts"),
    # lookup entries the chips resolve through (drop each -> its own test fails)
    ("web/ChipProjection.js",
     "      claim(item.preset);",
     "      claim(item.preset + '\\u0000');",
     "tests/unit/preset_logic.perf.test.ts"),   # raw-text resolution
    ("web/ChipProjection.js",
     "      claim(PresetLogic.getWrappedPreset(key, item.preset, cache));",
     "      claim(PresetLogic.getWrappedPreset(key, item.preset, cache) + '\\u0000');",
     "tests/unit/preset_logic.perf.test.ts"),   # wrapped resolution
    # Every key line, or one of the others still supplies the entry and the
    # mutation changes nothing.
    ("web/ChipProjection.js",
     "    claim(key);",
     "    claim(key + '\\u0000');",
     "tests/unit/preset_logic.perf.test.ts"),   # weighted-token resolution
    # the roll must stay observable, or a cache-keyed memo would silently win
    ("web/PresetLogic.js",
     "matches[Math.floor(Math.random() * matches.length)]",
     "matches[0]",
     "tests/unit/preset_logic.perf.test.ts"),
    # The build is where the catastrophic regression lives - or did. The entry
    # this once used (re-adding the per-entry expansion step 2 removed) is now
    # caught by nothing: the group and match indexes made expandRecursively ~35x
    # cheaper, so it reads 27.5x against a 70x budget. What the budget still
    # catches is the class it was built for - a whole-cache operation inside the
    # per-entry loop - which is what this models.
    ("web/ChipProjection.js",
     "    if (item.preset) {\n"
     "      claim(item.preset);",
     "    if (item.preset) {\n"
     "      Object.keys(cache).forEach((k) => PresetLogic.getWrappedPreset(k, cache[k]?.preset || \"\", cache));\n"
     "      claim(item.preset);",
     "tests/unit/preset_logic.perf.test.ts"),
    # The group index enumerates every contiguous run of folder segments.
    # Keeping only prefixes loses middle and suffix group names.
    ("web/PresetLogic.js",
     "    for (let start = 0; start < segments.length; start++) {\n"
     "      for (let end = start + 1; end <= segments.length; end++) {",
     "    for (let start = 0; start < 1; start++) {\n"
     "      for (let end = start + 1; end <= segments.length; end++) {",
     "tests/unit/preset_logic.test.ts"),
    # The index is shared between calls, so the result must be a copy - callers
    # sort it in place.
    ("web/PresetLogic.js",
     "    const matches = (\n"
     "      derived.groupIndex.get(split.key.toLowerCase()) || []\n"
     "    ).slice();",
     "    const matches = derived.groupIndex.get(split.key.toLowerCase()) || [];",
     "tests/unit/preset_logic.test.ts"),
    # A `lib#` group must filter its folder matches by owner; without it a
    # qualified group rolls the whole merged cache.
    ("web/PresetLogic.js",
     "    return matches.filter(\n"
     "      (key) =>\n"
     "        (derived.ownerIndex?.get(key) ?? DEFAULT_LIBRARY_ID).toLowerCase() ===\n"
     "        libraryId,\n"
     "    );",
     "    return matches;",
     "tests/unit/preset_logic.test.ts"),
    # The hidden `lib#key` alias is what tells us which library owns a plain
    # winner key. Without that pass every plain key reads as the default.
    ("web/PresetLogic.js",
     "    const split = PresetLogic.splitQualifiedKey(key);\n"
     "    if (!split.libraryId) continue;\n"
     "    const desc = Object.getOwnPropertyDescriptor(cache, key);\n"
     "    if (desc && !desc.enumerable) owners.set(split.key, split.libraryId);",
     "    const split = PresetLogic.splitQualifiedKey(key);\n"
     "    if (!split.libraryId) continue;",
     "tests/unit/preset_logic.test.ts"),
    # Explicit picks follow the group's library too; dropping the owner filter
    # makes `{socks#wear:ankle}` fall through to another library's entry.
    ("web/PresetLogic.js",
     "        if (\n"
     "          library &&\n"
     "          (derived.ownerIndex?.get(key) ?? DEFAULT_LIBRARY_ID).toLowerCase() !==\n"
     "            library\n"
     "        ) {\n"
     "          continue;\n"
     "        }",
     "        if (false) {\n"
     "          continue;\n"
     "        }",
     "tests/unit/preset_logic.test.ts"),
    # The match index must keep the FIRST claimant; last-wins silently changes
    # which preset a chip resolves to, and 510 strings in a real library are
    # claimed more than once.
    ("web/PresetLogic.js",
     "      if (!exact.has(matchStr)) {",
     "      if (true) {",
     "tests/unit/preset_logic.test.ts"),
    # ...and it must skip entries without a preset, as the scan did.
    ("web/PresetLogic.js",
     "    if (!item || !item.preset) continue;\n\n    const wrapped = PresetLogic.getWrappedPreset(key, item.preset, cache);",
     "    if (!item) continue;\n\n    const wrapped = PresetLogic.getWrappedPreset(key, item.preset || \"\", cache);",
     "tests/unit/preset_logic.test.ts"),
    # The variant index must keep the FIRST key claiming a name: last-wins
    # silently changes which preset a `{group:value}` resolves to, and 32
    # lowercased names in a real library are claimed more than once.
    ("web/PresetLogic.js",
     "    if (lowerKey && !index.has(lowerKey)) index.set(lowerKey, key);",
     "    if (lowerKey) index.set(lowerKey, key);",
     "tests/unit/preset_logic.test.ts"),
    # ...and it must index the preset name, not only the full key.
    ("web/PresetLogic.js",
     "    if (name && !index.has(name)) index.set(name, key);",
     "    if (false && name) index.set(name, key);",
     "tests/unit/preset_logic.test.ts"),
    # The walk finds candidates through a bucket keyed on the first character.
    # Keying it on the whole string leaves every multi-character candidate
    # unreachable, and its text degrades to plain text with no error.
    ("web/PresetLogic.js",
     "    const first = cand.lowerMatchStr[0];",
     "    const first = cand.lowerMatchStr;",
     "tests/unit/preset_logic.perf.test.ts"),
    # Candidates are longest-first and the walk takes the first match, so a
    # bucket in any other order picks the shorter candidate instead.
    ("web/PresetLogic.js",
     "    bucket.push(cand);",
     "    bucket.unshift(cand);",
     "tests/unit/preset_logic.perf.test.ts"),

    # Display metadata (`web/PresetDisplay.js`). Moved out of PresetLogic in
    # phase 4b, so the guard follows the code: each of these must be caught by
    # the new test file, or the suite no longer covers what it moved.
    #
    # The folder helper must drop the last segment: keeping it makes the folder
    # the whole key, so every grid group header collapses to the key itself.
    ("web/PresetDisplay.js",
     "  return PresetLogic.splitQualifiedKey(key)\n"
     "    .key.split(\"/\")\n"
     "    .slice(0, -1)\n"
     "    .join(\"/\");",
     "  return PresetLogic.splitQualifiedKey(key)\n"
     "    .key.split(\"/\")\n"
     "    .join(\"/\");",
     "tests/unit/preset_display.test.ts"),
    # ...and the name helper must keep it, not the first segment.
    ("web/PresetDisplay.js",
     '  return PresetLogic.splitQualifiedKey(key).key.split("/").pop() || "";',
     '  return PresetLogic.splitQualifiedKey(key).key.split("/").shift() || "";',
     "tests/unit/preset_display.test.ts"),
    # The colour walks up the path; a loop that never runs falls back to the
    # hash for a folder that has an assigned colour.
    ("web/PresetDisplay.js",
     "  for (let i = parts.length; i > 0; i--) {",
     "  for (let i = parts.length; i > parts.length; i--) {",
     "tests/unit/preset_display.test.ts"),
    # The colour must read the plain path, so a qualifier does not become part
    # of the hashed name.
    ("web/PresetDisplay.js",
     '  const parts = PresetLogic.splitQualifiedKey(presetKey).key.split("/");',
     '  const parts = presetKey.split("/");',
     "tests/unit/preset_display.test.ts"),
    # The hash is what the user sees; a changed constant is a visible change.
    ("web/PresetDisplay.js",
     "  for (let i = 0; i < 6; i++)\n"
     "    hash = Math.imul(hash ^ str.charCodeAt(i), 15485863);",
     "  for (let i = 0; i < 6; i++)\n"
     "    hash = Math.imul(hash ^ str.charCodeAt(i), 15485864);",
     "tests/unit/preset_display.test.ts"),
    # Initials are capped at six characters.
    ("web/PresetDisplay.js",
     '    .substring(0, 6);',
     '    .substring(0, 99);',
     "tests/unit/preset_display.test.ts"),
    # The blob carries the library qualifier, which is how a merged library's
    # entries are told apart in search.
    ("web/PresetDisplay.js",
     '  const libPrefix = split.libraryId ? `${split.libraryId}# ` : "";',
     '  const libPrefix = "";',
     "tests/unit/preset_display.test.ts"),
    # Fuzzy matches are ordered by where the query appears, not alphabetically.
    ("web/PresetDisplay.js",
     "    arr.sort((a, b) =>\n"
     "      a.idx !== b.idx ? a.idx - b.idx : a.item.localeCompare(b.item),\n"
     "    );",
     "    arr.sort((a, b) =>\n"
     "      a.idx !== b.idx ? b.idx - a.idx : a.item.localeCompare(b.item),\n"
     "    );",
     "tests/unit/preset_display.test.ts"),
    # A popup is capped at ten suggestions; a higher cap is more scrolling for
    # no gain, and a lower one hides matches the ranking already found.
    ("web/PresetDisplay.js",
     "const TOP_MATCH_LIMIT = 10;",
     "const TOP_MATCH_LIMIT = 6;",
     "tests/unit/preset_display.test.ts"),
    # The default split is five leading and five fuzzy; letting one bucket take
    # ten crowds out the other kind of match.
    ("web/PresetDisplay.js",
     "const TOP_MATCH_PER_BUCKET = 5;",
     "const TOP_MATCH_PER_BUCKET = 10;",
     "tests/unit/preset_display.test.ts"),
    # A bucket with fewer than its share leaves the rest to the other one, so a
    # query with few leading matches still fills the list instead of showing a
    # short popup.
    ("web/PresetDisplay.js",
     "  const shortfall = TOP_MATCH_LIMIT - fromStartsWith - fromFuzzy;",
     "  const shortfall = 0;",
     "tests/unit/preset_display.test.ts"),
    # Normal entries fill the slots first; `_` entries are only checked for the
    # room that leaves. Treating them as normal lets them crowd out the visible
    # suggestions.
    ("web/PresetDisplay.js",
     "    startsWith: startsWith.filter((m) => !isHidden(m.item)),\n"
     "    fuzzy: fuzzy.filter((m) => !isHidden(m.item)),",
     "    startsWith,\n"
     "    fuzzy,",
     "tests/unit/preset_display.test.ts"),
    # `_` entries take only the slots normal ones leave; appending them all
    # overshoots the ten-suggestion cap.
    ("web/PresetDisplay.js",
     "    new Set([...normal, ...hidden.slice(0, TOP_MATCH_LIMIT - normal.length)]),",
     "    new Set([...normal, ...hidden]),",
     "tests/unit/preset_display.test.ts"),
    # The title prepends the evaluated value when it differs from the body -
    # otherwise a chip that expands past its own text shows only the body.
    ("web/PresetDisplay.js",
     "  if (expanded !== preset) return `${expanded}\\n\\n${title}`;",
     "  return title;",
     "tests/unit/preset_display.test.ts"),
    # A chooser must not list a winning library's hidden alias (`main#key`)
    # beside its plain key: the default library's entries would appear twice.
    # The alias is still offered when the query names the qualifier, so the
    # branch is load-bearing in both directions.
    ("web/PresetDisplay.js",
     "  const keys = Object.keys(cache);\n"
     "  if (!query.includes(\"#\")) return keys;\n"
     "  const aliases = Object.getOwnPropertyNames(cache).filter(\n"
     "    (key) => !keys.includes(key),\n"
     "  );\n"
     "  return [...keys, ...aliases];",
     "  return Object.getOwnPropertyNames(cache);",
     "tests/unit/raw_text_autocomplete.test.ts"),
    ("web/PresetDisplay.js",
     "  const keys = Object.keys(cache);\n"
     "  if (!query.includes(\"#\")) return keys;\n"
     "  const aliases = Object.getOwnPropertyNames(cache).filter(\n"
     "    (key) => !keys.includes(key),\n"
     "  );\n"
     "  return [...keys, ...aliases];",
     "  return Object.keys(cache);",
     "tests/unit/inline_editor_manager.test.ts"),

    # Chip evaluation (`web/PresetLogic.js`). Phase 4c was probed rather than
    # split - see docs/app-logic-refactor-plan.md - and the probe found these
    # two decisions were covered by tests in another file, with no guard entry
    # pointing at them. Both are user-visible: the icon the user clicks, and the
    # segment spans the chip renders in place of its label.
    #
    # A chip that still hides a variant shows the ⋯ affordance; a chip that does
    # not must not, or every chip carries a control that offers nothing.
    ("web/PresetLogic.js",
     'const hasMoreVar = /\\{[^{}:]+(?::[^{}]+)?\\}/.test(coreStr + basePreset);',
     'const hasMoreVar = true;',
     "tests/unit/preset_dom.test.ts"),
    # Segmented labels are for chips whose text carries a variant or a tag. The
    # gate is what stops a plain chip getting segment spans in place of its label.
    ("web/PresetLogic.js",
     "    if (tokens.length > 0 && tokens.some((t) => /[{<]/.test(t))) {",
     "    if (tokens.length > 0) {",
     "tests/unit/preset_basket.test.ts"),

    # The storage boundary (`web/GalleryStorage.js`). Phase 5a. It is the only
    # module that knows the key names and the meaning of a bad value, so every
    # decision here is one the rest of the app depends on silently.
    #
    # A corrupt value must degrade, not throw: the pins read is in the session
    # constructor, so a throw there means the gallery never mounts.
    ("web/GalleryStorage.js",
     "  try {\n    return JSON.parse(raw);\n  } catch {\n    return fallback;\n  }",
     "  return JSON.parse(raw);",
     "tests/unit/preset_session.test.ts"),
    # A valid JSON that is not an array must not reach a caller doing includes.
    ("web/GalleryStorage.js",
     "  if (!Array.isArray(parsed)) return [];",
     "  if (false) return [];",
     "tests/unit/gallery_storage.test.ts"),
    # ...and a mixed array keeps only its strings.
    ("web/GalleryStorage.js",
     '  return parsed.filter((/** @type {*} */ item) => typeof item === "string");',
     "  return parsed;",
     "tests/unit/gallery_storage.test.ts"),
    # Only the exact string "true" is on. "TRUE" and "1" are what a future
    # tidy-up would write, and reading them as on flips a default-off
    # preference for every existing user.
    ("web/GalleryStorage.js",
     '  return storage?.getItem(key) === "true" ? true : fallback;',
     '  return storage?.getItem(key) !== null ? true : fallback;',
     "tests/unit/gallery_storage.test.ts"),
    # A browser that throws on storage access must yield the defaults.
    ("web/GalleryStorage.js",
     "  try {\n    return typeof localStorage !== \"undefined\" ? localStorage : null;\n  } catch {\n    return null;\n  }",
     "  return localStorage;",
     "tests/unit/gallery_storage.test.ts"),
    # The key names are the user's saved state, not a detail.
    ("web/GalleryStorage.js",
     '  settings: "pg_settings",',
     '  settings: "pg_settings_v2",',
     "tests/unit/gallery_storage.test.ts"),

    # Library targeting (`web/PresetGalleryAPI.js`). Phase 5b removed the
    # module-level `activeLibraryId`, so every call names its library. These pin
    # the three decisions that a silent regression would get wrong.
    #
    # The URL must carry the library: an unqualified URL reads the bundled one,
    # which is the wrong library for any call that named another.
    ("web/PresetGalleryAPI.js",
     '    return `${PresetGalleryAPI.API_ENDPOINT}?library=${encodeURIComponent(libraryId)}`;',
     "    return PresetGalleryAPI.API_ENDPOINT;",
     "tests/unit/preset_gallery_api.test.ts"),
    # ...and the default is the bundled library, not an empty id.
    ("web/PresetGalleryAPI.js",
     "  static libraryUrl(libraryId = PresetGalleryAPI.DEFAULT_LIBRARY_ID) {",
     '  static libraryUrl(libraryId = "") {',
     "tests/unit/preset_gallery_api.test.ts"),
    # A save must read the library it writes to, or it reads one and overwrites
    # another with a half-built cache.
    ("web/PresetGalleryAPI.js",
     "    const presets = await PresetGalleryAPI.getPresets(libraryId);\n\n    let cleanFolder",
     "    const presets = await PresetGalleryAPI.getPresets();\n\n    let cleanFolder",
     "tests/unit/preset_gallery_api.test.ts"),
    # Deleting from the wrong library is the destructive one. The test names a
    # non-default library AND gives the two libraries different keys, because
    # with the same key in both the mutation is indistinguishable.
    ("web/PresetGalleryAPI.js",
     "    uniqueKey,\n"
     "    libraryId = PresetGalleryAPI.DEFAULT_LIBRARY_ID,\n"
     "  ) {\n"
     "    const presets = await PresetGalleryAPI.getPresets(libraryId);",
     "    uniqueKey,\n"
     "    libraryId = PresetGalleryAPI.DEFAULT_LIBRARY_ID,\n"
     "  ) {\n"
     "    const presets = await PresetGalleryAPI.getPresets();",
     "tests/unit/preset_gallery_api.test.ts"),
    # An initial is one character: reading it as a UTF-16 unit splits an emoji
    # pair, and at the cap a lone surrogate eats both slots.
    ("web/PresetDisplay.js",
     "    .map((/** @type {string} */ w) => [...w][0])",
     "    .map((/** @type {string} */ w) => w[0])",
     "tests/unit/preset_display.test.ts"),
    # The initials are uppercased: a lowercase title would read "ps".
    ("web/PresetDisplay.js",
     '    .join("")\n    .toUpperCase();',
     '    .join("");',
     "tests/unit/preset_display.test.ts"),
    # The destination is clamped to the list; an unclamped index inserts
    # outside it (or throws) on a drag past either end.
    ("web/PresetBasketTabs.js",
     "    const target = Math.max(0, Math.min(toIndex, this.tabs.length - 1));",
     "    const target = toIndex;",
     "tests/unit/preset_basket_tabs.test.ts"),
    # A move persists once, or the reordered sidebar comes back in the old
    # order after a reload.
    ("web/PresetBasketTabs.js",
     "      this.tabs.splice(target, 0, moved);\n    }\n    this.persist();",
     "      this.tabs.splice(target, 0, moved);\n    }",
     "tests/unit/preset_basket_tabs.test.ts"),
    # The dragged tab is itself counted in the slot, so a drop after its own
    # slot has to discount it or the tab lands one place too far right.
    ("web/PresetBasket.js",
     "          this.tabState.move(tabId, slot > from ? slot - 1 : slot);",
     "          this.tabState.move(tabId, slot);",
     "tests/unit/preset_basket.test.ts"),
    # A tab drag carries its own type; text/plain would make every preset-drop
    # handler read it as a preset drop.
    ("web/PresetBasket.js",
     "        e.dataTransfer.setData(TAB_REORDER_MIME, tabId);",
     '        e.dataTransfer.setData("text/plain", tabId);',
     "tests/unit/preset_basket.test.ts"),
    # The drag's trailing click is swallowed, or it opens the tab menu.
    ("web/PresetBasket.js",
     "        this._suppressTabClick = true;",
     "        this._suppressTabClick = false;",
     "tests/unit/preset_basket.test.ts"),
    # Focus follows the rebuilt button, or the next keyboard gesture has
    # nothing focused.
    ("web/PresetBasket.js",
     "          this._focusTab(tabId);",
     "",
     "tests/unit/preset_basket.test.ts"),
    # The insertion line goes before the item at the slot; appending it always
    # would draw it at the end whatever the cursor says.
    ("web/PresetBasket.js",
     "    if (target) list.insertBefore(this._tabDropIndicator, target);\n    else list.appendChild(this._tabDropIndicator);",
     "    list.appendChild(this._tabDropIndicator);",
     "tests/unit/preset_basket.test.ts"),
    # The slot counts the items whose midpoint is above the cursor.
    ("web/PresetBasket.js",
     "      if (rect.top + rect.height / 2 < clientY) slot++;",
     "      if (rect.top + rect.height / 2 > clientY) slot++;",
     "tests/unit/preset_basket.test.ts"),
    # Alt is what makes an arrow a reorder; without it every arrow key would
    # move the tab while the user is only trying to navigate.
    ("web/PresetBasket.js",
     "          if (e.altKey && (e.key === \"ArrowUp\" || e.key === \"ArrowDown\")) {",
     "          if (e.key === \"ArrowUp\" || e.key === \"ArrowDown\") {",
     "tests/unit/preset_basket.test.ts"),
    # Up means towards the start, down towards the end.
    ("web/PresetBasket.js",
     "            const to = e.key === \"ArrowUp\" ? index - 1 : index + 1;",
     "            const to = e.key === \"ArrowUp\" ? index + 1 : index - 1;",
     "tests/unit/preset_basket.test.ts"),
    # A move that would leave the list is refused: move() clamps, so the tab
    # would not move anyway, but the wasted persist and re-render are the point.
    ("web/PresetBasket.js",
     "            if (to < 0 || to >= this.tabState.tabs.length) return;",
     "",
     "tests/unit/preset_basket.test.ts"),
    # The tab list is a column, so its insertion line runs across a tab. A tall
    # thin box reads as a vertical bar between rows that are stacked.
    ("web/PresetBasket.js",
     ".j0n4t-pg-basket-tab-drop-indicator { width: 20px; height: 2px;",
     ".j0n4t-pg-basket-tab-drop-indicator { width: 2px; height: 20px;",
     "tests/unit/preset_basket.test.ts"),
    # The sidebar can be shorter than its children; without flex:none the line
    # shrinks to nothing exactly when there is least room to spare.
    ("web/PresetBasket.js",
     "box-shadow: 0 0 4px #007acc; flex: none; }",
     "box-shadow: 0 0 4px #007acc; }",
     "tests/unit/preset_basket.test.ts"),
    # The presets scroll inside their own box, so the Select/Collapse controls
    # and the library name row stay put instead of scrolling out of view.
    ("web/ExportUtils.js",
     '<div id="j0n4t-pg-${idPrefix}-tree" class="j0n4t-pg-modal-tree-list"></div>',
     '<div id="j0n4t-pg-${idPrefix}-tree"></div>',
     "tests/unit/export_utils.test.ts"),
    ("web/ExportUtils.js",
     'const selectedRows = allRows.filter((row) => row.selectedKeys.length);',
     'const selectedRows = allRows;',
     "tests/unit/library_bundle.test.ts"),
    ("web/ExportUtils.js",
     'itemsBox.className = "j0n4t-pg-tree-group-items j0n4t-pg-picker-items";',
     'itemsBox.className = "j0n4t-pg-tree-group-items";',
     "tests/unit/export_utils.test.ts"),
    ("web/ModalUtils.js",
     ".j0n4t-pg-picker-list { display: flex; flex-direction: column; gap: 6px; flex: 1; min-height: 0; overflow-y: auto; }",
     ".j0n4t-pg-picker-list { display: flex; flex-direction: column; gap: 6px; flex: 1; min-height: 0; }",
     "tests/unit/modal_utils.test.ts"),
    ("web/ModalUtils.js",
     ".j0n4t-pg-picker-list > .j0n4t-pg-bundle-group > .j0n4t-pg-tree-group-header { position: sticky; top: 0; z-index: 2; background: #141414; }",
     ".j0n4t-pg-picker-list > .j0n4t-pg-bundle-group > .j0n4t-pg-tree-group-header { top: 0; z-index: 2; background: #141414; }",
     "tests/unit/modal_utils.test.ts"),
    ("web/ModalUtils.js",
     ".j0n4t-pg-picker-list .j0n4t-pg-selector-tree .j0n4t-pg-tree-group-header { position: sticky; top: var(--pg-picker-header-h, 36px); z-index: 1; background: #141414; }",
     ".j0n4t-pg-picker-list .j0n4t-pg-selector-tree .j0n4t-pg-tree-group-header { position: sticky; top: 0; z-index: 1; background: #141414; }",
     "tests/unit/modal_utils.test.ts"),
    ("web/PresetGrid.js",
     ".j0n4t-pg-group-header { grid-column: 1 / -1; display: flex; align-items: center; gap: 4px; color: #bdbdbd; font-size: 10px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; user-select: none; cursor: pointer; padding: 4px 2px; position: sticky; top: 0; z-index: 4; background: #1f1f1f; }",
     ".j0n4t-pg-group-header { grid-column: 1 / -1; display: flex; align-items: center; gap: 4px; color: #bdbdbd; font-size: 10px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; user-select: none; cursor: pointer; padding: 4px 2px; position: relative; }",
     "tests/unit/preset_grid.test.ts"),
    ("web/ModalUtils.js",
     ".j0n4t-pg-picker-export { --pg-picker-header-h: 24px; }",
     ".j0n4t-pg-picker-export { --pg-picker-header-h: 36px; }",
     "tests/unit/modal_utils.test.ts"),
    ("web/ExportUtils.js",
     'mode === "export" ? "j0n4t-pg-picker-export" : "j0n4t-pg-picker-import"',
     '"j0n4t-pg-picker-import"',
     "tests/unit/library_picker.test.ts"),
    ("web/ExportUtils.js",
     'listEl.className = "j0n4t-pg-picker-list";',
     'listEl.className = "j0n4t-pg-picker-rows";',
     "tests/unit/library_picker.test.ts"),
    ("web/ExportUtils.js",
     'mount.classList.add("j0n4t-pg-picker-viewport");',
     "",
     "tests/unit/export_utils.test.ts"),
    ("web/PresetGallerySettings.js",
     "ExportUtils.mountLibraryPicker(/** @type {HTMLElement} */ (treeEl), tree);",
     "treeEl.replaceChildren(tree.element);",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/PresetGallerySettings.js",
     "ExportUtils.mountLibraryPicker(/** @type {HTMLElement} */ (treeEl), tree);",
     "treeEl.replaceChildren(tree.element);",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/ModalUtils.js",
     ".j0n4t-pg-modal-tree-list { height: 55vh; max-height: 560px; }",
     ".j0n4t-pg-modal-tree-list { max-height: 560px; }",
     "tests/unit/modal_utils.test.ts"),
    # Node-scoped settings must be keyed by the node id: falling back to a
    # shared owner puts every open gallery back on one basket.
    ("web/GalleryScopes.js",
     '    if (scope === "node") return nodeId;',
     '    if (scope === "node") return "global";',
     "tests/unit/gallery_scopes.test.ts"),
    ("web/GalleryScopes.js",
     "    return STORAGE_KEYS.scoped(field(name).scope, ownerId(name));",
     '    return STORAGE_KEYS.scoped(field(name).scope, "global");',
     "tests/unit/gallery_scopes.test.ts"),
    # One blob per owner: writing a field must keep its siblings, or setting
    # the tab list silently clears raw mode and pins.
    ("web/GalleryScopes.js",
     "    writeJson(blobKey, { ...blob, [name]: value }, storage);",
     "    writeJson(blobKey, { [name]: value }, storage);",
     "tests/unit/gallery_scopes.test.ts"),
    # The owner blob holds several fields; reading the blob instead of the
    # named field makes every validator reject the value.
    ("web/GalleryScopes.js",
     "    const saved = blob && typeof blob === \"object\" && !Array.isArray(blob)\n      ? blob[name]\n      : undefined;",
     "    const saved = blob;",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/GalleryScopes.js",
     '    ? value.filter((item) => typeof item === "string")',
     "    ? value",
     "tests/unit/gallery_scopes.test.ts"),
    # Basket state now lives on the node's scoped boundary. Reading the legacy
    # key (or dropping the write) puts every open workflow back on one basket.
    ("web/PresetBasketTabs.js",
     '    const parsed = this.context.scopes.get("basketTabs");',
     "    const parsed = null;",
     "tests/unit/preset_basket_tabs.test.ts"),
    ("web/PresetBasketTabs.js",
     "    this.context.scopes.set(\"basketTabs\", {\n      tabs: this.tabs,\n      activeTabId: this.activeTabId,\n    });",
     "    this.context.scopes.set(\"basketTabs\", {\n      tabs: [],\n      activeTabId: this.activeTabId,\n    });",
     "tests/unit/preset_basket_tabs.test.ts"),
    ("web/PresetBasket.js",
     '    dom.chkBasketRaw.checked = this.context.scopes.get("rawBasket") === true;',
     "    dom.chkBasketRaw.checked = false;",
     "tests/unit/preset_basket.test.ts"),
    ("web/PresetBasket.js",
     '      this.context.scopes.set("rawBasket", dom.chkBasketRaw.checked);',
     "      // the raw preference is not persisted",
     "tests/unit/preset_basket.test.ts"),
    ("web/PresetSession.js",
     '    this.pinnedChips = new Set(this.scopes.get("pins"));',
     "    this.pinnedChips = new Set();",
     "tests/unit/preset_session.test.ts"),
    ("web/PresetSession.js",
     '      this.scopes.set("pins", Array.from(this.pinnedChips));',
     "      // pins are not persisted",
     "tests/unit/preset_session.test.ts"),
    # Tab scope is node-specific and follows the active tab; dropping either
    # half mixes settings between tabs or between galleries.
    ("web/GalleryScopes.js",
     "    return `${nodeId}:${tabId}`;",
     "    return tabId;",
     "tests/unit/gallery_scopes.test.ts"),
    # New/duplicated tabs inherit scoped values; closed tabs drop theirs.
    ("web/GalleryScopes.js",
     "    writeJson(STORAGE_KEYS.scoped(\"tab\", `${nodeId}:${toTabId}`), payload, storage);",
     "    // clone not written",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/GalleryScopes.js",
     "    storage?.removeItem(STORAGE_KEYS.scoped(\"tab\", `${nodeId}:${tabId}`));",
     "    // tab blob not removed",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/PresetBasketTabs.js",
     "      if (active) this.context.restoreTabSelection(active);\n      this.context.scopes.setActiveTabId(this.activeTabId);",
     "      if (active) this.context.restoreTabSelection(active);",
     "tests/unit/preset_basket_tabs.test.ts"),
    ("web/PresetBasketTabs.js",
     "    this.activeTabId = tabId;\n    this.context.scopes.setActiveTabId(tabId);",
     "    this.activeTabId = tabId;",
     "tests/unit/preset_basket_tabs.test.ts"),
    ("web/PresetBasketTabs.js",
     "    if (previousId) this.context.scopes.cloneTab(previousId, tab.id);",
     "    if (false) this.context.scopes.cloneTab(previousId, tab.id);",
     "tests/unit/preset_basket_tabs.test.ts"),
    ("web/PresetBasketTabs.js",
     "    this.context.scopes.cloneTab(source.id, copy.id);",
     "    // duplicate loses its source settings",
     "tests/unit/preset_basket_tabs.test.ts"),
    ("web/PresetBasketTabs.js",
     "    if (tabId) this.context.scopes.clearTab(tabId);",
     "    // closed tab keeps its settings",
     "tests/unit/preset_basket_tabs.test.ts"),
    # Library selection is tab-scoped and follows the active tab.
    ("web/GalleryScopes.js",
     "  disabledLibraries: {\n    scope: \"tab\",",
     "  disabledLibraries: {\n    scope: \"node\",",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/GalleryScopes.js",
     "  libraryOrder: {\n    scope: \"tab\",",
     "  libraryOrder: {\n    scope: \"node\",",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/PresetGallerySettings.js",
     "    const order = this.context.scopes\n      .get(\"libraryOrder\")\n      .filter((/** @type {string} */ id) => served.includes(id));",
     "    const order = served.slice();",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/PresetGallerySettings.js",
     "    this.context.scopes.set(\"libraryOrder\", ids);",
     "    // the chosen order is not saved",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/PresetGallerySettings.js",
     "    this.context.scopes.set(\"disabledLibraries\", disabled);",
     "    // the toggle is not saved",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/PresetBasketTabs.js",
     "    this.context.reloadTabSettings();",
     "    // the new tab keeps the old grid",
     "tests/unit/preset_basket_tabs.test.ts"),
    # The remaining display settings are global registry fields; consumers
    # must read and write through the boundary.
    ("web/GalleryScopes.js",
     "  view: { scope: \"global\", fallback: () => \"big\", validate: asView },",
     "  view: { scope: \"node\", fallback: () => \"big\", validate: asView },",
     "tests/unit/gallery_scopes.test.ts"),
    ("web/PresetGrid.js",
     "    this.context.scopes.set(\"view\", viewName);",
     "    // the view choice is not saved",
     "tests/unit/preset_grid.test.ts"),
    ("web/PresetGrid.js",
     "    const isGrouped = this.context.scopes.get(\"grouped\");",
     "    const isGrouped = true;",
     "tests/unit/preset_grid.test.ts"),
    ("web/PresetSession.js",
     "    return this.scopes.get(\"collapsedFolders\");",
     "    return [];",
     "tests/unit/preset_session.test.ts"),
    ("web/PresetGallerySettings.js",
     "  get heightMode() {\n    return this.context.scopes.get(\"heightMode\");\n  }",
     "  get heightMode() {\n    return \"fit\";\n  }",
     "tests/unit/preset_gallery_settings.test.ts"),
    # Modal panels are chosen from the registry scope of each control.
    ("web/PresetGallerySettings.js",
     "          const scope = SCOPE_FIELDS[field.dataset.field || \"\"]?.scope;",
     "          const scope = undefined;",
     "tests/unit/preset_gallery_settings.test.ts"),
    ("web/PresetGallerySettings.js",
     "          tab: modal.querySelector(\"#j0n4t-pg-tab-basket\"),",
     "          tab: modal.querySelector(\"#j0n4t-pg-tab-global\"),",
     "tests/unit/preset_gallery_settings.test.ts"),

    # Shared preset suggestions. Each entry breaks one syntax rule and must be
    # caught by the new module's own tests.
    # A chooser must not list a winning library's hidden alias beside its plain
    # key, but must still offer it when the query names the qualifier.
    ("web/PresetAutocomplete.js",
     "  return PresetDisplay.getTopMatches(\n"
     "    PresetDisplay.getVisibleKeys(cache, normalized),\n"
     "    normalized,",
     "  return PresetDisplay.getTopMatches(\n"
     "    Object.keys(cache),\n"
     "    normalized,",
     "tests/unit/preset_autocomplete.test.ts"),
    # A `lib#` group only offers folders owned by that library; dropping the
    # filter leaks every library's folders into a qualified group.
    ("web/PresetAutocomplete.js",
     "  const candidates = libraryId\n"
     "    ? folders.filter(\n"
     "        (folder) =>\n"
     "          PresetLogic.getGroupMatches(`${libraryId}#${folder}`, cache).length >\n"
     "          0,\n"
     "      )\n"
     "    : folders;",
     "  const candidates = folders;",
     "tests/unit/preset_autocomplete.test.ts"),
    # The typed qualifier is part of the value inserted for a group.
    ("web/PresetAutocomplete.js",
     "  return matches.map(({ item, ...match }) => ({\n"
     "    ...match,\n"
     "    item: `${libraryId}#${item}`,\n"
     "  }));",
     "  return matches;",
     "tests/unit/preset_autocomplete.test.ts"),
    # Variant values for a qualified group come from the same owner-aware
    # helper the rolls and chip menu use; a raw key listing ignores it.
    ("web/PresetAutocomplete.js",
     "  const presetKeys = PresetLogic.getGroupMatches(group, cache);",
     "  const presetKeys = Object.keys(cache);",
     "tests/unit/preset_autocomplete.test.ts"),
    # Virtual nulls are opt-out, not always on.
    ("web/PresetAutocomplete.js",
     "    options.includeVirtualNulls === false\n"
     "      ? []",
     "    true\n"
     "      ? []",
     "tests/unit/preset_autocomplete.test.ts"),
    # Text after `:` is a variant value, not another group name.
    ("web/PresetAutocomplete.js",
     "    if (colon === -1) {\n"
     "      return { kind: \"group\", group: \"\", query: inner.trim().toLowerCase() };\n"
     "    }",
     "    if (true) {\n"
     "      return { kind: \"group\", group: \"\", query: inner.trim().toLowerCase() };\n"
     "    }",
     "tests/unit/preset_autocomplete.test.ts"),

    # Token dispatch lives in the shared provider; both editors' tests must
    # fail if their syntax falls through to another bucket.
    ("web/PresetAutocomplete.js",
     "  if (token.kind === \"group\") return getGroupMatches(cache, token.query);",
     "  if (false) return getGroupMatches(cache, token.query);",
     "tests/unit/raw_text_autocomplete.test.ts"),
    ("web/PresetAutocomplete.js",
     "  if (token.kind === \"group\") return getGroupMatches(cache, token.query);",
     "  if (false) return getGroupMatches(cache, token.query);",
     "tests/unit/inline_editor_manager.test.ts"),
    # Raw-text edits must keep excluding the preset being edited.
    ("web/PresetAutocomplete.js",
     "  return getPresetMatches(cache, token.query, ignorePreset);",
     "  return getPresetMatches(cache, token.query);",
     "tests/unit/raw_text_autocomplete.test.ts"),
    # Variant tokens offer the null options; the chip menu opts out separately.
    ("web/PresetAutocomplete.js",
     "    return getVariantMatches(cache, token.group, token.query);",
     "    return getVariantMatches(cache, token.group, token.query, {\n"
     "      includeVirtualNulls: false,\n"
     "    });",
     "tests/unit/inline_editor_manager.test.ts"),
    ("web/InlineEditorManager.js",
     "        PresetLogic.isVirtualNull(match) || this.context.cache[match]",
     "        this.context.cache[match]",
     "tests/unit/inline_editor_manager.test.ts"),
    # A chip-menu variant input ranks only its own group's presets, not the
    # whole cache.
    ("web/ChipMenuManager.js",
     "              this.context.cache,\n"
     "              cfg.group,\n"
     "              q,\n"
     "              { includeVirtualNulls: false },",
     "              this.context.cache,\n"
     "              \"\",\n"
     "              q,\n"
     "              { includeVirtualNulls: false },",
     "tests/unit/chip_menu_manager.test.ts"),
    # The folder field keeps the typed qualifier as part of the value it
    # inserts; dropping it writes an unqualified folder into a library's key.
    ("web/PresetEditor.js",
     "      getMatches: (query) =>\n"
     "        PresetAutocomplete.getGroupMatches(this.context.cache, query),",
     "      getMatches: (query) =>\n"
     "        PresetAutocomplete.getGroupMatches(\n"
     "          this.context.cache,\n"
     "          PresetLogic.splitQualifiedKey(query).key,\n"
     "        ),",
     "tests/unit/preset_editor.test.ts"),

    # Shared chip actions. The evaluated text must win over the chip key when
    # it resolves, and an uncached chip must fall back to that key's body.
    ("web/ChipActions.js",
     "    if (presetMatch) locateKey = presetMatch.key;",
     "    if (false) locateKey = presetMatch.key;",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "  context.editor.dom.inpPreset.value =\n"
     "    item && item.preset ? item.preset : coreKey;",
     "  context.editor.dom.inpPreset.value =\n"
     "    coreKey;",
     "tests/unit/chip_actions.test.ts"),
    # The name is underscored: a chip key with spaces is one preset name.
    ("web/ChipActions.js",
     '    .replace(/\\s+/g, "_");',
     '    .replace(/\\s+/g, "-");',
     "tests/unit/chip_actions.test.ts"),

    # The remaining chip actions are shared too; each mutation must break a
    # decision pinned by the chip-action tests.
    ("web/ChipActions.js",
     "  if (context.cache[coreKey]) {",
     "  if (false) {",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "  let val = context.cache[coreKey]?.preset || coreKey;",
     "  let val = coreKey;",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "    context.transferPin(token, changed);",
     "    /* pin not moved */;",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "  return setPin(context, rawToken, !context.pinnedChips?.has(rawToken));",
     "  return setPin(context, rawToken, true);",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "  const val = (parseFloat(input.value) || 1.0) + delta;",
     "  const val = 1.0 + delta;",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "    selections.splice(start, end - start);",
     "    selections.splice(start, 0);",
     "tests/unit/chip_actions.test.ts"),
    # Double-click is the swap action: seed the inline editor with the cached
    # body, not the evaluated text or the bare key.
    ("web/PresetBasket.js",
     "        ChipActions.swapPreset(\n"
     "          this.context,\n"
     "          this,\n"
     "          chip,\n"
     "          Number(chip.dataset.start),\n"
     "          Number(chip.dataset.end),\n"
     "        );",
     "        ChipActions.editPreset(\n"
     "          this.context,\n"
     "          this,\n"
     "          chip,\n"
     "          Number(chip.dataset.start),\n"
     "          Number(chip.dataset.end),\n"
     "        );",
     "tests/unit/preset_basket.test.ts"),

    # Multi-select uses the same raw cores but keeps its own gate and focus.
    ("web/ChipActions.js",
     "  if (pinned) pins.add(rawToken);",
     "  if (false) pins.add(rawToken);",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "  for (const { start, end } of [...spans].sort((a, b) => b.start - a.start)) {",
     "  for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {",
     "tests/unit/chip_actions.test.ts"),
    ("web/BasketSelectionController.js",
     "      ChipActions.setPin(this.context, key, !allPinned);",
     "      ChipActions.setPin(this.context, key, true);",
     "tests/unit/basket_selection.test.ts"),

    # The shared roll window decides where a chip's rolls begin and end.
    ("web/ChipActions.js",
     "    const startCounts = tracer.cloneCounts();",
     "    const startCounts = {};",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "    if (i === chipIndex) {",
     "    if (i === 0) {",
     "tests/unit/chip_actions.test.ts"),
    ("web/ChipActions.js",
     "  const group = (groupRaw || \"\").trim().toLowerCase().replace(/\\s+/g, \"_\");",
     "  const group = (groupRaw || \"\").trim().toLowerCase().replace(/\\s+/g, \"-\");",
     "tests/unit/chip_actions.test.ts"),

    # The shared tab picker validates checked indexes and escapes labels.
    ("web/TabPicker.js",
     "              if (index >= 0 && index < tabs.length) selected.push(index);",
     "              if (true) selected.push(index);",
     "tests/unit/tab_picker.test.ts"),
    ("web/TabPicker.js",
     "              if (!input.checked) return;",
     "              if (false) return;",
     "tests/unit/tab_picker.test.ts"),
    ("web/TabPicker.js",
     "  return confirmed ? selected : null;",
     "  return selected;",
     "tests/unit/tab_picker.test.ts"),
    ("web/TabPicker.js",
     "        <span>${PresetDOM.escapeHTML(tab.title || `Tab ${index + 1}`)}</span>",
     "        <span>${tab.title || `Tab ${index + 1}`}</span>",
     "tests/unit/tab_picker.test.ts"),

    # The last batch: each repeated operation now has one implementation.
    ("web/PngMetadata.js",
     "      if (bytes[i] === 0) return i;",
     "      if (false) return i;",
     "tests/unit/png_metadata.test.ts"),
    ("web/BasketDragDrop.js",
     "    if (!this.dropIndicator) {",
     "    if (false) {",
     "tests/unit/basket_drag_drop.test.ts"),
    ("web/PresetGalleryAPI.js",
     "    return libraries.length",
     "    return libraries.length > 99",
     "tests/unit/preset_gallery_api.test.ts"),

    # Group-scoped variant values must not resolve to a same-named preset in
    # another path, and a self-reference must not re-expand its own body.
    ("web/PresetLogic.js",
     "        if (!folderHasGroup(getPresetFolder(key), group)) continue;",
     "        if (false) continue;",
     "tests/unit/preset_logic.test.ts"),
    ("web/PresetLogic.js",
     "        const lowerKey = key.toLowerCase();\n"
     "        if (!index.has(lowerKey)) index.set(lowerKey, key);",
     "        const lowerKey = key.toLowerCase();\n"
     "        if (true) index.set(lowerKey, key);",
     "tests/unit/preset_logic.test.ts"),
    ("web/PresetLogic.js",
     "          key.startsWith(\"_/config/append\")",
     "          key.startsWith(\"_/config/append-off\")",
     "tests/unit/preset_logic.test.ts"),
    ("web/PresetLogic.js",
     "          if (seen.has(selectedKey)) return baseVal;",
     "          if (false) return baseVal;",
     "tests/unit/preset_logic.test.ts"),
    # A shared body must resolve to the same first claimant in the chip and in
    # the tooltip; last-wins makes edit/menu target a different preset.
    ("web/ChipProjection.js",
     "      if (!exact.has(trimmed)) exact.set(trimmed, entry);",
     "      exact.set(trimmed, entry);",
     "tests/unit/chip_projection.test.ts"),
    # Variant group scoping uses the same contiguous-segment rule as rolls.
    ("web/PresetLogic.js",
     "    if (wanted.every((segment, j) => segments[i + j] === segment)) return true;",
     "    if (i === 0 && wanted.every((segment, j) => segments[i + j] === segment)) return true;",
     "tests/unit/preset_logic.test.ts"),

    # The duplicate-body notice must match case-insensitively, skip the entry
    # being saved and config/alias spellings, and cap the displayed keys.
    ("web/DuplicateBodyNotice.js",
     "  const normalized = (body || \"\").trim().toLowerCase();",
     "  const normalized = (body || \"\").trim();",
     "tests/unit/duplicate_body_notice.test.ts"),
    ("web/DuplicateBodyNotice.js",
     "    if (key === ownKey) continue;",
     "    if (false) continue;",
     "tests/unit/duplicate_body_notice.test.ts"),
    ("web/DuplicateBodyNotice.js",
     '    if (key.startsWith("_/config/")) continue;',
     "    if (false) continue;",
     "tests/unit/duplicate_body_notice.test.ts"),
    ("web/DuplicateBodyNotice.js",
     "    if (descriptor && !descriptor.enumerable) continue;",
     "    if (false) continue;",
     "tests/unit/duplicate_body_notice.test.ts"),
    ("web/DuplicateBodyNotice.js",
     "  const shown = duplicates.slice(0, DISPLAY_LIMIT).join(\", \");",
     "  const shown = duplicates.join(\", \");",
     "tests/unit/duplicate_body_notice.test.ts"),
    ("web/DuplicateBodyNotice.js",
     "  if (!notice) {\n"
     "    hint.hidden = true;",
     "  if (false) {\n"
     "    hint.hidden = true;",
     "tests/unit/duplicate_body_notice.test.ts"),
    ("web/PresetEditor.js",
     "      if (this.dom.editor.classList.contains(\"no-image\")) this.renderPreview();\n"
     "      this.refreshDuplicateHint();",
     "      if (this.dom.editor.classList.contains(\"no-image\")) this.renderPreview();",
     "tests/unit/preset_editor.test.ts"),
]


def main() -> int:
    all_caught = True
    before = {}

    for src, old, new, testfile in MUTATIONS:
        path = ROOT / src
        before[src] = path.read_bytes()
        original = before[src].decode("utf-8")

        # Patterns are written with \n, but these files are CRLF on Windows.
        # Normalise to the file's own ending, or a multi-line pattern matches
        # nothing and the mutation silently never applies.
        eol = "\r\n" if "\r\n" in original else "\n"
        old = old.replace("\n", eol)
        new = new.replace("\n", eol)

        assert old in original, f"pattern not found in {src}"
        path.write_bytes(original.replace(old, new, 1).encode("utf-8"))
        try:
            r = subprocess.run(
                ["node", "--test", testfile],
                cwd=ROOT,
                capture_output=True,
                text=True,
                timeout=300,
            )
            caught = r.returncode != 0
            first_fail = next(
                (line.strip() for line in r.stdout.splitlines() if line.startswith("not ok")),
                "",
            )
            status = "CAUGHT" if caught else "MISSED!!"
            if not caught:
                all_caught = False
            print(f"{status:10} {src}: {first_fail}")
        finally:
            # restore the exact pre-run bytes: text-mode I/O would rewrite the
            # file's line endings and make the check below fail spuriously
            path.write_bytes(before[src])

    # verify every mutated file was restored to its exact pre-run bytes
    not_restored = [src for src, snapshot in before.items() if (ROOT / src).read_bytes() != snapshot]
    if not_restored:
        print("WARNING: files not restored:", not_restored)
        all_caught = False

    print("result:", "all mutations caught" if all_caught else "SOME MUTATIONS MISSED")
    return 0 if all_caught else 1


if __name__ == "__main__":
    sys.exit(main())
