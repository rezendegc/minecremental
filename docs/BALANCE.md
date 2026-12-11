# Balance

## Goals
- **Never feel stuck.** Something in the shop should be affordable within ~3 minutes of mining at any point.
- **Session length.** The World Reserve should empty in **4–6 hours** with 4 players.
- **Specialise or pay.** Each player should naturally own one tool line. Buying more lines is possible but costly.

## Formulas (all knobs live in `BAL` in `js/data.js`)

| What | Formula | Notes |
|---|---|---|
| Tool tier price | `30 × 7^(tier−1) × 1.18^(tiers owned in OTHER lines)` | AdCap-style exponential ladder plus the specialisation tax. The "Jack of All Trades" skill softens the tax. |
| Sharpening | price `20 × 1.8^(levels on this tool)`, same for every tier, effect `×1.035` per level, no cap | Steep growth is the soft cap: bots stop around level 32–35 (×3). A new tool starts at 0, so nothing carries over. |
| Mining time | `hard × 1.45^(blockTier − toolTier) / 1.035^sharpT / (1 + skill)` | Hand ×3.5. Soft blocks with any tool ×3. Chisel on plain stone ×3. 1–2 tiers under on your own line: `×3 × 2^gap`. Barriers are always strict. |
| Block value | about ×3.3 per ring (1 → 40,000+) | Signature blocks are worth 3–4× a ring's base. |
| Level | `L` when lifetime gold ≥ `25 × 1.6^(L−2)` | 1 SP per level, 2 SP per ring discovered, 1 SP per 5 codex entries. |
| Sale value | `value × (1 + sell + line bonus) × (1 + 2% × codex) × events` | Every unit sells at full price (market drift was removed in v13). |
| Bag | `24 + 12n` slots, cost `15 × 1.55^n × (1 + 0.3n)` | |
| Carts | cart `120 × 2.4^n`; speed `4 × 1.18^L` b/s; capacity `48 × (1 + 0.5L)` | |
| Auto-Drill | `1500 × 2.8^n`; rate `0.25 × 1.2^L / hardness` blocks/s | Late-game automation drives the reserve's final rush. |
| Golden block | 1/350 per block, pays 15× instantly | |
| World Reserve | **750,000 blocks sold** | Tuned with the simulator (below). |

## Simulator (`sim.html`, `js/sim.js`)
- It runs the real `Host` headless. Bots mine the real generated world column by column, walk home when the bag is full (or half full and the gold buys the next goal), and sell. There is no recall: walking home is part of the cost.
- Bots sell early when the bag can pay for something, the way players do.
- Bots shop for the next tier of their own line. Meanwhile they buy side upgrades costing ≤4 minutes of income and ≤12% of the goal.
- They also lay carts and drills and learn skills.
- **Barrier duty:** in small groups, the richest bot buys whichever line the team needs to get through the next wall.
- Metrics:
  - **gaps**: time between purchases, as median, p95 and max per phase.
  - **stuckMax**: the longest stretch where nothing in the shop is affordable at all. This is the "clicking with nothing to do" metric.
  - The reserve curve, plus the time each ring and tool tier is first reached.
- Open `sim.html` and press Run, or call `simSummary({hours, bots, seed, apm})` in the console. `apm` < 1 simulates slower humans.

## Current results (2026-12-11, v17: reserve 750K, 4 bots, sharpening 20 × 1.8^level, ×1.035, resets per tool)

| Run | Reserve empty | worst stuckMax (s) | final sharpening levels |
|---|---|---|---|
| full speed, seed 12345 | 4h14m | 112 | 32–35 |
| full speed, seed 4242 | 3h40m | 96 | 32–34 |
| 75% speed, seed 12345 | 4h08m | 116 | 31–34 |
| 75% speed, seed 99 | 4h43m | 124 | 32–34 |
| 75% speed, seed 7 | 5h01m | 92 | 32–35 |

- Run-to-run noise is about ±40 min (bots use Math.random for drops and events), so compare averages, not single runs.
- Human pace (75%) averages ~4h37m, inside the 4–6 h target. Full-speed bots dip under 4 h; real players are slower.
- Mid-game p95 gaps sit around 230–360 s. The occasional long max gap is the bot choosing to save for a tier while sharpening is still affordable, so it isn't true stuck time.
- **Duo** runs currently stall in the bot model: its barrier-duty logic is too simple. This doesn't mean the game blocks two players. Improving that bot is a good next step.

## Tuning history
1. Tool growth ×5.6 and a hard rule that the right line and tier are required. The Pickaxe player couldn't dig through high-tier soil, and the team stalled behind it for hours.
   - Added the soft-block rule, the grace rule, and chisel-chips-stone.
2. Late-game gaps of 15–20 min: there was nothing to buy between tiers.
   - Made Sharpening a compounding, per-tier-priced infinite upgrade.
3. Some rings had no block for a line at its entry tier, so the axe stalled in the Tundra.
   - Lowered some signature tiers, added buried logs in every ring, and made forests denser.
4. Bot artifacts fixed: re-digging the same site, over-sharpening, and selling only on a full 300-slot bag.
5. Tool growth swept over 4.2 → 5.0 → 5.5 → 7.0. At 7.0 progression spreads to about 3.5 h and the reserve to about 5 h.
6. Recall removed and mining blocked on a full bag (no block is lost to a full bag). Bots now sell early only when the bag is at least half full. Reserve end moved from ~4h52m to ~5h15m–5h50m at full speed; reserve kept at 750K. A 450K reserve test was not shorter (within noise), so the reserve isn't the lever here.
7. Sharpening repriced: `15 × 1.13^(levels owned)` instead of `0.025 × next tool × 1.12^(levels this tier)`, because buying levels with a cheap tool and keeping the bonus forever was a loophole. Tried 25/1.15 (6h01 full speed, stuck 204 s), 20/1.14, 15/1.135, 15/1.13, 15/1.12 (no faster: noise), 600K/650K reserve (no clear gain); settled on 15/1.13 with +7%/level.
8. Market drift removed (v13) at the owner's request: it was too much to think about. Market Sense became Bulk Deals (+10% sell). Full-price sales brought the human-pace average back from ~6h20m to ~5h28m.
9. v14: sharpening per tool. Level-priced, permanent sharpening (v11) ran away: a player had 84 levels = ×294 speed for 410K gold while the next tool cost 58M, and past the 0.06 s minimum mining time the levels did nothing. Now sharpening belongs to the current tool (resets on craft), max 15 levels (×3.17), priced from the next tier. Old saves (v16 fix, once per save via `save.sharpFix`): each line keeps min(levels on the current tool, 15), and every lifetime level above that (`sharp`, which v11–v13 used for speed) is refunded at the price paid then (15 × 1.13^level), with a message on join. `sharp` no longer counts up. Faster than v13 in the sim (4h31–5h24), because gold goes to tools instead of useless levels.
10. v17: the owner found the v14 cap (15/15) odd and tier-based prices confusing (a Voidsteel sharpen cost 500× an Iron one at level 0). Sharpening is now priced only by its level on the current tool (20 × 1.8^level), with no cap, ×1.035 per level. Tried 1.35/×1.07 (bots reached level 62–67, ×80) and 1.8/×1.07 or ×1.05 (games 3h40–4h20). Every save is reset to level 0 once, with no refund (owner's call; `save.sharpFix = 2`).
