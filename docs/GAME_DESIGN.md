# Minecremental — Game Design (for maintainers)

4-player co-op voxel incremental mining game. Vanilla JS, Three.js, PeerJS P2P. Numbers live in `js/data.js` (`BAL`, `BLOCKS`, `RINGS`, `SKILLS`, `EVENTS`); host rules in `js/host.js`. Check those before trusting any number here.

## Core loop
Mine blocks (they go in the **bag**, capacity `bagCap`) -> carry them to the **Trader** at spawn (0,25,0), right-click it (or V with *Pocket Merchant*) -> **sell** for gold -> **buy** tools, sharpening, bag, carts, drills, TNT, waystones (B shop). Better tools open deeper rings with more valuable blocks. Selling also counts down the World Reserve (the game's clock).

## Tools
Four lines (`LINES`): **a** Axe (logs, leaves, cactus), **p** Pickaxe (stone, ores), **s** Shovel (dirt, sand, snow), **c** Chisel (crystals, fungi, ice, fossils, flowers, "the jeweler").
Nine tiers (`TIER_NAME`, 0..8): Hand(0), Wood, Stone, Copper, Iron, Gold, Diamond, Prism, Voidsteel. `MAX_TIER = 8`. Each line is bought separately, one tier at a time (`buy k:'tool'`).

| Thing | Rule |
|---|---|
| Tool price | `toolBase(30) * toolGrowth(7)^(tier-1) * specMul(1.18)^(sum of tiers owned in the OTHER 3 lines)` |
| specMul penalty | Specialise or pay. *Jack of All Trades* (`t4`) makes price `base*sqrt(price/base)` (halves the exponent) |
| Sharpening | per line, permanent x1.07 speed per level; price = `15 * 1.13^(levels you own on that line)`, independent of tool tier (buying early with a cheap tool saves nothing). `sharpT` is no longer used |
| Bag | `bagCap = (24 + 12*bagN) * (1 + bonus)`; `bagPrice` ~1.55^n |
| Discounts | `disc`: Coupon Clipper (-5%/lvl), Trader's Fair event (x0.7), TNT/waystone extra discounts |

## Mining rules (`mineTime` in data.js; host re-checks via `Host.mineTimeFor`)
`Infinity` = cannot mine. Block fields: `tool` (line, `h` = anything, `x` = unbreakable), `tier`, `hard` (seconds at exactly its tier). Evaluated in this order:

1. **Right line, tool tier >= block tier (and tier > 0):** `hard * 1.45^(blockTier - toolTier)` (higher tools are faster), divided by 1.07^sharpLevels.
2. **Hand rule:** tier-0 blocks can be mined bare-handed: `hard * 3.5`.
3. **Grace rule:** right line, tool tier > 0 but 1-2 tiers too low: `hard * 3 * 2^gap`. **Barriers are never graceful.**
4. **Chisel-on-stone rule:** pickaxe blocks in `STONE_SET` (stone, mossy, sandstone, grotto, tundra, calcite, moss rock, ash stone, void stone, cobble) can be chipped by a Chisel of >= block tier: `hard * 3 * 1.45^(tier - chiselTier)`.
5. **Soft-block rule:** shovel blocks and transparent axe blocks (leaves; not barriers) give way to ANY tool whose tier >= block tier (best of all four lines): `hard * 3 * 1.45^(tier - bestTier)`.
6. Otherwise `Infinity`.

Then divided by `1 + spd_<line> + spd` (skills), min 0.06 s; Mining Frenzy event divides time by 1.5. Block tool/tier values in the hint line tell the player what is needed ("needs Iron Pickaxe").
**Barriers (blocks 63-70) are always strict:** exact line, tier >= required, no grace/soft/chisel shortcuts, and **TNT cannot break them**.
**Seals** (80-83): need tier-8 tool of their line (a/p/s/c), 6 s fixed. **Heart** (79): only breakable when 0 seals remain, 8 s.

## Rings (biomes) and barrier walls
9 concentric rings around spawn (`RINGS`, boundary wobbles by angle via `ringAt`). Between ring i-1 and i stands a 5-wide barrier (`BARRIER_W`) from bedrock to the sky; it must be cut through to progress. Barrier k is between ring k and k+1.

| # | Ring | Starts at r | Barrier to enter (block) | Cut with |
|---|---|---|---|---|
| 0 | Meadow | 0 | - | - |
| 1 | Pine Forest | 110 | b0 Thornwood Hedge | Axe tier 1 (Wood) |
| 2 | Dune Coast | 230 | b1 Compacted Dune | Shovel tier 2 (Stone) |
| 3 | Mushroom Grotto | 370 | b2 Basalt Pillar | Pickaxe tier 3 (Copper) |
| 4 | Frozen Tundra | 530 | b3 Crystal Thicket | Chisel tier 4 (Iron) |
| 5 | Crystal Caverns | 710 | b4 Frostbark Wall | Axe tier 5 (Gold) |
| 6 | Ancient Forest | 910 | b5 Fused Glass Sand | Shovel tier 6 (Diamond) |
| 7 | Ash Desert | 1130 | b6 Obsidian Bulwark | Pickaxe tier 7 (Prism) |
| 8 | Void Reach | 1370 | b7 Void Lattice | Chisel tier 8 (Voidsteel) |

The barrier line cycle is a, s, p, c, a, s, p, c (also `BLINE` in sim.js). Ring terrain/ores: `World.col`, `ORE_TABLE`. Values rise ~x3 per ring. Every ring also buries some of its logs underground so the axe always has work. Entering a new ring for the first time grants **+2 SP** and a log message (`C.rings`).
The **Heart** sits at `HEART_POS` (1480,0) in ring 8 on a shrine, ringed by 4 **seals** (Bark/Stone/Sand/Glass = a/p/s/c at tier 8).

## World Reserve and the ending
`BAL.reserve = 750000` blocks (tuned by sim.html for ~5 h with 4 players). **Every block sold** (hand sale, remote sale, cart sale) decrements `save.reserve` by its count (`Host.sellUnits`). At 0 the host triggers `theEnd`. The other path: break all 4 seals, then break the Heart (8 s; any player). Either way `save.ended` is set, `{t:'end'}` is broadcast and the game saves. `js/ending.js` holds the ending sequence; keep it a surprise (do not describe or spoil it in docs, commit messages or UI text).

## Economy modifiers
| System | Rule |
|---|---|
| Block value | `value * (1 + sell + val_<line>)`, x1.25 for your best line with *Specialist's Pride*, x(1+leafBonus) for leaves, x(1 + 0.02*codexN) |
| Market drift | per block type `save.market[id]` multiplier (default 1). Each unit sold drops it by `0.0025 * (1 - Market Sense 0.5)`, floor 0.45; recovers +0.012/s toward 1 (entry deleted at 1). Sales integrate the falling price (max 40 steps). Skill desc says faster recovery too, but only the drop is implemented |
| Ledger | per character `sold{blockId: count}`, `soldN`, `soldGold`; `{t:'ledger'}` returns the table + reserve (L key) |
| Codex | first time you sell a block type: `codex[bid]=1`, +2% to ALL your sales permanently, +1 SP every 5 entries (`spTotal`) |
| Golden blocks | each broken block: `1/350 * (1 + golden skill)` chance -> instant `blockValue * 15` gold (log + sparkle) |
| Flawless cuts | chisel blocks: chance `crit` (skills) -> extra instant gold bringing total to x4 (x6 with Flawless Cut keystone) |
| Buried treasure | block 77, spawns just under the surface in rings 0-2 (0.4% per sub block); breaking pays instant gold `250 * 3.4^ring * (1+sell)`. Treasure Nose skill raises golden odds on shovel blocks |
| Meteors | block 78, same instant payout formula (base 400). Spawned only by the Meteor Shower event near players (not on barriers) |
| Team combo | other players who mined within 4 s: bonus gold `blockValue * mates * (0.15 + Rally Cry) * (1 + extraBlocks)` |
| Tithe | *Tithe* skill: teammates receive `tithe` (2%/lvl) of your sales for free (also cart sales) |
| Gifts | `gift` intent moves gold between players |

### Events (`EVENTS`, host `updateEvents`; first ~240-420 s, then every 240-480 s, only if players are online)
Gold Rush (sales x2, 60 s), Meteor Shower (30 s, meteorites near players), Mining Frenzy (mining x1.5 faster, 45 s), Trader's Fair (all gold prices x0.7, 60 s).

## Logistics and gadgets
| Gadget | Rules |
|---|---|
| Cart | Buy = 1 cart + 32 rails (`cartPrice` x2.4 per owned). Place the cart item on a rail. Right-click cart = load YOUR bag (sellable blocks only) and dispatch; shift+right-click picks it up (owner, idle). Sales go to the cart OWNER, with `1 + cartVal` bonus. Capacity `48 * (1 + 0.5*capLevels) * (1 + skill)`, speed `4 * 1.18^spdLevels * (1 + skill)` blocks/s |
| Rails / lifts | Rails (`R`, need solid or lift below) connect to rail/lift neighbours on the same level or one block up/down, and draw as straight, curved or ramp pieces from their neighbours (`R.rail` in render.js). Lifts (`L`) are cart elevators: stack them in a column; a cart moves between a rail beside (or on top of) one lift and a rail beside another. Path = BFS over rail/lift blocks to any rail within 3 blocks (xz) / 2 (y) of the Trader; fails -> "No rail route". Paths are rebuilt on dispatch. Aiming at a cart shows its route length, or a warning if its rails don't reach the Trader (the client runs `Host.cartPath` itself, cached 1 s). The rail under a cart can't be mined (host and client) |
| Auto-dispatch | *Auto-Dispatch* skill (l3): idle full cart leaves by itself; it auto-returns, trip is out and back |
| Auto-Drill | machine placed on top of a mineable block; yields `0.25 * 1.2^drillLevels * (1+drill skill) / max(0.5, hard)` blocks/s of the block under it. Output goes to an idle adjacent cart (within 1 block) else an internal 64-block hopper (right-click to collect, `drillTake`). Breaking the drill returns the item |
| TNT | sold in 3-packs (`tntPrice(maxTier)*3`, grows with best tool tier). Left-click to light: 2.5 s fuse. Radius `2.2 + tntR`. Breaks blocks up to your best tier (+2 with Demolitionist). Never breaks barriers, unbreakables, items, rails. Each block salvaged into your bag with chance `0.4 + salvage` (bag full -> half its value as gold). Chain Reaction ignites neighbours |
| Waystones | Item placed anywhere; auto-named "<Ring> #n". F opens list; selecting teleports (`way` intent). Cost `250 * 2.2^owned`, halved by Waywalker. Breaking returns the item and removes the waystone |
| Full bag | You can't mine anything that would go in the bag while it's full (hint under the crosshair). Chain effects (timber, vein, scoop, tunnel) stop when it fills. No block is ever destroyed for nothing. There is no recall: walk home, use a cart, or sell remotely with Pocket Merchant |
| Items | Rails, lifts, TNT, drills, waystones and the cart (pseudo id `CART_ITEM = 200`) are "items" (`C.items`), not bag blocks. Build blocks (planks, cobble, glass, lantern) have value 0 and stay in the bag |
| Build limit | no placing above `BUILD_MAX = 56`; reach 8 blocks |

## Skill tree (`SKILLS`, K key; nodes on a grid; `req` = any ONE prerequisite with >= 1 level)
**Skill points**: `spTotal = (level - 1) + 2 * ringsDiscovered + floor(codexEntries / 5)`; `level` from lifetime gold (`levelFor`: 25 * 1.6^(L-1)). Spent = sum of cost*levels. Respec costs `50 * (spent+1)^2.2` gold and refunds all.

| Branch | Nodes (keystones in CAPS, mutually exclusive pair) |
|---|---|
| Center | root Miner's Instinct (+5% speed) |
| Axe | Sharp Edge, Timber!, Leaf Blower, Resin Tap; LUMBERJACK / FORESTER (a5/a6) |
| Pickaxe | Swing Speed, Vein Miner, Fortune, Prospector's Eye (xray); TUNNELER / GEM HUNTER (p5/p6) |
| Shovel | Dig Speed, Wide Scoop, Sifter, Treasure Nose; EXCAVATOR / SAND SURFER (s5/s6) |
| Chisel | Tap Speed, Resonance (xray), Perfect Strike (crit), Geode Cracker; FLAWLESS CUT / STEADY HAND (c5/c6) |
| Merchant | Haggler, Pocket Space, Coupon Clipper, Market Sense, Pocket Merchant (V remote sell 60%), HOARDER / TYCOON (m6/m7), Golden Touch |
| Logistics | Rail Baron, Deep Wagons, Auto-Dispatch, Drill Tuning, EXPRESS LINE / FREIGHT LINE (l5/l6), Overclock |
| Explosives | Blasting Cap, Cheap Powder, Salvage, Chain Reaction, DEMOLITIONIST / SURVEYOR (e5/e6) |
| Explorer | Sprint, Spring Legs, Cartographer (map), Pack Mule (+15% bag/lvl), Waywalker |
| Co-op | Rally Cry (combo), Tithe, Specialist's Pride, Jack of All Trades |

Skill effects are summed into a `stats` object (`skillStats`); the host uses it for rules, the client for movement/mining prediction.

## Progression summary
Hand-dig meadow -> Wood tools -> cut Thornwood Hedge (Axe 1) -> pine ring ... each ring needs the next line+tier for its barrier, so players must diversify (with the specMul penalty) or share work across the 4-player team. Heart/seals need all four lines at tier 8.
