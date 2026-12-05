# DDCB Battle Solver

🚧 **Status: in testing.** Rules and card data are still being verified against real matches — expect bugs and gaps.

A companion tool for *Digimon Digital Card Battle* (PS1). Tracks a live duel turn-by-turn (draw, entrance, DP/digivolve, attack) and recommends plays — best attack, best support card, and whether to sacrifice or digivolve — based on the actual card data and a worst-case (maximin) solver.

## Files

- `index.html` — page structure
- `style.css` — styling
- `js/` — all game logic, as plain scripts that share one global scope (load order is in `index.html`):
  - `state.js` card data, localStorage, collection-text parsing
  - `effects.js` X-button effect helpers + support-effect text parser
  - `bout.js` the battle engine (one O/T/X exchange: order, damage, KOs)
  - `scoring.js` KO-aware scoring / support ranking
  - `advice.js` entrance, digivolve, DP and sacrifice advice
  - `cpu.js` the CPU opponent model: a port of the game's own attack / support decision code
  - `decks.js` deck generation; `battlestate.js` live match state + log/export
  - `ui-battle.js`, `ui-attack.js`, `actions.js` the Battle tab; `ui-db.js`, `ui-collection.js`, `ui-decks.js` the other tabs
  - `main.js` startup (must load last)
- `tools/apply-speeds.js` — merges speeds exported from the Card Database tab into `cards.json`
- `docs/DECOMP_NOTES.md` — what the game's decompiled code says about battles, digivolving and the CPU
- `tests/run.js` — headless engine/parser tests: `node tests/run.js`
- `cards.json` — the card database (Digimon + Option cards). Edit this directly to fix data, add missing cards, or reorder to match the in-game list.

## Running it

Just open `index.html` in a browser. If you're using Chrome or Edge and opened the file directly (`file://`), it may block `cards.json` from loading due to local-file CORS restrictions — you'll see a red error banner if so. Fixes:

- Use Firefox, which allows this by default, **or**
- Serve it locally:
  ```
  python3 -m http.server 8000
  ```
  then visit `http://localhost:8000/index.html`

## Known limitations

- The battle engine (`js/bout.js`) is a port of the game's own resolution code from the decompilation -- see `docs/DECOMP_NOTES.md` for what it does and the rules it encodes.
- Card data (stats, effect texts) was transcribed from a community FAQ and hasn't been fully verified against the game -- corrections welcome via `cards.json`.
- Effect speeds: every card has a `speed` (its Support effect's arrow: 3 fast/blue, 2 normal/green, 1 slow/red) and every Digimon with an X-button effect an `xspeed`. `xspeed` is pre-filled with the game's own fixed values; `speed` is `null` (= assumed normal) until you record it -- set it from the Card Database tab (EXPORT MY SPEEDS, then `node tools/apply-speeds.js speeds.json`, to keep them in `cards.json`).
- Not modelled yet (the app flags these as "partly modeled" where it can): the Warp / Mutant / Special / Download / ArmorCrash Digivolve cards in the DP *planner* (their exact rules are in `digivolveTargets()`, just not wired in).
- The CPU model predicts the CPU opponent's **attack, support card and entering Digimon** from the game's own AI code, and **learns each opponent's hidden style numbers by itself**: after every bout/entry it checks how likely the CPU's real choice was under each style and sharpens its belief (no setup). Naming the opponent (optional) lets it remember what it learned for the next match. In simulation it identifies a support style correctly in ~60% of cases after 3 bouts and ~85% after 7; attack and entry styles (only "2 or not" is learnable) are slower, because most situations leave the styles agreeing -- but that also means those forecasts are accurate before anything is learned. It cannot know how many cards are left in the CPU's online deck (modelled as an even split) or what a CPU "gamble" draw turns out to be (treated as no support). Not ported: the CPU's DP-card, digivolve and redraw choices. Turn the model off when playing a person.
- No persistence between sessions yet beyond your own card-database edits.
