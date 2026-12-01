# Learning methods for strong AI in imperfect-information / stochastic card games (for MECCG expert iteration)

Scope: expert iteration (ExIt), distilling search into networks, Deep Monte-Carlo vs actor-critic, value learning for rollout truncation, self-play pitfalls, combining human data with RL. Research date: 2026-12-01. About 18 tool calls; the sources are mostly primary papers (arXiv/ar5iv full text where noted). Some systems on the requested list (Hanabi, Bridge, Skat, Big Two, DouZero+, ReBeL/Student of Games, CDPR Gwent) could not be verified in this budget and are listed under Gaps.

## Q1. Expert Iteration (Anthony, Tian, Barber 2017): target formation and how the apprentice improves the expert

### Takeaway

ExIt works best with **cost-sensitive soft targets** (the search's visit distribution, "tree-policy targets"), **online dataset aggregation** (keep all or most past expert data), and a staged upgrade of the expert: vanilla MCTS, then the apprentice policy as a search prior, then policy plus a value head. A value net trained on *apprentice* rollouts (cheap) instead of *expert* rollouts (expensive) was enough to give a large gain. The original work ran on modest hardware (single machine, GPU-bound), so the recipe is plausible on a small budget. It was demonstrated only on a perfect-information deterministic game (Hex).

### Cited Findings

- ExIt "separates planning from generalisation": tree search plans and a deep net generalises those plans; "tree search is improved by using the neural network policy to guide search." It outperforms REINFORCE at training a Hex network, and the final agent, trained from scratch, defeats MoHex 1.0 (the most recent publicly released Olympiad champion). NeurIPS 2017 — [arXiv 1705.08439](https://arxiv.org/abs/1705.08439)
- **Chosen-action targets (CAT)** minimise −log π(a*|s) on the move MCTS picked. **Tree-policy targets (TPT)** use the MCTS visit distribution n(s,a)/n(s). "Unlike CAT, TPT is cost-sensitive: when MCTS is less certain between two moves (because they are of similar strength), TPT penalises misclassifications less severely." — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- On 100,000 MCTS moves, CAT and TPT had near-identical prediction error (top-1 error 47.0% vs 47.7%; top-3 65.4% vs 65.7%), yet "the TPT network is 50 ± 13 Elo stronger than the CAT network." Agreement with the expert's chosen move is therefore a poor proxy for strength. — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- Apprentice as **search prior** (N-MCTS: a UCT bonus w_a·π̂(a|s)/(n(s,a)+1), with the softmax temperature of the policy tuned as a hyperparameter): the policy-guided MCTS beat baseline MCTS in **97%** of games despite a 2× slowdown per search. Doubling vanilla MCTS iterations gave only 56%. — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- Apprentice as **value estimator**: the authors note that training a value function from expert Monte-Carlo estimates "without severe overfitting requires more than 10^5 independent samples", which was "well beyond our computation resources". Instead they approximated V^π* with the *apprentice's* value V^π̂, whose MC estimates are cheap. They trained a multitask policy+value network (binary-outcome log-loss for V plus the TPT loss) and, at leaf expansion, used a weighted average of the network value and the rollout value. — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- Value+policy ExIt "significantly outperforms" policy-only ExIt. They first ran policy-only until the dataset reached ~550k positions, then labelled those positions with apprentice MC values and continued for ~7.4M more expert move choices. "Later apprentices comfortably outperform experts from earlier in training." — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- **Online vs batch:** batch ExIt (3 iterations × 243,000 moves, retraining from scratch each time) was clearly beaten by online ExIt. Online ExIt aggregates datasets (D = ∪ D_j, as in DAgger); "removing the expert improvement step from online ExIt reduces it to DAGGER." Keeping an exponentially growing dataset (+10% per iteration) was marginally stronger than a 243k most-recent buffer: "retaining a larger dataset is useful." — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- Stability: "ExIt also shows no sign of instability... little variation in the performance between each training run. Separating the tree search from the generalisation has ensured that plans don't overfit to a current opponent, because the tree search considers multiple possible responses." — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- Practical details: 10,000 MCTS iterations per move (1,000 for initial data generation, for diversity). Warm-starting proceeds from a vanilla-MCTS expert to policy-only to policy+value ("not essential... but they save substantially on computation early in training"). The authors reinitialised weights and used early stopping at each iteration. There was **no** AlphaGo-Zero-style gating ("prohibitively expensive... we didn't find them to be necessary"). Positions were sampled as independent samples, one per game, not all positions from each game. AlphaGo Zero used "approximately 100,000 times more computation." — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- Final strength: ExIt (10k iterations) won 75.3% vs MoHex at 10k iterations, 59.3% vs MoHex at 100k, and 55.6% vs MoHex at 4 s/move. — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- An imperfect-information instance exists: **ExIt-OOS** replaces MCTS with Online Outcome Sampling (Lisý et al. 2015) as the expert. — [arXiv 1808.10120](https://arxiv.org/pdf/1808.10120.pdf) (only the abstract-level claim was verified)

### Inferences

- For MECCG, flat-MC per-action estimates (mean return and visit/rollout counts per root action) are the natural analogue of TPT. Train the apprentice on a soft distribution derived from them, not on argmax.
- The 97% vs 56% result is the key mechanism. Plugging even an imperfect apprentice into the expert as a prior or rollout policy can beat doubling the rollout count. In flat MC the cheapest integration points are (a) the rollout policy (replacing random or heuristic rollouts) and (b) root action pruning/progressive widening by the policy prior. (c) Value-cutoff truncation of rollouts is the third option and gave the largest gain in Hex once there was enough data.
- The PUCT failure noted in the context fits this paper's experience: they tuned the prior's temperature, kept rollouts while adding the network, and used the value net blended with rollouts rather than alone. A "pure AlphaZero" (prior only, value only, no rollouts) is a different and harder design point.
- Online aggregation with a large replay set, no gating, and fresh retraining each iteration is the low-compute recipe. It matches a CPU budget better than AlphaZero's continuous pipeline.

### Gaps

- Results are on Hex (perfect information, deterministic). No source in this budget reported ExIt with flat-MC experts in stochastic, hidden-information card games, apart from ExIt-OOS, whose details were not read.
- Exact hardware for the Hex runs was not extracted beyond "for our experts, the GPU is the bottleneck."

## Q2. Distilling Monte-Carlo search into networks: soft value targets vs chosen actions

### Takeaway

Direct evidence (ExIt) favours soft, cost-sensitive targets over chosen actions: +50 Elo at identical top-1 accuracy. Q-value or KL distillation from a teacher's per-action values is an established technique. Suphx shows a *runtime* variant: fine-tuning the policy on rollouts sampled from the current hidden-state distribution gave 66% vs the non-adapted policy.

### Cited Findings

- TPT vs CAT: +50 ± 13 Elo for TPT at equal prediction error (Hex). — [arXiv 1705.08439 (PDF)](https://arxiv.org/pdf/1705.08439)
- In a policy-distillation setting, the student predicts Q-values and is trained to minimise KL between its predicted Q-values and the teacher's Q-values for each action. — [arXiv 2009.14180, "Learning to Play against Any Mixture of Opponents"](https://arxiv.org/pdf/2009.14180) (search-snippet level)
- Suphx's **parametric Monte-Carlo policy adaptation (pMCPA)**: at the start of each round, the agent samples hidden tiles, rolls out with the offline policy, and fine-tunes on the rollouts before playing. The adapted agent won **66%** of games vs its non-adapted version. It was not used on Tenhou because of time limits. — [Suphx, arXiv 2003.13590 (ar5iv)](https://ar5iv.labs.arxiv.org/html/2003.13590)
- piKL formulates search output as a policy ∝ anchor-policy × exp(Q/λ), a soft distribution over Q-values regularised toward a reference policy. — [piKL, arXiv 2112.07544](https://arxiv.org/pdf/2112.07544); [DipLLM summary of update, arXiv 2506.09655](https://arxiv.org/pdf/2506.09655)
- DouZero illustrates the value-only alternative: its network outputs Q(s,a) with the *action encoded as input*, trained by MSE to Monte-Carlo returns, and acts by argmax with no search at test time. — [DouZero ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)

### Inferences

- Suggested target for MECCG ExIt: π_target(a) ∝ softmax(Q̂_MC(a)/τ), optionally mixed with a visit-count distribution if rollouts are allocated adaptively. Also train a Q(s,a) head directly on per-action MC means, DouZero-style, with the action as an input feature. MECCG's variable, structured action space ("play card X on character Y") favours action-as-input scoring over a fixed softmax head.
- Because flat-MC Q estimates are noisy for low-rollout actions, weight the loss per action by rollout count, or shrink Q toward the mean. This is an inference; no source tested it.
- Under the human-teacher-only rule, distilling MC-search targets is self-play RL, not imitation of an AI agent. The search's targets come from game outcomes of rollouts, which matches the ExIt framing. The policy that *generates rollouts*, however, should not be cloned as an imitation target.

### Gaps

- No controlled card-game study was found comparing Q-softmax targets, visit-count targets and chosen-action targets for *flat* MC (as opposed to MCTS).
- The Rusu et al. 2016 "Policy Distillation" paper and the Hinton-style temperature literature were not fetched.

## Q3. Successful card-game / imperfect-information AIs: method, compute, what made it work

### Takeaway

The successful systems split into four groups:

- **Search-free RL, trained from scratch or after a supervised warm start, with clever credit assignment:** DouZero, Suphx, PerfectDou, Metamon, ByteRL.
- **Game-theoretic RL:** DeepNash (R-NaD), JueJong (ACH).
- **Search-based competition bots:** early LOCM, MTG determinized MCTS, Hearthstone MCTS.
- **Search on top of learned nets (2026):** this recovers a large margin in a CCG (LOCM). Unsound determinization-style search with policy+value nets beat the search-free champion.

### Cited Findings

**DouZero (Dou Dizhu, Kuaishou, ICML 2021)**

- Deep Monte-Carlo (DMC): parallel actors with ε-greedy (ε=0.01), γ=1, and MSE regression of Q(s,a) to full-episode MC returns. Actions are encoded as a 4×15 card matrix concatenated with the state, an LSTM covers the last 15 moves, and the head is 6×512 MLP layers. — [DouZero ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)
- Compute: **one server, 48 CPU cores + four 1080Ti GPUs** (45 actors, 1 learner GPU). It beat heuristic rules and CQN in half a day, internal supervised agents in two days, and DeltaDou in ten days. The authors contrast this with poker systems that need "thousands of CPUs." — [arXiv 2106.06135](https://arxiv.org/pdf/2106.06135); [ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)
- Results: 0.586 win rate (WP) vs DeltaDou without search. It ranked #1 of 344 bots on Botzone. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135); [arXiv abstract](https://arxiv.org/abs/2106.06135)
- A supervised baseline trained on 226,230 human expert matches (~50M samples) reached ~84% validation accuracy. DouZero's agreement with human moves rose then *fell* after ~5 days while strength kept rising. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)
- In DouZero's own ablations, the TD (SARSA) variant showed no clear benefit and the **actor-critic variant failed**. The repo notes that CPU-only training is possible. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135); [GitHub kwai/DouZero](https://github.com/kwai/DouZero)

**PerfectDou (NeurIPS 2022)**

- PPO+GAE self-play with **perfect-information distillation**: the critic sees global (hidden) information, while the policy uses only observable information. It used 2.5e9 training samples, vs ~1e10 for DouZero. The reported cluster was 880 CPU cores + 8 GPUs (via the ResearchGate copy; not verified in the primary PDF). — [PerfectDou NeurIPS PDF](https://proceedings.neurips.cc/paper_files/paper/2022/file/e26f31de8b13ec569bf507e6ae2cd952-Paper-Conference.pdf); [ResearchGate](https://www.researchgate.net/publication/359614579_PerfectDou_Dominating_DouDizhu_with_Perfect_Information_Distillation)

**Suphx (Mahjong, Microsoft, 2020)**

- The pipeline is supervised learning on top-human Tenhou logs (discard model 15M samples at 76.7% accuracy; Riichi 5M; Chow 10M; Pong 10M; Kong 4M), then self-play policy gradient with importance sampling and entropy regularisation. — [ar5iv 2003.13590](https://ar5iv.labs.arxiv.org/html/2003.13590)
- **Global reward predictor**: a 2-layer GRU predicts final game reward from round-level features. The per-round reward is the change in that prediction, which gives credit assignment across a multi-round game. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2003.13590)
- **Oracle guiding**: the agent is first trained with perfect information, then privileged features are dropped via Bernoulli dropout decaying 1→0. After that it trains at a lower learning rate and rejects samples with large importance weights. Ablation ordering: SL < RL-basic < +global reward (RL-1) < +oracle guiding (RL-2). — [ar5iv](https://ar5iv.labs.arxiv.org/html/2003.13590)
- Compute: **44 GPUs per RL agent** (4 Titan XP for the parameter server, 40 K80 for self-play), ~2 days, 1.5M games. Evaluation took 20 K80s for 2 days. Result: 10 dan record and 8.74 stable dan over 5,000 games, rated above 99.99% of ranked humans. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2003.13590); [arXiv abstract](https://arxiv.org/abs/2003.13590)

**JueJong (1-v-1 Mahjong, ICLR 2022)**

- Actor-Critic Hedge (ACH), a Hedge-based actor-critic for imperfect-information games. JueJong beat a human champion. ACH is reported to outperform PPO, RPG and NeuRD in 1-v-1 Mahjong. — [ICLR 2022 slides](https://iclr.cc/media/iclr-2022/Slides/6627.pdf); [Lacuna summary](https://lacuna.tiptreesystems.com/work/actor-critic-policy-optimization-in-a-large-scale-imperfect-information-game/wrk_2c9de3d1e44d8e64746fcccb0467fb2b) (secondary)

**Metamon (Pokémon Showdown, UT Austin, RLC 2025)**

- Spectator replays were reconstructed into first-person trajectories: ~475k battles to start, later ~3.5M trajectories. Transformers of 15M/50M/200M params were trained by BC, then offline RL (AMAGO actor-critic), then iterative offline fine-tuning on self-generated data. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2); [RLJ paper](https://rlj.cs.umass.edu/2025/papers/RLJ_RLC_2025_340.pdf)
- "RL updates significantly outperformed pure-BC Transformers." Differences between RL variants were small. The biggest later gains came from high-variety synthetic self-play data. **Self-play against itself did not consistently transfer to humans.** A two-hot value classification critic with binary-filtered BC gave the best results. Rewards were mostly binary win/loss with light shaping, γ=0.999. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2)
- Ladder: top-decile active players; peak #31 global in Gen1OU (GXE 79.9%). The project itself claims a later #1 ladder spot (unverified). A 2026 follow-up reports 4M human demos plus 18M synthetic battles. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2); [metamon repo mirror](https://zhuloong.duckdns.org/UT-Austin-RPL/metamon); [arXiv 2603.15563](https://arxiv.org/pdf/2603.15563)
- Compute was not extracted (it is in Appendix E, unread).

**Legends of Code and Magic (LOCM, CCG competition 2018–2022)**

- Early winners were mostly search (flat MC, MCTS, minimax) with handmade heuristics. The last (2022) edition was dominated by neural nets. **ByteRL** was "the only agent that used end-to-end training and won this competition by a large margin," and it plays without search. — [Tales of Tribute / LOCM summary arXiv 2305.08234](https://arxiv.org/pdf/2305.08234); [Summarizing Strategy Card Game AI Competition, arXiv 2305.11814](https://arxiv.org/abs/2305.11814)
- ByteRL is described as state-of-the-art in LOCM and Hearthstone (beat a top-10 Chinese Hearthstone player), yet "highly exploitable" in LOCM. — [Haluska & Schmid 2024, arXiv 2404.16689](https://arxiv.org/abs/2404.16689)
- 2026: an agent starting from imitation of the runner-up's policy, with a policy+value network and **unsound search over sampled opponent decks** (worlds sampled from a prior, not exact belief states), won **51.35%** of 10,000 pre-registered games vs ByteRL (95% CI 50.37–52.33). The same agent *without* search scored 26.8%, so search added +24.6 points. Search configurations also resisted a best-response attack better than ByteRL. Single-author preprint, not peer reviewed. — [arXiv 2609.06816 (Sept 2026)](https://arxiv.org/abs/2609.06816)

**Magic: The Gathering / Hearthstone**

- Cowling, Ward & Powley (IEEE TCIAIG 2012): ensemble determinization in MCTS for MTG. Hidden information is sampled into several perfect-information "determinizations," each searched, and the results combined. — [ResearchGate](https://www.researchgate.net/publication/260583921_Ensemble_Determinization_in_Monte_Carlo_Tree_Search_for_the_Imperfect_Information_Card_Game_Magic_The_Gathering); [CCG taxonomy arXiv 2410.06299](https://arxiv.org/pdf/2410.06299)
- Hearthstone: MCTS+supervised-learning hybrids and evolutionary-tuned agents are common competition approaches. An evolutionary-algorithm agent beat MCTS agents in one competition (MCTS entry placed 3rd at 72.5%). — [arXiv 1808.04794](https://arxiv.org/html/1808.04794.pdf); [arXiv 2410.19681](https://arxiv.org/html/2410.19681); [The Many AI Challenges of Hearthstone, arXiv 1907.06562](https://arxiv.org/pdf/1907.06562)

**Gwent**

- No official CD Projekt RL research was found. There are only fan projects, e.g. Dueling Double DQN with a curriculum from random/heuristic opponents to snapshot self-play. — [github osniini/gwent-ai](https://github.com/osniini/gwent-ai)

**Stratego (DeepNash, DeepMind 2022)**

- Model-free R-NaD (Regularised Nash Dynamics) with a 4-head network (value, deployment, piece selection, movement) and no search. It won 42/50 games on Gravon (2022) without topping the site, and went 19–9 vs humans at the 2023 World Championship demo. — [arXiv 2206.15378](https://arxiv.org/pdf/2206.15378); [arXiv 2511.07312](https://arxiv.org/pdf/2511.07312)

### Inferences

- The closest analogues to MECCG are LOCM, Hearthstone, MTG and Pokémon: two-player games with hidden decks, chance, and long multi-decision turns. In these, (1) determinized search is the competitive baseline, (2) pure search-free nets can overtake it only with large training (ByteRL), yet stay exploitable, and (3) search *on top of* a learned policy/value net beats the search-free champion by a wide margin (2609.06816). This supports keeping flat MC as the expert and using the network to make each rollout/world smarter, not replacing the search.
- DouZero is the only flagship result on a near-CPU budget (48 cores; GPUs mostly for 45 actor inference + 1 learner). With small MLPs, CPU inference is viable. Its action-as-input Q-network is directly applicable to MECCG's variable action sets.
- Two cheap privileged-information tricks transfer straight to self-play from a simulator with full state: PerfectDou's privileged critic and Suphx's oracle guiding. For flat MC, the analogue is a value net trained with **perfect-information inputs** for use inside determinized rollouts. Determinized worlds are perfect-information by construction, so such a value net is the natural rollout-truncation evaluator.

### Gaps

- Not verified in this budget: DouZero+ (opponent modelling/coach), Hanabi (SAD, OBL, SPARTA), Bridge (NooK, BridgeBot), Skat (Buro/Sturtevant work), Big Two, PokéChamp (LLM+minimax), ReBeL and Student of Games (Science 2023), MTG Forge AI internals, Hearthstone AI competition winners by year, ByteRL architecture and compute, DeepNash compute.
- JueJong compute and PerfectDou compute were only obtained from secondary or unverified sources.

## Q4. Deep Monte-Carlo vs actor-critic (PPO/IMPALA) vs Q-learning in long-horizon sparse-reward card games; credit assignment

### Takeaway

Where sparse terminal rewards and huge, variable action sets coexist, plain MC returns with action-conditioned Q-networks (DouZero) were more robust than DQN and A3C. PPO with a privileged critic (PerfectDou) was more sample-efficient (about 4× fewer samples) but needs more infrastructure. Suphx solved multi-round credit assignment with a learned global-reward predictor rather than raw γ.

### Cited Findings

- DouZero rationale: DQN's max operator gives overestimation bias that grows with action-space size and was unstable or divergent. MC avoids bootstrapping bias. A3C-style policy gradients cannot exploit action features to generalise to unseen actions. Sparse episodic rewards suit MC, and convergence is argued not to be tied to episode length. MC's high variance is acknowledged but judged outweighed by scalability. — [DouZero ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)
- DouZero's own TD (SARSA) variant gave no clear benefit and its actor-critic variant failed. — [DouZero ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)
- PerfectDou (PPO+GAE, privileged critic) used 2.5e9 samples vs DouZero's ~1e10. — [PerfectDou NeurIPS 2022](https://proceedings.neurips.cc/paper_files/paper/2022/file/e26f31de8b13ec569bf507e6ae2cd952-Paper-Conference.pdf)
- Suphx's global reward predictor converts a game-level outcome into per-round rewards (Δ predicted final reward), and improved over RL-basic. — [Suphx ar5iv](https://ar5iv.labs.arxiv.org/html/2003.13590)
- Metamon trains multiple discount horizons in parallel, evaluates with γ=0.999, and uses two-hot value classification. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2)
- ACH (Hedge-based actor-critic) beat PPO, RPG and NeuRD in 1-v-1 Mahjong. — [ICLR 2022 slides](https://iclr.cc/media/iclr-2022/Slides/6627.pdf) (comparison via secondary [Lacuna summary](https://lacuna.tiptreesystems.com/work/actor-critic-policy-optimization-in-a-large-scale-imperfect-information-game/wrk_2c9de3d1e44d8e64746fcccb0467fb2b))

### Inferences

- For MECCG on CPU, DMC-style Q(s,a) regression to final game outcome is the lowest-risk RL learner and dovetails with ExIt. The flat-MC expert already produces per-action MC returns, which are lower-variance labels than single-episode returns. Labelling with the expert's root Q-estimates (many rollouts per decision) is effectively DMC with built-in variance reduction.
- Long MECCG games (many turns, many sub-decisions) make the Suphx idea attractive. A learned win-probability predictor evaluated at turn boundaries yields Δ-win-prob shaped rewards and serves as the rollout-truncation value. That is one network with two uses.

### Gaps

- No source directly benchmarked IMPALA on a CCG.
- No source quantified how DMC variance scales with game length beyond DouZero's qualitative claim.

## Q5. Value-function learning from outcomes (for rollout truncation): sample efficiency

### Takeaway

Value nets overfit easily when trained on correlated positions from few games. Use one (or a few) sampled positions per game, plenty of independent games, cheap labels, a shared trunk with the policy head, and blending with rollouts at first rather than replacing them.

### Cited Findings

- Training a value function from expert MC estimates without severe overfitting "requires more than 10^5 independent samples". ExIt sampled positions as independent samples (not every position per game) and used the cheaper apprentice's MC estimates as labels. — [ExIt PDF](https://arxiv.org/pdf/1705.08439)
- A multitask policy+value network "accelerate[s] the tree search and regularise[s] value prediction"; binary cross-entropy (KL) loss on the outcome z. — [ExIt PDF](https://arxiv.org/pdf/1705.08439)
- The value estimate at expanded leaves was blended with rollout estimates (as in AlphaGo), not substituted. — [ExIt PDF](https://arxiv.org/pdf/1705.08439)
- The value head was only added after the dataset reached ~550k positions. — [ExIt PDF](https://arxiv.org/pdf/1705.08439)
- Two-hot classification value heads were the best critic in Metamon. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2)
- Privileged (perfect-information) critics improve learning in imperfect-information card games. — [PerfectDou](https://proceedings.neurips.cc/paper_files/paper/2022/file/e26f31de8b13ec569bf507e6ae2cd952-Paper-Conference.pdf); [Suphx oracle guiding](https://ar5iv.labs.arxiv.org/html/2003.13590)

### Inferences

- For truncated flat-MC rollouts in MECCG, use a hybrid. Roll out k plies or to the end of the current turn with the (apprentice) rollout policy, then evaluate with V(s). Start with a mixing weight such as λ·V + (1−λ)·full-rollout and tune λ by head-to-head win rate. Since rollouts operate in a determinized world, V can take full-state inputs.
- To check sample needs, run a learning curve: hold out games and measure value log-loss vs number of training games. Expect to need on the order of 10^5 independent positions (ExIt's figure) before a value cutoff helps.

### Gaps

- No card-game-specific study of truncated-rollout depth vs value-net accuracy was found.

## Q6. Pitfalls: self-play collapse, overfitting to one opponent, non-transitivity, forgetting; remedies

### Takeaway

Search-free self-play agents in CCGs can be strong yet highly exploitable (ByteRL). Self-play improvements may not transfer to other opponents (Metamon). League training and opponent pools (AlphaStar) are the heavy-compute remedy. ExIt argues that search in the expert itself guards against overfitting to the current opponent, and the 2026 LOCM work found search made agents *less* exploitable.

### Cited Findings

- ByteRL, the LOCM and Hearthstone SOTA, is "highly exploitable" in LOCM. — [arXiv 2404.16689](https://arxiv.org/abs/2404.16689)
- Metamon: self-play against a realistic replay set improved play against itself but "did not translate consistently to human opponents"; high-*variety* synthetic data was what helped. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2)
- ExIt: "plans don't overfit to a current opponent, because the tree search considers multiple possible responses." — [ExIt PDF](https://arxiv.org/pdf/1705.08439)
- Search-augmented LOCM agents resisted a replicated best-response attack better than ByteRL at every iteration. — [arXiv 2609.06816](https://arxiv.org/abs/2609.06816)
- AlphaStar league: main agents train against the whole pool via prioritised fictitious self-play (PFSP); league exploiters target pool weaknesses (and are reset); main exploiters target main agents. Reported diminishing returns beyond ~200 agents. Exploiters find counters ever more slowly as training proceeds. — [Self-play survey arXiv 2408.01072](https://arxiv.org/pdf/2408.01072); [Minimax Exploiter arXiv 2311.17190](https://arxiv.org/pdf/2311.17190)
- DeepNash used R-NaD (regularised Nash dynamics) to converge toward equilibrium rather than cycle. — [arXiv 2206.15378](https://arxiv.org/pdf/2206.15378)
- ExIt's online dataset aggregation (the exponentially growing dataset beat a recent-only buffer) also acts against forgetting. — [ExIt PDF](https://arxiv.org/pdf/1705.08439)

### Inferences

- For MECCG: (1) gate every generation by head-to-head win rate vs a *fixed panel* (flat-MC baseline, heuristic, previous champions), not only vs the previous generation. (2) Keep a growing aggregated dataset across ExIt iterations. (3) Periodically train a cheap exploiter (e.g. RL fine-tune vs the frozen champion) to measure exploitability. (4) Keep search in the deployed agent; the evidence says search-free nets are exploitable.

### Gaps

- AlphaStar compute figures came from a garbled secondary extraction (claimed ~44 days on large CPU/GPU fleets) and should be checked against the original Nature 2019 paper.

## Q7. Combining human data with RL: KL regularisation to a human policy, human data as initialisation

### Takeaway

Human data is commonly used (a) as a supervised warm start (Suphx, Metamon, AlphaGo lineage) and (b) as a KL anchor during search and RL (piKL, Diplodocus/Cicero lineage). In Diplomacy, initialisation alone drifted away from human-compatible play. In two-player zero-sum games, whether the anchor helps win rate (vs only human-likeness) is less established.

### Cited Findings

- piKL (ICML 2022): search with a KL penalty toward a human imitation policy. It was tested in chess, Go and no-press Diplomacy, where settings were found that keep human-prediction accuracy while scoring much higher than the anchor. — [arXiv 2112.07544](https://arxiv.org/pdf/2112.07544)
- Diplodocus (ICLR 2023): DiL-piKL plus RL-DiL-piKL self-play regularised toward a human-imitation policy. Two Diplodocus agents placed 1st and 3rd by Elo in a 200-game tournament with 62 humans. "Simply initializing self-play from an imitation policy still yields policies that deviate from human-compatible equilibria." — [arXiv 2210.05492](https://arxiv.org/pdf/2210.05492); [ICLR page](https://iclr.cc/virtual/2023/poster/11320)
- Suphx: supervised training on top-human logs, then self-play RL; RL beat SL. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2003.13590)
- Metamon: BC on human replays, then offline RL on the same data (filtered BC weighted by the critic), then self-generated data. RL significantly beat pure BC. — [arXiv 2504.04395v2](https://arxiv.org/html/2504.04395v2)
- ExIt (Hex) initialised from an imitation-of-MCTS network and noted "Imitation Learning initialisation followed by Reinforcement Learning improvement is a common approach when known experts are not sufficiently strong." — [ExIt PDF](https://arxiv.org/pdf/1705.08439)
- The 2026 LOCM search agent was initialised by imitating the competition runner-up's policy. This conflicts with MECCG's human-only rule, so the technique applies only with human data. — [arXiv 2609.06816](https://arxiv.org/abs/2609.06816)
- DouZero shows strength can exceed human-imitation baselines while diverging from human moves. — [ar5iv](https://ar5iv.labs.arxiv.org/html/2106.06135)

### Inferences

- Under MECCG's rule, the human BC policy can serve as (i) initialisation of the apprentice, (ii) a prior or rollout-policy mixture component inside flat MC early on, and (iii) a decaying KL anchor in the apprentice loss (L = CE(π, π_search) + β·KL(π‖π_human), with β annealed). Each must be justified by win rate, not human-move agreement. DouZero and ExIt both show agreement with the teacher can fall while strength rises.
- Because MECCG has few human games, the anchor will be weak and noisy. Metamon's critic-filtered BC (keep human actions the value head rates well) is a way to extract signal from beginner/intermediate human data.

### Gaps

- No source quantified the win-rate effect of a human KL anchor in a 2-player zero-sum card game.
- AlphaStar's KL-to-human-policy (supervised) regulariser details were not fetched.
