# Evaluation Methodology and Training-Loop Design for MECCG Game AI

Scope: statistically sound, compute-efficient head-to-head evaluation and training-loop design for a long, high-variance 2-player CCG (MECCG) on ~20-30 CPU cores. Current agents: a hand-written heuristic, a trained neural policy, and flat Monte-Carlo search (strongest). Every change is judged by head-to-head win rate against the champion. Only human games may be imitated.

Note: several numeric results in the "Inferences" sections are my own calculations from standard formulas. They are labelled as inferences, not cited facts.

## 1. Statistics of head-to-head testing: game counts, SPRT, pentanomial/paired games, variance reduction (AIVAT/duplicate)

### Takeaway

Use a sequential test (SPRT/GSPRT with alpha=beta=0.05, LLR bounds about ±2.94) on **paired games**: same seed and deck pair, seats and decks swapped. Score the pair as one pentanomial observation. Stockfish's Fishtest works this way, and it is the most compute-efficient proven recipe. Control-variate estimators such as AIVAT can cut the games needed by 10-50x in imperfect-information games, but they need a value function and access to the agents' strategies. That is a larger engineering step to take after paired SPRT is in place.

### Cited Findings

- Fishtest models engine matches with a **pentanomial** model: five outcome classes for a game pair instead of trinomial W/D/L per game. The Fishtest docs say this saves substantial testing resources. — [Fishtest Mathematics](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)
- The pentanomial model applies to "an engine match consisting of paired games with reversed colors". — [vdbergh/pentanomial (via search snippet)](https://github-redirect.dependabot.com/vdbergh/pentanomial)
- The trinomial (independent-games) model "fails for paired, color-reversed games with unbalanced openings, and it overestimates variance". The 5-nomial model uses paired outcomes (p0, p½, p1, p3/2, p2). — [Chessprogramming wiki: Match Statistics](https://www.chessprogramming.org/Match_Statistics)
- The gap between the pentanomial and trinomial variance estimates can measure the RMS bias of the opening book. — [Fishtest Mathematics](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)
- Fishtest uses **GSPRT**, where unknown nuisance parameters in H0/H1 are replaced by maximum-likelihood estimates. GSPRT behaves asymptotically like SPRT as error probabilities approach zero, and this guarantee does not depend on the Elo differences being small. — [Fishtest Mathematics](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)
- Fishtest states its bounds in **"normalized Elo"**, so the expected test length depends only on the chosen bounds, not on the draw ratio or the opening book. Final Elo estimates use a Brownian-motion approximation of the GSPRT process. — [Fishtest Mathematics](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)
- SPRT stopping rule: LA = log(β/(1−α)), LB = log((1−β)/α). Accept H1 if LLR > LB, accept H0 if LLR < LA, otherwise keep playing. — [Chessprogramming wiki: Match Statistics](https://www.chessprogramming.org/Match_Statistics)
- At 95% confidence (α=β=0.05) the LLR bounds are (−2.94, 2.94). Common "gainer" bounds are [0, 10] Elo for engines under 2500 Elo or for changes expected to gain a lot, and [0, 5] for small gains. "Non-regression" bounds are [−10, 0] or [−5, 0]. One example test concluded after 4,186 games (2,093 pairs), pentanomial [130, 455, 782, 570, 156], with Elo 13.87 ± 7.58. — [Engine testing guide: SPRT](https://dannyhammer.github.io/engine-testing-guide/sprt.html)
- Likelihood of superiority: LOS ≈ Φ((wins − losses)/√(wins + losses)). Draws do not count. The approximation assumes balanced colors. — [Chessprogramming wiki: Match Statistics](https://www.chessprogramming.org/Match_Statistics)
- Elo/score conversion: E = 1/(1+10^(−Δ/400)), Δ = 400·log10(E/(1−E)). — [Chessprogramming wiki: Match Statistics](https://www.chessprogramming.org/Match_Statistics)
- Fishtest uses a χ² test to flag workers whose results deviate from the norm. This guards against broken or misconfigured workers in distributed testing. — [Fishtest Mathematics](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)
- Bound units differ between tools: Fishtest has used BayesElo-type bounds while cutechess-cli uses logistic Elo, so the same numbers do not mean the same thing. A forum poster also says a gain at short time control shrinks at long time control (an informal estimate). — [Talkchess: Getting SPRT right](https://talkchess.com/viewtopic.php?p=621215)
- **AIVAT** (Burch, Schmid, Moravčík, Morrill, Bowling; AAAI 2018) is an unbiased, low-variance estimator. It applies control variates to chance events *and* to the actions of agents whose strategies are known, using any heuristic value function. A poor heuristic does not bias the estimate; it only removes less variance. In a no-limit hold'em human-vs-machine match it cut the standard deviation by about 85%, so about 44x fewer games were needed. It enabled DeepStack's statistically significant win over professionals. — [AIVAT, arXiv 1612.06915](https://www.arxiv.org/pdf/1612.06915); [AAAI page](https://ojs.aaai.org/index.php/AAAI/article/view/11481)
- **AV-AIVAT** (Li, Chen, Huang; arXiv Aug 2026) combines AIVAT with anytime-valid confidence sequences so an evaluation can stop as soon as the evidence suffices. The online value model learns only from past games, so no game scores its own correction. Over 71,439 paired HUNL hands, AIVAT gave a median 54x variance reduction. At ±1 BB precision, raw outcomes needed a median 74x more hands to stop under the asymptotic confidence sequence. Under exact finite-sample (Empirical-Bernstein) certification the median stopping-time gain was only 1.37x. — [AV-AIVAT, arXiv 2608.06362](https://arxiv.org/abs/2608.06362)
- A 2026 paper by Kim and Sandholm, "Heuristic pathologies and further variance reduction via uncertainty propagation in the AIVAT family", extends this line of work. I saw only the title. — [search result, arXiv 2603.23660](https://arxiv.org/html/2603.23660)

### Inferences

- **Games needed (my calculation, normal approximation, σ = 0.5 per decisive game, no draws).** One-sided α=0.05 with power 0.8 needs n ≈ (1.645+0.842)²·0.25/δ²:
  - 55% vs 50% (~35 Elo): ~620 games
  - 53% (~21 Elo): ~1,720 games
  - 52% (~14 Elo): ~3,870 games
  - 51% (~7 Elo): ~15,500 games

  The 95% CI half-width on a win rate is about ±9.8% at 100 games, ±4.9% at 400, and ±3.1% at 1,000. **Practical consequence:** gains under about 3 percentage points are effectively unmeasurable for the expensive MC agent on 20-30 cores. Design changes to target 20+ Elo, or test them with the cheap policy agent first.
- MECCG has almost no draws, so each game is a Bernoulli trial and per-game variance is at its maximum (0.25). Chess draws (40-75% at long time control, per the Match Statistics page) shrink variance in chess. MECCG has no such benefit, so paired-game variance reduction is relatively more valuable.
- **Pairing for MECCG.** Play game A with (seed s, agent X with deck D1 as seat 1, agent Y with deck D2 as seat 2). Play game B with the same seed s but agents swapped across the same seats and decks: Y gets D1 and seat 1, X gets D2 and seat 2. Score the pair 0, 0.5, 1, 1.5 or 2 for X. Common random numbers (identical shuffles and dice streams under seed s) make the deck-matchup and luck effects cancel within the pair whenever they dominate the outcome. This is the duplicate-bridge principle. Same-seed paired outcomes typically correlate negatively for agent X: a lucky draw favours whoever holds that seat. The variance of the pair mean then falls below that of two independent games. The pentanomial GSPRT accounts for this automatically. *Caveat:* identical dice and draws diverge once the agents' choices differ, so the correlation decays during long games. The benefit has to be measured, for example by comparing pentanomial and trinomial variance on existing runs as Fishtest does.
- Run GSPRT with bounds in the project's own units. For example: a **gainer test** [0, 30] Elo (≈ 50% → 54%) with α=β=0.05 for new champion candidates, and a **non-regression test** [−20, 0] for refactors and performance PRs. Expected length with these bounds is roughly 1-2k games at the observed variance.
- An AIVAT-style control variate is feasible later. The game engine is a pure reducer, so the expected value of each chance event (draw, dice) can be computed by enumerating or sampling the outcomes and applying a value net. AIVAT's action correction needs each agent's action probabilities. The neural policy can provide them. Flat MC is only implicitly stochastic, so its probabilities would have to be estimated. A **chance-only control variate** (correct only for dice and draws, using the trained value head) is the cheapest version and is still unbiased.

### Gaps

- I did not find Fishtest's current default STC/LTC bounds or the exact normalized-Elo GSPRT LLR formula. Both are in external documents by Michel Van den Bergh that I did not retrieve.
- I found no published variance-reduction numbers for paired or duplicate formats in collectible card games specifically.

## 2. Rating models: Elo/Bradley-Terry vs TrueSkill, Nash averaging, α-Rank; non-transitivity

### Takeaway

Elo/Bradley-Terry assumes strength is transitive. Real games combine a transitive "height" with non-transitive cycles, and the cycles are largest among mid-strength strategies. For a small set of agents (heuristic, policy, MC variants), keep a full **pairwise win-rate matrix**. Decide promotion by head-to-head against the champion **and** by a check against a small fixed panel, and use Nash averaging or α-Rank only as a diagnostic once the agent pool grows.

### Cited Findings

- **Spinning tops** (Czarnecki et al., NeurIPS 2020): real-world games have strategy geometry shaped like a spinning top. Transitive strength runs along the vertical axis and non-transitivity along the radial axis. Non-transitivity peaks at intermediate strength and shrinks toward the strongest play. This was shown empirically on games including Tic-Tac-Toe, Go and StarCraft II, and the authors prove that long cycles exist in a broad class of such games. — [arXiv 2004.09468](https://arxiv.org/abs/2004.09468); [NeurIPS 2020](https://neurips.cc/virtual/2020/poster/17682)
- In human chess, a 2021 follow-up found a spinning-top shape and linked higher non-transitivity to slower rating progress. — [Measuring the Non-Transitivity in Chess, arXiv 2110.11737](https://ar5iv.labs.arxiv.org/html/2110.11737)
- **Nash averaging** (Balduzzi, Tuyls, Pérolat, Graepel, NeurIPS 2018) plays a meta-game on the evaluation data and adapts to redundancy, so adding easy tasks or weak or duplicate agents does not bias results. It therefore "encourages inclusive benchmarking". Cherry-picking, deliberate or accidental, is a growing risk in evaluation design. — [Re-evaluating Evaluation, arXiv 1806.02643](https://arxiv.org/abs/1806.02643)
- **α-Rank** (Omidshafiei et al., Scientific Reports 2019) ranks agents with evolutionary dynamics and the Markov-Conley chain solution concept, a dynamical alternative to the static Nash equilibrium. It runs in polynomial time in the number of pure strategy profiles. — [arXiv 1903.01373](https://arxiv.org/abs/1903.01373); [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6617105/)
- α^α-Rank (Yang et al.) argues that the original α-Rank has exponential time and memory cost in multi-population settings and proposes a scalable version. Rowland et al. analyse α-Rank when the payoffs are themselves estimated from noisy samples. — [arXiv 1909.11628](https://arxiv.org/pdf/1909.11628v2); [Multiagent Evaluation under Incomplete Information, arXiv 1909.09849](https://arxiv.org/pdf/1909.09849)

### Inferences

- In MECCG, deck archetype × agent interactions create real cycles. For example, an agent tuned against heuristic play may lose to a different style. So "beats champion by X" can hide a regression against older agents. Keep a **fixed gauntlet** (heuristic, last 2-3 champions, policy net) and require the candidate not to regress significantly against any member, for example with a non-regression SPRT or a CI check.
- The project's rule that the deciding metric is head-to-head win rate against the current champion is consistent with chess-engine practice. Nash averaging is most useful when the league grows (Section 4), where it shows which past agents are redundant.
- TrueSkill adds only a per-player uncertainty term. With few agents and thousands of games each, Elo/Bradley-Terry fitted by MLE with bootstrap CIs is sufficient. *(I did not retrieve a TrueSkill source.)*

### Gaps

- I did not fetch the TrueSkill paper (Herbrich et al. 2006) or TrueSkill 2. There is no direct citation here for its trade-offs.

## 3. Gating new models (AlphaZero / Leela Zero / KataGo) and KataGo efficiency tricks for CPU-bound training

### Takeaway

KataGo used an explicit gate: a candidate had to win at least 100 of 200 games against the current net. Leela Zero (Go) also gated. AlphaZero and SAI used continuous replacement without a head-to-head gate. KataGo's tricks with the clearest transfer to a CPU-bound card game are **auxiliary targets** (largest ablation gain, 1.65x) and **playout cap randomization** (1.37x). Together they give much more training signal per CPU-second of search.

### Cited Findings

- KataGo (Wu, "Accelerating Self-Play Learning in Go", arXiv 1902.10565, 2019-2020) gated new nets: a candidate had to win at least 100 of 200 games against the current self-play net. Gating games used a 300-node cap, later 400, with noise and forced playouts disabled and resignation enabled. — [arXiv 1902.10565 (ar5iv)](https://ar5iv.arxiv.org/html/1902.10565)
- **Playout cap randomization**: on ~25% of turns KataGo ran a full search (600 nodes, later 1,000). On the other turns it ran a fast search (100 nodes, later 200) with exploration noise disabled. Only full-search turns were recorded as policy training targets. This eases the tension between policy training (which wants deep searches) and value training (which wants many games). — [arXiv 1902.10565](https://ar5iv.arxiv.org/html/1902.10565)
- KataGo ablation factors (relative compute efficiency): auxiliary ownership and score targets 1.65x, global pooling 1.60x, game-specific features 1.55x, playout cap randomization 1.37x, auxiliary policy targets 1.30x, forced playouts with policy-target pruning 1.25x. Together about 9.1x, which the author considers an underestimate. — [arXiv 1902.10565](https://ar5iv.arxiv.org/html/1902.10565)
- The overall claim is about 50x less compute than ELF OpenGo (about 1.4 vs about 74 GPU-years) and at least 10x less than Leela Zero; the paper calls these comparisons approximate. The main run lasted 19 days on about 27 V100s and produced about 4.2M games and 241M samples. — [arXiv 1902.10565](https://ar5iv.arxiv.org/html/1902.10565)
- Leela Zero promoted networks through gating: new networks played the current best and were promoted if they won enough. Leela Zero's training ended on 15 February 2021. — [Wikipedia: Leela Chess Zero / Leela Zero (search snippet)](https://en.wikipedia.org/wiki/Leela_Chess_Zero)
- SAI, a Leela Zero fork, dropped the gate. Each generation ends after a set number of games, and the new net is promoted without a head-to-head test. — [SAI, arXiv 1905.10863](https://arxiv.org/pdf/1905.10863)
- Leela Chess Zero "continually trains on data generated through self-play". The sources I found did not confirm whether it used gating. — [Wikipedia: Leela Chess Zero](https://en.wikipedia.org/wiki/Leela_Chess_Zero)

### Inferences

- A 200-game, ≥50% gate like KataGo's is statistically weak. With n=200 the 95% CI is about ±7 percentage points, so it mainly blocks catastrophic regressions. For MECCG, the stronger and cheaper equivalent is a **paired-game GSPRT gate** (Section 1). It stops early for clear wins or losses and spends games only on close calls.
- Continuous replacement works in AlphaZero-scale pipelines because small updates rarely regress much and compute is plentiful. With 20-30 CPU cores and long games, a regression costs a whole generation of self-play. **Keep a gate**, but make it sequential, and use the cheap raw-policy agent for gating policy-net candidates before testing the expensive MC configuration.
- Transferable KataGo ideas for MECCG:
  - (a) **Playout cap randomization** for the flat-MC teacher in expert iteration. Do full-rollout searches on a random ~25% of decisions and record only those as policy targets; play the rest with cheap rollouts so games finish faster and give more value targets.
  - (b) **Auxiliary targets** that the engine computes for free: final marshalling points per category, turn count, which player called the Council, cards remaining in the deck at game end, and companies eliminated. These are analogous to ownership and score. They give dense gradients from each long game, where win/loss gives one bit.
  - (c) Score-belief targets: predict the MP difference distribution rather than only the win probability.

### Gaps

- I could not confirm whether KataGo's later runs (g170 onward) or Lc0 removed gating. The KataGo GitHub docs and the LcZero blog were not retrieved.

## 4. League/population training (AlphaStar, PSRO, fictitious self-play) and exploitability / best-response probes

### Takeaway

League methods (AlphaStar's main agents, main exploiters and league exploiters, with prioritized fictitious self-play) and PSRO all address non-transitivity by training against a *distribution* of past and adversarial opponents. For a small team the actionable version is: (1) keep a pool of frozen past champions plus the heuristic, (2) sample training opponents weighted toward those the current agent struggles against (PFSP), and (3) periodically train or tune an **exploiter**, a best response to the frozen champion, as a weakness probe.

### Cited Findings

- AlphaStar's league has three roles. **Main agents** train with prioritized fictitious self-play (PFSP), which weights opponents by how hard they are for the agent. **Main exploiters** target only the current main agents, to expose their weaknesses. **League exploiters** use PFSP against the whole league to find systemic weaknesses. Exploiters are periodically reset for diversity. — [DeepMind AlphaStar](https://deepmind.google/research/breakthroughs/alphastar/); [SCC, arXiv 2012.13169](https://arxiv.org/pdf/2012.13169); [Self-play survey, arXiv 2408.01072](https://arxiv.org/pdf/2408.01072)
- Sources disagree slightly on exact reset rules. One says exploiters are added to the pool after reaching a high win rate or a set number of training steps, and are reset after each addition. — [Self-play survey, arXiv 2408.01072](https://arxiv.org/pdf/2408.01072)
- The TStarBot-X reimplementation found that **PFSP alone is not enough** to discover robust or novel policies; the diversity from exploiters matters. — [TStarBot-X, arXiv 2011.13729](https://arxiv.org/pdf/2011.13729)
- **PSRO** (Lanctot et al., NIPS 2017) generalizes Double Oracle and fictitious play. It grows a population by repeatedly training approximate best responses (via RL) to a meta-strategy mixture over existing policies, using empirical game-theoretic analysis. It also introduces a joint-policy-correlation metric for how much independently trained policies overfit to each other. — [arXiv 1711.00832](https://arxiv.org/pdf/1711.00832); [PSRO survey 2024, arXiv 2403.02227](https://arxiv.org/html/2403.02227v2)
- **Approximate exploitability** (Timbers et al., IJCAI 2022): ISMCTS-BR learns an approximate best response to a fixed agent with search-based deep RL. Fixing the opponent turns the problem into a single-agent environment. ISMCTS-BR converges to exact exploitability in small games, and in large games it found exploits against strong agents, including an AlphaZero agent. — [arXiv 2004.09677](https://arxiv.org/abs/2004.09677); [IJCAI 2022](https://ijcai.org/proceedings/2022/484.md)
- ApproxED extends this to approximate exploitability descent via learned best responses. — [arXiv 2301.08830](https://arxiv.org/pdf/2301.08830)

### Inferences

- Cheap exploiter probes for MECCG that need no new RL:
  - (a) Flat MC with **opponent modelling fixed to the champion's policy**: rollouts play the champion's own policy for the opponent. This approximates a best response, as in ISMCTS-BR.
  - (b) Small parameter variants of the heuristic or MC agent, tuned by SPSA (Section 6) *against the frozen champion*.

  If a probe wins clearly, for example >60% on paired games, the champion has an exploitable hole. The probe's games then show *where* it is, through decision diffs, and those games become training opponents.
- Under the human-teacher rule, exploiters and league members may serve as opponents and gate baselines. Their *choices* must not become imitation targets; only outcomes may train the main agent. This matches the project's existing CLAUDE.md policy.
- With 20-30 cores, a full AlphaStar league is not affordable. A practical design is about 70% self-play or latest-vs-latest, about 20% PFSP over frozen past champions plus the heuristic, and about 10% against the current exploiter. These proportions are my suggestion, not taken from a source.

### Gaps

- I did not retrieve the original AlphaStar Nature 2019 paper for exact matchmaking proportions (e.g. the PFSP weighting function f(p) = (1−p)^p variants). The details above come from secondary sources.

## 5. Deck/matchup variance: evaluating across many decks, deck-rotation designs

### Takeaway

Deck matchups are a major source of variance and bias in CCG agent evaluation. The Hearthstone AI Competition handled this by playing **every deck combination with balanced start positions** (round-robin over deck pairs), partly because its decks were unbalanced. For MECCG, fix a deck panel, run full deck-pair × seat rotation inside each paired block, and report per-matchup results alongside the aggregate.

### Cited Findings

- Hearthstone AI Competition 2018, premade-deck track: 3 decks, 90 games per agent matchup, 10 games per deck combination with balanced starting player. The user-deck track used 100 games per matchup split evenly by starting position. The organizers noted the decks were not well balanced, so all matchups were tested. — [2018 results slides](https://hearthstoneai.github.io/files/slides/2018-Results-Hearthstone-AI-Competition.pdf)
- 2019: 6 decks (3 known in advance, 3 secret), round-robin, 100 games per matchup with 50 starts per player. — [2019 results slides](https://hearthstoneai.github.io/files/slides/2019-Results-Hearthstone-AI-Competition.pdf)
- 2020: 9 decks (6 known, 3 secret), every possible matchup played. — [2020 results slides](https://hearthstoneai.github.io/files/slides/2020-Results-Hearthstone-AI-Competition.pdf)
- The competition ran 2018-2020 with 30-50 submissions per year. — [Survey, arXiv 2305.11814](https://arxiv.org/pdf/2305.11814.pdf)
- Unbalanced openings make the independent-games (trinomial) variance model wrong. The fix is to pair the two color assignments of the same opening. — [Chessprogramming wiki: Match Statistics](https://www.chessprogramming.org/Match_Statistics)

### Inferences

- In MECCG, the deck pair plays the role of the opening book in chess. The **duplicate block** should be: for each sampled (deck_i, deck_j, seed), play 2 games so each agent holds deck_i once and deck_j once, with seats swapped. This is analogous to Fishtest's reversed-colour pairs, and the pentanomial model applies directly.
- Use **secret or held-out decks**, as the Hearthstone competition did, to detect agents overfitting to the training deck set. Track a separate held-out-deck win rate at every promotion.
- Report a per-matchup breakdown. An aggregate gain can hide a loss on one archetype; this is the non-transitivity issue of Section 2. Sampling deck pairs uniformly at random per block gives an unbiased estimate of performance over the deck distribution. Stratifying by deck pair gives lower variance than pure random sampling.
- The pentanomial-minus-trinomial variance gap (Fishtest's "opening book bias" measure) gives a direct number for how much deck imbalance inflates naive estimates.

### Gaps

- I found no paper formally quantifying deck-matchup variance or optimal deck-rotation designs for CCG AI evaluation. The Hearthstone competition slides give the designs but no statistical analysis.

## 6. Hyperparameter tuning of search agents with noisy evaluations (SPSA, CLOP, Bayesian optimization)

### Takeaway

**SPSA** is the standard for tuning engine parameters from game outcomes alone. It needs only 2 games (one ± perturbation pair) per gradient estimate, works in high dimensions, and parallelizes asynchronously across workers. Fishtest uses it with per-parameter step sizes scaled to a few Elo. CLOP (Coulom 2011) and Bayesian methods suit a few parameters (1-5). Every SPSA result must then be confirmed with an SPRT gate.

### Cited Findings

- Fishtest SPSA:
  - Each parameter has a step size c_i chosen so that θ_i ± c_i·Δ_i produces a small Elo gap of a few Elo.
  - Work is done in normalized coordinates φ_i = θ_i/c_i. The gradient signal is roughly (wins − losses)·Δ_i, with learning rate r_i, and the update is Δθ_i = r_i·c_i·g_φ_i, which acts like a diagonal quasi-Newton step.
  - Heterogeneous workers run asynchronously. Each update is tied to the parameter snapshot it was dispatched with and is applied on arrival, in any order.

  — [Fishtest Mathematics](https://official-stockfish.github.io/docs/fishtest-wiki/Fishtest-Mathematics.html)
- SPSA was introduced to Stockfish tuning by Joona Kiiski (2011). SPSA tunes both evaluation and search parameters. A listed drawback is time complexity as the number of weights grows. — [Chessprogramming: Stockfish's Tuning Method](https://chessprogramming.org/Stockfish%27s_Tuning_Method)
- The Stockfish SPSA tuner README says good coefficients are essential, and in most cases it is impossible to determine ideal values. — [zamar/spsa](https://github.com/zamar/spsa)
- CLOP (Coulom, 2011), "Confident Local Optimization for Noisy Black-Box Parameter Tuning", addresses the problem that earlier local regression methods were not robust to very noisy outputs. — [computer-go mailing list announcement](https://groups.google.com/g/computer-go-archive/c/auAv4Vu3CJY)
- Ivec and Vojnović (2022) propose a Bayesian-statistics stochastic optimizer for chess-engine parameters where only pairwise comparisons of parameter sets are possible, and compare it to SPSA. Engine tuning is "computationally very demanding, and many tuning attempts are unsuccessful". — [arXiv 2205.15602](https://arxiv.org/abs/2205.15602)

### Inferences

- MECCG flat-MC hyperparameters suit SPSA's paired (θ+cΔ vs θ−cΔ) games: rollout count and allocation, rollout policy mix, exploration constant, rollout depth/cutoff and its value-function weight, and determinization count. Use the **same seed and deck pair** for the + and − games. Common random numbers make the gradient estimate much less noisy, and the game engine is deterministic given a seed. The project's existing `mc:jobs=N` parallel harness can serve as the asynchronous worker pool.
- Set c_i so that a ±c_i change is worth about 5-10 Elo. Smaller steps drown in MECCG's noise. Expect thousands of game pairs per tuning run. Tune with the **cheapest search budget that preserves the parameter's effect**, then confirm at full budget, much as Fishtest uses STC then LTC. Forum evidence says gains can shrink at longer time control, so the confirmation step is necessary.
- Use CLOP or BO for 1-3 critical parameters, such as rollouts per move versus win-rate saturation.

### Gaps

- I did not obtain head-to-head comparisons of SPSA vs CLOP vs BO sample efficiency. Ivec and Vojnović's numbers were not in the abstract.

## Synthesis: recommended evaluation and training loop for MECCG (inferences only)

1. **Unit of evidence**: a duplicate pair, i.e. the same seed and deck pair with agents swapped across seats and decks, scored 0 to 2. Analyse with a pentanomial GSPRT.
2. **Promotion gate**: gainer GSPRT against the champion with α=β=0.05, LLR ±2.94, bounds about [0, 25-30] Elo, plus non-regression checks ([−20, 0]) against the fixed gauntlet: heuristic, previous champions, policy net. Use the cheap agent configuration first and confirm at full search budget.
3. **Training**: expert iteration with the flat-MC teacher, using playout cap randomization and engine-computed auxiliary targets (MP categories, game length). Train only from outcomes and search targets, never by imitating AI agents' choices. Human games are the sole imitation source.
4. **Opponent pool**: mostly self-play, plus PFSP over frozen past champions and the heuristic, plus periodic exploiter probes (MC best response to the frozen champion) to find holes.
5. **Tuning**: SPSA with common random numbers for search hyperparameters; each tuned result must pass the SPRT gate.
6. **Later**: a chance-node control variate (AIVAT-lite) using the value head, to multiply effective sample size, with anytime-valid stopping as in AV-AIVAT.
