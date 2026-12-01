# AI player improvement plan

This plan turns the research in [docs/ai/research/report.md](../docs/ai/research/report.md) (sources in [docs/ai/research/notes/](../docs/ai/research/notes/)) into ordered work items for `@meccg/sim`. It follows the project's AI rules:

- **Win rate is the only judge.** Every item ends in a paired head-to-head verdict against the current champion. Agreement with a heuristic, loss curves or move-prediction accuracy never promote anything.
- **Only recorded human games may be imitated.** AI agents may be opponents, gauntlet members and gate baselines; their *chosen moves* are never training targets. Expert-iteration targets are flat-MC per-action *outcome estimates*, which are learned from game results, not from an agent's choices.
- **Flat Monte-Carlo stays the champion and the expert.** Learned models enter the search where a weak model does least harm: rollouts and root pruning first, leaf values only after calibration, tree search last.

## Starting point

| What exists | Where |
|---|---|
| Flat MC over determinized worlds, rollouts/time budget, `jobs` worker pool | `packages/sim/src/agents/mc-agent.ts`, `mc-pool.ts` |
| Determinizer (deck lists treated as known; uniform sampling of the unseen pool) | `packages/sim/src/search/determinize.ts` |
| Rollout with pluggable policy (default uniform) | `packages/sim/src/search/rollout.ts` |
| PUCT (does not beat its prior, hangs at 16 worlds) | `packages/sim/src/search/puct.ts` |
| Paired-seed, seat-swapped gate with Elo CI | `packages/sim/src/cli/gate.ts`, `tournament.ts` (`estimatePairedEloDiff`) |
| Human-game export for imitation | `packages/sim/src/cli/export-human.ts` |

## Phase A — Measurement (do first)

Without this, gains under ~3 percentage points are invisible: a 2-point gain needs ~3,900 independent games at a fixed sample size.

### A1. Sequential gate (GSPRT)

- Add a `--sprt elo0,elo1` mode to `gate`: generalized SPRT over **seed pairs** (both seatings of one seed = one observation, pentanomial outcome 0, ¼, ½, ¾, 1), α = β = 0.05, stopping bounds ≈ ±2.94 LLR.
- Standard bounds: gainer `[0, 30]` Elo, non-regression `[-20, 0]`.
- Run pairs in parallel through the existing `--jobs` slicing; evaluate LLR after each completed pair.
- **Done when:** an A/A test (champion vs itself) accepts H0, and the report prints the pentanomial vs trinomial variance ratio on an existing matchup.

### A2. Duplicate-pair hygiene

- Pair = same seed, same deck pair, agents swapped across seats **and** decks.
- Rotate the deck pair through the approved-deck pool; keep a few decks held out for final confirmation only.
- Fixed gauntlet for non-regression: heuristic, H2, previous champions, raw policy net.

### A3. Price a rollout doubling

- Run MC at 1×, 2×, 4× rollouts vs 1×; plot Elo vs log₂(rollouts).
- Output: an "Elo per doubling" exchange rate. It converts every engine-performance PR into a known Elo value and sets the bar for any slower-but-smarter change.
- **Rule from here on:** any change that alters per-decision cost is tested at **equal wall-clock per decision**, not equal rollouts.

## Phase B — Better flat MC (no learning)

### B1. Sequential Halving + common random numbers at the root

- Replace uniform rollout allocation over candidates with Sequential Halving (simple-regret optimal).
- All candidate actions in a round share the same determinized worlds and dice/RNG streams, so their differences are not drowned by world noise.
- **Gate:** gainer GSPRT vs current MC at equal budget.

### B1b. Decompose compound actions at the root

- Search the root in levels: action type → card → target/character. Sequential Halving runs at each level, so statistics for "play card X" are pooled across all of its targets instead of being spread over a flat list of 1,000+ candidates.
- Evidence: in simplified MTG, binary decomposition of card-subset moves was the strongest enhancement. It was 3–5× faster per move and the only one that let a 10× budget help; without it, 100k simulations lost ground to 10k (Cowling, Ward & Powley 2012; see the research notes).
- This is also the prerequisite for any later tree search (D1).
- **Gate:** gainer GSPRT vs B1 champion at equal wall-clock; re-run the A3 doubling price to check that scaling improves.

### B2. Rollout-policy bake-off

- **Lead candidate: a stochastic heuristic** (ε-mix: heuristic with ε random; or a noisy heuristic). In MTG a weak stochastic rollout policy beat a strong deterministic one by about 10 points in every experiment, and uniform rollouts were "very weak". Our own uniform playouts mostly end on the cycle guard.
- Controls: uniform (current), deterministic heuristic, current net.
- No decaying reward: it was the weakest MTG enhancement, and our rollouts score the tournament-score difference at a horizon, not win/loss.
- **Gate:** gainer GSPRT at equal wall-clock (a smarter rollout must beat more cheap rollouts).

### B3. Opponent deck inference (only for hidden-decklist games)

- Today the determinizer assumes the opponent's list is known. That holds for challenge decks; it does not hold for custom lobby decks.
- Add a posterior over candidate decklists (approved-deck pool, later archetypes from human games), conditioned on every card seen; sample the list, then the hidden cards.
- **Gate:** gainer GSPRT in a hidden-decklist setting, against MC sampling from a uniform card prior.

### B4. Diagnose the PIMC ceiling (analysis, not a match)

- From logs, estimate leaf correlation, bias and disambiguation speed (Long et al. 2010).
- Low correlation plus slow disambiguation means strategy fusion is costing real games → schedule D1 earlier. Otherwise D1 stays last.

## Phase C — Expert iteration

### C1. Apprentice network v1

- **Architecture:** action-in Q(s, a) network (DouZero style): encode state + one legal action (type + referenced cards), output a win estimate; score every legal action with shared weights.
- **Card vectors from content,** not ids: printed stats, keywords, card-effect DSL primitives, so new/rare cards generalize.
- **Targets:** root flat-MC Q-values per action, weighted by rollout count (soft targets, +~50 Elo over chosen-move targets in the ExIt paper). Never the chosen move.
- **Auxiliary targets** from the engine (final MP by category, game length) — KataGo got ~1.65× from auxiliary heads.
- **Playout cap randomization:** full search on ~25% of decisions (training samples), cheap search on the rest (game progress) — KataGo ~1.37×.
- **Aggregate data** across generations; do not retrain from scratch.

### C2. Plug the apprentice into MC

- Use it as (1) rollout policy and (2) root pruner (search only the top-k actions).
- **Cheap gate:** new apprentice vs previous apprentice (raw). **Real gate:** MC-with-new-apprentice vs champion at equal wall-clock. Only the real gate promotes.
- Loop: champion MC generates data → train → gate → repeat.

### C3. Value truncation

- Value head trained on outcomes, given full (privileged) state since rollouts run in fully sampled worlds; needs ≳10⁵ independent positions.
- First check calibration: log-loss against held-out rollout outcomes must beat a single rollout.
- Then cut rollouts at end of turn with λ·V + (1−λ)·rollout; sweep λ by GSPRT at equal wall-clock.

### C4. Action-likelihood reweighting of worlds

- Train an opponent-action likelihood model **on human games only** (it is a likelihood model, not a play policy; it is fine under the human-teacher rule).
- Weight each sampled world by the likelihood of the opponent's observed actions, tempered (exponent < 1, capped weights — over-sharp beliefs hurt in Skat).
- **Gate:** gainer GSPRT at equal wall-clock.

### C5. Human-data anchor (experiment)

- Initialize the apprentice from human behavioural cloning and add a decaying KL(π‖π_human) term.
- **Gate:** apprentice with anchor vs without, both inside MC. Never judged by human-move agreement.

## Phase D — Later / conditional

### D1. Tree search, done right

Only if B4 says strategy fusion is costing games, and only at budgets of ≥3 s per decision.

- Fix the 16-world hang first (engineering bug).
- One shared information-set tree (SO-ISMCTS), not one tree per world; fresh dice per iteration; Gumbel root selection (fixes PUCT's failure to improve its prior at low simulation counts); rollout or blended leaf values, not the raw value net.
- **Gate:** GSPRT vs flat-MC champion at 1 s, 3 s and 10 s per decision.

### D2. SPSA tuning

- Tune rollout split, world count (the best split is game-dependent: LOTR:C favoured fewer, deeper trees, MTG more worlds), ε, λ, halving rounds with ± pairs on shared seeds; confirm the tuned vector with a gainer GSPRT.

### D3. Exploiter probe

- Periodically train/tune an agent against the frozen champion; > 60% flags a hole. Add found exploiters to the gauntlet.

## Not planned

- CFR / ReBeL / Student of Games / DeepNash-style training: need enumerable belief states or GPU-cluster compute.
- Fine-tuning language models on card text: not enough data.
- Cloning any AI agent's moves: forbidden by the human-teacher rule.

## Order and rough size

| Order | Item | Size |
|---|---|---|
| 1 | A1 sequential gate + A2 pairing | days |
| 2 | A3 rollout-doubling price | runs only |
| 3 | B1 Sequential Halving + CRN | days |
| 3b | B1b decomposed root | days |
| 4 | B2 rollout-policy bake-off | days |
| 5 | B4 PIMC diagnostics | days |
| 6 | C1 + C2 expert-iteration loop | weeks |
| 7 | C3 value truncation | week |
| 8 | C4 likelihood reweighting | week |
| 9 | B3 deck inference (when hidden-decklist play matters) | week |
| 10 | D2 SPSA, C5 anchor, D3 exploiter | ongoing |
| 11 | D1 tree search (conditional) | weeks |
