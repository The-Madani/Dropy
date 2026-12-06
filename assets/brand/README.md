# Dropy artwork

`dropy.svg` is the canonical, transparent SVG redraw of the logo concept supplied and
approved by the project owner. Its two folded-document shapes and the connecting negative
space are preserved. This is a geometric redraw from the reference, not a pixel-exact
conversion or an embedded bitmap.

- Jade: `#087f6d`.
- Pale icon ground: `#f2f6f3`.
- Dark-surface variant: `#69c7ac`.
- Do not mirror the mark for RTL layouts or add shadows, texture or gradients.

Regenerate derived source variants and Tauri's desktop/mobile icon files:

```sh
npm run icons:generate
npm run format
```

The source coordinates remain centered on a 1024-square app-icon canvas, with the essential
geometry inside the central 55%. Android foreground/background layers are separate; let
the OS apply its icon mask. The CLI may also generate iOS icon sizes; those assets alone do
not mean an iOS application exists or is part of the first release.

The app renders the source mark as a mask using the theme's primary color. The README uses
the light/dark SVG variants directly. Review rasterized small sizes whenever editing paths.
The prompt that produced the reference is retained in [the artwork brief](../../docs/LOGO_BRIEF.md).
