# Current User-Facing Features

This is a behavior-focused snapshot of what users can do in Preset Gallery and
what the extension does in response. It describes the current experience as a
baseline for simplifying preset and chip behavior; it is not a proposal for how
that behavior should work later.

## Use presets in a workflow

Add a **Preset Gallery** node, connect `final_preset` to a text encoder, and
optionally connect text to `base_preset` to prepend it. Selecting presets builds
the prompt sent through `final_preset`.

## Browse and select presets

- Click a preset in the gallery to add it to or remove it from the Basket.
  Multiple selections combine in order.
- Search filters by matching preset text, names, and folder paths. Every
  whitespace-separated search term must match. Clear Search restores the full
  list. Suggestions can be selected to add a preset to the Basket and clear the
  search field; pressing Enter with no suggestion selected adds the entered
  text as a chip.
- Choose large-grid, small-grid, or list view. Folder groups can be collapsed
  individually or together; grouping can be toggled, and hidden presets can be
  shown or hidden.
- Presets and folders beginning with `_` are hidden unless **Show Hidden** is
  enabled. Folder headers also let users change a folder color, rename the
  folder, or exclude/include it in random preset selection.
- Drag a gallery preset into the Basket to place it at a specific position.
  The gallery can also be hidden when only the Basket is needed.

## Build and edit the Basket

- The Basket displays selections as chips. Drag chips to reorder them.
- Click a chip to open its actions: adjust weight, choose or reroll its variants,
  pin it, edit or swap it, locate its saved preset in the gallery, create a
  preset from an unsaved chip, or remove it.
- Double-click a chip or use **+ Add** to enter or edit text inline. **Raw**
  switches to a text area for editing the whole selection; edits are reflected
  in the chips and composed prompt.
- Add and switch between Basket tabs to keep separate selections. Each tab
  remembers its selection, pins, and rolled choices and - when **Remember
  rolling options per Basket tab** is on - its dice behavior, preset count
  range and auto-roll toggles. Click the Basket title to rename the active tab;
  its tab menu can duplicate, close, export, or import tabs. Each button shows
  the tab's initials, and a tab can be dragged to reorder them, or focused and
  moved with Alt+Up/Alt+Down; drop a preset on the sidebar to file it under a
  new or existing tab.
- Select multiple chips using the **Select** button, Ctrl/Cmd-click, or
  Shift-click. Copy, paste, pin/unpin, or delete the selected chips. Clipboard
  text works as plain text; where rich clipboard data is supported, pin and
  rolled-choice state is carried too.
- The dice button can reroll variants in the current Basket or replace its
  selection with randomly chosen presets. Settings choose the main behavior,
  the preset-count range, and whether rolling happens on generation or seed
  changes. Shift-clicking the dice button toggles between the two behaviors;
  only a plain click rolls. Each Basket tab keeps its own options, which a new
  tab inherits and a switch restores.

### Text entered as chips

The Basket accepts saved preset keys, prompt text, and prompt syntax:

- A saved preset key expands to its stored text; preset references inside that
  text expand as well.
- `{folder}` chooses a random preset in that folder. `{folder:preset}` chooses
  a specific preset, and `{folder:none}` omits that choice.
- `{library#folder}` and `{library#folder:preset}` limit the roll or pick to
  one library's presets. A qualifier on the value, `{folder:library#preset}`,
  still selects that one entry directly.
- `(text:1.2)` applies a prompt weight. Chip actions can change the weight.
- Other text, including tags such as `<lora:name:0.8>`, passes through as prompt
  text.

When a chip contains a variant, its menu lets the user choose a matching preset,
choose **Random** or **None**, and reroll a variant. The chip tooltip shows the
resolved prompt text and, when applicable, the preset or rolled choice.

## Create and manage presets

Open the management panel to create, edit, or delete presets. A preset has
keyword/prompt text, a name, an optional folder, and an optional preview image.
Click a gallery item's edit control to load it into the editor. Saving over an
existing preset asks for confirmation; deleting also asks for confirmation.
If the current text is also the body of another preset, an ℹ button appears
beside the name banner before New. Hover or click it to list the other keys;
clicking one opens that preset. Folder colors and group names can be managed
from the gallery's folder headers.

Import and export live in **Settings → Import / Export**. Import accepts `.zip`,
`.json`, `.yaml`, and `.yml`; export offers `.zip`, `.json`, and `.yaml`. Both
directions show the libraries involved as rows, one preset tree per row, and
both share one duplicate strategy. A row's pencil renames it: in import that is
the destination - an existing library merges and reports how many presets
clash, a new name creates a library - and in export it is the library that gets
written. `library#folder` in a folder rename moves presets into another row.
Imported keys are normalized to lowercase with underscores, matching what the
editor writes. Export always writes one archive from the libraries left
checked; unselect all but one to export a single library. Importing a bundle
shows one row per library, so a bundle can be
restored, partly imported, merged into an existing library, or imported under a
new name of its own.

## Preset libraries

The bundled `main` library is always available. Additional `.json` files in the
`presets/` folder are available as libraries. In **Settings → Display**, users
can enable or disable libraries and change their order. Enabled libraries merge
into the gallery; duplicate names remain distinguishable by library, and the
last library in the list takes precedence for an unqualified name.

An entry from a non-winning library can be kept distinct in the Basket with its
`library#preset-key` qualifier. **Tag basket chips with their library** controls
whether that qualifier is retained when adding a gallery item. The editor's
Folder field also accepts `library#folder` to save into a library.

A whole installation can be backed up from **Settings → Import / Export** by
exporting every library as one bundle, and restored later by importing that
file.

Preset keys are matched case-insensitively when a chip is resolved, so typing a
preset name or key in a different case than it is stored still finds it; the
exact stored spelling always wins when both exist. When several presets share
the same body text, the chip and its tooltip both name the first one in library
order; the editor's ℹ button names the others so the collision is visible.

## Settings and persistence

Library selection and priority and the rolling behavior belong to the active
Basket tab; a new tab inherits them. Other display and height settings are
global. Keyboard shortcuts include
`Ctrl+F` or `/` to focus search, `Ctrl+E` to toggle the editor, `Ctrl+H` to
toggle the gallery, and `Ctrl+D` / `Ctrl+Shift+D` for the two rolling behaviors.

Preset data is saved through the ComfyUI extension to its library files.
Selections, tabs, pins, rolled choices, and UI preferences are remembered in
browser storage.
