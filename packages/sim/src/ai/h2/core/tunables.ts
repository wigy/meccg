/**
 * @module ai/h2/core/tunables
 *
 * The single typed constants object for Heuristics 2.
 *
 * H1's weights were tuned by hand at the point of use, which is why they ended
 * up meaningless across evaluators. H2 forbids that: any number that is not
 * derived from card data, the player view, or a probability table must be a
 * named field here, and the field name must appear in the {@link Rationale}
 * that used it. That makes every hand-chosen number greppable, sweepable
 * (`sweep --over tunable:<name>`), and visible in `explain` output.
 *
 * Constants are added here as the module that needs them ships — an unused
 * tunable is a constant nobody can calibrate.
 */

/** Named constants shared by all H2 modules. */
export interface Tunables {
  /**
   * Discount `γ` applied to *potential* MP — points a play unlocks but does
   * not bank yet (an item that still has to reach its site, a character freed
   * up for later). §2.3 of the plan: undiscounted potential is how a scorer
   * talks itself into greedy lines, a failure already measured in
   * `docs/ai-training-system.md` §10.
   */
  readonly potentialDiscount: number;
  /**
   * Softmax temperature converting utilities (win-probability deltas) into
   * sampling weights. Low values approach argmax; the behavioural-cloning
   * pipeline consumes the resulting distribution as soft targets, so this is
   * not merely an exploration knob.
   */
  readonly softmaxTemperature: number;
  /**
   * Scale from the local curvature of the win-probability curve to the risk
   * posture `λ`. At 1.0 the posture is exactly `1 − 2·W`: maximally
   * risk-seeking when a loss looks certain, maximally risk-averse when a win
   * does, neutral at an even game.
   */
  readonly riskCurvatureScale: number;
  /**
   * Win-probability slope used by the mean-variance shortcut to convert a TSD
   * figure into a win-probability delta when a module cannot afford to
   * integrate `W` over its outcomes. Expressed as win probability per TSD
   * point at an even standing.
   */
  readonly meanVarianceWinProbSlope: number;
  /**
   * Cost in TSD of tapping a character or ally that was untapped.
   *
   * A tapped character cannot tap again to play a resource at the site, which
   * is the whole reason hazards are worth playing: the denial is the damage.
   * Small but never zero — an AI that taps freely arrives at its site unable
   * to score.
   */
  readonly tapTempoCost: number;
  /**
   * Cost in TSD of wounding a healthy character, beyond any MP it carries: it
   * is out of action until healed, fights at −2 meanwhile, and usually costs
   * the company a trip to a haven.
   *
   * Set by gate. The 1.5 it shipped with was the same underpricing as the old
   * elimination cost: a wounded character is half of a dead one — it cannot
   * play the resources the company went for, and one more strike can finish
   * it. Paired Elo vs heuristic (with elimination at 30): 200-game screens
   * a/b 0.5 +125, 1.5 +151, 3 +153, 6 +141, 10 +191, 15 +149, 20 +179; c/d
   * 0.5 +149, 1.5 +121, 3 +193, 6 +193, 10 +191, 15 +166, 20 +139. Over 800
   * games 1.5 → 10: a/b +158 → +196, c/d +153 → +176.
   */
  readonly woundTempoCost: number;
  /**
   * Cost in TSD of losing a character *beyond* the marshalling points that
   * leave with it — the influence it supplied, the items it can no longer
   * carry, and the tempo of replacing it. The MP loss itself is computed from
   * card data, so this covers only what MP cannot express.
   *
   * Set by gate, not by argument. At the 3 it shipped with, a character's death
   * was worth three spent cards, and the defence behaved like it: with deck C
   * the modular AI lost 77 characters in 16 games to the Heuristics-1 agent's
   * 52, holding a Risky Blow at need 8 to fight a wounded character's strike
   * at need 11. Against heuristic (100 side-swapped pairs each), paired Elo
   * rose from +17 to +177 on decks a/b and from −49 to +86 on c/d at 30, and
   * held there at 50. Most of it is the defence: raising only the cost of our
   * own losses gave +108 and +85, raising only the hazard side's kill value
   * +17 and −3.
   */
  readonly eliminationTempoCost: number;
  /**
   * Provisional price of spending a card from hand, in TSD, until the `hand`
   * module computes a real per-card shadow price (plan §3.5, P6).
   *
   * Explicitly a placeholder: it is one number where there should be a
   * function of the standing, the deck remaining, and what the hazard side
   * expects to need. It is named in every rationale that uses it so a P1
   * explanation can never hide which price produced the decision.
   */
  readonly provisionalCardPrice: number;
  /**
   * What taking an environment that works against us out of play is worth
   * beyond what can be read off the board, in TSD.
   *
   * Doors of Night does little by its own text; its weight is in the cards
   * that read it — the Dragons' Ahunt reach, Sand-drake's extra keying, the
   * events playable only while it is out — and the opponent's are in a hand
   * we cannot see. Strong players spend Twilight on it freely, their own
   * included before their own movement, and priced only by what is visible
   * the play was a card for nothing. A nudge toward playing: one draw and a
   * half for the cards it was enabling.
   */
  readonly environmentCancelBonus: number;
  /**
   * What playing a hazard costs the hazard seat, in TSD, before what the play
   * achieves.
   *
   * Not `provisionalCardPrice`. Both players reset their hands at the end of
   * every turn (CoE 2.VI.ii), so a hazard played into the opponent's movement
   * is drawn back before the hazard seat's own turn: the play spends a card
   * only in the sense of trading it for the next one off the deck. That trade
   * is card rotation — the deck cycles faster and the resources in it arrive
   * sooner — which strong players count in its favour: "if in doubt, play it".
   * Charging the full price of a card in hand had the AI pass whenever a
   * hazard's own effect was not clearly worth a card, 28% of the playable
   * windows against strong players' 16%, and never play An Unexpected Outpost.
   *
   * Negative, so a play is a small gain before its effect. Gated against
   * heuristic, paired Elo (200 games): c/d at 1 → 0 → −0.5 went −46 → −11 →
   * +37, a/b +16 → +23 → +33, and −1 fell back to −9 on a/b. With
   * `eliminationTempoCost` at 30, over 800 games: c/d +126 → +155, a/b +167 →
   * +158. On the strong-player hazard windows the pass rate went 30% → 3%
   * (humans 15%), so it now plays slightly more than they do.
   */
  readonly hazardCardPrice: number;
  /**
   * What throwing a card the end-of-turn cycle keeps costs beyond its worth,
   * in TSD (`services/cycling` — next turn's points, combat cards, one Marvels
   * Told, one Twilight). Large enough that a kept card goes only when every
   * card left is kept.
   */
  readonly cyclingKeepBonus: number;
  /**
   * How many combat cards the cycle keeps; beyond that they are
   * "overwhelmingly many". The owner's rule is to keep them all; against the
   * Heuristics-1 agent any kept combat card cost Elo (b/p +175 → +127 with one,
   * +24 with three), so it ships at 0, to be tried against real players.
   */
  readonly cyclingCombatCap: number;
  /**
   * What cycling a card at the end of turn is worth beyond the fresh draw, in
   * TSD: the deck runs faster than the opponent's, which is how the leader
   * controls when the game ends. Strong players cycle nearly every turn.
   *
   * Needed once the keep rules protect the floor-priced cards: without it the
   * AI passed at the end-of-turn discard 37 times in six games against 7 on
   * master, and lost about 100 Elo. At 5, with the points rule, 800 games
   * against heuristic: a/b +203, c/d +171, m/p +165, b/p +169 (master +200,
   * +173, +153, +175).
   */
  readonly cyclingPaceTsd: number;
  /**
   * 1 applies the cycle's Marvels Told / Twilight keep rule, 0 turns it off.
   * Off by default: against the Heuristics-1 agent, which seldom plays
   * corruption or environments, it cost Elo (b/p −90, m/p −40 at 200 games).
   */
  readonly cyclingKeepAnswers: number;
  /**
   * 1 applies the cycle's next-turn points keep rule, 0 turns it off. On: with
   * the other rules on, turning it off dropped b/p from +24 to −7; with pace 5
   * alone it measured level with master over 800 games.
   */
  readonly cyclingKeepPoints: number;
  /**
   * What throwing a marshalling-point card priced at the held floor costs
   * beyond the floor, in TSD. Only orders the tie: the floor is where a source
   * the hand alone cannot un-cap lands, yet the deck still can, so such a card
   * goes after the cards that have no points at all.
   */
  readonly cappedPointsTieBreak: number;
  /**
   * What cycling gains while ahead and loses while behind, in TSD: run the deck
   * out while leading, to control when the game ends, and do not hurry an end
   * that would lose. Off: winning humans cycle at 31–32% of their chances whether
   * leading, level or trailing, so the corpus does not ask for it.
   */
  readonly deckPaceLeadTsd: number;
  /**
   * What playing a card is worth at least, in TSD, per unit of the share of
   * offers winning humans took in this window (`services/deck-plan`). A floor,
   * so a card the modules already price is not counted twice. 0 turns it off.
   */
  readonly deckPlanPlayTsd: number;
  /** Below this share of offers taken, winners' habit says nothing about playing a card. */
  readonly deckPlanMinRate: number;
  /**
   * What throwing a card costs, in TSD, per unit of how often winners play it
   * rather than throw it. Charged by the discard only (`services/deck-plan`).
   * Off: on its own at 6 it lost 86 Elo on a/b (400 games against the plan off)
   * where the play floor alone gained 9, despite matching winners' discards better.
   */
  readonly deckPlanKeepTsd: number;
  /**
   * The share of a destination's value credited for cards it could play but no
   * character will have a tap for on arrival. At 1 these drove 85 of the 115
   * replayed trips the AI still made with nothing to play and nobody wounded.
   * At 0, 400 games a pair against 1: c/d +36, m/p +21, a/b +11, b/p +3, and
   * those replayed moves went 154 → 66 empty trips, with plays unchanged.
   */
  readonly travelNoTapShare: number;
  /**
   * 1 prices plays behind a site's automatic attacks with the exact tap odds
   * of `strike/plan`, net of the risk taken to keep the taps
   * (`playsNetOfRisk`); 0 restores the old rule, which kept a tap only when a
   * roll of 2 at −3 could not lose the strike. A temporary A/B switch for the
   * head-to-head gate (`h2:all/exactTapOdds=0`); remove once decided.
   */
  readonly exactTapOdds: number;
  /**
   * The share of a creature's plan contribution a *held* hazard is worth —
   * what `card-price` quotes for keeping it in hand, discarding it, or fetching
   * it from the sideboard.
   *
   * The contribution is what the creature would deny if played now against
   * their largest company, inside the hazard limit and keyed to its route —
   * all of which must still happen, and the hand refills every turn so a
   * hazard is seldom scarce. Since the loss prices were raised it comes to
   * tens of TSD per creature against 1–4 for a resource, and the AI kept
   * hazards over resources: in 280 end-of-turn discards the winning human
   * threw a hazard where the AI would throw a resource, against 37 the other
   * way.
   */
  readonly heldHazardShare: number;
  /**
   * How far below the held-card floor a held hazard at the floor is priced,
   * so that among cards nothing could value a hazard is discarded before a
   * resource — the strong players' habit. Orders ties only; 0 is off.
   *
   * Against the Heuristics-1 agent (800 games) it measured a/b +200 → +204,
   * c/d +173 → +191, m/p +153 → +108, b/p +175 → +121. Shipped anyway, on the
   * owner's call: that agent is a weak player to calibrate a discard against,
   * the rule matches what winning humans throw, and the verdict is to come
   * from games against real people.
   *
   * Turned back off once the cycling pace (#3242) made the AI cycle every
   * turn: then the card cycled was a hazard every time and the hand bled
   * hazards. On v0.180.0 against heuristic (200 games) turning it off moved
   * a/b +164 → +189, c/d +141 → +129, m/p +78 → +162, b/p +69 → +135. It is
   * not one of the owner's cycling rules, which say to play hazards when in
   * doubt rather than to throw them first.
   */
  readonly hazardTieBreak: number;
  /**
   * What it is worth, in TSD, to draft a character the deck's author marked as
   * a favourite — one the deck wants in its starting company.
   *
   * Two cards' worth. A starting company built off the deck's plan does not
   * merely score less; it makes part of the deck unplayable, because the
   * factions want the race, the allies want the influence and the resources
   * want the route. Two cards is the smallest figure that says so while staying
   * a valuation rather than a veto — it can be outweighed by a genuinely large
   * quote, which is the correct behaviour if `card-price` ever stops returning
   * zero at 0–0.
   *
   * The number is a judgement; that favourites should be preferred at all is
   * not. See `isFavouritePick` for the corpus measurement that motivated it.
   */
  readonly favouriteCharacterTsd: number;
  /**
   * Ceiling on the ordering term that prefers expensive characters at the
   * starting draft, in TSD, reached by a character costing the whole general
   * influence budget.
   *
   * Deliberately below `favouriteCharacterTsd`, so this can only order
   * candidates *within* the favourite mark and never across it: the smallest
   * marked character still outranks the largest unmarked one.
   *
   * That it should be an ordering term and not a valuation is the point. Mind is
   * a cost everywhere else in the game; it is only at the draft that spending it
   * early is right, because the budget is a knapsack and the big characters are
   * the ones that stop fitting. See `mindPriorityTsd`.
   */
  readonly draftMindPriorityTsd: number;
  /**
   * Ceiling on the number of live states while an attack is resolved strike by
   * strike. Beyond it, states are merged — probability mass is conserved, but
   * the enumeration stops being exhaustive and says so.
   *
   * A performance bound, not a gameplay choice: the sequence branches about
   * fivefold per strike, and the per-decision budget is a millisecond.
   */
  readonly attackStateCap: number;
  /**
   * Cost in TSD of crossing one region on the way to a site.
   *
   * A stand-in for a hazard model, and labelled as one. What a region actually
   * costs is what the opponent can play into it, which needs the belief half
   * of `exposure` (§3.6); until that exists, distance is charged by length
   * rather than by danger. H1 spent a hand-tuned table here (wilderness 2,
   * shadow-land 4, dark-domain 5) buried inside a destination score — this is
   * one number, named, and visible in every rationale that uses it.
   */
  readonly regionCrossingCost: number;
  /**
   * How much of a faction point's value is forfeited by tapping the character
   * who could have attempted the check, per point of marginal value.
   *
   * Multiplied by `standing.marginal.faction`, so it is correctly zero when the
   * faction source is capped: tapping that character then costs nothing beyond
   * the flat tempo, because there was no attempt worth making.
   */
  readonly influenceTapCost: number;
  /**
   * The direct influence at which a trophy bearer's influencer premium reaches
   * one half. A trophy's direct influence (CoE 3.IV.3) is credited a premium of
   * `reach / (reach + trophyInfluencerReach)` on top of its flat worth, where
   * `reach` is the influence the bearer already brings to his checks — so
   * among Orcs and Trolls who all faced the creature, the one who makes the
   * company's influence attempts keeps it. Bounded below doubling.
   */
  readonly trophyInfluencerReach: number;
  /**
   * Cost in TSD per point of follower mind that reverts to the general
   * influence pool when its holder is eliminated. The reversion is a hard
   * consequence (CoE 2.II.2.2.3); this prices it.
   */
  readonly revertedMindCost: number;
  /**
   * How good a covered action must look, in win probability, before H2 acts on
   * an *incomplete* view of a decision.
   *
   * Utilities are changes in win probability relative to doing nothing, so a
   * positive one is a claim that the action improves the position — a claim
   * that needs no reference to the candidates H2 could not score. Requiring a
   * clear margin rather than any positive number is the concession to what is
   * unknown: an unowned candidate might have been better still, and the cost
   * of that is bounded by only speaking when the covered opinion is strong.
   */
  readonly partialCoverageMargin: number;
  /**
   * How far H2's best candidate must beat its runner-up, in win probability,
   * before H2 keeps a decision it *completely* covers.
   *
   * A different question from `partialCoverageMargin`, which asks how sure H2
   * must be to act blind to candidates it could not score. This one asks
   * whether there is a decision here at all: two candidates a thousandth of a
   * win probability apart are a coin flip dressed as an opinion, and the module
   * tree has no more claim on that coin flip than the fallback does.
   *
   * It matters because the fallback is a parameter now. Handing a near-tie to
   * Heuristics 1 would be giving it away; handing it to a rollout search is
   * asking a stronger agent to break the tie, and the search only pays for the
   * decisions that reach it. Zero — the shipped value — keeps the old rule
   * exactly: any strict preference is acted on, however small.
   */
  readonly decisiveMargin: number;
  /**
   * What one resource card drawn is worth, in TSD.
   *
   * Cards drawn are not marshalling points, but they are what the points are
   * made of, and during movement/hazard the draw is the whole reason to
   * resolve one company before another. A price rather than a tally, so the
   * criterion can be compared against everything else in the same currency.
   *
   * It is pinned to {@link provisionalCardPrice} and must never fall below it.
   * A draw hands over a card in hand, and `provisionalCardPrice` is what the
   * *worst* card in hand is worth to keep — the price `hand` charges itself to
   * discard a card whose use it cannot even model. At 0.35 against that 1.00
   * the two halves of one exchange were quoted in different currencies, and
   * the incoherence was visible in play rather than merely on paper:
   *
   * - `hand` charged 1.00 to throw the deadest card in hand and credited 0.35
   *   to draw a fresh one, so cycling always lost to hoarding.
   * - A Short Rest adding **two** cards was worth 0.70 against the 1.00 the
   *   card cost to play, so the agent declined to double a turn's draws.
   * - A two-draw site contributed 0.35 to a destination against the 12.0 an
   *   item already in hand contributed, a ratio of 34:1, so routes were only
   *   ever chosen to cash cards already held and never to acquire any.
   *
   * The floor is conservative rather than fitted. Measured on a real position
   * (`explain --game msxd2ban-qoqtc7 --seq 73`) the shadow price of the seven
   * cards actually in hand averaged 1.86, so 1.00 still understates an average
   * draw — deliberately, because it is the one figure here that can be argued
   * from the rules rather than tuned: whatever a drawn card turns out to be, it
   * is at least a card in hand.
   */
  readonly resourceDrawValue: number;
  /**
   * How many bundles `hazards` keeps alive while planning (§3.4).
   *
   * Bundle value is supermodular, so the subset space cannot be searched
   * greedily without losing exactly the combinations worth finding — and it
   * cannot be searched exhaustively either, because this runs in mass
   * self-play. The beam is the explicit compromise the plan asks for, and its
   * width is reported alongside the ranked bundles so a reader can see how
   * much of the space was actually looked at.
   */
  readonly hazardBeamWidth: number;
  /**
   * Marshalling points one denied resource play would have scored.
   *
   * §3.4 puts the hazard player's objective as the negative of the opponent's
   * expected MP gain, and this is the conversion rate: what a character who
   * arrives tapped, and therefore cannot be tapped to play a resource, costs
   * them. It is a *quantity of MP*, not a price, so it goes through `standing`
   * and picks up the doubling and the diversity cap — denying a play in a
   * source they have already capped is correctly worth nothing.
   *
   * The value it is not: `tapTempoCost`. That is what a tap costs the defender
   * in the middle of a combat they are already in, and using it here priced a
   * whole site phase at a third of a point, which made every hazard in the game
   * look like a mistake.
   */
  readonly deniedPlayMp: number;
  /**
   * 1 charges a tap of our own character the influence attempt and the
   * resource play it forfeits only while that company's site phase is still
   * ahead this turn — not on the opponent's turn, not at our end of turn, and
   * not once the company's site is tapped. 0 charges them always.
   *
   * Capping the held cards counted at the two a site takes (the tapping play
   * and the extra minor item) was tried with it and dropped: it made every
   * support tap nearly free, and strike support rose from 22% to 37% of the
   * agent's windows where humans support 17%.
   */
  readonly selfDenialSitePhaseOnly: number;
  /**
   * The most hazards `hazards` will plan into one company at once.
   *
   * A hard cap on top of the hazard limit, because the enumeration is over
   * *sequences* of attacks and each one multiplies the state space. Bundles
   * this long are rare in play; when the cap binds it is reported.
   */
  readonly hazardMaxBundle: number;
  /**
   * TSD denied by tapping a character out of one combat-relevant ability.
   *
   * The Fatty Bolger number. He can tap to cancel a strike against another
   * Hobbit in his company, so tapping him first is worth roughly the strike he
   * would have cancelled — and a strike is what `tapTempoCost` plus a wound's
   * share of `woundTempoCost` costs the defender, which is where this sits. It
   * is charged per ability rather than per character: a character with two
   * tap-gated abilities loses both to the one tap.
   *
   * Deliberately not the value of the ability to its owner. What the attacker
   * gains is the *use* of it for this combat, which is bounded by the combat,
   * while a card that reads "cancel a strike" is worth more than that across a
   * whole game.
   */
  readonly abilityTapDenialTsd: number;
  /**
   * TSD denied by removing a passive combat ability from play.
   *
   * A character who weakens attacking creatures (`enemy-modifier`) goes on doing
   * it while he is tapped, so only elimination stops him — and a kill is already
   * priced by `eliminationTempoCost` and his marshalling points. This is what it
   * adds on top, per ability.
   */
  readonly abilityLossDenialTsd: number;
  /**
   * Risk posture at or above which the attacker's target choice is searched
   * exhaustively rather than greedily.
   *
   * `risk.lambda` is `1 − 2W`: positive when losing, negative when winning, zero
   * at an even game (`core/risk.ts`). A player who is ahead can afford the cheap
   * one-step answer, because the greedy choice is right in the ordinary case and
   * the difference is small; a player who is behind needs the attack that
   * actually maximises the damage, and the exhaustive search is what finds the
   * two-strike plans — tap the parrier, then wound the character his ability was
   * protecting — that no one-step rule can see.
   *
   * Zero therefore means "search whenever the game is not already won", which is
   * the reading the curvature itself suggests.
   */
  readonly attackerChoiceSearchLambda: number;
  /**
   * How much of the attacker's own choice to credit when the defending player
   * hands him the strike assignment, in [0, 1].
   *
   * A defender who passes in their own assignment step does not decline the
   * attack — `handleCombatPass` gives every unallocated strike to the attacking
   * player, who then picks the targets. One at the shipped value, because that
   * is what the rule says; at zero the projection reverts to the defence
   * answering with its best remaining parrier, which is what the module used to
   * assume and which made passing weakly dominant by construction.
   *
   * A magnitude rather than a switch, because between the two there is a real
   * model: an attacker who takes the assignment does not always find the best
   * use of it. Its main job is the one `planContributionWeight` has — the
   * change has to be answerable in a gate without a second tree.
   */
  readonly handedAssignmentPessimism: number;
  /**
   * What handing the strike assignment to the attacker costs beyond the
   * projection, in TSD.
   *
   * A tie-break rather than a price. Whatever the attacker would do with the
   * assignment, the defender could have done to himself — the choice set a
   * `pass` gives away is a subset of the one it keeps — so keeping it cannot
   * come out worse, and the two candidates tie exactly whenever the attacker's
   * pick and the defence's best parrier name the same character. That is most
   * of the time: on the corpus every remaining `assign-strike` → `pass`
   * disagreement was such a tie, and the agent's uniform tie-break then handed
   * half of them to the opponent for nothing.
   *
   * An order of magnitude under the sequence enumeration's own bucket width
   * (`BUCKET_WIDTH`, 0.25), so it can never overturn a difference the model
   * actually resolved, and strictly positive so a tie goes to the seat that
   * keeps the choice. Charged in proportion to `handedAssignmentPessimism`: at
   * zero the model asserts the attacker makes no use of the assignment, and
   * there is then nothing conceded to charge for.
   */
  readonly concededAssignmentTsd: number;
  /**
   * The chance an on-guard card is ever revealed and pays, in [0, 1].
   *
   * Placement itself is free: an on-guard card that is never revealed returns
   * to the hazard player's hand at cleanup (`reducer-site.ts`), so the card is
   * not spent. What is uncertain is whether the option is ever exercised — the
   * company may never enter, and the reveal conditions (CoE 2.V.i) are narrow.
   * So this discounts the *gain* and nothing else.
   *
   * It used to discount a bundle price that included the cost of the card,
   * which charged half a card for a placement the rules charge nothing for.
   */
  readonly onGuardDiscount: number;
  /**
   * How much better, in TSD, a challenger plan must be to displace what it
   * conflicts with.
   *
   * The hysteresis that stops the portfolio thrashing. Plain `h2` already
   * spends whole games alternating between a shape change and its undo because
   * both score positive; two plans alternating every turn is the same defect at
   * strategic scale, and worse, because nothing completes and the symptom is a
   * slow loss rather than a hang. A committed plan is therefore never dropped
   * for being *marginally* out-ranked.
   *
   * Charged against the **sum** of what the challenger displaces, so one plan
   * worth slightly more than the best of three cannot evict all three.
   */
  readonly planSwitchMarginTsd: number;
  /**
   * `P(complete)` below which a plan is abandoned rather than carried.
   *
   * The other half of the hysteresis: a plan leaves the portfolio on an
   * explicit trigger — deadline passed, proposer withdrew it, or this floor —
   * and not because something else looked better this turn. Set low, because
   * abandoning early is how the agent ends up with no commitments at all,
   * which is the state it is in today.
   */
  readonly planAbandonProbability: number;
  /**
   * How much of a plan contribution reaches the ranking.
   *
   * One at the shipped value, so a plan is worth what it is worth. It exists
   * because the whole layer has to be switchable off in a gate without
   * rebuilding the agent: at zero every number is exactly what it was before
   * the plan layer existed, which is what makes "did this help" answerable.
   */
  readonly planContributionWeight: number;
  /**
   * Most a single plan may contribute to one decision, in TSD.
   *
   * Most modules are uncalibrated — five are, 46 claims in all — so a proposer
   * with a broken payoff would otherwise dominate every ranking it touches, and
   * a plan layer that makes the agent worse in one position is harder to
   * diagnose than one that never fires. This bounds the damage; `calibrate` is
   * the actual fix.
   */
  readonly planInfluenceCapTsd: number;
  /**
   * Which aggregation rule combines plan contributions with tactical value.
   *
   * `0` sums in TSD and converts through `W` once — the default, and what §4 of
   * the plan-layer spec argues for, because `W` is nonlinear and ΔP(win) is
   * therefore not additive. `1` is rank-based voting over the tactical ranking
   * and one ballot per committed plan, which discards magnitude in exchange for
   * being unable to be dominated by a miscalibrated module.
   *
   * A mode rather than a magnitude, which is the one place this file bends: §7
   * settles additive-versus-voting by gate rather than by argument, and a gate
   * needs both rules in the same binary.
   */
  readonly planAggregationMode: number;
  /**
   * Chance per movement still needed that a company ends up at a plan's site
   * with nothing routing it there.
   *
   * The prior on the `route` step, and the number the whole first proposer
   * turns on. Not zero, because a plan priced at zero is abandoned the turn it
   * is proposed and could never earn the movement that would rescue it; not
   * one, because then routing the company would be worth nothing and the layer
   * would credit the trip it exists to motivate. The gap between this and the
   * certainty a committed movement buys *is* the value of going.
   */
  readonly planUnroutedReachProbability: number;
  /**
   * How far ahead a proposed plan may reach, in turns.
   *
   * The deadline every proposer stamps on a commitment. The site deck is
   * walked in order and a site is spent when it is reached, so a plan that has
   * not happened within the horizon has been overtaken by the game rather than
   * merely delayed — carrying it further would hold a company against a site
   * the deck has moved past.
   */
  readonly planHorizonTurns: number;
  /**
   * How many corruption checks a character's carried corruption is expected to
   * face, weighting what added corruption costs (`character-value`'s
   * `corruptionRisk`). At 1 every point is charged as if a check were certain.
   *
   * Left at 1: at 1, Orcrist on Círdan (corruption 4 → 6) costs 11.2 against
   * a 6.0 gain, and the AI passes on item plays humans made in 42 recorded
   * site windows. But head to head against 1, 0.5 scored +5 and −4 on decks
   * a/b and c/d, and 0.25 scored +0 and −4 — no wins either way.
   */
  readonly corruptionCheckExposure: number;
  /**
   * How much of a hand hazard's planned use against another company, still to
   * move this phase, a hazard event played elsewhere is charged (`hazards`).
   * At 0 an event that does nothing here is priced at the card rotation alone,
   * and the plan's best card is spent on a company that is not even moving.
   */
  readonly forgonePlanWeight: number;
  /**
   * How much of a still-undrawn character's headroom credit the organization
   * potential counts (`organization`), on top of its chance of being drawn
   * over `planHorizonTurns`. At 0 only characters in hand make free general
   * influence worth anything, and the AI stacked followers in 63 recorded
   * windows to the humans' 735.
   *
   * Off by default: head to head against 0, weight 0.5 scored +16 and −1 on
   * decks a/b and c/d, then +3 and +3 on fresh seeds; weight 1 scored +14 and
   * −3 — all inside the noise, so it buys no wins.
   */
  readonly deckHeadroomWeight: number;
  /**
   * What each hazard held beyond the halved hazard limit costs the untap
   * sideboard access, in TSD (`hand`): a play the halving pushes out of the
   * coming turn. The hazard plan prices only creatures and their boosts, so
   * without this a hand of three creatures and two events against a limit of
   * six read as untouched by halving it to three.
   *
   * Off by default: at 2 and 5 it cut the fetch rate on recorded human
   * positions from 71% to 61% and 55% (the humans fetched 17%), but head to
   * head against itself at 0 it scored −3/−6 and −4/−2 on decks a/b and c/d,
   * all inside the noise, so it buys no wins.
   */
  readonly halvedSlotTsd: number;
  /**
   * The least a card in hand is worth to keep, in TSD.
   *
   * Split from `provisionalCardPrice`, which was doing two different jobs: the
   * price a module pays to *spend* a card, and the floor under what a card is
   * worth to *hold*. One number for both is exactly what this file exists to
   * prevent — the two move in opposite directions, since raising the spending
   * price makes an agent act less and raising the holding floor makes it
   * discriminate less among the cards it keeps.
   *
   * The floor matters because it is applied to every held card, so it is also
   * a *ceiling on discrimination*: every card whose modelled value falls below
   * it ties with every other. Measured against the recorded corpus, moving it
   * up to the shipped 1.0 gained 4 points of agreement on `pass` and lost 9 on
   * which card gets discarded, because most of a hand prices below 1.0.
   *
   * Ships at the value it inherited so the split alone changes nothing.
   */
  readonly heldCardFloor: number;
  /**
   * What it costs, in TSD, to send a company back to a site it has already
   * worked.
   *
   * Not a rule — a return is legal and sometimes right, since a haven is
   * revisited on purpose and a site can hold a card the hand did not have the
   * first time. What it should not be is *free*, which is what it was: the
   * destination score reads the current hand and the printed site, and neither
   * changes when the company has been there before.
   *
   * `route-compare` is the measurement behind it. Over 64 recorded movement
   * decisions the human returned to a site once and H2 twelve times, and the
   * human never moved to the same region twice running where H2 did on 23.4%
   * of moves.
   */
  readonly revisitedSiteCost: number;
  /**
   * How much of the cheapest crossing off a **spent** site `travel` stops
   * charging, as a share: 1 credits all of it, 0 restores the old charge.
   *
   * A non-haven site the company has already tapped has no site phase left to
   * play and draws nothing for staying, so staying does not avoid the trip
   * out, it defers it. Charging every move its full crossing against a free
   * "stay" priced that deferral as a saving. On the live server's recorded
   * games the AI kept a healthy company on a tapped non-haven site in 51% of
   * its organization phases, the human players in 12%. See
   * `spentSiteExitCost` in `modules/travel`.
   */
  readonly spentSiteExitShare: number;
  /**
   * What moving the whole of the deck's remaining points into one-move reach
   * is worth, in TSD — `travel` credits a move by the *change* in the share of
   * marshalling-point value (hand plus unseen deck) playable within
   * `BASE_MAX_REGION_DISTANCE` regions of where the company stands. See
   * `services/deck-reach`.
   *
   * Charged through the potential channel. At 3, a move that strands the
   * company one move from none of the deck's points costs 1.5 after the
   * discount — a site's draws and more, so a far haven with nothing to heal no
   * longer beats staying near the cluster, while the same haven healing a
   * wounded character (a realized `woundTempoCost`, 1.5 each) plus its draws
   * still does.
   */
  readonly deckReachValue: number;
  /**
   * What resolving a *gating* pending resolution is worth, in TSD.
   *
   * Some resolutions block everything else until they are answered — a pending
   * corruption check "gates all other organization actions until it is
   * resolved". Declining one does not avoid it; it stalls the phase in which
   * every resource this player will play has to be played.
   *
   * So this is not a reward for taking a risk. It is the price of the phase
   * that declining forfeits, and it exists because the risk itself is sunk:
   * see `corruption`, which shifts the check's distribution by its own
   * expectation so the *decision* is priced rather than the event.
   */
  readonly gatingResolutionTsd: number;
  /**
   * How many goals the organization potential's matching considers at once.
   *
   * A performance bound like `hazardBeamWidth`, not a gameplay choice: the
   * goal-to-company matching is exact over permutations, so its cost grows
   * with the goal list, and the list is truncated to the top so-many by
   * discounted payoff with a deterministic tie-break. When the cap binds it
   * is reported in the rationale, so a reader can see how much of the hand
   * was actually considered.
   */
  readonly organizationGoalCap: number;
  /**
   * What having an avatar in play is worth, in TSD, beyond the marshalling
   * points it carries (often zero — an avatar's value is not in its MP).
   *
   * Two capabilities are gated on an avatar (`mind === null`) being in play
   * and priced nowhere else at decision time: tapping it to fetch up to five
   * cards from the sideboard (CoE 2.II.6), and making a company eligible to
   * draw resources at all when none of its other characters has mind ≥ 3
   * (CoE 2.IV.v, `draw-value.ts`'s `hasEligibleDrawer`). Both are exact rules,
   * not guesses, but pricing either in full needs the sideboard's actual
   * contents or a company's actual composition, which `play-character` does
   * not have yet. A flat floor is the honest middle ground: without it, an
   * avatar with 0 marshalling points reads as worth exactly what a Hobbit is
   * worth, and is never played.
   *
   * Ships well above `eliminationTempoCost`, deliberately: an avatar is not
   * one character among others but the card the deck is built around — the
   * avatar-specific resources want it named, a Fallen-wizard's stage payoffs
   * want it in play, and the sideboard fetch it alone provides is the deck's
   * recovery valve. A floor that merely matched a good character kept losing
   * the play to marginal alternatives, which is how the figure moved from its
   * original 2.
   */
  readonly avatarInPlayTsd: number;
  /**
   * What one more non-avatar character in play is worth, in TSD, beyond its
   * own marshalling points: a tap to play a resource with, a bearer, another
   * body against strikes, an influence attempt. Counted as potential, since
   * it pays only when used. Free general influence limits how many can be
   * played; this does not.
   *
   * Strong players' rule: every marshalling point is brought in by
   * characters, so play them. Gated against heuristic (800 games, together
   * with counting a capped character's points as potential): a/b +183 →
   * +216, c/d +171 → +178, m/p +74 → +107, b/p +89 → +148. 2 and 4 screened
   * no better at 200 games.
   */
  readonly characterInPlayTsd: number;
  /**
   * General influence kept free when playing a character, in an even or
   * winning position: a play that would leave less is not made, whatever the
   * character's points. Strong players' rule — always play a character, except
   * when it takes free general influence below the reserve; 9 is safe against
   * the hazards that roll against unused general influence (Muster Disperses,
   * Call of Home). 0 turns the rule off.
   *
   * Ships off. Against heuristic, whose test decks seldom carry those
   * hazards, a reserve of 5 cost 2–31 Elo per deck pair at 800 games and 7 or
   * 9 cost more; the reserve buys protection only against an opponent who
   * holds them, which is where to take it up again.
   */
  readonly generalInfluenceReserveSafe: number;
  /**
   * The reserve a desperate position accepts (risk posture λ = 1). Between
   * the two it slides linearly with λ, so the further behind, the more
   * influence risk a character play may take.
   */
  readonly generalInfluenceReserveRisky: number;
  /**
   * The belief, as a probability weight, that the opponent holds a hazard
   * rolling against the player's unused general influence (Muster Disperses,
   * tw and le). `services/organization` charges each own faction in play its
   * marshalling-point worth times P(2d6 + unused general influence < 11)
   * times this weight, so keeping the pool free — stacking followers under
   * direct influence instead — is priced once factions are out, rather than
   * enforced by the flat reserve above.
   *
   * Small by default: like the reserve, protection is only worth what the
   * opponent's deck makes it worth, and a head-to-head gate decides it.
   */
  readonly giExposureWeight: number;
  /**
   * TSD credited to a character played under another's direct influence
   * rather than the general pool, when everything else prices the two the
   * same. Free general influence is room for the next character drawn and the
   * cushion against hazards that roll against it; the organization potential
   * only sees the characters it can name, so without this a follower play and
   * a general-influence play tied and the softmax took either at random —
   * and the general pool filled up while leaders' direct influence sat idle.
   * Any real cost the follower carries (a faction check the holder can no
   * longer make) outweighs it.
   */
  readonly followerPlayTsd: number;
  /**
   * What one Fallen-wizard stage point is worth, in TSD, beyond the
   * marshalling points the stage card happens to carry.
   *
   * Not a reading of the scoreboard — stage points score nothing directly. It
   * is the price of *progression*: the deck's payoff cards are gated on the
   * running total (Await the Onset wh-96, Prophet of Doom wh-106 and The White
   * Hand wh-122 all demand 12 or more; A Strident Spawn wh-61 demands 6 and a
   * protected Wizardhaven, which itself wants the total above 6), so a stage
   * point banked now is a play unlocked later. Fallen-wizard decks in this
   * project are built on the assumption that every stage card reaches the
   * table, which is why the term exists at all: without it a stage card with
   * no printed marshalling points prices at exactly zero and ties with `pass`
   * forever.
   *
   * Charged through the *potential* channel, so `potentialDiscount` applies —
   * progression is precisely "points a play unlocks but does not bank yet".
   * The same figure prices the loss side when a `discard-stage-resource` is on
   * offer, which is what keeps that action ranked below doing nothing.
   */
  readonly stagePointTsd: number;
}

/** The shipped constant set. Overridden per-run by `sweep --over tunable:*`. */
export const DEFAULT_TUNABLES: Tunables = {
  potentialDiscount: 0.5,
  softmaxTemperature: 0.02,
  riskCurvatureScale: 1,
  meanVarianceWinProbSlope: 0.02,
  tapTempoCost: 0.3,
  woundTempoCost: 10,
  eliminationTempoCost: 30,
  provisionalCardPrice: 1,
  environmentCancelBonus: 1.5,
  hazardCardPrice: -0.5,
  cyclingKeepBonus: 5,
  cyclingCombatCap: 0,
  cyclingPaceTsd: 5,
  cyclingKeepAnswers: 0,
  cyclingKeepPoints: 1,
  cappedPointsTieBreak: 0.01,
  deckPaceLeadTsd: 0,
  deckPlanPlayTsd: 6,
  deckPlanMinRate: 0.5,
  deckPlanKeepTsd: 0,
  travelNoTapShare: 0,
  exactTapOdds: 1,
  heldHazardShare: 0.5,
  hazardTieBreak: 0,
  favouriteCharacterTsd: 2,
  draftMindPriorityTsd: 1,
  attackStateCap: 192,
  regionCrossingCost: 0.4,
  influenceTapCost: 0.6,
  trophyInfluencerReach: 3,
  revertedMindCost: 0.15,
  partialCoverageMargin: 0.005,
  decisiveMargin: 0,
  gatingResolutionTsd: 1,
  revisitedSiteCost: 1.5,
  spentSiteExitShare: 1,
  deckReachValue: 3,
  resourceDrawValue: 1,
  hazardBeamWidth: 4,
  deniedPlayMp: 1,
  selfDenialSitePhaseOnly: 1,
  hazardMaxBundle: 3,
  abilityTapDenialTsd: 1,
  abilityLossDenialTsd: 0.5,
  attackerChoiceSearchLambda: 0,
  handedAssignmentPessimism: 1,
  concededAssignmentTsd: 0.01,
  onGuardDiscount: 0.5,
  planSwitchMarginTsd: 1,
  planAbandonProbability: 0.05,
  planContributionWeight: 1,
  planInfluenceCapTsd: 6,
  planAggregationMode: 0,
  planUnroutedReachProbability: 0.25,
  planHorizonTurns: 6,
  corruptionCheckExposure: 1,
  forgonePlanWeight: 1,
  deckHeadroomWeight: 0,
  halvedSlotTsd: 0,
  heldCardFloor: 1,
  organizationGoalCap: 4,
  avatarInPlayTsd: 6,
  characterInPlayTsd: 1,
  generalInfluenceReserveSafe: 0,
  generalInfluenceReserveRisky: 0,
  giExposureWeight: 0.25,
  followerPlayTsd: 0.1,
  stagePointTsd: 0.5,
};

/**
 * Copy of the defaults with one field overridden by name.
 *
 * Used by the sweep tooling, which addresses tunables as strings coming from
 * the command line; throws on an unknown name so a typo fails loudly instead
 * of silently sweeping nothing.
 */
export function withTunable(base: Tunables, name: string, value: number): Tunables {
  if (!(name in base)) {
    throw new Error(`Unknown tunable "${name}" — available: ${Object.keys(base).join(', ')}`);
  }
  return { ...base, [name]: value };
}
