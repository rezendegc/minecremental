# Balance

## Goals
- **Never feel stuck.** Something in the shop should be affordable within ~3 minutes of mining at any point.
- **Session length.** The World Reserve should empty in **4–6 hours** with 4 players.
- **Specialise or pay.** Each player should naturally own one tool line. Buying more lines is possible but costly.

## Formulas (all knobs live in `BAL` in `js/data.js`)

| What | Formula | Notes |
|---|---|---|
| Tool tier price | `30 × 7^(tier−1) × 1.18^(tiers owned in OTHER lines)` | AdCap-style exponential ladder plus the specialisation tax. The "Jack of All Trades" skill softens the tax. |
| Sharpening | price `0.025 × nextTierPrice × 1.12^(levels bought this tier)`, effect `×1.06` speed per level (compounding, permanent) | The gap filler: about 15 cheap steps between tiers. The price counter resets when you craft a tier. |
| Mining time | `hard × 1.45^(blockTier − toolTier) / 1.06^sharp / (1 + skill)` | Hand ×3.5. Soft blocks with any tool ×3. Chisel on plain stone ×3. 1–2 tiers under on your own line: `×3 × 2^gap`. Barriers are always strict. |
| Block value | about ×3.3 per ring (1 → 40,000+) | Signature blocks are worth 3–4× a ring's base. |
| Level | `L` when lifetime gold ≥ `25 × 1.6^(L−2)` | 1 SP per level, 2 SP per ring discovered, 1 SP per 5 codex entries. |
| Sale value | `value × (1 + sell + line bonus) × (1 + 2% × codex) × market × events` | Each unit sold lowers that block's market price by 0.25% (floor 45%). Prices recover 1.2%/s. |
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

## Current results (2026-12-11, reserve 750K, 4 bots, one per line, no recall)

| Run | Reserve empty | stuckMax per bot (s) |
|---|---|---|
| full speed, seed 12345 | 5h49m | 98, 42, 101, 130 |
| 75% speed (humans), seed 12345 | 5h19m | 150, 103, 54, 139 |
| full speed, seed 4242 | 5h14m | 88, 60, 60, 168 |
| 75% speed, seed 99 | 5h38m | 88, 78, 124, 85 |

- Run-to-run noise is about ±30 min (bots use Math.random for drops and events), so 75% speed can finish before full speed.
- Before recall was removed: full speed 4h52m, 75% 5h22m–5h38m, 60% 7h41m, solo ~12h24m. Expect solo and slow groups to take somewhat longer now.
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
