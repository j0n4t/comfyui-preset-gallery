# PresetEditor.js Feature Documentation

## Overview

`PresetEditor` is the panel for creating, editing and deleting presets: text, name,
folder, preview image, and save/delete actions.

## Core Features

### 1. State Management & Visual Feedback

- **Dynamic Status Banner:** The editor tracks current editing modes (`new` vs. `edit`) and whether unsaved changes are present (`isSaved`). A banner automatically updates with colors, text, and icons (e.g., "✨ Creating New Preset", "📝 [Preset Name]", or "✅ [Preset Name]") to visually communicate state.
- **Dirty State Tracking:** Edits are marked as unsaved in the banner until saved.

### 2. Image Management & Preview

- **Thumbnail Upload:** Attach an image file as a preset's preview.
- **Dynamic & Interactive Previews:** Users can click the preview square to upload a file. The preview dynamically renders the uploaded image, or an existing preset image.
- **Image Removal:** Provides an accessible removal button (appears on hover/focus) to clear the current image.
- **Fallback Generated Previews:** Without an image, the preview shows a color and initials derived from the preset.

### 3. Smart Form Interactions & UX

- **Auto-Naming on Paste:** Pasting text with an empty name field suggests a name from that text.
- **Auto-Naming on Save:** If the user attempts to save without providing a name, the editor intelligently derives one from the first three words of the preset content, or generates a fallback ID using a timestamp.
- **Folder Suggestions:** The folder field suggests existing folders, including `lib#folder` for another library.
- **Duplicate-Body Hint:** When the text being edited is identical to another preset's body (case-insensitively), an ℹ button appears at the end of the name banner, just before New. Hover or click it to see `duplicate body: folder/key` lines; clicking a line opens that preset in the editor. The hint updates as text is typed and disappears when the body is unique. Because chips typed as a shared body resolve to the first preset in cache order, the hint also names that first claimant.
