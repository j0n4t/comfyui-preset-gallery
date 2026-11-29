import AutocompleteManager from "./AutocompleteManager.js";
import PresetAutocomplete from "./PresetAutocomplete.js";
import PresetLogic from "./PresetLogic.js";

export default class RawTextAutocomplete {
  /**
   * @param {HTMLTextAreaElement | HTMLInputElement} textarea
   * @param {GalleryContext} context
   * @param {string|null} ignorePreset
   * @param {(textareaValue: string) => void} onSync
   * @param {any} manager - the RawTextareaManager instance (for updateHighlights)
   */
  constructor(textarea, context, ignorePreset, onSync, manager) {
    this.textarea = textarea;
    this.context = context;
    this.ignorePreset = ignorePreset || "";
    this.onSync = onSync;
    this.manager = manager;
    this.init();
  }

  init() {
    const manager = new AutocompleteManager({
      input: this.textarea,
      container: document.body,
      getMatches: (text, cursor) => {
        const token = PresetAutocomplete.getTokenContext(text, cursor);
        if (token.kind === "group") {
          return PresetAutocomplete.getGroupMatches(this.context.cache, token.query);
        }
        if (token.kind === "variant") {
          return PresetAutocomplete.getVariantMatches(
            this.context.cache,
            token.group,
            token.query,
          );
        }
        return PresetAutocomplete.getPresetMatches(
          this.context.cache,
          token.query,
          this.ignorePreset,
        );
      },
      renderItem: (match) => PresetAutocomplete.renderPresetMatch(match),
      onSelect: (match) => {
        const query = this.textarea.value;
        const cursor = this.textarea.selectionStart || 0;
        const textBeforeCursor = query.substring(0, cursor);
        const lastOpenBrace = textBeforeCursor.lastIndexOf("{");
        const lastCloseBrace = textBeforeCursor.lastIndexOf("}");
        const isInsideBrackets =
          lastOpenBrace !== -1 && lastOpenBrace > lastCloseBrace;
        const leftText = this.textarea.value.slice(0, cursor);
        const prefix =
          leftText.lastIndexOf(",") === -1
            ? ""
            : leftText.slice(0, leftText.lastIndexOf(",") + 1) + " ";
        const insertedText = PresetLogic.expandRecursively(
          match,
          this.context.cache,
        );
        if (isInsideBrackets) {
          const bracketContent = textBeforeCursor.substring(lastOpenBrace + 1);
          const colonIndex = bracketContent.indexOf(":");
          if (colonIndex === -1) {
            const before = query.substring(0, lastOpenBrace);
            const after = query.substring(cursor);
            this.textarea.value = `${before}{${match}:${after}`;
            const newCursor = before.length + match.length + 2;
            if (this.onSync) this.onSync(this.textarea.value);
            this.manager.updateHighlights(this.ignorePreset);
            this.textarea.setSelectionRange(newCursor, newCursor);
            this.textarea.focus();
            manager.evaluate();
            return true;
          } else {
            const groupName = bracketContent.substring(0, colonIndex).trim();
            const before = query.substring(0, lastOpenBrace);
            const after = query.substring(cursor);
            this.textarea.value = `${before}{${groupName}:${match}${after}`;
            if (this.onSync) this.onSync(this.textarea.value);
            this.manager.updateHighlights(this.ignorePreset);
            this.textarea.focus();
            this.textarea.selectionStart = this.textarea.selectionEnd =
              prefix.length + insertedText.length + 2;
            return false;
          }
        } else {
          this.textarea.value =
            prefix + insertedText + ", " + this.textarea.value.slice(cursor);

          if (this.onSync) this.onSync(this.textarea.value);
          this.manager.updateHighlights(this.ignorePreset);
          this.textarea.focus();
          this.textarea.selectionStart = this.textarea.selectionEnd =
            prefix.length + insertedText.length + 2;
        }
      },
      onKeyDown: (e, { activeMatch }) => {
        if (
          e.key === "ArrowRight" &&
          this.textarea.selectionStart === this.textarea.value.length &&
          activeMatch
        ) {
          return false;
        }
      },
    });
    this.autocompleteManager = manager;
  }
}
