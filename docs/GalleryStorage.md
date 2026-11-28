# Storage boundary

`GalleryStorage.js` owns browser-storage key strings and the validation of
values read back. `GalleryScopes.js` is the only module that builds scoped keys:
each setting declares `global`, `node` or `tab` scope there, and all values for
one scope owner live in a single `pg:v2:` JSON blob.

The historical `comfy_preset_gallery_*`, `pg_*` and `j0n4t-pg-pins-*` keys stay
defined because existing users have state under them. Scoped values deliberately
do not read them, and there is no migration path.

Storage is injected everywhere, so tests use a fake and the browser path uses
`localStorage` when it exists.
