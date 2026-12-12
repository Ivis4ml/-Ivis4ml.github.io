# Halcyon No. 5

A seated, first-person writing room in real-time 3D (Three.js r187 / WebGL 2): a walnut desk, a front-strike typebar typewriter, a brass lamp, an espresso going cold — and an open window onto one of five coasts.

**Offline:** `index.html` is completely self-contained (≈1.3 MB: JavaScript, fonts, everything). Double-click it, or serve the folder; no network access is ever made. Every model, texture and sound is generated on your machine at load time. When served over http(s) a service worker also caches it, so it can be installed as a PWA.

## Using it

| | |
|---|---|
| **Type** | Your keyboard is the typewriter. Shift for capitals, Caps Lock = shift lock. Keys do not auto-repeat (except space, `-`, `.`, `=`, as on real machines). |
| **Enter** | Carriage return and line feed (single, 1½ or double spacing). The bell rings eight spaces before the end of the line. |
| **Backspace / ←** | Back-space. Nothing is erased — overstrike as you would on paper. |
| **Tab** | Next tab stop (every five columns from the margin). |
| **↑ / ↓** | Roll the platen by half a line. |
| **Ctrl/⌘ S** | Save every page as a PDF (US Letter, 320 dpi page images). |
| **Esc** | Hide / show the controls. |
| **Look** | Drag to look around; scroll (or pinch) to lean in; Ctrl + scroll to zoom; double-click to focus on something. Views: Typing, Reading, Desk, Window. |
| **Click things** | Keys, carriage-return lever, platen knobs, ribbon-colour lever, the lamp (pull chain), cup (sip), moka pot (refill), candle, globe, window casements, the stack of fresh paper (roll in a new sheet), the seal stamp and sticks of wax. |

The dock at the bottom (it fades while you type) has: coast, time of day and its pace, weather (clear, clouds, rain, fog) and aurora, the window, typeface (Pica, Elite, Royal, Italic), ribbon colour (black / red), wax seal (colour, emblem, initial), new sheet, PDF, view, lamp, volume and help.

Pages are kept in `localStorage`; finished sheets pile up on the right of the desk.

URL parameters: `?loc=amalfi|santorini|bigsur|kamakura|hebrides`, `?t=17.5` (hour), `?w=clear|cloudy|rain|fog`, `?q=low`, `?view=type|read|desk|window`, `?autostart`.

## How it is made

`src/` holds the modules; `npm install && npm run build` bundles them with esbuild into the single `index.html` (fonts inlined as base64 WOFF2).

- **Typewriter** (`typewriter.js`): enamel side frames extruded from a profile, clear-coated; 49 glass-topped keys with chrome rings on stems and levers; 44 typebars on a segment arc, each a pivot whose swing angle is solved so the slug lands exactly on the printing point; segment shift for capitals; bichrome ribbon on two spools with a vibrator that lifts the red or black band; a carriage that escapes one pica per strike, with knurled knobs, paper table, bail and return lever.
- **Paper** (`paper.js`): a 160 dpi canvas per page. Each strike stamps the glyph through a ribbon-grain mask with per-strike jitter, rotation, pressure-dependent density and uneven contact, multiplied into the fibre texture. The sheet is a flexible mesh that wraps the platen and rises as a leaf; the printing line is always under the type guide. Wax seals are drawn with an irregular puddle, raised rim and an embossed emblem.
- **Sky** (`sky.js`): single-scattering Rayleigh + Mie atmosphere, cloud deck, stars and Milky Way, phased moon, curtain aurora. Sun and moon follow solar geometry for each coast's latitude and orientation. The sky is captured to a cube map for ocean reflections and outdoor image-based lighting.
- **Ocean** (`ocean.js`): radial LOD grid, eight Gerstner waves band-limited by vertex spacing, pixel-footprint-filtered micro-normals, Fresnel sky reflection, glitter, subsurface scatter in crests, depth-aware turquoise shallows and shoreline foam from the terrain height texture, rain rings, earth curvature.
- **Coasts** (`landscape.js`): procedural height fields framed for the window; Amalfi (pastel villages with barrel-vaulted roofs, majolica dome, Saracen tower, Capri on the horizon), Santorini (caldera with banded cliffs, Kameni islands, white villages and blue domes along the rim, windmills), Big Sur (open-spandrel arch bridge, Highway 1, redwood canyons, sea stacks, Point Sur light with a rotating beam), Kamakura (timber town, torii, five-storey pagoda, Enoshima, Mt Fuji), Hebrides (white-sand bay with turquoise flats, blackhouses, standing-stone circle, sheep). House windows light up after dusk.
- **Weather** (`weather.js`): rain streaks, beading and running drops on the glass, marine fog bank, sky/ocean/fog presets.
- **Sound** (`audio.js`): all synthesised. Typewriter sounds are modal syntheses (key tap, slug impact, frame modes, escapement) baked into buffers with variations; carriage return, bell, ratchets, paper. Ambience per coast: surf beds and breaking-wave events, wind, rain, gulls, kites, oystercatchers and curlews, swifts, scops owl, crickets, cicadas, sea lions, foghorn in fog, church bells or a temple bonshō on the hour — all routed through a window filter (closed = muffled) and convolution reverbs, panned in stereo.
- **Rendering**: ACES tone mapping, PCF shadows (sun through the window, lamp spot), rect-area window light, logarithmic depth for 2 cm–80 km, MSAA, subtle bloom, grain and vignette. Pixel ratio drops automatically if the frame rate does.

Fonts: Courier Prime, Cutive Mono, Special Elite, Cormorant Garamond (SIL OFL / Apache 2.0, via Fontsource).
