# Search algorithms for imperfect-information, stochastic card games (applied to MECCG)

Scope note: primary texts fetched and read in full this session: Long et al. 2010 (PIMC) and Cowling, Powley & Whitehouse 2012 (ISMCTS). Everything else comes from abstracts, author or publisher pages, or search-result summaries, and is marked where a detail could not be checked. Items marked "(not verified this session)" are well-known references whose details come from background knowledge and need checking before they are quoted.

## 1. PIMC / determinization: strategy fusion, non-locality, and when PIMC works

### Takeaway

PIMC (sample hidden worlds, solve or evaluate each as perfect-information, average) has two built-in errors, strategy fusion and non-locality, that more samples do not remove. It still works well in games with **high leaf correlation** and a **fairly high or fast disambiguation factor**, which describes trick-taking card games like Skat and Hearts. Its errors grow when anti-correlated outcomes near the leaves force early commitment under uncertainty.

### Cited Findings

- Frank & Basin (1998) showed that PIMC is prone to two kinds of error "irrespective of the number of hypothetical worlds examined": strategy fusion and non-locality. (Quoted in Long et al. 2010.) — [Long, Sturtevant, Buro, Furtak, AAAI 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- **Strategy fusion** arises because PIMC "believes it can use a different strategy in each world." In reality a player at an information set cannot tell the worlds apart and must play the same strategy in all of them. It causes an actual error only when two things hold: (a) somewhere in the tree there are moves whose values are anti-correlated across worlds, and (b) elsewhere there is a move that is guaranteed to be better. Otherwise PIMC only overestimates the node value. — [Long et al. 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- **Non-locality**: in imperfect-information games a node's value can depend on parts of the tree outside its subtree. The main cause is that the opponent can use private information to steer play toward regions that favour them. PIMC models the opponent's choices at their information sets as if made without that inference. — [Long et al. 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- The three predictive properties, measured on synthetic trees:
  - **Leaf correlation (lc)**: the probability that all sibling terminal nodes have the same payoff.
  - **Bias (b)**: how strongly the game favours one player.
  - **Disambiguation factor (df)**: how quickly information sets shrink as play proceeds.
  — [Long et al. 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- Results from those trees:
  - Low leaf correlation is what hurts PIMC. PIMC "always believes that the critical decisions are going to come 'later'" and that early moves do not matter.
  - Extreme bias helps a little.
  - Relative to random play, PIMC's gain grows as df rises. As df approaches 1, PIMC "improves drastically."
  - At high df (0.7–0.9), low correlation actually helps PIMC, because the game soon becomes perfect-information.
  — [Long et al. 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- Measurements on real games:
  - Skat and Hearts show leaf correlation of about 0.8 to almost 1.0 and df of about 0.6. That places Skat where PIMC loses only about 0.1 points per game to equilibrium play (payoff range -1..1) and gains about 0.4 over random play.
  - In Kuhn poker, PIMC lost -0.056/-0.083 to Nash and best-response opponents as player 1, compared with -0.161/-0.417 for random play.
  — [Long et al. 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- The authors flag exploitability as unexamined: PIMC "could be substantially worse against a player that attempts to exploit its mistakes." — [Long et al. 2010](https://cdn.aaai.org/ojs/7562/7562-13-11092-1-2-20201228.pdf)
- Arjonilla, Saffidine & Cazenave (IEEE CoG 2024), Extended PIMC (EPIMC):
  - PIMC is especially exposed to strategy fusion because it applies the perfect-information leaf evaluator early.
  - EPIMC postpones perfect-information resolution to depth d, and they prove that for finite games some depth eliminates strategy fusion entirely.
  - The gains are largest in games with significant strategy fusion.
  — [arXiv 2408.02380](https://arxiv.org/pdf/2408.02380)
- Solinas, Rebstock & Buro (AAAI 2019): sampling worlds from a supervised model that infers hidden cards from the move history, rather than uniformly, gives "a substantial increase in cardplay strength" for PIMC in Skat. They note that prior work had focused on evaluation and neglected sampling. Follow-up work infers hidden information from human-trained policies. — [AAAI 2019 / arXiv 1903.09604](https://arxiv.org/pdf/1903.09604); [Policy Based Inference, arXiv 1905.10911](https://arxiv.org/pdf/1905.10911)

### Inferences

- MECCG has low disambiguation for long stretches: the opponent's hand and deck stay hidden, and the deck reshuffles. It also has likely mid-to-low leaf correlation, because MP races and combat swing on dice. That is the less favourable region for PIMC. Flat MC still does well, plausibly because it applies the perfect-information assumption only through a *cheap, fixed rollout policy* rather than through optimal solving of each world. A rollout policy that does not exploit hidden information well limits how far fusion can "cheat." This is an inference: no paper I found measures it directly.
- Measuring lc/df/bias on MECCG self-play logs, using the Long et al. pre-terminal procedure, would cheaply show how much of a problem fusion is likely to be.
- Belief-weighted sampling (Solinas et al.) is the best-evidenced improvement to determinization in card games, and it is cheap at inference time.

### Gaps

- No study measured lc/df for CCGs such as MTG or Hearthstone. I did not check which benchmark games EPIMC used or its exact numbers.

## 2. Information Set MCTS and card-game results

### Takeaway

ISMCTS (one tree over information sets, with a fresh determinization each iteration) beats determinized UCT when deep search matters or strategy fusion is severe. When neither holds it is only on par, or slightly worse: in Dou Di Zhu its branching factor is orders of magnitude larger. It needs enough iterations to pay off: about 3 s or more per decision in LOTR:C.

### Cited Findings

- Cowling, Powley & Whitehouse, IEEE T-CIAIG 4(2), 2012:
  - ISMCTS searches trees of information sets.
  - SO-ISMCTS is single-observer.
  - SO-ISMCTS+POM adds partially observable moves: opponent moves are merged by their observable effect.
  - MO-ISMCTS keeps a tree per player, so opponent decisions are made from the opponent's own information set.
  — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf)
- Domain summary from the paper:
  - **LOTR: The Confrontation**: deep search is required, so ISMCTS wins because it spends its budget more efficiently.
  - **Phantom (4,4,4)**: strategy fusion is very harmful, so ISMCTS wins.
  - **Dou Di Zhu**: neither effect matters much and the information-set tree's branching factor is orders of magnitude larger, so the two methods are "on a par."
  — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf)
- Dou Di Zhu over 5000 deals × 75 games:
  - Overall win rates were 43.6% for determinized UCT, 42.3% for ISMCTS and 56.5% for cheating UCT.
  - In the 1421 deals where cheating beat determinization, ISMCTS significantly beat determinization.
  - In the 3562 deals with no difference, determinization was slightly better than ISMCTS.
  — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf)
- Budget split in LOTR:C, at 10,000 iterations in total: more iterations per determinization beat more determinizations. 40 worlds × 10,000 iterations won 73.2% (Light) and 83.0% (Dark) against 40 worlds × 250 iterations. Fewer, deeper trees are better. — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf)
- Time-based comparison in LOTR:C: at 1 s per decision, MO-ISMCTS was slightly weaker than determinized UCT. At 3 s or more it was significantly stronger. In Dou Di Zhu, SO-ISMCTS stopped improving after a certain depth, because it "spends many simulations expanding opponent decision nodes near the root." — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf)
- Belief modelling: in simplified Dou Di Zhu, a *perfect* opponent model gave only a small gain over uniform beliefs. The authors conjecture that useful inference from opponent actions is rare in many games. Poker is the exception, where it is key. — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf). This is in tension with the Skat inference gains reported by [Solinas et al. 2019](https://arxiv.org/pdf/1903.09604).
- Magic: The Gathering (Cowling, Ward & Powley, T-CIAIG 2012):
  - Full text read 2026-12-01. Simplified game: creatures and lands only, 40-card decks (17 land, 23 creatures from 1/1 to 6/6), both players using the same list. Opponents were an "expert rules" player (42.1% over 114 games against strong humans) and a "reduced rules" player (simple rules plus randomness; the expert won 63.7% against it).
  - Ensemble determinization: one UCT tree per sampled card ordering, with draws fixed lazily on first visit; root visit counts are summed over trees. Trying every possible deal in one tree was far weaker (23% vs expert, 38% vs reduced).
  - Budget split: at 10,000 total simulations, 20–100 worlds worked best; they used 40 × 250. At 100,000 the best was still 100–1,000 simulations per world, so extra budget went into more worlds. This is the opposite of the LOTR:C finding above, so the split depends on the game.
  - Rollout policy: reduced-rules (weak, stochastic) rollouts beat expert-rules (strong, deterministic) rollouts by about 10 points in every experiment. Uniform-random rollouts were "very weak".
  - Enhancements, at 10k simulations and around 1 s per move:
    - **Binary trees (BT)**: compound card-subset moves were split into one yes/no decision per card, with expensive cards first. This was the strongest enhancement and 3–5× faster (0.23 s vs 0.75 s per move). Ordering by ascending, descending or random mana cost made no significant difference.
    - **Dominated move pruning (MP)**: prune any move whose cards are a proper subset of another legal move's.
    - **"Interesting" determinizations (IR)**: up to 5% of the budget is spent at the root looking for a card ordering where passing and the expert's move give different rollout outcomes. Testing this at every leaf (IL) was about as strong but 10× slower.
    - **Negative reward for loss with discount λ = 0.99 per turn (NL)**: meant to create "urgency". It was the weakest enhancement, significant only at the 90% level.
  - Combinations (Table V, win % vs expert): none 43.9; BT+MP 50.5; all four 49.5. ANOVA found BT, MP and IR significant at 99%, as were the pairs BT:MP, BT:IR and MP:IR.
  - Scaling (Table VI, 100k simulations): BT variants reached 51–52%. **Without BT, the extra budget hurt**: none went from 43.9 to 37.3. The authors attribute this to wide nodes "chasing somewhat arbitrary decision possibilities".
  - Caveats: about 100 games per pairing (95% CI roughly ±10 points), and the round-robin results were non-transitive. Only the ANOVA-backed effects are solid. Their method was fixed, unbiased deck orderings with seats swapped, which is the same idea as duplicate pairs.
  — [EnsDetMagic.pdf](https://eprints.whiterose.ac.uk/75050/1/EnsDetMagic.pdf)
- Whitehouse's PhD thesis (2014) reports that ISMCTS outperformed PIMC search in its domains. — [Whitehouse thesis](https://etheses.whiterose.ac.uk/id/eprint/8117/1/Feb%2016%20-%20FINAL.pdf)

### Inferences

- MECCG resembles LOTR:C, which is also a Tolkien game: long-horizon planning and partially observable opponent moves (face-down cards, on-guard). That suggests MO-ISMCTS or SO-ISMCTS+POM could beat flat MC at decision budgets of seconds. However, MECCG's action sets are large, which echoes Dou Di Zhu's branching problem. Progressive widening, or restricting by policy prior, would be needed.
- Binary decomposition of compound decisions (Cowling's MTG approach) maps directly onto MECCG's many sub-decisions: choosing a company, a site, which cards, and so on. It also applies to flat MC: a factored root (action type → card → target) shares statistics for "play card X" across its targets, instead of spreading rollouts over a flat list of 1,000+ candidates.
- The MTG scaling failure without BT (37.3% at 100k vs 43.9% at 10k) is a second, independent explanation of why our PUCT did not scale at wide nodes.
- Rollouts: use a *stochastic* heuristic (ε-mix or noise), not a deterministic Heuristics 1/H2 and not uniform. Our own uniform playouts mostly end on the cycle guard (`search/rollout.ts`).
- "Interesting" worlds are mostly covered by common random numbers. A world where every candidate scores the same shifts them all equally and cannot change the ranking, so this is not worth building separately.
- Decaying reward or urgency was the weakest MTG enhancement, and our rollouts score the tournament-score difference at a horizon rather than win/loss, so it is low priority.

### Gaps

- I found no published ISMCTS results for Hearthstone or Skat with exact numbers in this session. I also did not get the MTG rollout-policy numbers from the 2009 CIG paper (Ward & Cowling).

## 3. Why AlphaZero-style PUCT with determinization may fail to beat its prior

### Takeaway

At low simulation budgets, PUCT does not guarantee policy improvement: it may never visit good actions at the root. Gumbel AlphaZero fixes this with sampling without replacement plus Sequential Halving, and provably improves the policy at as few as 2 simulations. Determinization adds strategy fusion at every in-tree opponent and own node. Splitting the budget across worlds adds shallowness. Flat MC with a fixed rollout policy is a classic *rollout/policy-improvement* operator and does not suffer from these problems.

### Cited Findings

- Danihelka, Guez, Schrittwieser & Silver (ICLR 2022):
  - AlphaZero "can fail to improve its policy network if not visiting all actions at the root."
  - Even correctly evaluated actions do not guarantee improvement at small simulation counts.
  - Gumbel AlphaZero/MuZero samples actions without replacement (the Gumbel-Top-k trick), uses Sequential Halving at the root, and builds an improved policy from completed Q-values.
  - It matches state of the art in Go, chess and Atari, and significantly improves planning with few simulations (experiments down to n=2).
  - Code is in DeepMind's mctx.
  — [ICLR 2022 poster](https://iclr.cc/virtual/2022/poster/6418); [slides](https://www.iclr.cc/media/iclr-2022/Slides/6418.pdf); [mlanthology](https://mlanthology.org/iclr/2022/danihelka2022iclr-policy)
- MiniZero's comparative study notes that more simulations can still help Gumbel planning, which suggests a trade-off at larger budgets. — [MiniZero, arXiv 2310.11305](https://arxiv.org/pdf/2310.11305)
- A Tsinghua IJCAI 2021 paper says that applying AlphaZero directly to imperfect-information games is problematic, because hidden information makes building a search tree hard. — [IJCAI 2021](https://www.ijcai.org/proceedings/2021/0470.pdf)
- SPARTA (Lerer et al., AAAI 2020): Monte Carlo rollout search on top of a blueprint provably cannot do worse than the blueprint, except for an error term that shrinks with more MC rollouts. In Hanabi, single-agent search raised SAD from 24.08 to 24.53, and SPARTA reached 24.61/25. — [AAAI 2020](https://ojs.aaai.org/index.php/AAAI/article/view/6208); [arXiv 1912.02318](https://arxiv.org/pdf/1912.02318v1.pdf)
- A thesis applying an AlphaZero/ISMCTS hybrid to the card game "Just 4 Fun" found that net plus search beat either component alone. That shows the combination can work when tree statistics are pooled over information sets. — [TU Wien thesis, Gastegger 2024](https://ac.tuwien.ac.at/files/pub/gastegger_24.pdf) (summary only)
- Stochastic MuZero (Antonoglou et al., ICLR 2022) adds learned chance nodes ("afterstates"). Sampled MuZero (Hubert et al., ICML 2021) handles large or complex action spaces by sampling a subset of actions and correcting the policy target. (not verified this session) — [Sampled MuZero arXiv 2104.06303](https://arxiv.org/abs/2104.06303)

### Inferences (diagnosis for our PUCT result)

1. **Root non-visitation and the low-budget improvement failure**: PUCT with a sharp prior concentrates its visits, so search mostly replays the prior. This is consistent with "never beat the raw policy" and is exactly what Danihelka et al. describe. **Try Gumbel root selection (Gumbel-Top-k + Sequential Halving + completed-Q policy) first**; it is cheap and CPU-friendly.
2. **Value-function bottleneck**: AlphaZero's leaf evaluation is the value network. If it is worse than an MC rollout estimate, the tree only propagates its errors. Flat MC uses real game outcomes. Test this by replacing net leaf values with one or more rollouts, or a mix (λ), and see whether PUCT starts to scale.
3. **Strategy fusion inside the tree**: per-world trees let both players' deeper moves condition on the sampled hidden cards. Opponent nodes become clairvoyant (non-locality), and our own nodes fuse. Flat MC confines that to a cheap policy. Use ISMCTS-style sharing (one tree keyed by information set), or keep the tree only one ply deep at our decision with rollouts beyond.
4. **Budget splitting**: 16 worlds × n simulations gives shallow trees with very noisy statistics. Cowling found that fewer, deeper trees, or a single ISMCTS tree, do better.
5. **Chance nodes**: dice must be explicit chance nodes, or sampled per simulation. Treating a sampled roll as deterministic within a tree causes over-optimism, which is the same kind of problem as strategy fusion.
6. The hang at 16 worlds is likely an engineering issue (memory, worker sync), not an algorithmic one, but it ruled out testing the scaling regime.

### Gaps

- I found no published paper that specifically reports "determinized PUCT fails to beat its prior" in a CCG. The diagnosis above is inference from the Gumbel and ISMCTS literature.

## 4. Game-theoretic methods (CFR family, ReBeL, Student of Games, DeepStack/Pluribus, Obscuro, R-NaD)

### Takeaway

These methods are sound: they converge to equilibrium and handle non-locality. But they need either enumerable public belief states (poker-sized private state) or very large self-play training (DeepNash). The newest result, Obscuro (2025), shows that real-time sound subgame solving can run on consumer hardware in a huge game, given a strong evaluator. For a MECCG-sized hidden state (a deck of about 40+ cards, a hand, sideboard, and face-down sites), full PBS methods are impractical. Knowledge-limited subgame solving is the most relevant idea to watch.

### Cited Findings

- ReBeL (Brown et al., NeurIPS 2020): RL plus search over public belief states that "provably converges to a Nash equilibrium in any two-player zero-sum game." It reduces to an AlphaZero-like algorithm in perfect-information games and is superhuman at heads-up no-limit hold'em. The abstract does not state limits on PBS size. — [arXiv 2007.13544](https://arxiv.org/abs/2007.13544)
- Student of Games (Schmid et al., Science Advances 2023):
  - Unifies guided search, self-play learning and game-theoretic reasoning through growing-tree CFR (GT-CFR), an anytime local search that grows the subgame non-uniformly toward relevant states.
  - Proven sound.
  - Beats the strongest openly available HUNL agent and the state-of-the-art Scotland Yard agent, and is strong in chess and Go.
  — [arXiv 2112.03178](https://arxiv.org/pdf/2112.03178); [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10651118)
- Schmid's thesis "Search in Imperfect Information Games" (2021) surveys why traditional search fails in imperfect-information games and what makes search sound. — [arXiv 2111.05884](https://arxiv.org/pdf/2111.05884)
- Obscuro (Zhang & Sandholm, arXiv 2025 / ICLR 2026):
  - First superhuman AI for Fog-of-War chess, which they call the largest turn-based zero-sum game with superhuman play.
  - Pairs a Stockfish evaluation with new imperfect-information search, using knowledge-limited subgame solving and nested re-solving with no precomputed blueprint.
  - Runs real-time on consumer hardware.
  - Beat the top-rated chess.com FoW player 16-4 (per CMU lecture slides and Wikipedia).
  — [arXiv 2506.01242](https://arxiv.org/pdf/2506.01242); [CMU lecture](https://www.cs.cmu.edu/~sandholm/cs15-888F25/Lecture_13_KLUSS_fow-chess.pdf); [ICLR 2026](https://proceedings.iclr.cc/paper_files/paper/2026/hash/9705eec26e511d7844a591ce10c33a3f-Abstract-Conference.html)
- Subgame solving without common knowledge (KLUSS; Zhang & Sandholm 2021) is the foundation of the knowledge-limited approach. — [arXiv 2106.06068](https://arxiv.org/pdf/2106.06068)
- DeepNash (Perolat et al., Science 2022):
  - Stratego, with an estimated 10^535 nodes. DeepMind judged tree search "not sufficiently scalable."
  - Uses model-free R-NaD self-play that converges to an approximate Nash equilibrium rather than cycling, with no search and no explicit modelling of the opponent's private state.
  - Reached all-time top-3 on Gravon.
  - Training is large-scale (DeepMind compute).
  — [arXiv 2206.15378](https://www.arxiv.org/abs/2206.15378); [DeepMind blog](https://deepmind.google/discover/blog/mastering-stratego-the-classic-game-of-imperfect-information/)
- DeepStack (Moravčík et al., Science 2017) and Pluribus (Brown & Sandholm, Science 2019) rely on poker's small private state (2 hole cards, 1326 combinations) for range-based belief representations. Pluribus's blueprint reportedly cost on the order of $150 of cloud compute. (not verified this session) — [DeepStack arXiv 1701.01724](https://arxiv.org/abs/1701.01724)

### Inferences

- **Practicality for MECCG with dozens of CPU cores**:
  - CFR, ReBeL and SoG: low. Belief states over hidden decks and hands are combinatorially large, and value nets over PBSs need GPU training at scale.
  - R-NaD: possible in principle without search, but it needs massive self-play. It is also a learning recipe, and our AI policy only allows learning from outcomes; R-NaD is self-play RL from outcomes, so it is technically allowed but compute-heavy.
  - Obscuro-style KLUSS: the most transferable idea (sound-ish search over a limited set of sampled states, with a heuristic evaluator), but it is complex to implement.
- These methods mainly buy *unexploitability*. Against human opponents, who are the real benchmark, the practical gains of exploitative MC methods may dominate.

### Gaps

- No public CCG agent (MTG, Hearthstone, LoR) uses CFR, ReBeL or SoG as far as I found. The compute figures for SoG and DeepNash were not retrieved.

## 5. Improving flat Monte Carlo (and recent results)

### Takeaway

The best-evidenced, CPU-friendly levers are:

- **Sequential Halving / Gumbel-style root allocation** instead of uniform or UCB allocation, for simple-regret at a fixed budget.
- **Belief-weighted world sampling** from an inference model.
- **Better rollout policies**, with care: speed versus quality.
- **Truncated rollouts with an evaluator**.
- **Action abstraction and macro-actions** with widening for large action sets.
- **Deeper reasoning before resolving perfect information** (EPIMC, or an ISMCTS layer) where fusion matters.

### Cited Findings

- Sequential Halving minimizes simple regret at a fixed budget. It is the root operator in Gumbel MuZero, which significantly improves performance at low simulation counts. — [Danihelka et al. 2022](https://iclr.cc/virtual/2022/poster/6418)
- Rollout search over a fixed blueprint is guaranteed not to be worse than the blueprint, up to MC error (SPARTA). This makes flat MC a principled policy-improvement step. — [Lerer et al. 2020](https://ojs.aaai.org/index.php/AAAI/article/view/6208)
- Inference-based world sampling gives a substantial gain for PIMC in Skat. — [Solinas et al. 2019](https://arxiv.org/pdf/1903.09604)
- Counterpoint: a perfect opponent model gave only a small gain in simplified Dou Di Zhu. — [Cowling et al. 2012](https://eprints.whiterose.ac.uk/75048/1/CowlingPowleyWhitehouse2012.pdf)
- Rollout sophistication and decaying reward ("urgency") helped in MTG ensemble determinization. — [Cowling, Ward & Powley 2012](https://eprints.whiterose.ac.uk/75050/1/EnsDetMagic.pdf)
- Learned Belief Search (Hu et al. 2021) replaces exact belief tracking with a learned belief model to make SPARTA-style search scale in Hanabi. — [arXiv 2106.09086](https://arxiv.org/pdf/2106.09086v1.pdf)
- EPIMC: postponing perfect-information resolution to depth d reduces fusion, and helps most where fusion is strong (CoG 2024). — [arXiv 2408.02380](https://arxiv.org/pdf/2408.02380)
- Recent sound-search results run on modest hardware: Obscuro (2025/2026). — [arXiv 2506.01242](https://arxiv.org/pdf/2506.01242)

### Inferences (concrete recommendations, ordered by cost and benefit)

1. **Sequential Halving at the root of flat MC.** Prune the bottom half of actions each round and spend rollouts on contenders. Optionally seed the candidate set with the top-k from the policy net, Gumbel-style. This is near-zero cost and fits our parallel rollout pool.
2. **Common random numbers across actions.** Use the same sampled worlds and dice seeds for every candidate action, to reduce variance in action comparisons. This is a standard variance-reduction technique. I found no card-game paper in this session that quantifies it.
3. **Belief-weighted determinization.** Weight or resample worlds by the likelihood of the opponent's observed actions under a policy model trained on human games, as in Solinas/Rebstock. The likelihood model must be trained only on recorded human data, per project policy.
4. **Rollout policy trade-off.** Since strength scales with the number of rollouts, a better but slower rollout policy is only worth it if it beats the same CPU time spent on more cheap rollouts. Measure head-to-head at *equal wall-clock*.
5. **Truncated rollouts plus an evaluator.** Cut off at end of turn or after N turns and score with a heuristic or value function. This only helps if the evaluator is more accurate per CPU-second than the remaining rollout. Our PUCT failure suggests the value net may not yet be good enough, so validate it first, for example by comparing its predictions with rollout outcomes.
6. **Macro-actions and decomposition** of MECCG's multi-step turn: treat "company plan" or "site selection" as top-level choices, as in Cowling's binary decomposition for MTG. Use progressive widening by prior for large action sets.
7. **If moving to tree search**: one shared ISMCTS tree (SO-ISMCTS+POM or MO-ISMCTS), Gumbel root selection, rollout or mixed leaf values, and explicit chance sampling per iteration. Expect it to pay off only at budgets of seconds per decision, as in LOTR:C, where it overtook determinized UCT at 3 s or more.

### Gaps

- I found no 2023–2026 paper reporting search for a large CCG (MTG, Hearthstone, LoR, Duelyst) with head-to-head numbers. The search hit a Duelyst II paper reference but it was not fetched.
- I found no quantitative study comparing rollout-policy quality and speed at equal wall-clock in a CCG.
- I did not verify Stochastic MuZero, Sampled MuZero, Pluribus or DeepStack details.
