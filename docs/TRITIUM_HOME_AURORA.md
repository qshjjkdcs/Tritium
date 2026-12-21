# Tritium home: Aurora glass orb (2026-12-21)

The main Tritium home now centres on a larger living icon. The wobbly ring and
eyes remain recognisably Tritium; the ring has a moving mint-to-periwinkle
sheen, a soft halo, a glass interior and a faint dotted orbital guide. A deep
teal/indigo backdrop gives the home its own mood while the dotted lattice keeps
its pointer reaction and page-transition pulse. Light theme uses a pearl/mint
version of the same layout with an ink-and-indigo ring.

| Dark, all plugins attached | Light, all plugins attached |
| --- | --- |
| ![Aurora glass orb, dark](screenshots/tritium_home_aurora_dark.png) | ![Aurora glass orb, light](screenshots/tritium_home_aurora_light.png) |

## Attached plugins live inside the orb

Every attached plugin is drawn as a small animated face inside the Tritium orb:

- **Deuterium** - icy rounded tile with dark tracking eyes.
- **Protium / Helium / Beryllium / Boron / Argon** - gold triangle, coral
  pentagon, sky hexagon, violet heptagon and aqua octagon wire faces.
- **Fusion** - green wire cube with tiny bright eyes.
- **Xenon** - pale tile with the rose ring, cyan shadow and pink eyes.

The faces have bubble borders, tinted glows and soft halos. One to three
attached plugins rest in a loose triangle around the eyes; larger groups spread
around the outer ring, clear of the eyes at rest. Effects come from
`src/home_scene.h` and are drawn in the existing 32-bit home buffer, so they
scale with DPI without new dependencies.

## Motion

- All active plugin faces drift and bounce elastically off the interior wall
  and off each other. Collision checks run in small sub-steps; tokens never
  overlap and never cross the rim (verified numerically across 1-8 plugins at
  three window sizes).
- Their eyes track the pointer from any cursor position. The large Tritium eyes
  also follow the pointer and both sets blink periodically; eye tracking is
  disabled for a still preview/reduced-motion mode.
- Attaching or detaching a plugin in **Configure settings -> Plugins** is read
  by the home repaint, so the orb updates as soon as you return. Resizing
  re-seeds the positions for the new interior.
- `SPI_GETCLIENTAREAANIMATION` / reduced-motion still freezes motion and gives
  a deterministic pose. The top title bar is untouched by the home rendering.

## Verification

`tests/tritium_home.cpp` includes the scene and checks physics bounds and
non-overlap, cursor-dependent output, theme changes, deterministic still frames,
`hots`, and the existing pages at 900x600, 1200x675 and 1920x1080. The Pages
test rendering also caught the Plugins list overflowing at 900x600; its row
height now derives from the available height and the regression expectation
covers all eight plugin rows.
