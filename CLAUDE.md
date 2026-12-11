# Minecremental — agent guide

Minecremental is a browser co-op incremental game for up to 4 friends, with Minecraft-style voxel graphics.
- **Core loop:** mine blocks, carry them home, sell them at the Trader, and buy tools, skills and automation.
- **Endgame:** the world holds a fixed **World Reserve** of blocks. Every block sold counts down, and at zero the ending plays.
- **Networking:** play is peer-to-peer (PeerJS plus a Metered TURN relay). One player's browser hosts the world and saves it every 10 s.
- **Tech:** vanilla JS with Three.js r158 and PeerJS 1.5.4 from unpkg. There's no build step for development and no package.json.

Read before changing anything:
- [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md): rules and content.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): code layout, protocol and save format.
- [docs/BALANCE.md](docs/BALANCE.md): formulas, the simulator, current numbers and tuning history.

## Workflow
1. Edit `js/`, `style.css` and `index.html`. Never edit `Minecremental.html`: it's generated.
2. If the change touches balance (prices, values, tiers, rates, world gen), run the simulator.
   - Open `sim.html` or call `simSummary({hours: 9})` in its console.
   - Keep the targets in BALANCE.md: reserve empty in 4–6 h with 4 players, and `stuckMax` under about 3 min.
3. Test in a browser over HTTP (`file://` breaks P2P).
   - This machine blocks `.ps1` script files, so run the server inline: `powershell -NoProfile -Command "$Root=(Get-Location).Path; $Port=8766; Invoke-Expression ((Get-Content -Raw tools/serve.ps1) -replace '^param\([^)]*\)', '')"`. Then open `http://localhost:8766/`.
   - For multiplayer, open a second tab and join with the room code. Background tabs pause their render loop, so front the tab you drive.
4. Before deploying, bump `GAME_VERSION` in `js/data.js`. The build stamps it into the `?v=` script links in `index.html` (so browsers drop cached scripts), and friends on a different version get a clear "version mismatch" message instead of a join loop.
5. Rebuild the single file with `powershell -NoProfile -Command "Invoke-Expression (Get-Content -Raw tools/build.ps1)"`.
6. Update the docs the change affects.
7. Deploy: push `main`, then `git push origin main:gh-pages` (GitHub Pages serves the `gh-pages` branch).

There's no Node or Python on this machine. JS runs in the browser, including the simulator.

## Hard constraints
- **Load order:** `data, tex, world, host, net, render, client, ui, ending, main`. These are plain globals, and the build inlines them in this order.
- **The host is authoritative.** Clients send intents (`mine`, `place`, `sell`, `buy`, …), and game logic lives in `Host`.
  - Movement is client-side and only reported to the host.
- **The world is deterministic.** `World.gen` must stay a pure function of the seed. Only edits are stored, saved and sent.
  - Changing world gen changes existing worlds, because saved edits land on new terrain. Bump `save.v` and think about migration.
- **Bandwidth is precious.** The TURN relay quota is 500 MB/month.
  - Positions go out about 6.6 times a second, only when they change.
  - Carts animate client-side from one `cartGo` message.
  - Never add per-tick data without measuring it. The host HUD shows the upload rate.
  - A single PeerJS message must stay under 16,300 bytes. `Net.out` splits bigger ones automatically, so always send through `Net`.
- **TURN credentials** live in `js/net.js` on purpose, by the owner's choice.
- **Saves** are in localStorage `minecremental_save_v1` (slot 1) and `_s2`…`_s4`. `migrateSave()` fills missing fields, so keep it forward-compatible.
- **Headless mode:** `Host.headless = true` is used by the simulator. Keep DOM and network calls out of `Host` except behind the headless guards.
- **Art** is generated in code (`js/tex.js`, 16×16 pixel tiles) and must stay original. Use no Minecraft assets or names beyond generic words.
- **The ending** (`js/ending.js`) is a surprise for players. Don't describe it in player-facing text.
