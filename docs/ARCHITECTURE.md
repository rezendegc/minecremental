# Minecremental — Architecture (for maintainers)

Static site, no bundler: plain `<script>` tags sharing globals. Three.js 0.158 and PeerJS 1.5.4 come from unpkg in `index.html`.

## Files
| File | Role |
|---|---|
| `index.html` | DOM (title screen, HUD, panels) + ordered script tags |
| `style.css` | all styles |
| `js/data.js` | pure data/formulas, no DOM: `B`/`BLOCKS`, `RINGS`, `BARRIERS`, `BAL`, `SKILLS`, `EVENTS`, rng/noise, `mineTime`, prices, `fmt`, `SAVE_KEY`, `saveKeyFor` |
| `js/tex.js` | procedural texture atlas, tool and block icons |
| `js/world.js` | deterministic voxel world `World`: chunk gen from seed, `edits` map, `ORE_TABLE`, base and Heart shrine |
| `js/host.js` | `Host` authoritative game, `newSave`/`newChar`/`migrateSave`, `act` intents, tick loop |
| `js/net.js` | `Net` (PeerJS), ICE/TURN config, `startHostLoop` (Web Worker timer), goodbye on unload |
| `js/render.js` | `R` Three.js: chunk meshes (culling + AO), avatars, carts, particles, sky |
| `js/client.js` | `Me`, `Client.onMsg`, local player physics, raycast, mining/placing input logic |
| `js/ui.js` | `UI`: HUD, shop/skills/ledger/codex/map/waystone/help panels, chat, toasts; `Sfx` procedural WebAudio sounds |
| `js/ending.js` | `Ending`: the ending sequence. Spoilers: keep it a surprise, do not describe it elsewhere |
| `js/main.js` | `Main`: title screen, save slots, host/join, input, frame loop |
| `js/sim.js` + `sim.html` | headless balance simulator (bots on the real Host) |
| `tools/build.ps1` | builds `Minecremental.html`; `tools/serve.ps1` = tiny static dev server |
| `Minecremental.html` | GENERATED single-file build. Never edit by hand |

## Load order
`data, tex, world, host, net, render, client, ui, ending, main` (as in `index.html`; `build.ps1` inlines whatever `js/<name>.js` script tags it finds, in that order). `sim.html` loads only `data, world, host, sim` with stubbed `Net`/`Client`.
Everything is global `const`; `Main.init()` runs on window `load`.

## Runtime model
- **Host-authoritative.** One player's browser runs `Host` (world edits, economy, carts, drills, events, saves). Others connect over WebRTC and send **intents**; the host validates and answers. The host is also a client: `Net.send` calls `Host.act('host', m)` locally and `Host.send('host', m)` calls `Client.onMsg(m)` directly.
- Movement is client-side (trusted); the client predicts mining progress and block removal, the host confirms (or sends `e` to correct via `Host.fix`).
- Host loop: `startHostLoop` ticks `Host.tick(dt)` every 50 ms from a Worker timer (keeps running in background tabs; dt capped 0.25).
- Client -> host non-game messages: `hello {name}` (join), `hb` (heartbeat every 3 s), `bye` (closing tab). Host -> client also `bye`, `kick`.

### Intents (`Host.act(pid, m)`, `m.t`)
| t | Fields | Effect |
|---|---|---|
| `hello` | `name` | `Host.join` (name max 16 chars; duplicate gets "2") |
| `p` | `p:[x,y,z,yaw,pitch,held]` | position update; discovers rings (+2 SP) |
| `mine` | `x,y,z` | break block (checks reach 8 + `mineTimeFor`), area/chain effects, loot |
| `place` | `x,y,z,b` | place block/item from bag/items |
| `sell` | `remote?` | sell bag at Trader (or remote with Pocket Merchant) |
| `buy` | `k, line?` | `k` in tool, sharp (need `line` a/p/s/c), bag, cart, cartSpd, cartCap, rail, lift, drill, drillRate, tnt, way |
| `learn` | `id` | learn a skill level |
| `respec` | - | refund skills for gold |
| `ignite` | `x,y,z` | light TNT (2.5 s fuse) |
| `cartPlace` | `x,y,z` | place cart item on a rail |
| `cartGo` | `id` | load clicker's bag into cart and dispatch |
| `cartTake` | `id` | owner picks an idle cart up |
| `drillTake` | `id` | collect drill hopper |
| `way` | `i` | teleport to waystone index |
| `gift` | `n` (player num), `g` (gold) | give gold |
| `ledger` | - | request ledger |
| `chat` | `s` (<=160) | chat fx |

### Host -> client messages (`m.t`)
| t | Fields | Notes |
|---|---|---|
| `init` | `seed, edits, you, name, pos, seals, ended, reserve, event, market, ways` | sent on join; `edits` is the flat `[key,id,...]` list from `World.editList()`. Followed by `carts` and `drills` |
| `e` | `l:[x,y,z,id, ...]` | block edits, flat, batched per tick |
| `P` | `l:[[num,x*10,y*10,z*10,yaw*100,pitch*100,held],...]` | positions (quantised ints), only changed rows, ~6.6/s |
| `gone` | `n` | player left |
| `me` | `c` (full char), `sp, bagMax, prices, mt` | private; sent to the owner when `meDirty` (max ~6.6/s); `mt` = host time |
| `team` | `l:[[num,name,gold,a,p,s,c,level,soldN],...]` | when `teamDirty`, at most 1/s |
| `tp` | `p:[x,y,z]` | teleport |
| `carts` | `l:[[id,owner,x,y,z,moving(0/1),n],...]` | cart list |
| `cartGo` | `id, pts (flat xyz corners), T (seconds), n` | client animates the whole trip itself |
| `cartBack` | `id, T` | return leg |
| `cartIdle` | `id` | cart parked again |
| `drills` | `l:[[id,owner,x,y,z],...]` | |
| `ways` | `l:[{x,y,z,owner,name}]` | waystone list |
| `mk` | `m:{blockId: multiplier}` | market, 1 Hz when dirty |
| `rs` | `r` | world reserve remaining, 1 Hz when dirty |
| `event` | `e: {id,name,desc,left,dur} or null` | |
| `ledger` | `l:[[name,soldN,soldGold,sold{},life],...], r` | reply to `ledger` |
| `end` | `by, st:[[name,life,mined,codexN,level,played,soldN],...], time` | starts `Ending` |
| `fx` | `l:[{k,...}]` | cosmetic/log effects, batched per tick |

**fx kinds:** `log {s,c}`, `chat {n,s}`, `sold {n,g,c}`, `cartSold {id,g}`, `gold {x,y,z,n,v}`, `pop {x,y,z,s,c}`, `lvl {n,l}`, `tool {n}`, `ring {n,r}`, `fuse {x,y,z,d}`, `boom {x,y,z,r}`, `meteor {x,y,z}`, `seal {left}`. Unknown kinds are ignored by `Client.fx`.

## Bandwidth notes
- World is deterministic from the seed, so only **edits** travel (join sends the full edit list once; afterwards `e` batches).
- Player positions are quantised ints, only when changed, ~6.6/s (`posAcc` 0.15 s); clients send position at most every 0.14 s and only if changed.
- Carts are animated client-side from one `cartGo` message (corner points + duration), no per-tick position traffic.
- `team`, `mk`, `rs` are throttled to 1 Hz; `me` only when dirty.
- Direct P2P first; TURN relay via **Metered** (free tier, **500 MB/month quota**) when NAT blocks it. Credentials (`TURN_USER`/`TURN_PASS`) are intentionally in `js/net.js` in the clear; do not "fix" that. Host upload meter shown in HUD (`Net.rate`, excludes the `init` message).
- Host drops peers silent for 12 s (heartbeat every 3 s).

## Save format (localStorage, host only)
Key `minecremental_save_v1` for slot 1, `minecremental_save_v1_s<n>` for slots 2-4 (`saveKeyFor`). Also `minecremental_slot`, `minecremental_name`, `minecremental_sens` (mouse sensitivity, 0.2–3). Export/Import on the title screen reads/writes the raw JSON.

`newSave(seed)`: `v:1, seed, code` (room code), `edits` (flat key,id list), `chars{name->newChar}`, `carts[]` ({id,owner,x,y,z,load,n,...}), `drills[]` ({id,owner,x,y,z,under,acc,buf}), `ways[]`, `market{}`, `seals` (4 -> 0), `ended` (timestamp or 0), `time`, `reserve`, `created`, `updated`.
`newChar(name)`: `name, gold, life` (lifetime gold), `tools{a,p,s,c}`, `sharp{}` (permanent levels), `sharpT{}` (levels at current tier), `bagN, bag{id:n}, items{id:n}, skills{id:lvl}, rings` (discovered, starts 1), `codex{}, codexN, pos, cartN, cartSpdL, cartCapL, drillN, drillL, wayN, mined, played, sold{}, soldN, soldGold`.
`migrateSave` fills any missing field from the defaults, so **new fields only need a default in `newSave`/`newChar`**. Characters are keyed by name (rejoining with the same name restores progress).
- **Autosave** every `BAL.saveEvery = 10` s in `Host.tick` (`saveNow`), also on start and on the end; skipped when headless. Saves player positions and `World.editList()`.

## Headless mode / simulator
`Host.headless = true` makes `send/broadcast/fx` no-ops and skips networking, metering and saving in `tick`. `sim.html` + `js/sim.js` run the real `Host` with bots (stubbed `Net`/`Client`, patched `cartPath`) to check progression: purchase gaps ("never stuck") and the Reserve time (target ~4-6 h with 4 bots). Host `hooks` (`sell, buy, learn, cart, end, ring`) exist for the sim. Retune `BAL.reserve` and prices with it.

## Build
`powershell -File tools/build.ps1` inlines `style.css` and every `js/*.js` script tag of `index.html` into **`Minecremental.html`** (single shareable file). It is generated: never edit it by hand, rebuild after changes. `tools/serve.ps1 -Root <dir> [-Port 8765]` serves the source for development.

## Mouse look (`main.js` `input()`)
Pointer lock asks for raw input (`requestPointerLock({unadjustedMovement: true})`, falling back to the plain call). The `mousemove` handler ignores events in the first 80 ms after locking, and drops a lone event that is over 300 px and over 6× the recent average: browsers sometimes send one bogus jump on a fast flick, which looked like the camera snapping back. Sensitivity multiplies the 0.0025 rad/px base.

## Message size limit (`Net.out` / `Net.unsplit`)
PeerJS's JSON serialization refuses any single message of 16,300 bytes or more ("Message too big for JSON channel"), and the error drops the connection. `init` carries every world edit (about 15 bytes per edit), so a played world goes over this quickly. Every send goes through `Net.out`, which sends a message as-is up to 3000 characters and otherwise as ordered `{t:'_p', i, n, s}` pieces of 3000 characters of its JSON. Both receivers reassemble them in `Net.unsplit` before handling. Never call `conn.send` directly.

## Versioning
`GAME_VERSION` (top of `js/data.js`) goes in `hello` (friend → host) and `init` (host → friend). A host that gets a different version answers `{t:'version', v}` instead of joining the friend. A friend that gets an `init` with a different version disconnects. Either way the friend sees "Version mismatch … press Ctrl+F5". `tools/build.ps1` stamps the version into `index.html`'s `js/*.js?v=N` links: GitHub Pages lets browsers cache files for 10 minutes, and a plain F5 can keep stale scripts.

## X-ray (`R.xrayInit` / `R.xrayStep` in render.js)
Prospector's Eye (`xray`, radius 8 per level, ores in `ORE_SET`) and Resonance (`cxray`, radius 10 per level, chisel blocks except plants worth under 20 g) are client-side only. About once a second, or after moving 2 blocks, the client scans its own deterministic world copy and draws up to 1500 small see-through cubes (`depthTest: false`) in each block's most vivid texture color. A radius-20 scan takes about 5 ms. No network traffic.
