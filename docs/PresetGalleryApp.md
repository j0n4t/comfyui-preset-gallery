# PresetGalleryApp

ComfyUI replaces the `PresetGalleryNode` widgets with this app's DOM. The widget
callback and `serializeValue` both compose through `PresetSession`, so the
displayed prompt and the queued prompt expand the same selection, cache and roll
state.

The app builds a `GalleryContext` from the session, its DOM and a view facade.
The basket, grid, editor and settings components receive that context instead of
the app, so each can be constructed in a test without a live ComfyUI node.

Settings are registry fields in `GalleryScopes.js`. The app carries the stable
node id from `node.properties.pgInstanceId` and applies the active Basket tab's
library set whenever the tab changes.
