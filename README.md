# Holiday Drop

A tiny Christmas pixel-art web game: slide Santa's sack along the bottom to catch the falling green gifts — and never grab a **Ketchup Red** present.

**Play online:** https://elp415.github.io/holiday26/

## How to play

- **Green gifts** (gift box with a gold bow) — catch them for +1 score.
- **Ketchup Red** (bottle with an X label) — touching one ends the run instantly.
- You have **3 lives**. Miss a green gift and you lose one; lose all three and the run is over.
- Controls:
  - **Phone:** touch and slide anywhere on the playfield. The sack follows your finger's horizontal position, so your thumb never hides it.
  - **Desktop:** move the mouse, or steer with `←` / `→` (or `A` / `D`).
  - **Pause:** `P` or `Esc`. The game also pauses itself whenever the tab or window loses focus.
- Your best score and sound preference are saved in your browser (`localStorage`).

## Under the hood

- Plain HTML, CSS and vanilla JavaScript with Canvas 2D — **no frameworks, no build step, no external assets**.
- Drawn at a 180 × 320 internal resolution and upscaled with nearest-neighbour (`image-rendering: pixelated`), so it stays crisp and retro on any screen.
- Portrait playfield centered on desktop; sized to the real visible viewport on mobile so browser toolbars don't cut it off.
- **Fair spawns:** the first three presents are green, red never appears three times in a row, at least one catchable green is always in play, and the spawner rejects green/red lane conflicts or unreachable green pairs that would make a catch impossible. Difficulty ramps gradually over 75 seconds.
- **Colour-blind friendly:** red and green presents differ in shape, icon and brightness, not colour alone.

## Run locally

Any static server works, for example:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` directly in a browser works too.

## Deployment

Published with GitHub Pages from the `main` branch root of [elp415/holiday26](https://github.com/elp415/holiday26):

- Live site: https://elp415.github.io/holiday26/
- Push to `main` and Pages rebuilds automatically.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup: canvas, overlays (start, pause, game over), sound button |
| `style.css` | Layout, responsive sizing, overlay/panel/button styling |
| `game.js` | Sprites, background, game loop, spawning, input, audio, HUD |
