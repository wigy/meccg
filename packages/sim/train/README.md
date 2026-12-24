# Policy training (P3 behavioral cloning, P4 self-play RL, C1 expert iteration)

Offline training loops for the action-conditioned policy/value net. The
TypeScript side exports featurized trajectories and runs inference; Python
(PyTorch, CPU is fine) fits the weights.

## Workflow

```sh
# 1. Export teacher trajectories (heuristic self-play), from packages/sim:
npm run export-training -w @meccg/sim -- --games 40 --seed 200 --out train.jsonl

# 2. Train (a few minutes on CPU for the 'full' preset):
python3 train/train_bc.py --data train.jsonl --out bc-weights.json --epochs 4

# 3. Play the trained policy — the `bc` agent runs a pure-TS forward pass:
npm run play -w @meccg/sim -- --agents bc:bc-weights.json,heuristic
npm run gate -w @meccg/sim -- --challenger bc:bc-weights.json --champion heuristic
```

## Self-play RL (P4: PPO / REINFORCE, league rollouts)

Starting from a BC champion, each iteration rolls out games with the
policy *sampling* at temperature 1 (`bc:weights.json@1`) — partly
self-play, partly against frozen **league** opponents (default: the
heuristic) with the learner alternating seats — updates the policy, and
promotes the candidate only when it beats the champion (Elo-diff lower
bound ≥ `GATE_MIN_ELO`) *and* does not regress against any league member
(≥ `GATE_LEAGUE_MIN_ELO`):

```sh
LEAGUE="heuristic,bc:frozen-bc.json" train/selfplay_loop.sh bc-weights.json /tmp/selfplay-run 10
```

The league exists because pure self-play measurably overfits: a
self-play-only candidate gained ~+26 Elo on its BC parent while losing
~−77 Elo to the heuristic. Only the learner's decisions enter the
gradient (`--data file@seat` filters), since the opponents' recorded
behavior probabilities belong to different policies.

Learning **accumulates** across iterations (`ACCUMULATE=1`, the default):
the next iteration trains from the latest candidate whether or not it was
promoted — the gates only decide what gets recorded as champion. With the
PPO stabilizers, per-iteration candidates are stable (~−25..+33 Elo, no
collapses) but a strict 200-game gate can almost never confirm a true +30
edge, and resetting on every rejection threw those gains away. A drift
safety valve resets the learning line to the champion if a candidate
fails a league gate by more than `2×GATE_LEAGUE_MIN_ELO` on the point
estimate.

Two update modes (both require `--init`, the policy that produced the
rollouts, and temperature-1 rollouts so the recorded policy probabilities
are the behavior distribution):

- `--mode ppo` (loop default): clipped-ratio surrogate against the
  recorded behavior probabilities, advantages fixed from the warm-started
  value head — the same rollouts safely train several epochs (default 4),
  squeezing ~4× more learning out of each expensive rollout batch.
- `--mode reinforce`: one on-policy policy-gradient epoch with the value
  head as baseline; simplest possible update, kept as the sanity
  reference.

## Expert iteration (C1: the apprentice)

Item C1 of `specs/2026-12-01-ai-player-improvement-plan.md`. The search
plays itself, and an action-in Q network (the **apprentice**) learns the
search's root values:

```sh
# 1. Export: full search on 25% of decisions (the samples), cheap search on
#    the rest (playout cap randomization). From packages/sim:
npm run export-exit -w @meccg/sim -- --games 200 --jobs 20 --deck-pool train \
  --full 'mc:rollouts=16/candidates=8/turns=1' --cheap 'mc:rollouts=2/candidates=4/turns=1' \
  --generation 0 --out exit-g0.jsonl

# 2. Train; later generations add their data and warm-start:
python3 train/train_exit.py --data exit-g0.jsonl --out apprentice-g0.json
python3 train/train_exit.py --data exit-g0.jsonl --data exit-g1.jsonl \
  --init apprentice-g0.json --out apprentice-g1.json

# 3. Play the raw apprentice (C2 plugs it into the search):
npm run gate -w @meccg/sim -- --challenger apprentice:apprentice-g1.json \
  --champion apprentice:apprentice-g0.json --sprt gainer --deck-pool train
```

- **Targets are search values, not choices.** Each sample holds the searched
  candidates' mean playout TSD and playout counts. The search's chosen move
  is not written. This keeps to the training policy in `CLAUDE.md`: AI
  self-play teaches through outcomes (here, playout outcomes), never by
  copying an agent's moves.
- **Cards are described by content.** The export header carries the
  card-content table (`src/features/card-content.ts`): type, alignment,
  stats, skills, race, keywords and card-effect DSL primitives. The net maps
  a row to a card vector with one linear layer, so an unseen card borrows
  from cards it resembles.
- **Heuristics 1's prior is an input.** Each sample carries, per candidate,
  Heuristics 1's weight over the decision's largest weight, a tie-with-best
  flag and its rank (`heuristicPrior` in `src/exit-data.ts`). The net reads
  them next to the candidate's own features, so it has to learn a correction
  to the heuristic, not a ranking from scratch. The targets stay playout
  values: nothing is copied from the heuristic's choice. The holdout report
  adds `H1 pick top-1`, the rate at which Heuristics 1's own pick is the
  search's best: the bar the apprentice has to clear.
- **Losses.** Count-weighted squared error on Q (TSD / 30), the same error
  with each decision's mean removed (the ranking term), and auxiliary heads
  for the outcome, both seats' final MP by category, and the game length.
- **Flat samples.** On a two-game smoke export with a one-turn horizon, 65%
  of samples had every searched candidate at the same value. Those samples
  teach the level of a position but nothing about its moves; the trainer
  reports ranking metrics on the others only. A longer full-search horizon
  is the lever if the share stays that high.
- The weights carry a self-test that `src/agents/apprentice-agent.ts`
  replays on load, as the BC weights do. Apprentice weights also carry
  `selfTestContent`: the content rows the trainer read for the cards those
  samples reference. The self-test replays on those rows, so it keeps
  measuring runtime parity when a card a sample touches is reprinted —
  ordinary card-data work, which changes what the agent sees at the table
  (the point of content vectors) but not whether the two runtimes agree.
- **The raw agent mirrors the search.** Views the exporting search hands to
  Heuristics 1 (mid-chain, combat, pending effects) carry no targets, so the
  apprentice hands them over too. `apprentice:path@8` also ranks only
  Heuristics 1's top 8 forward moves, the shortlist the search scored.

### Generation 0: built, gated, and far behind

Export: 200 self-play games of `mc:rollouts=16/candidates=8/turns=1` (cheap
`2×4` on the other 75% of decisions), train rotation, seed 1000. All 200
completed (25.9 turns on average). They gave **26,130 samples** in 3 h 47 min
on 8 nice-19 jobs, which shared the CPU with a gate for the first 2.5 h.
**47.5%** of samples are flat (every candidate the same value). On the rest,
the best and worst candidates differ by a median of only 0.75 TSD.

Training (12 epochs, `full` net, 27k parameters, 93 s on CPU), holdout by
game:

| metric | apprentice | random pick |
|---|---|---|
| top-1 best (non-flat) | 46.5% | 36.5% |
| pair order (non-flat) | 55.5% | 50% |
| Q RMSE | 2.30 TSD | — |
| value sign | 64% | 50% |

The value head overfits from epoch 5 on: train loss keeps falling while the
holdout sign accuracy does not improve. Two hundred outcomes are too few.

Gates against Heuristics 1 (train rotation, duplicate pairs):

| challenger | test | result |
|---|---|---|
| `apprentice:g0` (all forward moves, before delegation) | non-regression | **−417 [−858, −289]**, H0 after 21 pairs |
| `apprentice:g0@8` (H1 shortlist + delegation) | gainer | **−368 [−655, −250]**, H0 after 21 pairs, 4W–37L–1D |

The search that produced the targets is about +200 against Heuristics 1
(§ *Flat Monte-Carlo* in the package README). Its distilled ranking, even
confined to Heuristics 1's own top 8, plays far worse than Heuristics 1's own
argmax. A 10-point top-1 edge over a random pick is not enough to beat a prior
that is already better than random. The next levers, in order:

1. **Give the net the prior.** Add Heuristics 1's weight for each candidate as
   an input feature. The targets stay playout values, so nothing is cloned,
   and the net only has to learn a correction. Gate it as a reranker.
2. **Less noisy targets.** Sixteen playouts per candidate leave a 0.75 TSD
   median spread inside the noise. Raise the full search to 32–64 rollouts on
   fewer decisions, or use halving with the B2 policy.
3. **More games for the value head** before C2 relies on it.

Gen 0 is not good enough to run inside the search (C2) yet.

## Notes

- The weights JSON embeds a `selfTest` block (real example inputs plus the
  trainer's outputs). `createBcAgent` replays it on load and refuses to run
  if the TypeScript forward pass deviates — runtime parity is enforced, not
  assumed. It also verifies the card-vocabulary hash against the live pool.
- Feature layouts are versioned (`FEATURE_SPEC_VERSION` in
  `src/features/index.ts`); the trainer and loader both refuse mismatches.
- `--dims mini` trains the tiny preset used by the committed test fixture
  `test-fixtures/bc-mini-weights.json` (regenerate it from the 2-game smoke
  export if the feature spec or network shape changes).
- ONNX was deliberately skipped for now: the net is ~35k parameters, so a
  hand-mirrored TS forward pass is simpler than carrying `onnxruntime-node`
  plus Python `onnx` wheels. Revisit when the net grows (P4+).

### Lever 2: how noisy are the targets?

`npm run target-noise` searches the same position twice with independent
random streams and compares the two root statistics. Pair agreement over the
pairs both searches tell apart is the ceiling for the apprentice's holdout
pair order. The search cannot order a pair more consistently against itself
than that. The positions are 193 states from Heuristics 1 self-play over the
train rotation (40 games, seed 3000, up to 5 per game), all at 8 candidates:

| expert | flat | best agrees | pair agrees | retest ties | s/search |
|---|---|---|---|---|---|
| flat, 16 rollouts (gen 0) | 53.4% | 74.4% | 69.2% | 28.5% | 3.97 |
| flat, 64 | 47.7% | 78.2% | 76.1% | 9.5% | 13.22 |
| flat, 16, B2 playouts | 49.2% | 66.3% | 71.8% | 18.2% | 3.17 |
| **flat, 64, B2 playouts** | 45.6% | 66.7% | **76.4%** | **7.3%** | **6.66** |
| halving, 16, B2 playouts | 46.1% | 61.5% | 66.1% | 14.0% | 3.09 |
| halving, 64, B2 playouts | 42.5% | 62.2% | 69.4% | 10.1% | 11.75 |
| flat, 16, 2 turns, B2 playouts | 27.5% | 49.3% | 60.7% | 15.4% | 3.74 |
| flat, 32, 2 turns, B2 playouts | 23.3% | 56.1% | 64.8% | 12.4% | 7.11 |

B2 playouts are `policy=sample/eps=0.25`. A tie for best counts as agreeing
on the best, which flatters the tie-prone uniform searches in that column.

- **Gen 0's targets were noisy.** A second search orders only 69% of pairs
  the same way and ties 28% of the pairs the first one split.
- **Flat samples are structure, not noise.** A quarter of the budget or four
  times the budget leaves about half the positions flat at a one-turn
  horizon. Only a longer horizon reduces that, and two turns make every
  target noisier.
- **Halving is a good player and a poor teacher.** It stops sampling the
  candidates it drops early, so their means stay noisy, and it never
  measures the gap between them precisely. Its retest agreement is below
  flat allocation at the same budget.
- **The step-2 expert** is `mc:rollouts=64/candidates=8/turns=1/policy=sample/eps=0.25`.
  It is as reliable as flat 64 with uniform playouts at half the cost.

#### The step-2 export: cleaner targets, no measurable gain

The same 200 seeds were exported with the step-2 expert, with B2 playouts
for the cheap search too. That gave 25,982 samples. The flat share fell from
47.5% to 39.6%, because sampled-heuristic playouts reach the horizon more
often. Same trainer settings as lever 1 (12 epochs, prior input):

| | lever 1 (flat 16) | step 2 (flat 64, B2) |
|---|---|---|
| holdout top-1 best / H1 pick | 49.6% / 41.8% | 44.6% / 42.2% |
| holdout pair order | 56.1% | 56.0% |
| gate vs Heuristics 1 (`@8`, gainer) | −107 [−181, −41] | **−89 [−159, −25]**, H0 after 46 pairs, 34W–57L–1D |

The holdout columns are measured against different targets, so only the gate
compares them. The two gates overlap almost entirely. Cleaner targets did
not move the apprentice measurably. The noise was real, but it was not what
held the apprentice back. The likelier limit is what one-turn targets can
say at all, and how much 200 games can teach a 27k-parameter net.

### Lever 3: outcome games for the value head

The value head overfit on 200 outcomes: its holdout sign accuracy peaked
around epoch 4 and then fell. The exporter's `--value-fraction f` writes a
cheap-search decision as a **value-only sample**: the state, no candidates,
no Q targets, and only the game's outcome and auxiliary targets. A separate
coin chooses these samples, so the games themselves do not change. With
`--full-fraction 0`, a game needs no full search at all.

2,000 such games (cheap `mc:2×4` with B2 playouts, seed 20000, 3%) gave
47,825 value-only samples in about 4 h on 22 jobs. Both runs below train on
the step-2 export, with the same held-out games: the holdout is now chosen
per file, so adding a file leaves the others' split unchanged.

| after 12 epochs | step-2 data | + 2,000 outcome games |
|---|---|---|
| value sign, searched holdout | 53.6% (peak 62.5% at epoch 4) | **66.1%** (65–68% throughout) |
| value MSE, holdout | 1.43 (rising from 0.85) | **0.82** (flat) |
| pair order | 58.3% | 58.8% |
| Q RMSE | 2.67 TSD | 2.60 TSD |
| gate vs Heuristics 1 (`@8`) | −89 [−159, −25] (the step-2 gate) | −106 [−184, −38] |

The overfitting is gone: the value head holds its accuracy instead of
memorizing 200 games. The Q head barely moves, and neither does raw play,
which reads only Q. This lever is for the value head, which C3 (value
truncation) will use.

## C2: the apprentice inside the search

`mc:…/rank=<agent spec>` hands the root shortlist to another agent: the
search scores that agent's top `candidates` moves, in its order, and the
fallback (Heuristics 1) still plays the views the search cannot handle.
`rank=` must be the last key, because the agent spec may contain slashes.
With a ranker the shortlist is ranked even when there are no more forward
moves than `candidates`, so the ranker's order also breaks ties between
equal means (the lower index wins).

Gates against the champion, `mc:rollouts=4/candidates=4/turns=1/alloc=halving/policy=sample/eps=0.25`,
gainer test, train rotation, duplicate pairs:

| challenger: champion plus | result |
| --- | --- |
| `rank=apprentice:g0p@8` | **−97 [−172, −29]**, H0 after 48 pairs, 34W–60L–2D |
| `rank=heuristic` (control) | **+27 [−0, +54]**, inconclusive at 300 pairs |
| `rank=heuristic`, confirmation (seeds from 21000) | **+17 [−1, +36]**, inconclusive at 599 pairs |

The control ran to the 300-pair cap in 6.3 h: 315W–269L–16D. The
confirmation ran to its 600-pair cap in 9.2 h: 611W–551L–36D, with one pair
lost to a game that did not complete. Pooled by inverse variance, the two
runs give about **+20 [+5, +36]** over roughly 900 pairs.

- **The apprentice is a worse pruner than Heuristics 1.** It picks four of
  Heuristics 1's top eight, and the search then often never sees the move
  Heuristics 1 would have searched. That costs about 100 Elo, close to the
  raw apprentice's deficit against Heuristics 1.
- **The control is the interesting result.** It changes only one thing:
  Heuristics 1 now orders the shortlist even when every forward move fits,
  so its preference breaks ties between equal playout means. Those ties are
  common (about half of one-turn searches are flat). Neither run reached the
  gainer bound, but both lean the same way and the pooled interval excludes
  zero. The gain is real and small, about +20 Elo, below the [0, 30] test's
  resolution. C3 shows the other side of it: replacing Heuristics 1's
  tie-break with the value head's costs 129 Elo. Promoting `rank=heuristic`
  into the champion is a judgement call; a [0, 15] test would settle it.
- **The rollout-policy half of C2 is not built.** The net would run on every
  playout step, including combat and chain positions it has no targets for,
  and it does not yet rank root moves as well as Heuristics 1.

## C3: value truncation

`mc:…/value=<weights>.json/lambda=λ` scores every playout that stops before
the game ends (`search/leaf-value`):

```text
leaf = λ · tsdOf(V) + (1 − λ) · TSD
```

`V` is the apprentice's value head on the searcher's projected view of the
leaf. `tsdOf(V)` is the score differential at which the fitted
win-probability model `W(tsd, turn)` gives the same chance of winning, so
λ = 0 is exactly the plain search. The `value=` path may contain slashes;
it runs to the first `.json`. The net costs about 2% per decision
(317 → 322 ms for the champion), so gates at fixed rollouts are at equal
wall-clock. The plan asks for a privileged full-state value head; this one
reads views, because that is what the apprentice learned from.

### Calibration: the value head passes

`npm run value-calibration` plays 300 held-out games (seed 40000, cheap MC
self-play, train rotation). At sampled positions it records the value head,
`W` of the score, and four one-turn playouts under the champion's policy,
each scored at its leaf. Apprentice `s3b` (lever 3), 2,328 positions:

| predictor of the real outcome | log-loss | Brier | sign |
|---|---|---|---|
| `W(score)` at the position | 0.685 | 0.246 | 54.5% |
| value head at the position | 0.634 | 0.219 | 65.5% |
| 1 playout, λ = 0 (the champion's leaf) | 0.690 | 0.248 | 53.9% |
| 1 playout, λ = 0.5 | 0.634 | 0.221 | 65.4% |
| 1 playout, λ = 1 | 0.625 | 0.217 | 65.2% |
| 4 playouts, λ = 1 | 0.620 | 0.215 | 65.9% |

A one-turn playout scored by TSD is barely better than a coin; the value
head beats it, which is the plan's bar.

### Gates: the search gets worse with every λ

Gainer gates against the champion,
`mc:rollouts=4/candidates=4/turns=1/alloc=halving/policy=sample/eps=0.25`,
train rotation, duplicate pairs, seeds from 50000:

| λ | result |
|---|---|
| 0.25 | **−73 [−135, −15]**, H0 after 46 pairs |
| 0.5 | **−157 [−268, −70]**, H0 after 26 pairs |
| 1 | **−215 [−343, −124]**, H0 after 20 pairs |
| 0.02 | **−129 [−223, −50]**, H0 after 31 pairs |

Calibration measures how well the head predicts the outcome of a position.
The search needs something else: the difference between candidates in one
position. On the calibration rows:

- **Most of the head's skill is the position, not the move.** The value at
  the position alone has log-loss 0.623 (logistic fit). Adding the playouts'
  change in value improves it only to 0.618.
- **Its noise across worlds is large against the move signal.** Four leaves
  of one position, in different sampled worlds, differ by a standard
  deviation of 0.055 in value.
- **`tsdOf` amplifies it early.** `W` is flat early in the game (slope
  0.047 per TSD point at turn 2), so a 0.055 wobble is worth about 2.3 TSD,
  and a confident early value hits the ±30 clamp. Even λ = 0.25 lets the
  head's noise outweigh the score signal.
- The search also maximizes over the head's errors, which a calibration on
  ordinary positions never sees.

**Even a tie-breaker loses.** At λ = 0.02 the head moves a leaf by about
0.05 TSD, below one point of score, so it mostly decides between candidates
whose playouts tie, which happens in about half of one-turn searches. That
still costs 129 Elo. The champion already breaks those ties well: when it
cuts the shortlist, it sorts it by Heuristics 1's weight, and tied means
keep the earlier candidate. Any λ > 0 hands those choices to the value head,
which ranks moves far worse than Heuristics 1 (λ = 1 is −215).

**Verdict: no-go with this value head.** Truncation needs a head that tells
moves apart, not one that knows the matchup. The next attempt should train
on what the search compares: leaf states of playouts from the same root,
with a target that is the difference between candidates (or the outcome of
games continued from those leaves), and gate again from λ = 0.02 up.

## Card vectors: content, id, or both

`train_exit.py --card-encoding content|id|both` chooses how a card becomes
a vector: a linear map of its printed-content row (the default), a learned
vector per card id, or their sum. The weights record the choice, and the
TypeScript forward pass reads all three (the self-test covers each).

Three encodings, two training seeds each, on the lever-3 data (`exit-t64`
plus `value-2k`, 12 epochs). The seed also picks the holdout games, so
compare within a seed:

| cards by | parameters | pair order (seed 0 / 1) | top-1 best (seed 0 / 1) |
|---|---|---|---|
| content | 27k | **0.580 / 0.578** | 45.7% / **46.2%** |
| id | 51k | 0.573 / 0.573 | **46.0%** / 45.5% |
| both | 54k | 0.569 / 0.567 | 45.1% / 45.4% |

Every net against Heuristics 1 (`@8`), on the same 300 duplicate pairs
(seeds from 70000, train rotation):

| cards by | seed 0 | seed 1 | mean |
|---|---|---|---|
| content | −111 [−137, −86] | −78 [−103, −53] | −95 |
| id | −125 [−152, −99] | −92 [−119, −66] | −109 |
| both | −124 [−153, −96] | **−47 [−75, −21]** | −86 |

Two of the 1,800 games did not complete.

- **No encoding is measurably better.** The means differ by at most 23 Elo,
  less than two seeds of one encoding differ (33 to 77). Head-to-head gates
  of one net per encoding said the same thing in a noisier way: `id` beat
  `content` +28 [+6, +50] with seed 0 and lost −7 [−35, +22] with seed 1.
- **Content stays the default.** It ties the others with half the
  parameters, and it is the only one that can say anything about a card
  absent from the training games.
- **Training noise is the larger effect.** Seed 1 beat seed 0 for every
  encoding, and the best net (`both`, seed 1, −47) is the best raw
  apprentice so far, but it was picked after the fact. Any future
  comparison of apprentices needs several seeds per arm, and an ensemble
  of seeds is a cheap lever worth trying.
