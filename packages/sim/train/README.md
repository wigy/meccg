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
  replays on load, as the BC weights do.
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
