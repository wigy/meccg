# Changelog

## 0.305.0 — 2027-01-02

### Fixes

- Gollum + Fellowship
- Orc + Dunadan
- Characters killed during CvCC

## 0.304.1 — 2027-01-02

### Fixes

- **Audit**: Accept developer-tool commands only from seated players of the game

## 0.304.0 — 2027-01-02

### Features

- Dice Roll Results
- Narishma requested certification for "Slip Treacherously"

### Fixes

- **Audit**: Only relaunch a saved human game on rejoin-game
- **Audit**: Limit request body and WebSocket message sizes and update vulnerable dependencies
- **Audit**: Throttle repeated failed logins per account
- Folco Boffin should be discardable at End of Turn Phase
- Marvels Told targets Scimitars of Steel instead of Itangast Ahunt
- Long winter
- Black Arrow should only reduce the prowess of the 1st Assassin Attack
- Nameless Thing should be detainment at Sulfur-Deeps against Minions
- Orcrist not transferred during Call of Home
- Ring of courage
- Celeborn
- Unsure how to tap to support Palantir Corruption Check
- True fana
- Orc of the ash mountain
- Adunaphel

### Other changes

- Let testers start a game in a prepared position (#3889)
- Let testers load the game state of a bug report (#3891)
- Start test servers with accounts and decks (#3892)

## Unreleased

### Fixes

- Folco Boffin's replacement (discard him at a Haven to play a Hobbit from hand) is now offered during the end-of-turn phase, in the discard and signal-end steps

## 0.303.2 — 2027-01-01

### Fixes

- Adunaphel unable to be revealed on guard at Dead Marshes.
- Crown of Flowers + The Cock Crows

## 0.303.1 — 2026-12-31

### Fixes

- **Audit**: Serve replay frames of unfinished games only to the seat's own player

## 0.303.0 — 2026-12-30

### Fixes

- Gangways over the Fire
- Goblin-Faces should be recyclable with Thrice Outnumbered
- Token of good will

### Other changes

- Merge pull request #3884 from wigy/chore/remove-pre-shipwerk-pipeline

## 0.302.2 — 2026-12-30

### Other changes

- Merge pull request #3884 from wigy/chore/remove-pre-shipwerk-pipeline

## 0.302.1 — 2026-12-29

### Fixes

- Master of the House – permanent-event ability not triggering
- AI tapped characters for + 1 support against Assassin rather than canceling attacks against Wizard

## 0.302.0 — 2026-12-29

### Fixes

- **Audit**: Build password-reset links only from the configured public URL

### Other changes

- Merge pull request #3875 from wigy/fix/report-account-delete-catches
- Merge pull request #3871 from wigy/fix/version-from-environment
- Merge pull request #3876 from wigy/feat/admin-shipwerk-requests

## 0.301.0 — 2026-12-28

### Other changes

- Merge pull request #3869 from wigy/fix/nenya-auto-pass-player-choice
- Merge pull request #3870 from wigy/feature/admin-account-reset-delete

## 0.300.0 — 2026-12-28

### Features

- Set up telemetry

### Other changes

- Merge pull request #3862 from wigy/fix/telemetry-logs-api
- Merge pull request #3864 from wigy/feat/top-up-low-credits-api
- Merge pull request #3866 from wigy/feat/requests-to-shipwerk

## 0.299.1 — 2026-12-28

### Other changes

- Merge pull request #3794 from wigy/fix/coastal-sea-region-token
- Merge pull request #3795 from wigy/fix/great-ship-untargeted-hazards
- Merge pull request #3796 from wigy/fix/align-palantir-site-phase
- Merge pull request #3797 from wigy/fix/saruman-tap-to-use-palantir
- Merge pull request #3798 from wigy/fix/sage-only-keyword-fireworks
- Merge pull request #3799 from wigy/fix/tutorial-split-movement-company
- Merge pull request #3800 from wigy/fix/unabated-in-malice-non-moving-company
- Merge pull request #3801 from wigy/fix/old-road-remote-faction-influence
- Merge pull request #3802 from wigy/fix/marvels-told-attacking-nazgul
- Merge pull request #3803 from wigy/fix/white-council-mp
- Merge pull request #3804 from wigy/fix/framsburg-dynamic-auto-attack-boost
- Merge pull request #3805 from wigy/fix/align-palantir-per-palantir
- Merge pull request #3806 from wigy/fix/beorning-skin-changers-fallen-wizard
- Merge pull request #3807 from wigy/fix/fw-avatar-ruins-lairs-homesite
- Merge pull request #3808 from wigy/fix/rings-betrayal-not-corruption-card
- Merge pull request #3809 from wigy/fix/fifteen-birds-cancel-all-slayer-attacks
- Merge pull request #3810 from wigy/fix/ai-wizard-uncloaked-nothing-to-return
- Merge pull request #3811 from wigy/certify-td-53-passion-of-wrath
- Merge pull request #3812 from wigy/certify-dm-133-free-to-choose
- Merge pull request #3813 from wigy/certify-wh-116-winged-change-master
- Merge pull request #3814 from wigy/certify-tw-331-stars
- Merge pull request #3815 from wigy/certify-tw-294-old-road
- Merge pull request #3816 from wigy/certify-wh-35-the-white-council
- Merge pull request #3817 from wigy/certify-td-26-frenzy-of-madness
- Merge pull request #3818 from wigy/certify-tw-359-white-mountains
- Merge pull request #3819 from wigy/certify-dm-18-juoma
- Release v0.295.0
- Merge pull request #3820 from wigy/certify-tw-213-dwarven-ring-of-barins-tribe
- Merge pull request #3821 from wigy/fix/confirm-org-pass-without-movement
- Release v0.296.0
- Merge pull request #3822 from wigy/certify-td-24-fever-of-unrest
- Merge pull request #3823 from wigy/certify-le-15-hendolen
- Merge pull request #3824 from wigy/certify-dm-169-forgotten-scrolls
- Merge pull request #3825 from wigy/certify-dm-147-knowledge-of-the-enemy
- Merge pull request #3826 from wigy/certify-dm-128-fate-of-the-ithil-stone
- Merge pull request #3827 from wigy/certify-dm-103-wraith-lord
- Merge pull request #3828 from wigy/fix/trophy-to-influencer
- Release v0.297.0
- Merge pull request #3829 from wigy/fix/lost-in-regions-moving-only
- Merge pull request #3830 from wigy/fix/neeker-breekers-lone-avatar
- Merge pull request #3831 from wigy/fix/untap-resource-permanent-events
- Merge pull request #3832 from wigy/fix/fireworks-untap-phase
- Merge pull request #3835 from wigy/fix/white-tree-untap-phase
- Merge pull request #3833 from wigy/fix/snuffler-deny-scout-combat-short-events
- Merge pull request #3849 from wigy/certify-le-85-orc-raiders
- Merge pull request #3834 from wigy/fix/lucky-search-during-combat
- Merge pull request #3836 from wigy/fix/h2-influence-overflow
- Merge pull request #3837 from wigy/fix/wizards-trove-drafted-storage
- Merge pull request #3838 from wigy/fix/stat-max-cap-never-lowers
- Merge pull request #3839 from wigy/fix/palantir-any-phase
- Merge pull request #3840 from wigy/fix/windlord-no-untapped-bearer
- Merge pull request #3841 from wigy/fix/hazard-short-event-chain-response
- Merge pull request #3843 from wigy/fix/multi-race-attack-modifiers
- Merge pull request #3844 from wigy/fix/rank-upon-rank-assassin-sub-attack
- Merge pull request #3845 from wigy/fix/trophy-combat-prowess
- Merge pull request #3846 from wigy/certify-td-156-the-riddle-game
- Merge pull request #3847 from wigy/certify-td-147-rhun
- Merge pull request #3848 from wigy/certify-dm-93-tribal-banner
- Merge pull request #3850 from wigy/certify-wh-88-keys-of-orthanc
- Merge pull request #3842 from wigy/fix/dark-quarrels-cancel-shadowed
- Merge pull request #3851 from wigy/certify-as-135-troth-ring
- Merge pull request #3852 from wigy/certify-as-99-sack-over-the-head
- Merge pull request #3853 from wigy/certify-as-36-ride-against-the-enemy
- Release v0.298.0
- Merge pull request #3854 from wigy/fix/prisoner-not-play-target
- Merge pull request #3855 from wigy/fix/many-turns-other-company
- Merge pull request #3856 from wigy/certify-dm-84-reluctant-final-parting
- Merge pull request #3857 from wigy/fix/sacrifice-of-form-multi-attack
- Merge pull request #3858 from wigy/certify-as-37-short-legs-are-slow
- Merge pull request #3859 from wigy/fix/cock-crows-rescue-prisoner
- Release v0.299.0
- Replace qa-runner.yml with shipwerk.yml
- Merge pull request #3860 from wigy/fix/h2-strike-plan-budget
- Merge pull request #3861 from wigy/fix/run-image-as-node

## 0.299.0 — 2026-12-28

Short Legs and Reluctant Partings

### Game Engine

- Short Legs Are Slow (as-37): `region-movement-limit` gains a company-scoped condition context (hobbits, non-hobbits, characters) and a `noStarterMovement` flag; companies with at least as many Hobbits as non-Hobbits move one region less and lose starter movement
- Reluctant Final Parting (dm-84): new `discard-allies-away-from-home` effect discards allies at Under-deeps sites or away from the Haven nearest their playable sites (The Balrog ally exempt)
- Sacrifice of Form now fails only the current attack of a multi-attack creature; the remaining attacks against the Wizard are dropped instead of all being defeated
- Many Turns and Doublings only offers to reduce the hazard limit of the company currently facing hazards
- Characters held prisoner are no longer offered as play targets (e.g. Vilya on a captured Elrond, CoE 3.III.4)

### Card Certification

- Certified as-37 Short Legs Are Slow and dm-84 Reluctant Final Parting

### AI

- Heuristics 2 values discarding a hazard host that holds one of its characters prisoner as a rescue (e.g. The Cock Crows on a Troll-purse holding Elrond)

### Documentation

- README project status and card test coverage refreshed

## 0.298.0 — 2026-12-27

The Riddle Game Begins, Permanents Untap Early

### Game Engine

- The Riddle Game (td-156): new `riddle-game` effect and pending resolution for a site-phase opposed riddling contest between one character of each player at a shared site
- Ride Against the Enemy (as-36): new `reveal-character-attack` effect that reveals a character from hand and makes it attack a company moving through a Wilderness
- Sack Over the Head (as-99): company-vs-company capture hosts via the new `cvcc-capture-off-to-side` effect
- Troth-ring (as-135): bearer item body-check modifiers now apply to non-combat character body checks too
- Keys of Orthanc (wh-88), Tribal Banner (dm-93) and Rhûn (td-147) implemented on existing DSL support
- Resource permanent-events (e.g. The White Tree, Fireworks) may be played during the untap phase (CoE 2.1.1)
- Saruman's Palantír and the Palantír of Annúminas may be used in any phase
- Hazard short-events are offered as chain responses during movement/hazard
- Stat maximums cap bonuses but never lower a stat that is already above the maximum
- Trophy prowess bonuses apply when facing creature strikes
- Attack-defeated permanents are discarded when any sub-attack of a multi-attack is defeated
- Race-gated attack modifiers apply to every race of a multi-race creature
- A drafted Wizard's Trove in play can transfer storage to a Wizardhaven
- Lucky Search is disallowed during combat (CoE 3.1.1); Little Snuffler's scout denial is enforced on combat-window resource short-events
- Neeker-breekers can no longer be played against an all-avatar company
- Lost in Border-/Shadow-lands and Wraith-lord are no longer playable on stationary companies

### Card Certification

- Certified as-36 Ride Against the Enemy, as-99 Sack Over the Head, as-135 Troth-ring, dm-93 Tribal Banner, le-85 Orc-raiders, td-147 Rhûn, td-156 The Riddle Game and wh-88 Keys of Orthanc

### Browser UI

- Dark Quarrels offers its cancel-attack option alongside halve-strikes when clicked in hand

### AI

- AI no longer plays attack-then-bearer events when it has no untapped character
- Modular AI prices the CoE 3.47 general-influence overflow

### Tests

- Little Snuffler's combat-window scout denial is probed with Thorough Search instead of Lucky Search

### Infrastructure

- Refresh README project status (1536 of 1683 cards certified)

## 0.297.0 — 2026-12-25

Wraith-lord Rises, Forgotten Scrolls Unearthed

### Game Engine

- Wraith-lord (dm-103): `creature-attack-boost` gains a wound body modifier applied as the wound lands, and the add-constraint builder can exempt a fixed race from the hazard limit
- Fate of the Ithil-stone (dm-128): new `invert-on-company-card-play` effect, and company events may also be played at the site-phase play-resources step (`alsoSitePhase`)
- Knowledge of the Enemy (dm-147): additive after-attack play window, `attack.allStrikesFailed` condition context, and a new `remove-discarded-hazard` stored-card ability that removes a just-discarded opponent hazard from the game
- Forgotten Scrolls (dm-169): extra tapped-only item play sites, a new `item-play-attack` effect that makes the bearer face a printed Trap attack, and site-bound resource unlocks
- Fever of Unrest (td-24): site creature-keying grants gain per-mode `when` gates and company-bound keying bypasses
- Hendolen (le-15): tap to cancel a detainment attack, plus direct influence bonus against Elves

### Card Certification

- Certified dm-103 Wraith-lord, dm-128 Fate of the Ithil-stone, dm-147 Knowledge of the Enemy, dm-169 Forgotten Scrolls, le-15 Hendolen and td-24 Fever of Unrest

### AI

- The H2 AI now gives a trophy to the company member who benefits most from its direct influence (e.g. an Orc Captain rather than a Troll Lout)

### Tests

- Allow the printed "Trap" attack label as a non-race attack in the race vocabulary test

### Infrastructure

- Refresh README project status (1528 of 1683 cards certified)

## 0.296.0 — 2026-12-25

Barin's Ring Certified, Organization Guarded

### Game Engine

- Implement the Dwarven Ring of Barin's Tribe (tw-213) effects: prowess, direct influence, corruption and marshalling points that vary for Dwarf bearers, plus tapping a Dwarf bearer to search for a major item

### Card Certification

- Certified tw-213 Dwarven Ring of Barin's Tribe

### Browser UI

- Ask for confirmation before ending the Organization phase while a company still has no destination planned

### Infrastructure

- Refresh README project status (1522 of 1683 cards certified)

## 0.295.0 — 2026-12-25

Palantíri Realigned, Old Road Opens

### Game Engine

- Implement Old Road (tw-294): remote faction influence from a Haven, and document the `remote-faction-influence` DSL effect
- The White Council now scores 1 miscellaneous marshalling point; play-into-MP-pile is gated on an explicit `playInPile` flag (fixes a tw-190 regression)
- Align Palantír is bound to a specific Palantír instead of its bearer, and is now playable during the site phase
- Saruman and Calendal must tap to use a Palantír they bear
- Sage-requiring resources are tagged sage-only so Palantír of Annúminas can fetch them
- Fifteen Birds cancels all attacks of a multi-attack creature
- Great Ship only cancels hazards that target the company
- Marvels Told no longer targets a dual Nazgûl card attacking as a creature
- Unabated in Malice can be played on a non-moving company's site automatic-attack
- Arouse Denizens boost applies to Framsburg's played automatic-attack
- Beorning Skin-changers correctly target Fallen-wizard companies
- Every usable version of a Fallen-wizard's Ruins & Lairs site is offered for character play
- Remove the spurious corruption keyword from The Ring's Betrayal (tw-99)
- Normalize the "coastal-sea" region token to "coastal" in card data

### Card Certification

- Certified dm-18 Jûoma, dm-133 Free to Choose, td-26 Frenzy of Madness, td-53 Passion of Wrath, tw-294 Old Road, tw-331 Stars, tw-359 White Mountains, wh-35 The White Council and wh-116 Winged Change-master (pathless movement for a lone Radagast)

### AI

- Don't play Wizard Uncloaked when there is nothing to return
- Replay the apprentice self-test on the trainer's own card rows

### Tutorial

- Pin turn-2 split destinations to their companies

### Infrastructure

- Give the tutorial playthrough tests their own time budget
- Refresh README project status (1521 of 1683 cards certified)

## 0.294.0 — 2026-12-23

### Features

- **Rule explanations, scenarios & puzzles**: Add puzzle mode: scenarios with a checked goal and solved tracking

### Other changes

- Release v0.292.0
- Changelog for v0.293.0

## 0.293.0 — 2026-12-22

### Features

- **Tournament system**: Add the Tournaments page to the lobby browser UI
- **Rule explanations, scenarios & puzzles**: Add playable scenarios: preset game positions with a goal text

## 0.292.0 — 2026-12-22

Playable Scenarios and a Tournaments Page

### Game Engine

- Playable scenarios: shared scenario definitions with a goal text, a catalog of three hero starter positions and a builder on top of the engine's quick-start skeleton; placement helpers moved out of the test helpers (#3792)

### Game Server

- New `--scenario <id>` mode with a passive server-played opponent that takes forced combat steps and starts acting at scenario start; scenario games are not autosaved, recorded or rated (#3792)

### Web Client

- New Scenarios page and an in-game goal banner for scenario games (#3792)
- New Tournaments page: tournament list, detail view with standings and matches, register/withdraw with a deck picker, start match over the lobby socket, admin controls, a round-ready toast and a lock note in the deck browser (#3791)

### Lobby Server

- `play-scenario` message, `GET /api/scenarios` and a launcher option for scenario games (#3792)
- Scenario games stay out of My Games and human-game export; rejoining the reserved scenario Opponent seat is refused, including when no live scenario server exists (#3792)

## 0.291.0 — 2026-12-22

### Features

- **Tournament system**: Launch tournament round games and advance rounds from game results
- **Rule explanations, scenarios & puzzles**: Add "Why?" explanations to non-viable and viable actions

### Other changes

- Remove the .dev Docker image; build releases from Dockerfile (#3790)

## 0.290.0 — 2026-12-22

### Features

- **Card data & effects DSL**: Add qa-runner.yml so QA Runner can build and run the lobby server
- **Card data & effects DSL**: Guard card effect types against drift between card JSON, the DSL doc and the engine
- **Deck editor & validation**: Add a Playtest vs AI button to the deck editor
- **Game engine (rules reducer)**: Gate Fallen-wizard influence-attempt card reveals by site alignment (rule 10.16)
- **AI agents & simulation harness**: Add a human win-rate target verdict to human-results
- **Sealed deck mode**: Fix the two engine errors found by the sealed-deck win-rate tool
- **Tournament system**: Add the pure Swiss pairing and standings engine
- **Spectating, observing & replay**: Add replay god view for finished games
- **Guided tutorial**: Play the whole scripted tutorial (Mentor's turns and rounds 2–3), not just chapter one
- **Rule explanations, scenarios & puzzles**: Add rule lookup: searchable Council of Elrond rules page
- **AI agents & simulation harness**: Smoke-test self-play for every alignment in the sim harness
- **Spectating, observing & replay**: Ask AI from the replay viewer
- **Tournament system**: Add tournament storage, registration with locked decks and the tournament HTTP API

## 0.289.0 — 2026-12-22

Ask the AI About Replays and Look Up the Rules

### Web Client

- Replays gain an Ask AI control in the replay bar: the lobby runs a one-shot explain process on the current position and shows the AI's analysis. The explain child's whole process group is killed on timeout or output cap, and timeouts and child failures are reported as readable errors (#3786)
- New searchable Rules page with a nav link for browsing and searching the Council of Elrond rules (#3785)

### Lobby Server

- New `POST /api/replay/:id/frames/:n/ask-ai` endpoint that spawns the explain process for a replay frame (#3786)
- New `GET /api/rules` and `GET /api/rules/:id` endpoints backed by a Council of Elrond rules parser and search index; rules now end at `###` subheadings (#3785)

### Text Client

- New explain-position mode used by the replay Ask AI feature (#3786)

### Infrastructure

- The Docker image now includes `docs/coe-rules.md` for the rules lookup (#3785)

## 0.288.0 — 2026-12-22

Full Scripted Tutorial and Replay God View

### Tutorial

- The guided tutorial now plays the whole script: after the player's first End Turn the Mentor's turn begins and rounds 2 and 3 follow, ending with a new "Tutorial complete" card recapping every lesson. Saves from the old chapter-one ending resume on the Mentor's first turn (#3784)

### Game Engine

- My Precious: the attacker now chooses which of the defender's rings to discard, with candidates found in and discarded from the defender's zones (#3780)
- Granted deck-search actions that an in-play cancel-deck-search card would cancel are no longer offered as legal actions (#3780)
- Fallen-wizard influence attempts now gate revealing a matching card by site alignment (rule 10.16) (#3778)

### Web Client

- Replays of finished games gain a "Both hands" god view that shows both players' hands, piles and face-up on-guard cards (#3782)
- The deck editor gains a Playtest vs AI button that starts a game against the AI with the deck being edited (#3776, #3777)

### Lobby Server

- New pure Swiss pairing and standings engine for tournaments (#3783)
- Minimal OpenTelemetry setup (traces and logs over OTLP/HTTP, enabled only when `OTEL_*` variables are set) with errors from replay handling reported and telemetry flushed on shutdown (#3782)

### AI and Simulation

- New alignment smoke check and `alignments` CLI that runs self-play for every alignment and reports engine errors (#3781)
- `human-results` now reports a verdict against the human win-rate target (#3779)

## 0.287.0 — 2026-12-21

Card Effect Drift Guard and QA Runner Setup

### Tests

- New integrity test that keeps card effect `type` strings in agreement across card JSON, the `CardEffect` type, the card effects DSL doc and the engine source, so a mistyped or undocumented effect type fails the build instead of silently doing nothing (#3775)
- New lobby-server test validating the QA Runner configuration (#3774)

### Documentation

- Card effects DSL doc gains a section covering eleven effect types used by certified cards that had no dedicated section (e.g. `force-check-all-company`, `flattery-cancel-attack`, `agent-tap-influence`) (#3775)
- README gains a QA section describing how QA Runner builds and runs the lobby server for every commit (#3774)
- New `VISION.md` describing the project's vision

### Infrastructure

- New `qa-runner.yml` so QA Runner can build the `Dockerfile` and run the lobby server on port 8080 (#3774)
- Dockerfile now copies the sim package's `package.json` before `npm ci`, fixing the workspace install (#3774)

## 0.286.0 — 2026-12-21

Indûr Dawndeath's Item Discard Unfrozen

### Web Client

- Indûr Dawndeath: the hazard player can now click the opponent's item to choose which one Indûr discards (per CRF 22), in both the single-company and overview views, instead of the game freezing with nothing clickable (#3773)

### Tests

- New browser test for resolving a forced item discard from an opponent's company (#3773)

## 0.285.0 — 2026-12-21

Cached Rings and Folco's Recruit Made Clickable

### Web Client

- Rumours of Rings: a ring kept off to the side with Rumours of Rings is now clickable after a gold-ring test and can be played directly from the browser, since the play offer refers to a card in play rather than in hand (#3771)
- Folco Boffin: when a hobbit in hand can be both played normally and used for Folco's discard-to-recruit, clicking it now opens a menu offering both normal play to a company and replacing the in-play character, instead of the recruit option being unreachable (#3772)

### Tests

- New browser tests for clicking a Rumours of Rings cached ring and for the character-replace menu alongside normal play (#3771, #3772)

### Documentation

- Card tests README progress refreshed

## 0.284.0 — 2026-12-20

Rumours of Rings Cache Unlocks Unique Rings

### Game Engine

- Rumours of Rings: a unique ring (e.g. a Dwarven Ring) kept off to the side with Rumours of Rings can now be played after a gold-ring test; the uniqueness check no longer counts the cached ring itself, while any other copy in play still blocks it (#3770)

### AI

- Modular AI (H2): strike assignment now accounts for a character's own untapped item or ally that can cancel the strike (e.g. Elven Cloak against a Wilderness-keyed attack), modelling the cancel as leaving the character untouched and forfeiting the kill MP (#3769)

### Tests

- Extended Rumours of Rings card test for playing a cached unique ring; new H2 combat test fixture for Elven Cloak cancelling a Giant strike (#3769, #3770)

## 0.283.0 — 2026-12-20

Palantír of Minas Tirith Reveals Both Decks

### Game Engine

- Palantír of Minas Tirith: the player now looks at the top five cards of both play decks (own first, then the opponent's) before they are shuffled back on top, reusing the Mirror of Galadriel peek view, instead of the decks being shuffled unseen (#3768)

### Documentation

- Card effects DSL docs updated for the new look-then-shuffle behaviour of `shuffle-deck-top` (#3768)

### Tests

- Extended Palantír of Minas Tirith card test and updated the Palantír of Osgiliath duplicate-Minas-Tirith test for the new flow (#3768)

## 0.282.0 — 2026-12-20

Combat Cards Become Clickable

### Game Engine

- Indûr Dawndeath: the hazard player now chooses which item is discarded by the on-tap forced discard, per CRF 22; the Leaf Brooch substitute offer still goes to the item's owner (#3767)

### Web Client

- Many Foes He Fought (and other halve-strikes / multi-strike-option cards) can now be clicked in hand during the pre-assignment window instead of rendering as unplayable (#3765)
- Great-shield of Rohan is now highlighted and clickable to dodge a strike in the combat view (#3766)

### Tests

- New browser tests for the combat dodge-strike action and Many Foes He Fought hand click; updated Indûr Dawndeath card test (#3765, #3766, #3767)

## 0.281.0 — 2026-12-19

Umami Tracks Screens and Playing Time

### Web Client

- Umami analytics now records a page view per lobby screen, game-start and game-end events with minutes played, and a periodic `/game/playing` page view every five minutes of active play so visit duration reflects time spent in games (#3764)

### Tests

- New unit tests for the browser analytics reporting module (#3764)

## 0.280.0 — 2026-12-19

Giant Spiders Item Salvage Fix

### Game Engine

- A character discarded by Giant Spiders (tw-40) on a body check equal to its body no longer offers item salvage; since the check did not fail, the character's items are discarded with him (CRF 22). Item salvage is still offered when the roll exceeds body, e.g. Orc/Troll discard under CoE 3.I.3 (#3763)

### Tests

- Rule 8.31 item-salvage test aligned with the failed-body-check rule: an Orc discarded on his printed discard number discards his items instead of entering item salvage (#3763)

### Documentation

- Card test coverage README refreshed

## 0.279.0 — 2026-12-19

Dire Wolves and Thunder's Companion Certified

### Cards

- Dire Wolves (td-13) certified (#3762)
- Thunder’s Companion (td-75) certified (#3761)

### Documentation

- Project status and card test coverage READMEs refreshed

## 0.278.0 — 2026-12-18

The Under-grottos Gold Ring Fix

### Game Engine

- The Under-grottos now applies its +2 modifier to every gold ring test made at the site, including the ba/as printings, via a ring-test modifier (#3759, #3760)

### Documentation

- Card test coverage README refreshed

## 0.277.0 — 2026-12-18

Abductor, Framsburg and Combat Fixes

### Game Engine

- Fellowship (tw-240) and other company-bound permanent events are now discarded when Abductor (tw-1) discards a wounded company member (#3758)
- Framsburg (td-175) only offers creatures keyable to a single Wilderness (or other allowed) region as its automatic-attack, so Giant Spiders ({w}{w}) is no longer playable there (#3757)
- Creatures played as a site's automatic-attack (e.g. Cave-drake at Framsburg) now keep their "attacker chooses defending characters" rule (#3754)
- Dodge strike events such as Block are no longer offered to an already-tapped character, and the roll preview names the card instead of a generic "Dodge" (#3755)

### Web Client

- Two or Three Tribes Present hazard menu choices now name the creature type being announced (#3753)

### AI

- H2 now prices allies discarded by destination-gated company-movement restrictions (Mistress Lobelia, Nenseldë the Wingild), so it no longer plays them and then moves away (#3756)

### Documentation

- Card test coverage README refreshed

## 0.276.0 — 2026-12-18

Long Dark Reach and Hundreds of Butterflies Fixed

### Game Engine

- Creatures forced to attack via Long Dark Reach (e.g. Cave-drake) now keep their "attacker chooses defending characters" rule, with combat starting in the cancel window as with The Great Hunt (#3752)
- Hundreds of Butterflies (dm-142) may now only target a tapped character, instead of being playable on wounded or untapped characters just to raise the hazard limit (#3751)

### Documentation

- Card test coverage README refreshed

## 0.275.0 — 2026-12-17

Lost in Shadow-lands Certified, Influence and Corruption Fixes

### Game Engine

- Differently-valued restricted direct-influence bonuses on one card are now separate allotments, so Gimli controlling an Elf follower no longer loses his +2 DI against the Iron Hill Dwarves (#3750)
- Weariness of the Heart (tw-111, le-149) is no longer a corruption card, so it can be played on a character who already received a corruption card that turn; its prowess use still cannot be duplicated on the same character (#3749)

### Card certifications

- Lost in Shadow-lands (le-120) (#3748)

### Documentation

- Card test coverage README and project status refreshed

## 0.274.0 — 2026-12-17

Mirror of Galadriel Lets You Look, Five Cards Certified

### Game Engine

- Mirror of Galadriel now shows the player the top five cards of the chosen play deck before shuffling them back, with the looked-at cards hidden from the opponent (#3747)
- Creature card effects now apply to attacks forced by Long Dark Reach and The Hunt, so e.g. Giant Spiders discard a character whose body check equals its body (#3744)
- Dreams of Lore scores its printed 2 marshalling points while borne by its sage, not only once stored (#3743)
- Storing a non-item resource event (The Windlord Found Me, Rescue Prisoners, etc.) no longer forces a corruption check (#3742)

### Card certifications

- Early Harvest (as-26): new faction-return-check effect; targets only factions playable at a Border-hold (#3746)
- Fair Travels in Border-lands (tw-233): per-Border-land hazard limit reduction with a floor of 2 (#3745)
- Mountains of Shadow (tw-287): region shortcuts reusing the Ash Mountains machinery (#3741)
- Eun (dm-9): covered by the generic agent rules (#3740)
- Eärcaraxë at Home (td-22): augmented Isle of the Ulond attack lets the attacker choose defending characters (#3739)

### Documentation

- Card test coverage README and project status refreshed

## 0.273.0 — 2026-12-17

Enduring Tales Stops Recycling Played Events

### Game Engine

- Short events that resolve instantly when played (Lucky Search, Horns, Horns, Horns, Dark Tryst, Eyes of Mandos) are no longer mistaken for hand discards, so Enduring Tales and Pale Dream-maker no longer offer to put the played event back on top of the play deck (#3737, #3738)

### Web Client

- Starting-site selection stays clickable after closing the site deck browser without picking, so a player is no longer stuck when the opponent has already finished (#3736)

### Documentation

- Card test coverage README refreshed

## 0.272.0 — 2026-12-16

Magic Ring of Fury Certified

### Cards

- Magic Ring of Fury (le-318) certified: grants warrior skill, +2 prowess if the bearer is already a warrior, cannot be duplicated on a character; added the missing magic-ring keyword so a minion gold-ring test can offer it (#3735)

### Documentation

- Certification engine-support notes, card test coverage README and project status refreshed

## 0.271.0 — 2026-12-16

Rules Tightened on Hazard Limits, Wounds and Recruits

### Game Engine

- Playing Black Vapour or Prowess of Age from hand to counter an attack cancel now counts against the hazard limit, and the play is non-viable once the limit is reached (#3731)
- Wounds from Escape now fire the company-member-wounded trigger, so Something Has Slipped applies its prowess penalty to later attacks (#3732)
- A successful Riddling Talk guess cancels all attacks of a multi-attack creature instead of just one (#3733)
- Recruiting a character via an event (A Chance Meeting, We Have Come to Kill) enforces company composition rules: size limit away from a haven, race mixing, single leader and Ringwraith companies (#3734)

### Documentation

- Card test coverage README refreshed

## 0.270.0 — 2026-12-16

Come at Need Holds Allies in Wait

### Game Engine

- Held-ally mechanic for Come at Need: an ally set aside from hand attacks opposing companies moving to a site where it is playable, and can be returned to hand during organization (#3728)
- Allies in a kill pile now score their MP as kill points (#3728)
- New hazard-limit-modifier path condition for site paths containing a given region type, and company-targeting short events honour their `when` condition against cards in play (#3729)
- Creature attack boosts can be restricted to hazard creatures played against the company, so automatic-attacks and agents are not boosted (#3725)
- Shared helper resolves active region-type remaps (Fog, Fell Winter) from the cards in play (#3730)

### Cards

- Certified as-25 Come at Need (#3728), td-151 Secret News (#3726), tw-236 Fair Travels in Shadow-lands (#3729) and tw-260 Horses (#3725)

### Web Client

- Movement-path region icons reflect Fog/Fell Winter region-type remaps (#3730)
- Anduin River opens a mode menu so its no-tap hazard-limit mode is reachable (#3727)
- Request Certification button for uncertified cards on the sealed card listing (#3724)

### Documentation

- Card DSL and engine-support catalog entries for the held-ally mechanic and new hazard-limit conditions (#3728, #3729)
- README project status and card test coverage refreshed

## 0.269.0 — 2026-12-15

Sealed Deck Mode Opens Its Packs

### Lobby & Sealed Play

- New sealed deck mode: sealed products, print sheets and pack opening, with every card now carrying its print rarity (#3722)
- Sealed page for choosing a mode and opening packs; sealed sessions and opened products are stored in the lobby (#3722)
- Sealed decks are built in the deck editor, validated against the opened cards, and receive all sites of their starter's side (#3722)
- Sealed decks play only against other sealed decks, with their own ratings and scoreboard (#3722)
- The AI gets a new sealed deck every Friday, and the deck editor gains an Auto-build option (#3722)
- Card popularity statistics count how often humans play each card, skipping malformed decks (#3722)

### Game Engine

- Waiting Shadow no longer freezes the game, and starting items are no longer placed on the wrong characters (#3722)
- A character taken prisoner now discards its allies, and Noble Hound is discarded with its controlling character's capture (#3716)
- Card-triggered attacks no longer receive automatic-attack modifiers (#3714)
- Troll-purse can be revealed on-guard when an item is played (#3713)
- Black Vapour is playable from hand to counter an attack cancel (#3712)
- Lure of Expedience triggers when a scout gains an item via Lucky Search (#3711)

### Cards

- Certified as-69 The Ithil-stone (#3721), tw-218 Dwarven Ring of Thélor's Tribe (#3719), tw-219 Dwarven Ring of Thrár's Tribe (#3720), tw-318 Ringlore (#3718) and tw-325 Secret Passage (#3717)

### Web Client

- Prisoners held by hazard host cards are shown in the browser UI (#3723)
- Replay button for Monstrosity of Diverse Shape's spawn-replay-creature effect (#3715)
- The undo countdown shows plain card names (#3722)
- Removed the Map button, which did the same as clicking the map (#3722)

### Documentation

- Sealed deck mode spec settled (real pack contents, sealed rules, 7-day pools, the AI's weekly deck) and player guide section on sealed play (#3722)
- README project status, rules and card test coverage refreshed

## 0.268.0 — 2026-12-14

Sealed Deck Mode Drafted

### Documentation

- Implementation plan for a sealed deck mode (specs/2026-12-14-sealed-deck-mode.md)
- Markdown lint fixes for the sealed deck mode spec (#3710)

## 0.267.0 — 2026-12-11

Seized by Terror Breaks the Fellowship

### Game Engine

- Seized by Terror splitting a character off a company now fires company departure checks, so company-bound events like Fellowship are discarded as they should be (#3709)

### Tests

- Regression test for Seized by Terror discarding Fellowship when it splits a character off

## 0.266.0 — 2026-12-11

Chain Panel Opens to Muster

### Web Client

- The chain-of-effects panel now lists character-targeted short-event responses (Muster, New Friendship, ...) as response buttons with a target menu, so they can be played even when the panel covers the target character (#3708)

### Tests

- Regression test for character-targeted short-event responses in the chain panel

## 0.265.0 — 2026-12-10

Assassins Meet Their Match

### Game Engine

- Cancel-attack effects (e.g. Torque of Hues) can now be played at the start of each later attack of a multi-attack creature (Assassin, Slayer, Nameless Thing), and canceling such an attack removes its unresolved strike assignment (#3705)
- A played short event parked on the chain is no longer treated as a hand discard, so Enduring Tales no longer offers to recycle Desire All for Thy Belly as it is played (#3707)
- Brigands now forces the company item discard when its strike wounds a character who is then eliminated by the body check (#3704)
- A follower split off by Seized by Terror is released from its controller's direct influence and reverts to general influence (#3703)
- Lucky Search's scout now takes control of the found item before facing the strike, so the item's abilities (Enruned Shield, weapon bonuses) can be used against it (#3700)

### Card Data

- The Arkenstone's untap-a-Dwarf ability is usable in any phase of the resource player's turn (#3702)
- Nazgûl, Leucaruth and other creatures that "may also be played at sites in these regions" are now keyable to a non-moving company's site region (#3699)

### Web Client

- Enduring Tales' recycle-hand-discard choice is rendered as a "Put card on Play Deck" button in the action panel (#3706)
- Ungoliant's Progeny's +1 prowess/detainment option is shown as a combat button (#3701)

### Tests

- Regression tests for Assassin later-attack cancels (tw-008), Enduring Tales with played short events (ba-16), Brigands on eliminated characters (tw-17), Seized by Terror follower release (dm-88), The Arkenstone in any phase (tw-341), Lucky Search item control (tw-269), and site-in-region keying (as-14, as-16, tw-107)

## 0.264.0 — 2026-12-10

Lucky Search Finds Its Scout

### Game Engine

- Lucky Search's deck-search attack now pre-assigns its single strike to the scout and starts combat at strike resolution, so the attacker can no longer redirect the strike to another company member (#3697)
- Capped weapon prowess modifiers now apply before uncapped ones (CoE 6.1.4), so Thorin II bearing Wormsbane fights Orcs at prowess 10 instead of having his +3 vs Orcs swallowed by the weapon's maximum (#3698)

### Tests

- Regression test that Lucky Search's strike always goes to the scout (tw-269) (#3697)
- Regression test for Thorin II's +3 vs Orcs applying after Wormsbane's weapon maximum (tw-183) (#3698)

## 0.263.0 — 2026-12-09

New Friendship Joins the Flattery

### Game Engine

- Flatter a Foe's flattery attempt now opens a reactive window and is treated as an influence check: the flatterer's influence check-modifiers are summed and consumed, and influence boosts played mid-chain apply inline instead of stalling the resolving chain (#3696)

### Card Data

- New Friendship (tw-292) can now boost a Flatter a Foe influence check, gated by the new `pending.influenceCheckTargetsMe` context flag (#3696)

### Tests

- Regression tests for New Friendship boosting a flattery attempt (td-116) (#3696)

### Documentation

- Card effects DSL reference documents New Friendship on flattery reactive windows (#3696)

## 0.262.0 — 2026-12-09

Kill Points Restored for Balrog and Spawn

### Card Data

- Balrog of Moria (tw-12) and the Spawn hazard events (ba-21, ba-24, ba-27, ba-28) now store their points as `killMarshallingPoints`, so defeating them awards kill MPs instead of 0 (#3694)

### Game Engine

- Wizard's Laughter (tw-362) and Poisonous Despair are no longer offered as plain short-events where they would be discarded for no effect; they are only playable as the reactive cancel-influence response (#3695)

### Tests

- Regression tests for tw-12 kill MPs (#3694) and tw-362 plain-play suppression (#3695)

## 0.261.0 — 2026-12-09

Untap Loopholes Closed

### Game Engine

- Where There's a Whip (le-254), Washed and Refreshed (td-164) and Healing of Nimrodel (dm-135) now untap characters through `applyCharacterStatusChange`, so bearer-cannot-untap locks (Seize Prisoners) and skip-next-untap effects (Fireworks, Fled into Darkness) are honoured (#3693)

### Tests

- Regression tests for untap locks on le-254, td-164 and dm-135 (#3693)

## 0.260.0 — 2026-12-08

Untap Locks Hold Firm

### Game Engine

- Every character status change now goes through one shared rule (`applyCharacterStatusChange`): untapping is not healing, and bearer-cannot-untap and skip-next-untap locks are honoured by company-wide grants (Strangling Coils, Herb-lore), short events (Hundreds of Butterflies, The Sun Unveiled, Narya), play options (And Forth He Hastened, Halfling Strength, Above the Abyss, Angband Revisited), The Ring Leaves Its Mark and untap-companion-at-site grants (Wûluag, Bûrat, Tûma) (#3689, #3691)
- Grant-action untaps (The Arkenstone, Healing Herbs, Waybread) no longer offer untap-locked targets that would stay tapped (#3691)
- Strangling Coils no longer heals wounded company members (#3689)
- All character-leaves-play paths unified into `removeCharacterFromPlay`: Radagast's Black Bird returns to hand when its bearer fails a corruption or Free Council check, and a follower captured by No Better Use is released under general influence (#3690)
- Sideboarding with a Nazgûl checks the hazard limit and gives the resource player a chance to respond (#3688)
- Mine or No One's (ba-68) can no longer be stacked on The Balrog outside the organization/site windows; Hoarmurath Unleashed (le-193) is no longer offered as a no-effect short event outside combat (#3683, #3692)
- Pallando the Soul-keeper: a defending minion eliminated in CvCC gives the roller kill points (#3682)
- Body-check need numbers match the resolver, including item, global, bearer-combat and opposing-weapon modifiers; one side-agnostic CvCC body check serves attacker and defender (#3678, #3680)
- Flatter a Foe applies DI bonuses against the attacking race (#3677)
- Company departure events are swept before combat pauses for a trophy/storage offer; company-others modifiers read only items in use (#3672, #3674)
- Successful riddling rolls are reported and seized-by-terror rolls are labelled by card name (#3668)

### Card DSL

- `heal-target-character` replaced with `set-character-status` plus `when`; Well-preserved (as-108) now untaps a wounded character (#3689)
- New `reveal-opponent-discard-top` marker replaces Pallando's id check in projection (#3684)
- Four reveal-and-choose pending kinds unified into one `reveal-choose` (#3670)
- Ally/character tap extra-M/H-phase effects merged into `tap-self-extra-mh-phase` (#3669)
- Dead `roll-check` grant-action apply type removed (#3685)

### Web Client

- Table-driven no-default choice buttons in the instruction renderer (#3686)

### Lobby Server

- One malformed mail file no longer empties the whole inbox or sent list; mail, my-games and ratings share the JSON store (#3687)
- Scoreboard and admin pages share one win-reason formatter (#3679)
- Declarative pattern-route tables and a single AI opponent table and game-launch skeleton (#3673, #3675)

### AI / Simulator

- Shared neural-net runtime (`nn-runtime.ts`); apprentice no longer crashes on unknown action types (#3671)

### Refactoring

- Engine: shared hazard-limit charging, resource short-event enumerator and gates, keyed-creature emitter for non-hand creature plays, end-of-turn helpers, combat-finalize disposals and resolver company walkers (#3672, #3674, #3676, #3681, #3683, #3688, #3692)

## 0.259.0 — 2026-12-08

Agent Influence Plays by the Rules

### Game Engine

- Agent influence attempts reworked: granted attempts run the full rule-9.04 reveal, previews and rolls share one modifier computation, home-site and faction checks honour region and site-type playability, and allies playable at the agent's home site count as sharing it (#3661, #3662, #3663, #3664)
- Terror Heralds Doom's +2 applies to opponent-influence attempts; Twisted Tales and Your Welcome Is Doubtful honour a banked agent influence boost; Your Welcome Is Doubtful requires the agent at the company's site; Lobelia Sackville-Baggins has no native influence ability (#3664)
- Tapping or untapping a shared site card now affects every company standing on it (#3667)
- Eärcaraxë at Home (td-22) raises the hazard limit for coastal site paths (#3656)
- Secret Passage (tw-325) only restricts creatures when moving to a Ruins & Lairs site (#3659)
- Only-creatures-keyed-to-site restrictions (including Mount Doom's bypass) honour keying `when` conditions (#3660)
- No special movement may reach or leave an Under-deeps site; named-region-crossing hazard-limit delta applies only to Special moves (#3643, #3653)
- A leader failing a corruption check now fires leader-leaves-company; Free Council corruption checks honour player-scoped check-modifiers (#3648, #3655)
- Press-gang capture sweeps the departed company's leave events (#3645)
- Ally/character-tap extra movement/hazard phase handler accepts every offered source (#3652)
- Spider of the Môrlat (dm-110) tagged with the spawn keyword (#3651)

### Card DSL

- Flattery, seized-by-terror and burglary rolls expressed as `dice-check` (#3665)
- Eärcaraxë at Home victory exclusion moved into card data (#3666)
- `site-untap`, `item-untap` and `roll-untap-site` unified into `untap-target` (#3657)
- Region-count and name-match hazard limits folded into `hazard-limit-modifier` (#3658)
- Only-creatures-keyed-to-site variants folded into one gated kind (#3654)

### Refactoring

- Engine: shared check-modifier matching, unified constraint-kind builders, state factories, `viableAction`/`passAction` builders, company departure sweeps, short-event resolver table and `activeCompanyAt()` helper (#3642, #3644, #3645, #3647, #3649, #3650, #3655)
- Simulator: shared CLI job fan-out helpers and attack stat resolver (#3646)

## 0.258.0 — 2026-12-08

Card Effects Move Into Card Data

### Game Engine

- Arkenstone, Waybread and Jewel of Beleriand no longer untap (and thereby heal) wounded characters; untapping is not healing (#3640)
- Spawn-replay of creatures (Monstrosity of Diverse Shape) now honours in-play creature keying grants such as A Pack at the Door (#3617)

### Card DSL

- Special-movement destinations (Gwaihir, Eagle-mounts, Paths of the Dead) expressed as card data via `destinationFilter` (#3637)
- New generic `bonus-item-unlocked` effect for item-unlocking cards (wh-120, wh-83, le-243, dm-32, le-382) (#3638)
- Belegaer (td-100) expressed as named-region-crossing data (#3628)
- To Fealty Sworn's Free-hold/not-Bag-End site gate moved into card data with a generic unique-faction-played-at-site condition (#3629)
- Hardcoded grant-action target lists moved into `targets` data (#3631)
- `return-self-to-hand-when` folded into `discard-self-when` with `to: hand` (#3630)
- `enqueue-corruption-check-all-in-play` merged into `force-check-all-in-play` (#3634)

### Web Client

- Riddling Talk now shows its Roll button and name picker (#3636)

### Refactoring

- Engine: shared in-play effects scan, `activeCompany()` helper, generic viable-action indexing, spent short-event mode helpers and agent hazard emitter helpers (#3616, #3618, #3619, #3620, #3621)
- Web client: selection-slot factory, shared situation-banner and choice-list builders, company-block click closures, map-marker factories, hand-action finder, pile sub-flow and modal scaffolding (#3622, #3624, #3626, #3632, #3635, #3639)
- Lobby: declarative route table, HTTP API wire types shared via `@meccg/shared`, deduplicated AI-launch handlers (#3625, #3627, #3641)
- Simulator: deduplicated CLI deck cache, rate checks, save restore and alignment site ids (#3623)

### Infrastructure

- `pr-check` now auto-merges green, conflict-free PRs (#3633)

## 0.257.0 — 2026-12-07

Cards in Play Fit the Screen

### Web Client

- The cards-in-play row now scales down to fit the screen width (and wraps as a last resort) so large numbers of permanent events and set-aside items no longer run off the screen edges (#3615)

## 0.256.0 — 2026-12-05

Fallen-Wizard Stages Count Their Allies

### Game Engine

- Stage allies now count toward a Fallen-wizard's stage points (#3612)
- Characters removed from the game (e.g. an undrafted Frodo or Bilbo) no longer incur the elimination marshalling-point penalty (#3613)

### Web Client

- Forced discards such as Echoes of the Song now offer one button per candidate card to discard (#3614)

## 0.255.0 — 2026-12-05

Final Score Stays on the Table

### Web Client

- Auto-pass no longer sends the game-over "finished" action, so the final scoring table stays visible instead of dropping straight back to the lobby (#3611)
- Raised hand arc no longer flickers up and down when hovering cards at the screen edges (#3610)

## 0.254.0 — 2026-12-04

The Reach of Ulmo Runs Deep

### Cards

- The Reach of Ulmo (dm-82) certified: +2 to the Under-deeps movement roll, cancels Great Ship and Ford, may be played when an Under-deeps site is revealed (before the roll), discarded when the play deck is exhausted, when a company moves Under-deeps to Under-deeps, or at end of turn after Great Ship or Ford is played; cannot be duplicated (#3608)
- Something Has Slipped (le-139) certified: whenever a character or ally in the target company becomes wounded, every character in the company gets -2 prowess for the rest of the turn, cumulative per wound; discarded at a Haven/Darkhaven at the start of the organization phase (#3607)

### Game Engine

- New hazard pre-roll play window in the Under-deeps roll step; the required roll is re-evaluated when it is made, and plays there count against the hazard limit set afterwards (#3608)
- Great Ship's granted-action constraint is now suppressed by card-effect cancellation in both the legal-action emitter and the reducer (#3608)
- New self-discard triggers for in-play cards: on company arrival with origin/site context, and at end of turn with a `playedThisTurn` context (#3608)
- New `company-member-wounded` event: a company-bound permanent-event can install a turn-scoped company stat modifier each time a member is wounded, fired from strike resolution, wound-eliminates, both sides of CvCC and Noble Hound's prisoner-taking cancel (#3607)

### AI/Simulation

- Apprentice card encoding: `train_exit.py --card-encoding content|id|both` chooses whether a card becomes a vector by its printed content, a learned per-id vector, or their sum; the TypeScript forward pass reads all three (#3609)
- Experiment record: no encoding is measurably better (means within 23 Elo against Heuristics 1, less than the spread between training seeds); content stays the default, and the best raw apprentice so far (`both`, seed 1) reaches -47 Elo (#3609)

### Documentation

- Card test progress refreshed

## 0.253.0 — 2026-12-04

The Value Head Falls Short

### Cards

- Fifteen Birds in Five Firtrees (dm-129): the Gates of Morning condition now counts Gates of Morning in play on either side of the table, not only the defender's (#3604)

### Game Engine

- Cancel-attack `when` conditions now receive a game-wide `inPlay` list of card names, and the Crown of Flowers pairing reinterprets it alongside `defender.inPlay` (#3604)

### AI/Simulation

- Value truncation: Monte Carlo playouts can be truncated and scored by blending in the apprentice's value head, with a new `value-calibration` tool to check value-head calibration (#3605)
- Experiment records: the value head passes calibration but every blend weight gates below Heuristics 1 (λ gates at -73, -157, -215 Elo; even λ = 0.02 as a tie-breaker loses 129 Elo), so value truncation is a no-go (#3605)
- C2 confirmation gate recorded: the Heuristics 1 tie-ordering ranker (`rank=heuristic`) scores +17 Elo, inconclusive at 599 pairs; pooled with the earlier control run it is about +20 Elo [+5, +36] (#3606)

### Documentation

- Card test progress refreshed

## 0.252.0 — 2026-12-03

Known to an Ounce Sets Its Trap

### Cards

- Known to an Ounce (td-39) certified: a hazard permanent-event played on a hoard site or on an at-home Dragon manifestation; any item played at the site (or at the Dragon's lair) forces the company to face all of the site's automatic-attacks again (#3603)

### Game Engine

- Hazard site targets can now also target in-play permanent-events (`orPermanentEvent`), with per-target duplication limits (#3603)
- Site item traps generalised: Troll-purse specifics (prowess bonus, prisoner taking, Orc/Troll automatic-attack requirement) are now opt-in fields; traps on a Dragon at-home card match its lair site (#3603)
- Traps attached to a permanent-event are discarded when their target manifestation leaves play (#3603)

### Documentation

- README project status and card test progress refreshed

## 0.251.0 — 2026-12-03

The Apprentice Learns to Prune

### Game Engine

- My Precious (dm-29): the -1 kill marshalling point is now scored for the player who eliminates him (#3599)

### AI/Simulation

- The apprentice network now receives Heuristics 1's per-candidate prior as an input (#3600)
- New `target-noise` tool measures the test-retest reliability of a search's root statistics; the noise probe shows flat 64 rollouts with sampled-heuristic playouts as the most reliable teacher per second (#3600)
- Cheap outcome games export value-only samples used to train the value and auxiliary heads, curbing value-head overfitting (searched holdout sign accuracy 54% -> 66%) (#3601)
- A ranker agent can now choose and order the Monte Carlo root shortlist, letting the apprentice act as a root pruner (#3602)
- Experiment records: cleaner targets gate at -89 Elo vs Heuristics 1; apprentice as root pruner gates at -97 Elo; Heuristics 1 tie-ordering control +27 Elo, inconclusive (#3600, #3602)

### Documentation

- README project status and card test progress refreshed

## 0.250.0 — 2026-12-02

Waiting Shadow Falls

### Cards

- Waiting Shadow (le-147) certified: taps an untapped Orc, Troll or Man of the defender's choice in the target company, or any one character while Doors of Night is in play (#3598)

### Game Engine

- New `company-tap-one-character` hazard short-event effect, reusing the Stench of Mordor tap-one-character resolution with an optional per-character filter (#3598)
- Company play-target filters gain `target.untappedRaces` and `inPlay` context, so race- and Doors of Night-conditional company targeting is expressed in the DSL (#3598)

### Documentation

- README project status and card test progress refreshed

## 0.249.0 — 2026-12-02

Smarter Influence and Click-to-Target Events

### Web Client

- Character-targeted short events (e.g. Gifts as Given of Old) are played by selecting the card and clicking the highlighted character, so non-unique characters such as Orc Captains can be told apart (#3597)
- Remaining target menus disambiguate duplicate character names by controller, company site or position (#3597)

### AI

- Both AIs play and stack characters under leaders' spare direct influence, keeping general influence free for new characters and against Muster Disperses (#3596)

## 0.248.0 — 2026-12-02

Move Previews, Undo Window and Sharper Search

### Web Client

- Map shows the possible moves of the selected company in every phase, not only when planning movement (#3586)
- Chosen moves get a 2-second undo window before they are committed (#3585)
- Cards the opponent plays pop up face-up so they are not missed (#3569)
- Strider → Aragorn II manifestation swap is clickable from the hand (#3578)
- Horn of Defiance "face all strikes" choice and Alatar's haven Join Attack are offered as combat-view buttons (#3574, #3552)
- Hazard player can pick the surviving opponent company on a failed forced join instead of freezing the game (#3576)
- Play-option hazard choices name the chosen card (Returned Beyond All Hope), and company-targeted granted actions are labelled by company (Dwar the Ringwraith) (#3580, #3555)
- Trouble on All Borders shows a faction badge while in play (#3556)

### Game Engine

- Free Council corruption checks that cannot fail are resolved automatically (#3568)
- A second leader can no longer join a company with planned movement at a haven (#3563)
- Starting item draft enforces the per-character duplication limit (#3560)
- Combat vs. combat-company (CvCC) no longer deadlocks when an attacker leaves before strike assignment (#3561)
- Multi-pick fetches (Longbottom Leaf, Dwarven Ring) end once no eligible card remains (#3577)
- Hazards played from hand can only modify attacks during the movement/hazard phase (#3583)
- Granted-action untaps (Cram) respect Fireworks' skip-next-untap (#3559)

### Cards

- Bring Our Curses Home (dm-48) implemented as a combat-window hazard (#3553)
- Little Snuffler denies Concealment and other scout resources in combat and M/H, not only in the site phase (#3584)
- Pûkel-men alternate keying uses Ruins & Lairs sites in the named regions (#3582)
- Ringil restore gives +5 prowess to any bearer and Reforging stays with the item (#3579)
- Left Behind is no longer playable outside an attack (#3573)
- Many Sorrows Befall and similar chain-cancel short-events are limited to the opponent's M/H phase (#3572)
- Fortress of Isen / Towers bar other Fallen-wizards from the Wizardhaven site (#3571)
- Pick-pocket (tw-80) gains its missing combat effects (#3566)
- More Alert than Most strike reduction applies per Assassin attack, so Concealment no longer cancels all of them (#3565)
- Many Foes He Fought is no longer offered as a no-op short event (#3558)
- Fireworks is playable at Minas Tirith while The White Tree is in play (#3557)
- Wizard's Test is playable by Fallen-wizard avatars (#3554)
- Palantír of Osgiliath can discard Nazgûl played as permanent-events (#3551)
- Map to Mithril and other item-attached events count their corruption points (#3550)

### Card Certification

- Certified Seize Prisoners (le-227), Padding Feet (as-96), Kill All But NOT the Halflings (le-201), Waylaid, Wounded, and Orc-dragged (dm-99), Orc Sniffler (le-33), Giant (le-74) and Pick-pocket (tw-80) (#3588–#3594)

### AI / Simulation

- Monte-Carlo agent gains heuristic rollout policies (+51 Elo) (#3587)
- Sequential Halving root allocation gives +48 Elo at equal budget; a decomposed root search was tried and rejected at -78 Elo (#3570, #3575)
- New `scale` tool prices a budget doubling in Elo: the first rollout doubling is worth about +25 Elo, the second nothing (#3564)
- PIMC diagnostics measure leaf correlation, bias and disambiguation (#3548)
- Expert-iteration apprentice pipeline (data, trainer, inference); generation 0 gates at -368 Elo vs. Heuristics 1 (#3595)
- Heuristics 2 prices plays behind automatic attacks by exact tap odds using a combat outcome calculator (#3549)
- Heuristic AI stops looping return-to-hand/replay on its own command cards, leaves havens with nothing left to do, and picks better Trouble on All Borders targets (#3581, #3567, #3556)
- Wrapped Heuristics 1 state is reset between games in the MC and noisy agents (#3562)

### Documentation

- README project status and card/rule test matrices refreshed

## 0.247.0 — 2026-12-01

Unread Mail Count for Dashboards

### Lobby Server

- New `GET /api/system/mail/:player/unread` endpoint (master-key protected) returns a player's unread inbox count — the same number as the Mail badge — so outside dashboards can show waiting mail without reading it (#3545)

## 0.246.0 — 2026-12-01

Sequential Gate for AI Testing

### Simulation

- `gate --sprt` plays duplicate pairs (same seed and deck pair, agents swapped across seats and decks) and evaluates a pentanomial GSPRT after every pair, stopping parallel workers as soon as the test decides; supports `elo0,elo1`, `gainer` and `non-regression` presets (#3547)
- `--deck-pool train|held-out|ids` rotates the deck pair per seed, keeping held-out decks for confirmation; `--gauntlet` adds non-regression tests after a pass; reports include the pentanomial/trinomial variance ratio and per-matchup scores (#3547)
- Agent random streams can be keyed by role (`agentStreamKeys`) instead of by seat, so two copies of one agent no longer replay identical games and A/A tests are meaningful (#3547)

### Documentation

- AI research report and literature notes (imperfect-information search, expert iteration, representation and beliefs, evaluation methodology), including verified MTG ensemble-determinization findings (#3547)
- Phased improvement plan for the flat Monte-Carlo AI agent (#3547)

## 0.245.0 — 2026-12-01

Engine Doubles Its Speed

### Game Engine

- Movement map is memoized per card pool and alignment instead of rebuilding the region graph and all-pairs distances on every call (#3544)
- Instance-ID lookups share one zone walk and build a per-state index after repeated lookups, preserving first-match order (#3544)

### Game Server

- Player-view projection accepts precomputed legal actions so callers can avoid recomputing them (#3544)

### Simulation

- Sim runner checks legal actions first and projects only the acting seat; same seeds give byte-identical results while throughput roughly doubles (random play 626 -> 1238 decisions/s, heuristic self-play 508 -> 757) (#3544)

## 0.244.0 — 2026-11-24

Press-gang Cuts the Leader's Hold

### Game Engine

- Press-gang (ba-22) resets a pressed follower's `controlledBy` to general influence when it is captured, so the character no longer keeps a one-sided control link to the leader it was taken from (#3543)

## 0.243.0 — 2026-11-20

Lobby Gains Web Analytics

### Lobby Server

- Lobby browser UI includes the Umami web analytics tag (stats.dataplug-oy.com) (#3542)

## 0.242.0 — 2026-11-20

AI Saves Its Hazards for the Right Company

### AI

- Modular AI charges a hazard event played where it does nothing for the hazard plan's use of that card, so it no longer spends its best hazard on a company resting in a haven while the intended target has still to move (#3539)
- Modular AI prices an action that names a discard target by the card's removal mode, so it no longer taps a Ringwraith for Ancient Secrets to discard its own Reaching Shadow (#3540)
- Modular AI can count free general influence as room for MP characters still in the deck, weighted by their chance of being drawn; new tunable `deckHeadroomWeight` ships at 0, so play is unchanged (#3538)
- Modular AI can weight the corruption an item adds by the checks the bearer is expected to face; new tunable `corruptionCheckExposure` ships at 1, so play is unchanged (#3541)

## 0.241.0 — 2026-11-20

AI Backs Corruption Checks and Reads Slayer Right

### AI

- Modular AI taps characters to support corruption checks more like human players: tapping now costs only the site plays still open this turn, and the support is scored on the check's two outcomes (new tunables `selfDenialSitePlays`, `selfDenialSitePhaseOnly`) (#3535)
- Modular AI no longer treats halving the opponent's hazard limit as adding harm, which had overvalued untap sideboard fetches by up to 21 TSD; adds an optional `halvedSlotTsd` cost, off by default (#3536)
- Modular AI resolves single-target attacks such as Slayer and Assassin correctly, with every strike landing on the one character, and no longer prices declining Slayer's cancel-by-tap as a single strike (#3537)

## 0.240.0 — 2026-11-19

AI Drops Dead Cards and Keeps Companies Whole

### AI

- Modular AI no longer credits splitting off a company that a site's automatic attacks would leave with nobody untapped, so it keeps companies large enough to work guarded sites (#3533)
- Modular AI prices items, factions and allies that no reachable site can play as dead cards, so it discards them instead of holding them for dozens of turns (#3534)

## 0.239.0 — 2026-11-19

AI Stops Lingering on Spent Sites

### AI

- Modular AI no longer treats staying on an already-tapped non-haven site as saving the trip out, so companies leave used-up sites instead of idling there (new tunable `spentSiteExitShare`) (#3530)
- Modular AI keeps its own strike assignments: allies that may not be attacked are excluded from the strike roster, and assigning a strike is no longer priced as spending the character's tap, cutting needless passes from 106 to 20 across 557 recorded windows (#3531)
- Modular AI no longer credits staying at a site whose own automatic attacks would leave nobody untapped to play there (#3532)

## 0.238.0 — 2026-11-12

Desire All for Thy Belly Gets Its Buttons

### Web Client

- Desire All for Thy Belly (ba-16) resolutions now render choice buttons for picking a revealed opponent deck card and for choosing the penalty, so the game no longer appears stuck after it resolves (#3529)

## 0.237.0 — 2026-11-12

Granted Leaders Become Fair Targets

### Game Engine

- Play-target filters now see keywords granted by borne cards, so Smart and Secret (le-229) can target a character made a leader by By the Ringwraith's Word (le-174) (#3528)

### Web Client

- Faction-targeting hazard play choices, such as Trouble on All Borders (as-40), now name the target faction instead of a generic "Play hazard" label (#3527)

## 0.236.0 — 2026-11-12

Armory Releases Its Unique Treasures

### Cards

- Unique items stored under an Armory (dm-116), such as Thrór's Map, no longer block themselves as "unique and already in play" when played from under the Armory (#3526)

## 0.235.0 — 2026-11-11

Forced Joins Respect Company Size, Dragons at Home in Minion Lairs

### Rules

- Rule 2.IV.6.1: the forced end-of-movement/hazard join no longer folds companies together past composition limits; when a join would violate a composition rule, the hazard player chooses which company remains and the others return to their sites of origin (#3520)

### Cards

- Cast from the Order (wh-15) records its entry roll so both players see it; the fix also applies to Challenge the Power and A New Ringlord (#3521)
- Fifteen Birds in Five Firtrees (dm-129) can be played in combat paired with an unpaired Crown of Flowers (dm-121), which is discarded with it (#3522)
- Sacrifice of Form's +3 (and Liquid Fire's -2) is now quoted in the creature body-check need shown to the player (#3523)
- Minion and balrog Dragon lairs (Caves of Ûlund, Dancing Spire, Gold Hill, Isle of the Ulond) are tagged with their Dragon, so At-Home automatic attacks such as Agburanar at Home apply there (#3524)

### Web Client

- Minor items stored under an Armory (dm-116) can be clicked and played from under the Armory at a Border-hold, Free-hold or Haven (#3525)

## 0.234.0 — 2026-11-11

Legendary Hoard Certified, Siege and Armory Choices in the Hand

### Cards

- Legendary Hoard (td-127) is certified: played on an at-home Dragon permanent-event (either player's), its augmented attack cannot be canceled; it rotates each time a manifestation of that Dragon is played; at the untapped lair 1/2/3 items per turn (by rotation) can be played without tapping the site, and an item that taps the lair discards the hoard; a hoarded at-home Dragon that would leave play is held inverted with the hoard and counts as defeated until the hoard leaves play (#3519)

### Engine

- New `dragon-hoard` effect, `permanent-event` play target (bound via `attachedTo`) and `target` scope for `duplication-limit` (#3519)

### Web Client

- Long Grievous Siege (ba-40) lets the player choose the faction and Border-hold to besiege instead of silently picking the first option (#3517)
- Minor items in hand can be placed under an Armory (dm-116) during organization via a "Place under Armory" menu; they no longer render as unplayable (#3518)
- Legendary Hoard uses the click-card-then-target flow to pick its Dragon (#3519)

## 0.233.0 — 2026-11-10

Mithril and Gems of Arda Certified

### Cards

- Mithril (dm-173) is certified: playable with a Sage or Dwarf only at The Under-gates if you have a stored Vein of Arda; its bearer cannot untap until it is stored; storing it during organization lets you tap a character in the same company to play a non-unique, non-special weapon, armor, shield or helmet from hand or discard pile, and every Dwarf in play makes a corruption check at -3 (#3515)
- Gems of Arda (dm-170) is certified: playable at The Gem-deeps, or at any Under-deeps site with a stored Vein of Arda; storing it during organization offers to tap a character in the storing company and play an item identical to one your opponent has stored (discarding theirs); the played item can never be stored (#3516)

### Engine

- New `self-stored` trigger and `play-item-on-store` effect support items that act when stored; item play-site filters can see the player's stored cards (#3515, #3516)

### Web Client

- Buttons for the store-time item play offer (#3516)

## 0.232.0 — 2026-11-09

Washed and Refreshed Certified, Organization Ends at Next Phase

### Cards

- Washed and Refreshed (td-164) is certified: when a moving company's new site is revealed, it may untap up to 4 minus the regions in its site path of its tapped characters (#3513)

### Web Client

- The Organization pass button reads "Next Phase" instead of "Continue", so players no longer end Organization by mistake; the tutorial is updated to match (#3514)

## 0.231.0 — 2026-11-09

Bounty of the Hoard Needs a Tapped Site, AI Stops Storing for Nothing

### Cards

- Bounty of the Hoard (td-101) can only be played at a tapped site that contains a hoard (#3511)

### AI

- H2 charges the retired card's value when storing an item, so it no longer stores 0-MP items like Horn of Anor for no gain (#3512)

## 0.230.0 — 2026-11-08

Neeker-breekers Hold at Moria, Wake of War Read Right

### Cards

- Neeker-breekers' tap-instead-of-wound survives site rules like minion Moria's "attack normally, not as detainment" (#3506)
- Wûluag, Bûrat and Tûma's untap ability no longer targets wounded companions (#3508)

### AI

- H2 applies attack-boost overrides per race, so Wake of War keeps its Spider/Animal boosts under Doors of Night (#3507)

### Web Client

- The game-log history header is a tap-to-return-to-latest control for touch-screen players (#3509)
- The combat Attack panel no longer hides under the expanded opponent deck box (#3510)

## 0.229.0 — 2026-11-07

Store and Transfer Items While Fetching from Sideboard

### Game Engine

- Storing and transferring items stay available while the sideboard-to-discard fetch is open, matching CoE 2.II.4/2.II.5 "before or after organizing" wording (#3505)

## 0.228.0 — 2026-11-06

Sentinels of Númenor Certified, Modular AI Learns Deck Play Floors

### Cards

- Certified Sentinels of Númenor (dm-158) (#3484)
- Added the missing effects to Agburanar Roused (le-259) (#3483)
- Elf-lord Revealed in Wrath's +4 applies only to strikes against Ringwraiths (#3499)
- Trouble on All Borders can target the hazard player's own factions (#3498)
- Forewarned Is Forearmed applies whichever player controls it (#3497)

### Game Engine

- Hazard-limit actions stay available after a company is emptied (#3501)
- A re-tapped avatar can fetch from the sideboard again (#3488)
- Region-transform targets are gated on `when` in the any-phase short-event path (#3494)
- DSL: Doors of Night gates are expressed through the generic `inPlay` condition (#3493)
- Refactors: shared short-event target pools, extracted `commitHazardEventPlay`/`chargeHazardSlot`, shared creature keying expansion, `enqueueCostTapperCorruptionCheck` and `attachItemAndDequeue` helpers (#3494, #3492, #3491, #3490, #3489)

### Web Client

- Replacement-site buttons are shown for Chance of Being Lost (#3503)
- Players can take items with Old Cache and Swag in the visual view (#3502)
- Avatar sideboard access is clearly labelled in the character menu (#3487)
- Company-targeting permanent events default to the focused company (#3486)
- Each influence-attempt variant is labelled distinctly in the choice menu (#3485)

### AI

- Modular AI uses a per-deck play floor mined from winning human games, and no longer credits travel for cards with no tap on arrival (#3481)
- Hazard events are priced by the automatic-attacks they strengthen (#3482)
- Route steps are graded by movements rather than regions (#3495)
- Capped point cards are thrown last among floor ties (#3496)
- A pinned ally's loss is charged when matching goals to companies (#3500)
- H2 prices a stranded Ringwraith company by follower-group splits (#3504)

## 0.227.0 — 2026-11-01

Deckless Join Fix and Itangast Roused Certified

### Cards

- Certified Itangast Roused (as-117) (#3480)

### Infrastructure

- Game server refuses a deckless join for a new game with a clear "No deck selected" error instead of crashing with an internal error (#3479)

## 0.226.0 — 2026-10-31

Fallen-Wizards Wield Wizard-Only Cards, Three More Certifications

### Cards

- Certified The Grey Hat (wh-101), Worm's Stench (td-88) and Noose of the Sea (td-51) (#3477, #3476, #3471)
- Fallen-wizard avatars now satisfy "Wizard only" cards such as Vanishment (#3478)
- Itangast Roused (as-117) is playable at Gold Hill (#3473)
- Smart and Secret (le-229) is played as a Command card on a leader instead of in the general area (#3470)
- Long Grievous Siege is no longer offered untargeted during the site phase (#3464)
- Carambor's tap is offered before the end-of-movement/hazard hand reset (#3468)
- Crowned with Storm targets via character/ally filter conditions, and Alatar's detainment-attacks-normal effect is gated by a `when` condition (#3459, #3458)

### Game Engine

- Captured prisoners are removed from their company (#3465)
- Fixed a crash when the suspension sweep sees a bare movement/hazard state (#3471)

### Web Client

- Fixed a frozen game after Unhappy Blows by rendering its return-to-hand choices (#3466)
- The Free Council support window shows who is rolling (#3474)
- Combat view badges show race-keyed combat prowess (#3469)
- The unused-GI dice-check roll prompt shows the minion +5 GI bonus (#3467)
- Tap-an-agent hazard choices name the tapped agent and the prison site (#3463)
- Fixed truncated playable-site names for Agburanar Roused and Ungol-orcs (#3472)

### AI

- Modular AI honours a site's deny-item rule when pricing item plays (#3475)

### Infrastructure

- Engine refactors: the `findCardEffect`/`hasCardEffect` migration is finished, `getCardEffects` replaces hand-rolled effects casts, `hasPlayFlag` accepts any card definition, a `moveInPlayCardToPile` helper in combat-finalize, and redundant name casts dropped from the AI package (#3456, #3457, #3460, #3461, #3462)

## 0.225.0 — 2026-10-28

Modular AI Learns the Environment Wars, Saruman Fetches Sacrifice of Form

### Cards

- Sacrifice of Form (tw-181) is now tagged with the spell keyword, so Saruman can fetch it (#3446)

### AI

- Modular AI prices Doors of Night for the deck cards it upgrades and credits it with the creatures it lets you key (#3445, #3448)
- Modular AI prices Gates of Morning, including its sweep of hazard environments (#3447)
- Modular AI prices environments held and cancelled: held permanent events are worth the cards that read them, Twilight's cancel is priced per target environment, and Doors of Night is no longer charged for sweeping our own environments (#3455)
- Modular AI plays Twilight a bit more on environments, halving missed human Twilights against strong-player seats (#3450)

### Infrastructure

- Engine refactors: typed `findCardEffect`/`hasCardEffect` effect lookups replace 328 hand-written lookups, shared reducer commit and pending-effect dispatch helpers, a shared discarded-from-hand diff for hand-discard triggers, and redundant card-name casts dropped (#3451, #3452, #3453, #3454)

## 0.224.0 — 2026-10-28

Company-Combat Kill MP Fixed, Modular AI Prices Seven More Plays

### Cards

- Certified Shadow of Mordor (td-68) (#3444)

### Game Engine

- Characters eliminated in company vs. company combat now award their printed MP as kill MP to the opposing player (CoE 3.v) (#3443)

### Web Client

- A Nazgûl that offers both its own tap ability and a sideboard fetch now opens one menu with both, so the player can choose which Nazgûl to discard for sideboard access; menu labels name the Nazgûl and destination (#3435)
- The player's own plain 2d6 rolls (corruption, resistance, influence, ...) are now logged in the game message panel, not only the opponent's (#3436)

### AI

- Modular AI prices tap-item-for-strike plays such as Shield of Iron-bound Ash (#3434)
- Modular AI prices hazard-limit cards such as Power Built by Waiting and Dragon At Home (#3437)
- Modular AI prices a dual-mode creature's event play as the event, not as an attack (#3438)
- Modular AI honours conditioned fetches and plays Doors of Night ahead of An Unexpected Outpost (#3439)
- Modular AI prices influence-check boosts (Muster, A Friend or Three, ...) played while a faction attempt waits on the chain (#3440)
- Modular AI prices a chosen recovery such as Smoke Rings by the best card on offer, discounting recoveries to the deck (#3441)
- Modular AI prices company-combat-boost events such as The Dwarves Are upon You! in the combat assignment window (#3442)

## 0.223.0 — 2026-10-27

Six More Cards Certified, Crown of Flowers Reined In

### Cards

- Certified Misty Mountains (tw-284), "Two-headed" Troll (le-155), Land-drake (td-40), Light-drake (td-45), Bairanax at Home (td-5) and Lord of the Haven (as-15) (#3415, #3419, #3420, #3421, #3423, #3427)

### Game Engine

- "Two-headed" Troll (le-155) is now playable at Ruins & Lairs sites that have a Troll automatic-attack, with an Ettenmoors regression test (#3417)
- Orc-draughts (le-328) and other any-phase grant-actions are now offered in the choose-strike-order window between strike sequences (#3418)
- Hoarmûrath played as a creature no longer adds +1 strike to its own attack (#3425)
- Crown of Flowers (dm-121) now only pairs long/permanent resource events during the organization phase; items and allies (such as Gollum) can no longer be put into play out of phase through it (#3426, #3430)
- Dragon Ahunt/At Home manifestations now give their printed kill MP (#3429)
- Company-scoped site-phase flags (faction played at a Free-hold, Thing Stolen / War-forges / Technology unlocks, Enchanted Stream tax, etc.) are reset when the next company's site phase starts, so one company's faction no longer opens To Fealty Sworn for another (#3432)
- Agent-targeting action descriptions name the agent instead of printing raw agent ids (#3431)

### Web Client

- New Large card preview setting for readable hover previews (#3416)
- Placement-offer items and allies in hand are now clickable (#3424)
- Out of the Black Sky's Nazgûl attack is offered from the hand UI (#3428)
- Agent-targeting hazard choices (such as Never Seen Him with two agents in play) are labelled with the target agent's name; face-down opponent agents stay anonymous (#3431)
- The Game Over table shows the eliminated-avatar penalty on its own row, so misc points such as The White Tree are no longer hidden when the penalty cancels them (#3433)

### AI

- The modular AI now pays Enchanted Stream's movement tax (#3422)

### Infrastructure

- README Project Status and card test coverage updated

## 0.222.0 — 2026-10-23

Hand Stays Visible Without Companies

### Web Client

- The hand now stays visible when the player has no companies (for example after every character has died), so they can still play a character at a haven to get back into the game; previously the all-companies overview hid the hand (#3414)

### Infrastructure

- README Project Status total corrected to match the sum of the metric rows

## 0.221.0 — 2026-10-23

Swag Takes Items, Black Axe Saves Checks

### Game Engine

- Swag (le-236) now has its effects: playable only during the site phase at a tapped Ruins & Lairs, Border-hold or Free-hold, letting characters tap to take up to two minor weapon, armor, shield or helmet items, like Old Cache (#3410, #3411)
- Ancient Black Axe (as-122) can now be tapped to pass a corruption check that is queued as a pending resolution, such as The Iron Crown's end-of-untap-phase check (#3412)

### AI

- The modular AI counts how many untapped characters will be left after a site's automatic attacks, both when entering a site and when planning movement to it, so a lone character no longer walks into a Dragon lair only to be tapped before playing its hoard item; new travel scenarios cover the regression (#3413)

## 0.220.0 — 2026-10-22

Sudden Call Playable in Untap Phase

### Game Engine

- Sudden Call (le-235) can now be played by the resource player during their own untap phase, per CoE rule 2.1.1, with the same end-of-game gate as the organization and long-event phases (#3409)

## 0.219.0 — 2026-10-22

Swarm of Bats, Healing Herbs and Old Cache Fixed

### Game Engine

- Swarm of Bats (le-237) is discarded only when a character leaves the company, not when another company joins it; a new `character-leaves-company` on-event fires from every path that removes a character (#3408)
- Healing Herbs (tw-255) can no longer untap a character locked by a bearer-cannot-untap constraint, such as one carrying an unstored Vein of Arda (#3407)
- Short events playable only at a tapped site, such as Old Cache (le-213), are no longer offered in combat windows before the site is tapped (#3406)

## 0.218.0 — 2026-10-22

Sideboard Exchange Restored at Movement End

### Game Engine

- The movement/hazard step-8 draw to hand size now stops when the play deck runs out and offers the CoE 2.4 sideboard exchange before reshuffling, instead of reshuffling the discard pile immediately (#3405)
- On-guard cards return to the hazard player's hand when Forced March or another extra-M/H effect moves the company on to another site, so they can no longer be revealed at the new site (#3404)

### AI

- The modular AI no longer plays corruption hazards such as Covetous Thoughts on Ringwraiths or Balrogs, which never make corruption checks (#3403)

## 0.217.0 — 2026-10-21

Modular AI Learns to Price Corruption

### Game Engine

- In the Grip of Ambition (wh-22) now attaches to its Wizard/Fallen-wizard target (#3393)
- Detainment-to-normal attack overrides consolidated into a single `normalAttackOverride` helper used by Hunt, Great Hunt, Long Dark Reach, site and repeated attacks (#3399)
- The extra-troll-leader-slot effect is merged into a generic extra-leader-slot DSL primitive (#3402)
- The prisoners-rescued site-phase flag is generic, with the Dol Guldur check moved into dm-154's card data (#3398)
- Shared guards for bundled/combat-only permanent events and the untapped alt-permanent-event scan; movement/hazard legality reuses the arrival-mode helpers (#3397, #3400, #3401)

### AI

- The modular AI charges an event for the corruption check it forces on its target, and prices A Friend or Three's bonus to a pending corruption check (#3390, #3395)
- Prices discarding a corruption card from its own character, and the checks Lure of Expedience forces when shedding it (#3392, #3395)
- Takes the free roll to shed a hazard that carries no corruption (#3396)
- Takes a trophy after a won fight instead of passing on it (#3394)

## 0.216.0 — 2026-10-21

Choking Shadows Fixed, Wolf Certified

### Game Engine

- Choking Shadows' +2 prowess to a site's automatic-attack now applies when played on a company staying at a Ruins & Lairs site; movement-dependent arrival modes still fizzle for non-moving companies (#3389)
- Wolf (dm-183) gains +2 direct influence against Dunlendings and is certified (#3388)

## 0.215.0 — 2026-10-21

Combat Rolls Explained to Both Players

### Game Engine

- Every change made to an attack (strikes halved or reduced, prowess or body modified, attack canceled) is now recorded in a public combat attack log with the responsible card and player, and every strike roll and body check carries a term-by-term breakdown; the legal-action "need N+" now uses the same strike-prowess calculation as the reducer, fixing its omission of passive modify-attack items and creature per-defender bonuses (#3375)
- New caster-gated from-hand modify-attack mode (required skill, cost, cost-exempt race) and a rest-of-turn cap on automatic-attack strikes at a site, for Veils of Shadow (le-249) (#3384)
- Angmar Arises now grants its named-region keying to creatures keyed to a mix of region types such as Barrow-wight; double Shadow-land creatures stay excluded (#3385)
- Beorning Skin-changers' kill MP is now starred (1*), so a minion company that declines the trophy scores it instead of removing it from play (#3380)
- Angmarim (as-62) card data fixed: influence number, Carn Dûm playability and Easterling/Hillmen standard modifications (#3382)
- Certified as-62 Angmarim (#3382) and le-249 Veils of Shadow (#3384)

### Web Client

- Combat Attack panel, body in the assign banner, a caption under the landed dice and breakdown lines in the message log show attack modifiers and strike rolls to both players (#3375)
- Pending opposed rolls (No More Nonsense) now show a Roll button and situation banner (#3379)
- No More Nonsense lets the player choose the opposed character from a menu instead of always picking the first company member (#3387)
- Clicking Great Army of the North now offers both its permanent-event and short-event modes (#3386)
- The prowess/body badge stays visible on tapped characters carrying two or more attachments (#3376)

### Text Client

- Strike-roll breakdowns and the attack log are printed (#3375)

### Lobby Server

- The deck edit button is shown on every owned deck, not only the one selected for play (#3377)

### AI

- The modular AI now finds resources offered from the discard pile or sideboard (Glove of Radagast allies, War-forges items) instead of declining them (#3381)
- Item-play-site filters are read against the site as the engine does, including automatic-attack races and the Deep Mines as an Under-deeps site (#3378)
- Healing Herbs' untap is priced for the companion it untaps rather than crediting the activator's own tap back (#3374)

### Infrastructure

- merge-all-and-release always compares the live server version with the latest release tag and deploys when behind, republishing a stale Docker Hub `latest` image (#3383)

### Tests

- New card tests for as-62 and le-249 and rule test 8.43 for the attack log and roll breakdowns
- Regression tests for Angmar Arises mixed keying, Beorning Skin-changers trophy scoring, the attack-log display, opposed-roll banner, No More Nonsense and Great Army mode menus, tapped-character badge, deck row actions and the modular AI's discard/sideboard plays, item-play-site reading and Healing Herbs pricing

### Documentation

- README project status, rules tests README and card tests README refreshed

## 0.214.0 — 2026-10-20

Forgotten Passwords Return by Mail

### Game Engine

- Fireworks (dm-130) can no longer be played by a moving company during its movement/hazard phase to untap its origin site; an en-route company is not at any site (CRF 22 Annotation 25) (#3365)
- Special hoard items such as the minion Necklace of Girion (as-128) can now be played at their site; the hoard-tier gate rejected "special" items, and as-128 is now restricted to The Lonely Mountain (#3363)
- Ruse (le-225) is no longer offered as a target-less short event in combat when neither of its modes applies; protect-from-strike-assignment now counts as a combat-only effect (#3362)
- New multiply-standard-modifications effect for Old Prejudice (le-214); faction-influence display, paused roll and resolver now share one effect collection (#3367)
- New stored-card cancel-attack source: a stored card in the marshalling point pile can be discarded to cancel a matching attack (The Names Among Them) (#3368)
- Cancel-attack conditions can now see detainment and by-name region/site keying of the attack (In the Name of Mordor) (#3366)
- Untap-phase-end triggers expose the bearer's race (The Iron Crown) (#3371)
- Certified le-118 Lost in Border-lands (#3372), le-197 In the Name of Mordor (#3366), le-207 The Names Among Them (#3368), le-214 Old Prejudice (#3367), le-298 Binding-ring (#3369), le-314 The Iron Crown (#3371) and wh-11 Squint-eyed Brute (#3370)

### Web Client

- Thief's (tw-102) forced item discard is now clickable in the combat arena, with a discard panel and phase banner, so the defender is no longer stuck (#3361)

### Lobby Server

- Email sending over SMTP (nodemailer) and a "Forgot password?" flow: the login screen emails a one-time, hour-long, HMAC-signed reset link that opens a new-password form and logs the player in; requests are rate-limited and answer identically whether or not the account exists (#3364)

### AI

- The modular AI no longer discards its own hazard events with The Cock Crows; removing our own free-standing hazard is now valued at zero (#3373)

### Tests

- New card tests for le-118, le-197, le-207, le-214, le-298, le-314, wh-11 and as-128 Necklace of Girion
- Regression tests for Fireworks en route, Ruse with no applicable mode, the combat-arena item discard panel, password-reset tokens and the modular AI's own-hazard removal

### Documentation

- README project status and card tests README refreshed

## 0.213.0 — 2026-10-19

Safe from the Shadow Shelters Both Sides

### Game Engine

- Safe from the Shadow (as-54) now opens the end-of-turn storing window for every hero player's characters, not only the card owner's, so the opponent's hero characters can also store items at end of turn (#3360)

### Tests

- New card test for Safe from the Shadow letting the opponent's hero characters store at end of turn (#3360)

### Documentation

- Card tests README refreshed

## 0.212.0 — 2026-10-19

Ready to His Will Leaves the Hand

### Web Client

- Ready to His Will (le-220) can now be played from the hand against a qualifying creature attack; the hand renderer had no handler for the convert-creature-to-ally action, so the card stayed dimmed (#3359)

### AI

- The modular AI no longer counts tapping an already-tapped character as denial, so in a detainment attack it stops piling excess strikes onto tapped characters where they do nothing (#3357)

### Tests

- New card test for Minions Stir (le-125) boosting a Troll hazard creature attack (#3358)
- New modular-AI denial pricing tests for characters already tapped or wounded

### Documentation

- Card tests README refreshed

## 0.211.0 — 2026-10-19

Gothmog Leads the Trolls as Minions Stir

### Cards

- Certified Gothmog (td-28), with its alternate keying: may also be played following an Orc or Troll attack in a Shadow-land or Shadow-hold (#3354)
- Certified Trolls from the Mountains (as-22), a 3-strike Troll attack keyed to three Wildernesses (#3355)
- Certified Minions Stir (le-125): +1 strikes and +1 prowess for all Orc and Troll attacks, plus a further +1/+1 for Orc attacks while Doors of Night is in play (#3356)

### Tests

- New card tests for td-28, as-22 and le-125
- New `viableHazardPlays` test query helper for asserting which keyings a creature can use

### Documentation

- Card effects DSL and certification engine-support notes describe Gothmog's alternate `followsAttackKeyedTo` keying
- README project status refreshed (1457 of 1683 cards certified)

## 0.210.0 — 2026-10-18

Modular AI Hides Under Its Cloak and Counts What It Leaves Behind

### AI

- The modular AI now taps a cancel-strike item such as Shadow-cloak to cancel a strike instead of facing it in combat (#3352)
- The modular AI now charges the plays it gives up by leaving a site when deciding whether to travel, so it no longer walks away from resources it could still play where it stands (#3353)

### Tests

- New modular-AI combat and travel tests with recorded fixtures (Shadow-cloak cancelling a Barrow-wight strike; leaving a site with playable cards)

## 0.209.0 — 2026-10-18

Auto-pass Keeps Its Hands Off Optional Cards

### Web Client

- Auto-pass no longer fires voluntary card plays or ability uses as the lone viable action, so it stops tapping Lore of the Ages (and similar optional combat boosts) on the defender's behalf while the attacker assigns strikes (#3351)

### Tests

- New lobby-server browser test covering auto-pass exclusion of voluntary card plays; Mistress Lobelia (dm-178) test count refreshed in the card test matrix

## 0.208.0 — 2026-10-18

Exhausted Decks Keep Their Window, Replays Return to the Game

### Game Engine

- The movement/hazard draw-cards step now stays open while the other player's play-deck exhaust is pending, so the passing resource player no longer skips the hazard player's sideboard exchange window (#3348)
- Mistress Lobelia's (and Strider's) fetch ability is now offered only when a matching card is actually playable at the bearer's site, instead of tapping her for an empty search at Bag End (#3347)

### Web Client

- Exiting a replay opened from a live game now rejoins the running game (or relaunches it from the autosave) instead of dropping to the scoreboard (#3349)
- Storing The Windlord Found Me at a Haven now renders the wizard-search buttons (one per offered Wizard plus skip), fixing an apparently frozen game (#3350)

### Tests

- Into Dark Tunnels (dm-145) card test now drives its second draw-cards step with the deck exhaust the engine requires; new rule 2.08 deck-exhaustion and replay-exit tests

## 0.207.0 — 2026-10-17

River Holds, Auto-attacks Get a Button

### Game Engine

- River's do-nothing site-phase restriction is now kept when an extra movement/hazard phase (Carambor, Shadowfax, Forced March, Master of Esgaroth, Gangways over the Fire) is offered but declined; constraints are swept only when the extra move is actually taken (#3344)
- The eliminated-avatar -5 marshalling point penalty is now ignored while totaling and applied after the half-of-total step (CoE 10.3), so positive misc MPs are no longer dropped from the tournament breakdown (#3345)

### Web Client

- Sites with a dynamic automatic-attack (e.g. The Under-leas) now offer an explicit "Play <creature> as auto-attack" button per eligible creature, and the pass is labelled "Skip Auto-attack" (#3346)

### Infrastructure

- Card test README metrics refreshed (Carambor test count)

## 0.206.0 — 2026-10-17

Abductor Takes the Fallen Wizard

### Game Engine

- Abductor now treats a Fallen-wizard avatar as a Wizard for its wound discard, so a wounded Fallen-wizard is no longer discarded by the attack (#3343)

### Infrastructure

- Card test README metrics refreshed (Abductor test count)

## 0.205.0 — 2026-10-17

Bill Runs Home, Influence Told in Full

### Web Client

- Bill the Pony can now be clicked to run home: the ally returns to the nearest haven directly from the company block (#3341)

### Game Engine

- Opponent-influence attempts now report the full outcome (roll, bonuses such as +6, and the cross-alignment penalty) in an unclipped message-log notification (#3342)

### Infrastructure

- Card test README metrics refreshed (Twisted Tales test count)

## 0.204.0 — 2026-10-16

Hoarmûrath Strikes on Click

### Web Client

- An in-play Hoarmûrath of Dír can now be clicked during combat to add +1 strike: the combat view gains a panel listing the player's cards-in-play that have a live modify-attack action, giving bearer-less permanent-events a click target (#3340)

### Infrastructure

- Rule test README metrics refreshed (new organization-phase and challenge-deck tests listed)

## 0.203.0 — 2026-10-16

Stealth Capped, Hazards Unblocked

### Game Engine

- Organization actions that would grow a company past the size cap of an end-of-organization card already played on it (merge companies, move to company, play character) are now non-viable with an explanation, so Stealth can no longer protect a company that reaches size three after it is played (#3337)
- The hazard player can keep using the hazard limit after all of the active company's characters are eliminated: long-events, untargeted permanent-events and short-events affecting only their own cards (e.g. An Unexpected Outpost, Doors of Night) remain playable, while creatures and targeted hazards are reported as not playable (#3338)

### Cards

- Twelve LE/AS minion sites (Beorn's House, Gladden Fields, Eagles' Eyrie, Framsburg, Isengard, Glittering Caves, Edoras, Amon Hen, Dunharrow, Vale of Erech, Shrel-Kain, Thranduil's Halls) no longer encode their final Border-land region as a Shadow-land in their site path (#3339)

### Infrastructure

- New data-integrity test checks that each site's last site-path region matches its region type (#3339)
- Card test README metrics refreshed

## 0.202.0 — 2026-10-15

Blocked Influence Moves Explained

### Game Engine

- Organization phase now reports every refused move of a character under another same-company character's direct influence as a non-viable move-to-influence entry with a reason: a control-source restriction (e.g. Wizard's Myrmidon), the character controlling followers, a no-direct-influence hazard (Rebel-talk), a Balrog controller, or insufficient direct influence (#3336)

### Web Client

- A character whose only influence moves are blocked stays clickable, and the action tooltip lists blocked moves as disabled entries showing why they are refused (#3336)

### Infrastructure

- README, rules test README and card test README metrics refreshed

## 0.201.0 — 2026-10-15

Fallen-wizard Agents and Staff Fixed

### Game Engine

- Fallen-wizard players' agents can now move: agent site lookups use hero sites for a Fallen-wizard player, per rule 9.08 (#3334)
- A face-down agent whose site card was left face-up (e.g. at Minas Morgul) is now revealed in place at its current site instead of fabricating a same-site hop that discarded the agent (#3334)
- Wizard's Staff can now be played on a Fallen-wizard avatar, which counts as a Wizard for card text per CoE g.wiz.F1 (#3335)

### Cards

- Black Númenóreans (as-113) certified: influence check fixed to 9, playable at Gobel Mírlond, +2 influence check when the controller has Umbarean Corsairs in play (#3332)
- Umbarean Corsairs (le-289) certified: playable-at site name corrected to Gobel Mírlond, +2 influence check modifiers for Black Númenóreans and Southrons in play (#3333)

### Infrastructure

- README and card test README metrics refreshed

## 0.200.0 — 2026-10-15

Saruman's Robes and Discord Spells Certified

### Game Engine

- New `own-fallen-wizard` grant-skill recipient: a general permanent event in a player's cards in play can grant skills to that player's Fallen-wizard (#3331)

### Cards

- Spells Born of Discord (wh-81) certified: grants sorcery, spirit-magic and shadow-magic to your Fallen-wizard, with stage points and a player-scoped duplication limit (#3331)
- Many-coloured Robes (wh-118) certified: plays on Saruman (or waits for him to enter play), 1 stage point and 1 corruption point, and an end-of-turn fetch of Ringlore / Lordly Presence / First of the Order by tapping Saruman (#3330)

### Web Client

- Long lines in the in-game text log now wrap instead of being cut off (#3329)
- Switching between the company and combat views no longer animates every card across the board, removing the zoom-in/zoom-out effect on each attack (#3329)

### Infrastructure

- README and card test README metrics refreshed

## 0.199.0 — 2026-10-14

Unabated in Malice Revealed at Site Entry

### Game Engine

- An on-guard Unabated in Malice (ba-26) can now be revealed when a company enters the site, before its automatic-attacks resolve (CoE 2.V.i); revealing it installs the same attack-modifier constraint as open movement/hazard play, so the first automatic-attack starts buffed with cancel protection armed instead of letting the defender cancel the attack first (#3328)

### Infrastructure

- Card test README metrics refreshed

## 0.198.0 — 2026-10-14

Endless Whispers Certified, Corruption Fixes

### Game Engine

- Align Palantír's 2 corruption points now count toward its bearer's corruption total; previously only true item cards were summed, so the permanent event stored among the bearer's items was silently dropped (#3322)
- Short events that discard a hazard in play (e.g. The Cock Crows with Gates of Morning) can now be played during the Free Council to discard a corruption card from a character still to make its check, per CoE 10.3.i (#3323)
- New `bearer-never-untaps` play flag: a character bearing a flagged card stays tapped through untap-phase, haven healing and granted untaps (#3326)

### Cards

- Endless Whispers (dm-54) certified: non-Wizard wounded-by-Undead target, no hazard limit, duplication limit, bearer never untaps, and sage-in-company removal on a roll greater than 7 (#3326)
- Leucaruth Ahunt (td-43) re-certified with added coverage for its uniqueness (#3327)

### Web Client

- The visual combat view now shows a Store Creature button for Elven Rope's creature-storage offer, so the defender can store the creature instead of only passing (#3325)

### AI

- The modular AI now prices direct-influence penalties such as Shut Yer Mouth by the influence attempts and followers they spoil, so it no longer wastes them on characters with no direct influence (#3324)

### Infrastructure

- Rule and card test README metrics refreshed

## 0.197.0 — 2026-10-13

Creature Keys Re-checked at Resolution

### Game Engine

- A hazard creature's declared region-type or site-type key is now re-checked when it resolves (CoE 2.IV.vii.2): if the key no longer holds — e.g. Deeper Shadow played in response to "Tom" turns one of its Wildernesses into a Shadow-land — the creature fizzles to the discard pile while still counting against the hazard limit. Only keys that were derivable at declaration are re-checked, so one-shot grants such as Fell Beast's Shadow-land/Shadow-hold keying still reach combat (#3321)
- A failed store corruption check now drops the store's queued follow-ups (gold-ring auto-test, wizard search), so storing a gold ring at a Darkhaven no longer leaves the player stuck on a "Gold-ring auto-test for ?" roll (#3319)

### Decks

- Challenge deck (F) Spies and Traitors now includes Minas Morgul in its location deck, matching the other Ringwraith challenge decks (#3320)

### Infrastructure

- Rule test and deck catalog README metrics refreshed

## 0.196.0 — 2026-10-12

Mallorn and Minion Dwarven Ring Fixes

### Game Engine

- Mallorn's "Earth of Galadriel's Orchard stored at the site" play condition is now enforced on the any-phase site play-target path (site-type overrides, Hall of Fire, Hidden Haven), so it can no longer be played at Bag End during end-of-turn while the Orchard is still carried as an item (#3317)

### Cards

- Minion Dwarven Rings of Thélor's Tribe (as-123) and Thrár's Tribe (as-124) now grant their direct influence, prowess and body bonuses, not only the Dwarf corruption bonus and fetch ability (#3318)

### Infrastructure

- Card test README metrics refreshed

## 0.195.0 — 2026-10-12

Black Horse Rides and Adûnaphel Fixes

### Game Engine

- Adûnaphel can now tap at a Darkhaven to cancel a hazard creature attack against any one of her player's companies, not just her own: `cancel-attack` gains an `anyCompany` flag, with bearer conditions evaluated against the canceller's own company (#3314)
- Stinker (le-154) is now a manifestation of Gollum (tw-246), so the two allies can no longer be in play at the same time; `manifestId` is allowed on ally cards (#3316)
- New reusable primitives for Black Horse: ally play-target bearer filters, a `does-not-tap-site` play flag, ally-granted Ringwraith follower slots, Black Rider mode when every Ringwraith in a company bears a Black Horse, returning the controller to hand when an ally leaves play, and a `max-copies` deck restriction (#3315)

### Cards

- Black Horse (as-72) certified (#3315)

### Infrastructure

- README and card test README metrics refreshed

## 0.194.0 — 2026-10-11

Covert Detainment and Trophy Fixes

### Game Engine

- Unstarred creature trophies no longer give kill MP to minion players: when the bearer is eliminated such a trophy is removed from play instead of scoring, and the trophy MP tally applies the starred/alignment check itself (#3313)
- Hazard-creature combat (normal attacks, Hunt, Great Hunt, Long Dark Reach) now passes the defending company's covert status, so "detainment against covert companies" works against covert Ringwraith/Balrog companies (#3312)

### Cards

- Thranduil's Folk (le-93) certified; the same covert-detainment clause fixed on le-60, le-62, le-71, le-76, le-78 and le-97 (#3312)

### Infrastructure

- Card test README metrics refreshed

## 0.193.0 — 2026-10-11

Stealthy Scouts and Ahunt Fixes

### Game Engine

- Stealth now protects a company when its scout is an ally (e.g. Gollum): tapping the ally scout applies the no-creature-hazards constraint just as a character scout would (#3311)
- An Ahunt attack now ends when its long-event is discarded mid-combat (#3308)

### Cards

- Fealty Under Trial (as-28) certified (#3307)

### AI

- The modular AI no longer enters a site when every character in the company is tapped, and no longer credits such an entry in its evaluation (#3310)

### Web Client

- Hovering a card name in the text log now shows the card preview (#3306)
- Cancel-attack targeting prompts name the required skill/race; the Vanishment prompt asks for a Wizard rather than a scout (#3309)

### Infrastructure

- README and card test README metrics refreshed

## 0.192.0 — 2026-10-10

Trophies Keep Their Worth

### Game Engine

- Trophies keep their kill marshalling points: a creature taken as a trophy now counts toward its defender's kill MP (CoE 3.IV.2) instead of vanishing from the tally; trophies taken while detained or under a CoE 8.22 alignment mismatch are stamped as worth no MP, which also feeds 3.IV.4 trophy dispersal (#3304)
- Creature keying for a non-moving company now uses the company's current site as the keying site, so Rain-drake (td-57) can be keyed to a Ruins & Lairs where a company stays (e.g. a fallen-wizard company at Barrow-downs); moving companies still key against their destination (#3305)

### Web Client

- Trophies are now rendered on their bearer alongside the character's items (#3304)

### Infrastructure

- Card test README metrics refreshed

## 0.191.0 — 2026-10-10

The Arkenstone Leaves the Hoard

### Cards

- The Arkenstone (le-418) is no longer treated as a hoard item: the minion version carries no "Hoard item." designation, so the hoard keyword and hoard-site play restriction were removed — it is now playable at ordinary greater-item sites and no longer at hoard sites lacking greater items (#3303)

### Infrastructure

- Card test README metrics refreshed

## 0.190.0 — 2026-10-10

Mask Torn, Echoes Heard

### Cards

- Mask Torn (wh-26) certified: Fallen-wizards may not bring into play characters with mind greater than 4, any player above 9 stage points may not play characters with mind greater than 3; discarded when its player's play deck is exhausted (#3301)

### Game Engine

- New effect `prohibit-character-play`: while the carrying card is in play, a player matching its `when` condition may not bring into play characters matching `filter`; enforced centrally in legal-action computation so every play-character route (hand, recruit-via-event, combat join) is covered (#3301)

### Web Client

- Hand menu now offers untargeted hazard play-options alongside character targeting and on-guard placement, making Echoes of the Song's (wh-17) stage-card discard mode reachable (#3302)

### Infrastructure

- Project status and card test README metrics refreshed

## 0.189.0 — 2026-10-09

Rangers Hold the Ford

### Cards

- Ford (tw-242) certified: played at end of organization on an untapped ranger, which taps; until end of turn no creature may be played against the ranger's company keyed to Wilderness, while site, region-name and other region-type keyings of the same creature remain playable (#3300)

### Game Engine

- New constraint kind `no-creatures-keyed-to-region-type`: filters hazard-creature plays against the protected company that are keyed by the given region type, leaving alternative keyings available as separate actions (#3300)

### Infrastructure

- Project status and card test README metrics refreshed

## 0.188.0 — 2026-10-08

Drums Beat, Dragons Hunt, Iron Crown Claimed

### Cards

- Drums (dm-52) certified: +1 hazard limit and +1 prowess to attacks against companies at or moving to an Under-deeps site, +1 strikes/prowess (+2 with Doors of Night) to automatic-attacks at sites in nine named regions; cannot be duplicated (#3295)
- Leucaruth Ahunt (td-43) certified: unique Dragon long-event attacking companies moving in Withered Heath, Northern Rhovanion, Iron Hills and Grey Mountain Narrows with 3 strikes at 14/7, extended to Southern Rhovanion, Dorwinion, Heart of Mirkwood and Woodland Realm with Doors of Night (#3296)
- Agburanar at Home (td-2) certified: one unique Dragon manifestation played against each company no longer counts against the hazard limit, alongside the existing at-home lair attack (#3297)
- The Iron Crown (tw-496) certified: non-Hobbit bearer gains +1 body (max 10) and +4 direct influence, may tap to cancel Orc, Troll and Man attacks, and makes a corruption check after each influence check (#3298)

### Game Engine

- New card-effect DSL support: `atOrMovingToUnderDeeps` hazard-limit and attack context fields, `site.region` for automatic-attack conditions, `uniqueOnly` on `hazard-limit-race-grant`, a `bearer-makes-influence-check` item trigger, and `bearer.race` in item cancel-attack conditions (#3295, #3297, #3298)

### Web Client

- Combat view now wires a click target for tap-to-boost abilities (e.g. Lore of the Ages' +1 prowess to the company); an ally that can also take or support a strike gets a choice menu (#3299)

### Infrastructure

- Generic test builders for hazard-limit snapshots and site-based combat setups (#3295)
- Project status and card test README metrics refreshed

## 0.187.0 — 2026-10-08

True Fána Fails Strikes, Thranduil's Folk Detain

### Cards

- Thranduil's Folk (le-93) certified: Elves keyed to Woodland Realm, Western Mirkwood, Heart of Mirkwood, Northern Rhovanion and Grey Mountain Narrows (and sites there); each character faces one strike, detainment against covert and hero companies, and may not be played against a company with a Thranduil's Halls home-site character (#3293)
- True Fána (tw-354) certified: an Elf casts the spell in the defender's cancel window, rolling 2d6 plus prowess; beating the attack's prowess makes every strike fail (body checks still made), and the caster makes a corruption check (-3) either way (#3294)

### Game Engine

- New card-effect DSL effect `attack-roll-strikes-fail`: a from-hand combat short-event offered before strike resolution (never in company-vs-company combat) that forces every strike of the attack to be defeated on a successful roll (#3294)

### Infrastructure

- Project status and card test README metrics refreshed

## 0.186.0 — 2026-10-06

Skin-changer Unleashed, Helm Hides Éowyn

### Cards

- Skin-changer (td-152) certified: Beorn gains +2 prowess/body, may take a second strike of an attack as a separate strike sequence, makes a corruption check (-2) after each attack on his company, and returns to hand at end of turn, passing his items to unwounded company-mates (#3291)
- Helm of Her Secrecy (td-122) certified: Éowyn joins a company with an Edoras home-site character before strikes are assigned, gaining +2 prowess, +1 body and +1 direct influence; the Helm is discarded after the attack unless it was a Nazgûl attack (#3292)

### Game Engine

- New card-effect DSL support: character-targeted `multi-strike-allowance`, `post-attack-check` and `return-to-hand-at-end-of-turn` constraints, and a `combat-join-character` effect that brings a named character from hand into an attacked company (#3291, #3292)
- Long Winter and Foul Fumes (with Doors of Night) now also tap the new site of a company moving to a qualifying site, not only companies' current sites (#3290)

### Infrastructure

- Project status and card test README metrics refreshed

## 0.185.0 — 2026-10-06

Support Withdrawn, New Companies Formed

### Game Engine

- Players may withdraw a support tap (support-strike or support-corruption-check, including Free Council and item boosts such as Phial of Galadriel) and untap the supporter before any other action happens; offered only as a human meta-action, never to AI agents (#3289)
- A general-influence character played at a haven that already holds a company may now form its own new company there instead of always joining the existing one (CoE 2.II.2.2.1) (#3288)

### Web Client

- A "withdraw support" banner and a clickable badge on the tapped supporter let players take back a support tap before the roll (#3289)
- Character plays at an occupied haven offer a "New company at <haven>" target (#3288)

### AI

- The modular AI now splits companies the engine will not let move (two leaders, or a Ringwraith mixed with non-Ringwraiths) instead of staying stranded at their site (#3287)

### Infrastructure

- Project status and rules test README metrics refreshed

## 0.184.0 — 2026-10-06

Foes Shall Fall, Long Sleep Awakens

### Game Engine

- New held-creature primitives: `hold-creature-if-strike-not-defeated` places an attacking creature off to the side with a corruption card when its strike is not defeated, and `held-creature-attack` makes the held creature attack the bearer's company at the start of each movement/hazard phase; a held creature is discarded if its holder leaves play (#3284)
- New play-target filter `attack.holdableCreature` restricts plays to hazard creature attacks (excluding automatic-attacks, Ahunts and agents) (#3284)

### Cards

- Foes Shall Fall (dm-59) certified (#3284)
- Land-drake (le-80) certified (#3283)

### Web Client

- Summons from Long Sleep can be used from the board: clicking the in-play card reserves a Dragon/Drake from hand or plays the reserved creature (#3285)
- A scout ally such as Gollum can be clicked to pay Concealment in the combat view instead of being assigned a strike (#3286)

### Documentation

- DSL reference and engine-support catalog updated for the held-creature effects
- README project status and card test README refreshed

## 0.183.0 — 2026-10-05

Eight Cards Certified, Arrival Modes Chosen

### Game Engine

- The hazard player now chooses which arrival mode applies for cards with several mutually-exclusive company-arrives-at-site modes (Choking Shadows, Awaken the Earth's Fire, Gloom, New Moon), so e.g. Choking Shadows' +2 automatic-attack prowess option is reachable with Doors of Night in play (#3271)
- Choice of Lúthien's tap-Arwen-to-fetch ability can be used during any phase of the player's turn, not just organization (CoE 2.1.1) (#3272, #3273, #3282)
- Shut Yer Mouth and Rebel-talk removal attempts no longer tap the character; they are limited to once per organization phase instead (#3270)
- Bûrat, Tûma and Wûluag are tagged as manifestations of Bert, Tom and William, so the troll creatures cannot be played while their character manifestation is in play (#3269)
- Sacrifice of Form reattaches and grants its bonuses when a different copy of the sacrificed Wizard is played (#3268)
- Early Free Council proposals are no longer offered against an AI opponent, which could never answer them (#3267)
- New reusable primitives: `peek-opponent-hand` on-enters-play reveal, `tap-take-item` sub-flow, `tapped-site-only` for short events, `auto-attack-strike-halving` and `site-transform` short-event modes, game-wide `check-extra-roll`, organization-phase hazard reveal with `company-mh-phase` restriction, `play-target-company` hazard discard, `stage-points-modifier` and `storage-as-darkhaven` constraints, and the `spirit-magic` keyword

### Cards

- An Untimely Whisper (le-164) certified (#3281)
- Old Cache (le-213) certified (#3280)
- Quiet Lands (tw-309) certified (#3279)
- Tidings of Death (le-245) certified (#3278)
- Spying out the Land (le-233) certified (#3277)
- Poison of his Voice (wh-48) certified (#3276)
- Messenger of Mordor (le-204) certified (#3275)
- Driven as by a Madness (as-81) certified (#3274)

### Web Client

- Deck list action icons moved onto the second line of the deck box (#3266)
- Action menu and action text name each arrival mode of multi-mode hazards (#3271)

### Documentation

- DSL reference and card catalog updated for the new effects
- README project status and card test README refreshed

## 0.182.0 — 2026-10-01

Seven Cards Certified, White Tree Stands

### Game Engine

- The White Tree stays in play when its company leaves Minas Tirith: cards played *at* a site (rather than on the site card) are now exempt from the orphaned-site-attachment sweep (#3265)
- Akhôrahil can be tapped during a pending body check to give the wounded character -1 body (CoE 3.I.1) (#3259)
- Dragon's Hunger and Vanguard of Might are no longer offered as playable outside combat in the organization and site phases (#3258)
- New reusable primitives: company-bound tap grant-actions, site-phase company permanent events, `discard-company-item` play condition, all-versions site transforms, `roll-play-ally` ally placement, character-targeted check modifiers, and the `end-of-mh-heal-and-untap` constraint

### Cards

- Cup of Farewell (dm-122) certified (#3264)
- Tower Raided (as-57) certified (#3263)
- Into the Smoking Cone (dm-146) certified, with stored ring-item CP reduction mirrored in the browser CP badges (#3262)
- Harad (td-121) certified as a named-region-crossing special movement (#3261)
- First of the Order (dm-131) certified (#3260)
- Here, There, or Yonder (td-123) certified (#3257)
- Healing of Nimrodel (dm-135) certified (#3256)

### AI

- `play-ally-placement-offer` appended to the sim action-type vocabulary (#3257)

### Documentation

- DSL reference describes the `end-of-mh-heal-and-untap` constraint (#3256)
- README project status and card test README refreshed

## 0.181.0 — 2026-10-01

Destinations Picked on the Map

### Game Engine

- Revealing an on-guard hazard event now respects its uniqueness and duplication limit, so a second Rank upon Rank can no longer be revealed while one is already in play (#3254)
- Exhalation of Decay and In Great Wrath count against the hazard limit (CoE 2.IV.vii.3) and are no longer offered once the limit is reached; only the resulting attack is exempt (#3252)
- Hero fetch effects (Smoke Rings, Longbottom Leaf) can retrieve dual-alignment resources such as Wild Hounds and Beasts of the Wood (#3251)
- Lucky Strike and Swift Strokes report both rolls, the kept total and the outcome instead of only the kept roll (#3250)

### Cards

- Dragon-feuds (td-107) certified, via a reusable turn-scoped constraint that lets a player discard a matching hand card to cancel an attack (#3255)

### Web Client

- Movement destinations can be picked on a full-screen map of Middle-earth: every legal destination is a clickable marker, and hovering previews the site card and a typical route (#3249)
- Lucky Strike / Swift Strokes animate both dice pairs side by side, marking the kept and discarded roll (#3250)

### Text Client

- Two-roll strikes print both rolls (#3250)

### AI

- The modular AI's hazards-first discard tie-break is turned back off, after it made the AI bleed hazards while cycling every turn (#3253)

### Documentation

- README project status and card test README refreshed

## 0.180.0 — 2026-09-30

Modular AI Settings Go Live

### Web Client

- When several corruption checks can be resolved in a player-chosen order (CoE 7.1.1, e.g. Ren the Unclean), the banner asks the player to click a highlighted character and names the shared reason, instead of naming the first character as if it were being checked (#3248)

### Lobby Server

- The AI-Modular opponent's agent spec is read from the operator-editable `~/.meccg/config.json` (`modularAgentSpec`, path overridable with `MECCG_CONFIG`) each time an AI-Modular game starts or rejoins, so tunables can be tried in production without a release or restart (#3247)

### Game Server

- The AI client sends its `--agent` spec when joining, and the completed-game record stores it per player as `agent` (null for humans), so games can be told apart by the AI settings used (#3247)

## 0.179.0 — 2026-09-30

Arouse Hazards Reach Resting Companies

### Game Engine

- Arouse Denizens and Arouse Defenders can be played on a non-moving company's current site when it is of the required type (CoE 2.IV.vii.3), e.g. a company staying at The Pûkel-deeps (#3246)

### Web Client

- A card search (e.g. Mistress Lobelia) that finds no eligible card shows a "Search found no eligible card — Pass to continue" notice instead of silently offering only Pass (#3245)

### Documentation

- Rules test README lists the new engine tests (bearer-cannot-untap source gone, removed follower leaves controller, early council by agreement)

## 0.178.0 — 2026-09-29

Modular AI Cycles Like Strong Players

### Game Engine

- Followers are paid from matching restricted direct influence (e.g. Aiglos's +3 against Elves) before unrestricted direct influence, and faction and opponent influence checks no longer count allotments already spent on followers (#3244)
- Choking Shadows' Doors of Night mode accepts any Wilderness in the site path and converts it by printed region type, fixing refusals under starter movement (#3239)

### Web Client

- The hazard player can click a creature to play a site's dynamic automatic-attack (e.g. The Gem-deeps, Framsburg) (#3243)
- Goblin-faces' look-and-rearrange of the defender's play deck has a browser UI: the opponent's deck is highlighted, its browser shows only the looked-at cards, and each card offers a top/bottom choice (#3240)

### AI

- The modular AI keeps what strong players keep at the end-of-turn cycle (next turn's marshalling points) and values cycling for deck pace, so it cycles every turn; combat-card and Marvels Told / Twilight keep rules are available as switches but ship off (#3242)
- Among cards of equal worth, the modular AI discards hazards first; a sideboard fetch is priced by its draw chance (#3241)
- The modular AI charges a haven-to-haven move for the regions it crosses and credits it with no draws or healing unless the destination haven unlocks a play, keeping only the reach credit (#3238)

## 0.177.0 — 2026-09-28

Modular AI Values Its Characters

### AI

- The modular AI counts a character's marshalling points at face value as potential even when the character source is capped, and values each additional character in play, so it no longer skips character plays on turn 1 (#3237)
- A risk-dependent general influence reserve for character plays is implemented but ships disabled (#3237)

### Web Client

- Deck list row actions (Edit, Select, Delete, Copy, Owned) are rendered as icon buttons with tooltips (#3236)

## 0.176.0 — 2026-09-28

Hidden Cards Stay Hidden

### Game Engine

- The player view no longer leaks the opponent's hand or play-deck order through revealed-card tracking; sideboard, face-down on-guard and agent cards are masked too, the opponent's play-deck instance ids are masked, and once-public cards in your own play deck are not unmasked again after a reshuffle (#3232, #3233)
- Hand-reveal knowledge is forgotten when a fetch shuffles the play deck (#3214)
- Short-event influence bonuses now last for a single influence attempt instead of the rest of the turn (#3235)
- Company constraints follow their company into a merge (#3234)
- Movement/hazard-phase options are no longer offered for a company whose M/H phase is over, and remaining companies are counted by membership rather than by the handled-list length (#3231, #3220)
- Hazards are no longer offered against a company whose characters were all eliminated (#3215)
- Company-bound pending resolutions offer a pass after their company dissolves, fixing a deadlock (#3221)
- A site shared by two empty companies is returned only once, and haven returns never duplicate a shared or unvacated site card (#3222, #3224)
- Followers are pruned from their controller's list when they leave play or are discarded via corruption removal (#3225)
- A creature converted into an ally leaves play to its owner's discard pile (Ready to His Will, Memories of Old Torture) (#3230)
- "Bearer cannot untap" effects bind only while the source card is still borne (#3228)
- Deeper Shadow is playable only during the movement/hazard phase (#3229)
- Shifter of Hues attaches its +2 to the company's characters so the bonus survives a merge (#3227)
- Vile Fumes keeps its site transformation after its company dissolves (#3226)
- Lucky Search discards the found item if the scout is eliminated (#3223)
- Winged Fire-drake keying fixed to {w}{w}{w} or {s}{s} (#3211)
- Certified: The Ring Will Have But One Master (le-133), Orc-warband (le-86), Orc-watch (le-87), Fast Asleep (td-115), Sudden Fury (dm-91) (#3219, #3218, #3217, #3216, #3212)

### Web Client

- Elf-song's corruption-removal choice is rendered as buttons in the browser UI (#3208)
- Short events that also cancel attacks offer cancel-attack in the hand menu (#3207)

### AI

- The heuristic AI splits companies stranded by Ringwraith/leader composition (#3210)
- Site-bound resource events and allies are considered when choosing where to move (#3213)

### Documentation

- README project status and rule/card test progress refreshed

## 0.175.0 — 2026-09-26

Houses of Healing Open in Any Phase

### Game Engine

- The site phase no longer stops in an empty resolve-attacks step when the hazard player declines an agent attack and no on-guard attacks are pending; it goes straight to playing resources, so cards such as Houses of Healing no longer looked unplayable (#3205)
- Houses of Healing (td-125) can be played in any phase of its player's turn, like Hidden Haven and Hall of Fire, instead of only during the site phase (#3206)

### Tutorial

- The tutorial script drops its passes through the now-skipped resolve-attacks step, so each scripted beat again plays its resource as narrated (#3205, #3206)

## 0.174.0 — 2026-09-25

Players Can Agree to an Early Free Council

### Game Engine

- Two players can end a game early by mutual agreement: one proposes an early Free Council, the opponent accepts or declines (the proposer can withdraw); on acceptance the current turn finishes, the other player takes one last turn, and the Free Council scores the game (#3202)
- Leucaruth at Home (td-44) certified: only one unique Dragon manifestation may be played per turn, enforced as a per-turn quota on card-play prohibitions that also covers faction influence attempts (#3200)
- Hey! come merry dol! (td-124) certified: halves the Wilderness count of a moving company's site path, affecting creature keying and other site-path consumers (#3204)

### Web Client

- New "Propose Council" toolbar button and proposal banner with Accept/Decline or Withdraw (#3202)
- Deck list rename and export controls are plain icons again, matching the deck editor (#3201)

### AI

- The modular AI (h2) prices a wound at 10 tsd instead of 1.5; with elimination at 30 it beats heuristic by +196 (a/b) and +176 (c/d) Elo (#3203)

## 0.173.0 — 2026-09-25

Modular AI Plays Hazards Freely and Guards Its Characters

### Game Engine

- Fixed Pale Dream-maker (dm-78) and other permanent/long-event hazards that do not count against the hazard limit being discarded at resolution instead of attaching when the limit was already reached (#3190)
- Halfling Strength's +4 corruption-check boost is now offered while the hazard that forces the check (such as Dragon-sickness) is still unresolved on the chain (#3195)
- Fixed Thief (tw-102) offering non-item permanent events such as Herb-lore as "discard item" choices (#3196)
- A Chance Meeting (tw-188) recruits are accepted at the site phase's early steps and can also be played during the untap phase, while the company is still at its site (#3189, #3197)
- Support for a corruption check is accepted for any check in a selectable-order batch, not only checks queued by the same card (#3191)
- Sudden Call's reshuffle is no longer offered while an empty play deck must be exhausted, which could deadlock the draw step (#3192)
- Lucky Search (tw-269) is no longer offered with a scout ally as the tapping scout (#3188)

### Web Client

- The character draft asks for confirmation before stopping with zero characters drafted (#3194)
- Admin announcement mail is highlighted and sorted to the top of the inbox, and the Mail badge pulses while an announcement is unread (#3199)

### AI

- The modular AI (h2) prices a lost character at 30 tsd instead of 3, so it spends cancels and boosts to keep characters alive; it now beats heuristic by +167 and +126 Elo on the a/b and c/d matchups (#3193)
- The modular AI prices a played hazard as card rotation (new `hazardCardPrice` tunable, −0.5) rather than a spent card, and scores hazard events no pricing family reads instead of declining them; its hazard pass rate drops from 30% to 3%, gaining about 30 Elo on c/d (#3198)

## 0.172.0 — 2026-09-24

Modular AI Remembers What It Has Seen, Plays Hazards Like the Pros

### Game Engine

- The player view now exposes the opponent's share of the public record of revealed cards as `opponent.revealedCards`, so cards the opponent has shown stay known after they sink face down into a discard pile (#3184)

### AI

- The modular AI (h2) cycles its weakest card at the end of turn: with the hand at or below hand size a discard trades a card for a fresh draw, as strong players do in most end-of-turn windows (#3179)
- Agents receive their own deck list (`AgentContext.ownDeck`); a new deck-reach service keeps travelling companies within one move of the sites where the deck's remaining marshalling-point cards can be played (#3180)
- The modular AI's beliefs use the opponent's revealed cards as evidence instead of a fixed prior (#3184)
- Route risk is charged by where the opponent's shown creatures can be keyed: regions whose type matches the creatures they have shown cost more, and with nothing shown the charge is the old flat one (#3185)
- The hazard planner prices the hazard events strong players play and it used to decline: the Lures, Despair of the Heart and Alone and Unadvised by the corruption checks they cause, plus other hazard-event families by their DSL (#3183)
- Attack boosts (Wake of War, Full of Froth and Rage, Rank upon Rank) are priced against the creatures still in the hazard player's deck, not only those in hand (#3186)
- Foolish Words (td-25) is priced by the influence it spoils, aimed at the opponent's avatar or diplomat (#3187)
- Human-compare no longer credits the opponent's pass to the human in windows where both seats act, which had inflated the human hazard-pass rate from 16% to 60% (#3181)
- Human-compare gives replayed seats their own deck list, rebuilt from the log's card sidecar, so deck-aware prices can be measured (#3182)

## 0.171.0 — 2026-09-24

Modular AI Replays Its Nazgul, Stops Banking Doomed Points

### AI

- The modular AI (h2) can now replay a Nazgul with In Great Wrath (#3177)
- The modular AI no longer banks marshalling points for a permanent event (such as Align Palantir or Choice of Luthien) that its company's next move would discard; played before movement they are worth nothing, played after they count only as potential points (#3178)

## 0.170.0 — 2026-09-24

Nine Cards Certified, Modular AI Learns From Human Play

### Cards

- Certified Galadhrim (as-10): named-region keying (with non-Haven sites in those regions), detainment against hero and covert fallen-wizard companies, -2 prowess against hero companies, and discarding every item of a character it wounds (#3155)
- Certified Gondorian Rangers (le-76): one strike per character, detainment against hero/Wizard or covert Fallen-wizard companies, and region keying including sites in those regions (#3156)
- Certified Arouse Denizens (le-102), the LE reprint of tw-6, reusing the existing `auto-attack-boost` machinery (#3157)
- Certified Cast from the Order (wh-15): a 2d6 + stage points roll on entering play decides whether it stays on the Fallen-wizard, forcing minion site cards and making the company overt. The `win-condition-roll` band table is generalized beyond the one-ring win cards (#3158)
- Certified Trouble on All Borders (as-40): a faction-hosted hazard that attacks companies moving through the faction's region or adjacent regions, detainment when alignments match (#3159)
- Certified Unhappy Blows (as-42): a roll-based return of Dwarves and Elves (or Orcs and Trolls) with their items to the opponent's hand (#3160)
- Certified Near to Hear a Whisper (as-31): new `agent-attack-on-skip` effect, `company-skips-site` on-guard trigger and a `skip-site-reveal-on-guard` site step (#3169)
- Certified Seek without Success (dm-87): new `discard-agent-at-site` effect that discards a ranger agent to send the company back to its site of origin (#3171)
- Certified Shadow out of the Dark (dm-89): `play-target` on agents gains a per-candidate `filter`, and a tapped shadow-magic agent lets Undead creatures be played at his site outside the hazard limit (#3173)

### Game Engine

- Fixed Sacrifice of Form (tw-321) being offered as a playable permanent event during the site phase with no attack in progress (#3167)
- Fixed Wizard's Ring (tw-363) +2 prowess being dropped in combat: `computeCombatProwess` now applies the structural `prowessModifier` fallback that `computeEffectiveStats` already used (#3175)

### Web Client

- Fixed Sacrifice of Form never highlighting as playable in hand when it was a legal play during combat (#3166)

### AI

- Compared the modular AI (h2) against recorded human seats and closed the gaps found:
  - Stopped discarding Cram to untap when the untap gains nothing (#3161)
  - Supports pending corruption checks at the Free Council (#3162)
  - Stopped routing companies to sites for cards they cannot play there (#3163)
  - Draw events are no longer valued as cards when the hand resets before they can be used (#3164)
  - Prices the marshalling points a card is worth once stored (#3168)
  - Values Hall of Fire's free heal (#3170)
  - Weakens attacks with `modify-attack` cards such as Black Arrow and Vanish in Sunlight! (#3172)
  - Salvages a fallen character's items instead of letting them be discarded (#3174)
  - Charges a cancel-attack for the characters and cards it actually spends, not a flat card (#3176)
- Fixed the AI declining the free item transfer offered by Call of Home (#3165)

## 0.169.0 — 2026-09-24

Agents Take Prisoners, Burglary Loot Restricted

### Game Engine

- Certified To Get You Away (dm-92): extended `tap-agent-at-site` with a `take-prisoner-at-agent-home` strike effect and `rescueAttack`, and let permanent hazard events use it. The tap-agent emitter is extracted into a shared `tapAgentAtSiteActions` used by both short- and permanent-events, now requires the agent to be untapped, and offers one action per available prison site (the agent's own home site or a home-site card from the location deck). A successful strike takes the character prisoner at the chosen site with a capture-time rescue attack of the agent's race; the card is discarded when the attack ends without a capture (#3153)
- Fixed Burglary (td-103) offering any unlocked item to every untapped character in the company after a successful roll. The card restricts the unlocked item to the burgling character; CRF 22 only lets another character tap to play a minor item, so non-minor items (e.g. Scroll of Isildur) are now playable by the burglar alone (#3154)

## 0.168.0 — 2026-09-23

Custom AI Decks Arrive, Accidental Concessions Ended

### Game Engine

- Fixed recruitment-vehicle cards (Open to the Summons wh-46, Thrall of the Voice wh-82) being playable standalone during the site phase. Rule 2.1.1's "any phase" resource permanent-event allowance is emitted by two separate generators; `organization-events.ts` already excluded cards carrying a `recruitment-vehicle` effect from its untargeted fallback, but `site.ts`'s mirror fallback did not, so the card could enter play loose in `cardsInPlay` with no character ever attached, permanently wasting the copy. Added the same guard to `site.ts` plus a defense-in-depth rejection in `handlePlayPermanentEvent` (#3152)
- Fixed bearer-wounded allies and items (Great Bats as-74 and similar "discard this ally if its controlling character is wounded" cards) only being discarded at `finalizeCombat` instead of immediately. CoE 3.iv.5 resolves a strike's passive condition actions right away — before the following body check and before any later strike of the same attack — so an ally that should already have been discarded could still tap to support another character's strike. Extracted `applyBearerWoundedDiscards` and call it as each combat wound is applied, in both the normal and CvCC strike-resolution paths (#3151)
- Fixed a hazard creature's discard-item strike effect (Thief tw-102, Pick-pocket tw-79, and the agent variants An Article Missing dm-43 and Taladhan dm-25) wrongly awarding kill marshalling points. Rewriting the strike result to `success` to suppress the wound also told `finalizeCombat`'s `allDefeated` check that the defender had defeated the strike (CoE 3.iv.7), routing the creature to the defender's marshalling-point pile instead of the attacker's discard pile on every attack. Added a distinct `item-discarded` strike result that keeps the tap-only status logic without claiming a defeat (#3143)
- Fixed playing a character into an existing company never checking rule 3.26's leader restriction. Every other way to join a company (`move-to-company`, `merge-companies`) already called `wouldViolateLeaderRestriction`, so a player could assemble an illegal two-leader company away from a haven, which the movement generator then correctly refused to move — stranding it for the rest of the game. Added the haven-gated check to both the avatar and non-avatar branches of `playCharacterActions` (#3142)
- Certified Show Things Unbidden (ba-32): the end-of-organization play restriction (untapped Galadriel at Lórien, tap cost) plus the opponent-facing effect that shuffles three non-environment hazards from hand into the play deck, or reveals the hand and shuffles all matches when fewer than three exist. Added a `force-opponent-hazard-shuffle` triggered action and extended the shared `force-discard-card` pending resolution with a `destination` field and multi-pick support in fixed-candidate mode (#3148)
- Certified Escape (tw-230), the second printing of tw-229: `play-target` on an unwounded character, `cancel-attack`, and `set-character-status` (wound, no body check), all existing engine primitives with direct precedent from tw-229 (#3147)

### Web Client

- Fixed the pseudo-AI panel silently conceding the game on the human's behalf. The server appends an always-viable `concede` meta-action to every seat's legal actions, so a seat waiting on its opponent's simultaneous character-draft pick had `[concede]` as its lone viable entry and the panel's "auto-pick the sole viable option" shortcut fired it with nobody clicking anything. Excluded `concede` from the auto-pick tally — extracted as `getPseudoAiAutoPick` — mirroring the identical fix already applied to the human panel's auto-pass logic (#3144, #3145)
- Fixed Mirror of Galadriel (tw-282) offering no buttons for its choose-peek-deck options. The pending resolution offers two `choose-peek-deck` actions (look at the top of one's own or the opponent's play deck) plus the ordinary pass to decline; because declining is always viable, `pass` alone satisfied `renderPassButton`'s pass-like whitelist and became the sole button, leaving the player with only "Continue". Now renders one button per offered deck alongside Pass, matching the other `choose-*` pending resolutions (#3149)

### Lobby & AI Opponents

- Added custom and random deck selection for AI opponents: the picker now accepts "Random" — resolved server-side, so the human never learns the deck before or during play — or any of the player's own saved decks, alongside the existing approved-catalog picker. A player-owned deck is forwarded to the spawned AI client as a temp `--deck-file` rather than `--deck <id>`, since `@meccg/sim`'s catalog-only `loadDeck` cannot see it. Pseudo-AI keeps catalog-only selection, since the browser resolves that seat's deck itself and no server-side secrecy is possible (#3146)
- Fixed the heuristic AI wastefully double-declaring Marvels Told. The movement-hazard evaluator scored every discard-in-play target (Marvels Told, Voices of Malice, Ancient Secrets, The Cock Crows) identically regardless of whether an earlier unresolved chain entry already claimed it — the target stays visible in play until the chain resolves, so a second copy was a legal but guaranteed fizzle, spending the card and a sage's tap for nothing. Added `discardTargetAlreadyDeclared()` to score such targets 0 (#3150)

## 0.167.0 — 2026-09-22

Rule-Bypass Exploits Closed, Dragon Ambush Wired Up

### Game Engine

- Fixed Magical Harp's (td-130) `cancel-character-discard` constraint being recorded but never consulted: CoE 7.1.3 says an effect that prevents a character from being discarded due to a corruption-check roll makes the check "considered successful" instead, so the corruption-check resolver now overrides a would-be discard outcome to success when an active `cancel-character-discard` constraint covers the failing character's company (reported via a game where the harp's own bearer failed the check its tap enqueued and was discarded despite the harp's protection being active) (#3141)
- Fixed Sacrifice of Form (tw-321) being playable through the generic `play-permanent-event` path (backing rule 2.1.1), bypassing its dedicated legal-action generator that only offers it after strikes are assigned and before any strike resolves. The generic path routed through the wrong handler, so `forcedStrikeDefeat`/`pendingSacrificeOfForm` never got set and the strikes it's meant to nullify resolved normally; excluded cards with a sacrifice-of-form effect from `playPermanentEventActions`, matching the existing pattern for other narrowly-gated permanent events (#3139)

### Web Client

- Fixed Rumor of Wealth's dragon-ambush-offer resolution correctly offering `play-dragon-ambush-creature` for eligible Dragon hazard creatures in hand, but the hand renderer had no finder for that action type, so the offered dragon never highlighted and had no click handler; added `findDragonAmbushOfferAction` (mirroring `findRingAfterTestAction` for rule 9.21's ring-play-offer) and wired it into the hand card dispatch (#3140)

## 0.166.0 — 2026-09-21

Uniqueness Bugs Fixed, Automated Releases Hardened

### Game Engine

- Fixed a unique ally card's play-legality check only scanning characters' `allies` arrays for a same-named copy already in play — it never looked at `outOfPlayPile`, so once one player's copy of a unique ally died in combat, the opponent could immediately play their own copy of the same ally. Added a dedicated `outOfPlayPile` scan to the ally uniqueness check in `site.ts`'s play-hero-resource legal actions (reported: Gollum tw-246 killed via a failed body check, then the opponent was allowed to play their own Gollum in the same game) (#3137)
- Fixed Book of Mazarbul's (tw-201) "+1 hand size until your next untap phase" grant-action clearing a full turn early: it used the generic `"turn"` scope, which the end-of-turn sweep clears at the end of the very turn it was created in, instead of surviving through the opponent's turn as the card text requires. Added a next-untap-phase constraint scope (mirroring the existing next-organization-phase pattern used by Shifter of Hues wh-115), wired into the Untap → Organization phase transition (#3138)

### Infrastructure

- Fixed unattended releases tagging versions they could not publish: `bin/nightly-release` now resolves `DOCKER_USER`/`DOCKER_PASSWORD` from the environment or `~/.meccg/secrets.json` and refuses to start without them, before the release begins rather than dying halfway through `bin/build-and-publish` — this is how v0.165.0 shipped its tag but not its Docker image
- Fixed `/merge-all-and-release`'s headless mode ending the session early ("I'll stop polling and let the monitor notify me") while PRs were still open; the merge-loop step now spells out that a headless run polls in the foreground and does not end the turn until the sweep is actually finished

## 0.165.0 — 2026-09-21

My Games page brings replays home; corruption checks pick their order; a dozen cards join the certified ranks

### Game Engine

- Certified Drughu (as-47): a company-wide +2 prowess bonus, granted proactively during the organization phase, that only applies against Wilderness-keyed attacks or during combat at a Ruins & Lairs site. Required a `when`-conditioned `company-stat-modifier`, exposing `attack.keying`/`site.siteType` to `computeCombatProwess`, and extending `play-discard-cost` to organization-phase company-targeted resource plays (#3135)
- Certified Petty-dwarves (as-65), the minion-faction counterpart to as-61, with no rules beyond its own influence-check/site-restriction structure (#3132)
- Certified Ring of Fire (wh-102), Gandalf's stage item: its end-of-turn discard-pile fetch had been leaking into the organization phase. Tightened `findFetchApply` to require `endOfTurnOnly: true`, which also caught two latent over-broad matches on The Mouth (le-24) and Ûvatha the Ringwraith (le-57), and backfilled the missing flag on Indûr the Ringwraith (le-54) and Wizard's Staff (td-170) — restoring their own end-of-turn-only fetches, which had silently stopped firing (#3131, #3119)
- Certified Ireful Flames (td-182) via a new `site-item-removal-cost` DSL primitive: playing an item at a matching site now taxes the player by removing another eligible hand item from play (#3130)
- Certified Nûrniags (as-64): filled in influence number, playable-at site, wizard/man check modifiers, and the Muster-suppression clause (#3117)
- Certified Will not Come Down (dm-101), extending the agent-tap-multi-influence effect (Good Sense Revolts, dm-61) with an option to ignore the defender's general-influence bonus and to return only the target itself to hand instead of discard on success (#3116)
- Generalized the selectable-order mechanism (previously exclusive to Ren the Unclean and force-check-all-in-play cards) to untap-phase-end corruption-check batches such as Lure of the Senses: when several characters need a check in the same pass, the player now picks who checks first instead of the engine resolving them in object-iteration order, freeing support taps for the character most likely to need them (#3128)
- Hall of Fire's (dm-134) "untap or heal" offer could untap a bearer locked by a bearer-cannot-untap constraint (e.g. Reforging tw-314's "may not untap until stored at a Haven"), because the haven-restore-character legal-action builder and apply handler never checked it, unlike the ordinary untap-phase sweep (#3133)
- Jewel of Beleriand's (as-70) tap-roll-untap-bearer granted action bypassed the same bearer-cannot-untap constraint by setting the bearer's status directly (#3118)
- Grant-action corruption checks (Magical Harp td-130, Arkenstone tw-341, and other mid-game grant activations) never set `allowSupport`, so untapped company mates were never offered the CoE 7.1.1 +1 support tap on those checks (#3124)
- The Movement/Hazard draw-cards step could fail to trigger deck exhaustion when a player's last required draw was also the last card in their play deck, permanently capping their hand below maximum for the rest of the game (#3125)
- Long Dark Reach (dm-70) didn't thread the forced creature's own `combat-strike-effect` (e.g. Thief, Pick-pocket), so a named creature with a strike-replacing effect wounded the defender normally instead of honoring its own card text (#3122)
- Stone of Erech (tw-334) was being swept by the generic site-attached orphan cleanup as soon as its company left Vale of Erech, even though the card already fully specifies its own discard condition via a `discard-on-card-leaves-play` effect (#3120)

### Web Client

- Added a "My Games" nav page listing a player's in-progress, unfinished (saved but disconnected), and recently finished games, each with a Replay button; added a "Replay this game" toolbar button to the live game screen; and bug reports now carry a structured `gameId` alongside the existing free-text line (#3129)
- Opening the in-game "Report Bug" modal left the dice-roll overlay visually on top of it and running its own timers underneath, reading as a roll that silently never returns once the modal closed. The modal now dismisses any in-flight dice overlay first, and both the bug-report and feature-request modals were raised above the overlay's z-index as a backstop (#3127)
- Bug-report/feature-request confirmations were pushed into the clipped game-log toast view, shoving just-shown roll notifications out of sight. They now render as ephemeral, auto-fading toasts instead, and a new "Roll History" panel in Developer Tools records every roll's untruncated text independent of the toast log (#3123)
- Reforging's (tw-314) item-recipient disambiguation menu rendered every (sage, item, recipient) candidate as an identical plain image, so a bearer with multiple items and eligible recipients showed several indistinguishable buttons. The menu now labels each choice with the acting sage's name whenever it varies (#3134)
- The engine's `choose-revealed-card` reveal for Eyes of Mandos (dm-126) had no browser sub-flow to highlight the play-deck pile or make revealed cards clickable — the same class of gap previously fixed for Aware of their Ways and Revealed to all Watchers (#3126)
- Wired the sideboard-with-nazgul board affordance for in-play Nazgul permanent-events (e.g. Hoarmurath of Dir, tw-44) — previously only reachable through the debug action panel (#3121)

### Infrastructure

- Dropped unnecessary type assertions flagged by lint; corrected documentation describing the scope of the `findFetchApply` end-of-turn-only tightening

## 0.164.0 — 2026-09-20

Pledge of Conduct redirects items in flight; Hidden Haven shelters from Rats!; stopping a game now really stops it

### Game Engine

- Pledge of Conduct (td-144) was unplayable during the corruption check of an ordinary organization-phase item transfer: `handleTransferItem` moves the item to its new bearer immediately and only then enqueues the check for the original bearer, so by the time the reactive window opened the checking character bore nothing and `reactiveCorruptionCheckPlays` had no `transferItemInstanceId` candidates to offer. Per ICE Rules Digest #90/#555 the card must be playable during that pending check to redirect the item to another company member, after which "the transfer fizzles and there is no corruption check". The reactive emitter now also considers the item named by a live Transfer-reason pending check even though it has already moved, offering every other company member as its destination, and the `transfer-item-free` handler finds the item off the checking character and dequeues the original transfer's pending check when it is redirected. Regression test drives Gimli's `transfer-item` to Aragorn through a Pledge redirect to Bilbo. Reported from game mu9szs8t-6uu0uj (#3113)
- Company-targeting hazard events read the site's raw printed `siteType` instead of `getEffectiveSiteType`, so Rats! (le-131) was still offered against a company at Ettenmoors (le-373) after Hidden Haven (wh-75) had converted it into a Wizardhaven, even though the card requires a Ruins & Lairs, Shadow-hold or Dark-hold. Creature keying and the site/organization-phase `play-target` matchers already honoured `site.type` override constraints (Hidden Haven, Mischief in a Mean Way, Chambers in the Royal Court, …); the three company-targeting filters in `movement-hazard.ts` (short events, permanent hazard events, the generic company-targeting permanent-event branch) now do too. Reported from game mu9szs8t-6uu0uj (#3112)

### Web Client

- Pledge of Conduct's transfer option offers one action per (item, destination) pair, but the hand-card disambiguation menu labelled each only by the checked character, so Bofur bearing two items with three eligible recipients produced six identical "Play on Bofur" buttons, indistinguishable from a dead card. `buildShortEventTargetChoices` now labels choices carrying `transferItemInstanceId`/`transferToCharacterId` as "Transfer <item> to <destination>", with a regression test asserting all six labels are distinct. Reported from game mu9szs8t-6uu0uj (#3114)

### Infrastructure

- Two human players who both stopped their game kept being pulled back into it: `stop-game` only cleared in-memory lobby state and killed the shared game-server process, never deleting the pair's on-disk save files. Killing that process also closed the opponent's socket, whose client treated it as a crash and sent `rejoin-game`, relaunching a game-server that silently restored the "stopped" game from its save; the only way out was `concede`, which records an unwanted result. The tutorial-only `deleteTutorialSaves` helper was generalized into `deleteSaveFiles(name1, name2)`, and `stop-game` now awaits the old server's exit before deleting the pair's saves, since the dying process may still write a final autosave. Reported by Gamling (#3111)
- `bin/top-up-low-credits` (added in 0.163.0) failed with `HTTP 404 Unknown system endpoint` for every low-balance account on ai-meccg.com: the `GET/POST /api/system/players/:name/credits` and `.../credits/top-up` routes matched the player name with `[a-z0-9-]+`, while the player-name rule allows capitals, spaces and underscores, so Droggar, Etel, Galdor and Steve all fell through to the unknown-endpoint fallback. Both routes now match any non-slash segment and URL-decode it like the admin-session top-up route, and the script URL-encodes the name (#3115)

## 0.163.0 — 2026-09-20

Smaug at Home finally falls; A Chance Meeting brings Bilbo in; Burglary rolls in the open

### Game Engine

- Defeating the augmented "at home" Dragon automatic-attack (e.g. Smaug at Home's 2x 18/8 at The Lonely Mountain) never defeated the manifestation itself: `finalizeCombat` only removed a permanent-event's augmented-attack source card for the per-card `permanent-event-auto-attack` `onDefeat: 'remove-from-play'` flag (Balrog of Moria), and the nine Dragon "At Home" permanent-events use a distinct `dragon-at-home` effect, so Smaug at Home stayed in the hazard player's permanent-event box and the lair kept threatening its augmented attack every turn. Per CoE glossary g.man.3 (and 3.IV.1.3, "Defeated Dragon manifestations may be used as trophies") a fully defeated At-Home attack now moves the At-Home card from its owner's `cardsInPlay` to the defender's kill pile, awarding its kill MPs; the existing manifestation cascade then sweeps sister manifestations and the lair's `isManifestationDefeated` check strips its printed Dragon attack for the rest of the game. Covered by a new `rule-metd-dragon-at-home` rules test and a full two-attack regression in the Smaug at Home (td-71) suite. Reported from games mu8n66im-z678rd and mu9mqfu7-a6kpj0 (#3107, #3109)
- Influencing Returned Exiles (td-146) with a character bearing King under the Mountain (td-126) showed the printed +5 bonus when the attempt was declared but resolved with the "other Dwarves" +2: `bearer.itemNames`, which the card's `check-modifier` condition matches against, was only populated in the declare-time `need` computation and not in the pending `faction-influence-roll`'s displayed need or the roll resolution built via `buildBearerContext()`. Both now populate `itemNames`, and a regression test drives the full declare → pending roll → resolution chain asserting the +5 survives at every stage. Reported from game mu8n66im-z678rd (#3108)
- A Chance Meeting (tw-188) never offered home-site-only characters such as Bilbo, Frodo or Sam Gamgee: `recruitViaEventActions` unconditionally enforced the recruit's own `home-site-only` play-flag, which the card's "even a Hobbit" wording exists precisely to override. A new `overridesHomeSiteOnly` field on `recruit-character` (set on A Chance Meeting only; We Have Come to Kill le-252 is unchanged) lifts that flag when the enabling event says so. Reported from game mu8n66im-z678rd, where Bilbo could not be brought in at Ovir Hollow or The Lonely Mountain (#3105)
- A Chance Meeting was also unplayable during the site phase before the company chose to enter its site: the recruit path was only wired into the `play-resources` step, while the other any-phase resource plays were already offered at `select-company` and `enter-or-skip`. Per rule 2.IV.5 a company is at its site for the whole site phase, so the recruit is now offered at those earlier steps too. Reported from game mu8n66im-z678rd (#3106)
- A failed Burglary (td-103) attempt let an ally hosted by the burglar take a strike from the automatic-attack: `soloDefenderInstanceId` excluded every other company member and their allies but carved out an exception for the solo defender's own hosted ally, contradicting the CRF ruling that the character faces the attack "as though he were a one-character company" with "no combat support other than what he himself can provide" (the same wording CRF 22 applies to The Hunt, where a Noble Hound does not shield Alatar). The four failed-burglary sites now set `excludeSoloDefenderAllies` and skip the "each character faces one strike" ally pre-assignment. Reported from game mu8m3270-qg70v3, where Gollum was offered a strike after Gimli's failed burglary (#3104)
- The burglary-attempt roll was invisible to the roller: `applyBurglaryAttemptResolution` rolled via the raw `roll2d6()` helper and stashed the result on `lastDiceRoll` without emitting the `dice-roll` effect that every other 2d6 resolution (flattery, goodwill, riddling, corruption checks, seized-by-terror) produces through `rollDiceForPlayer()`, so the client's dice animation never fired. All three return paths (fizzle outside the site phase, success, failure) now carry the roll effect. Reported from game mu8m3270-qg70v3 (#3103)

### Infrastructure

- Added `bin/top-up-low-credits`, a scriptable equivalent of the admin Users page's "Add X credits" button: it tops up every non-system account whose balance is below its initial credits by 1.5× the consumption since the last credit addition, rounded up to the nearest hundred, with `--dry-run` to preview and `MECCG_LOBBY_URL` / `MECCG_MASTER_KEY` honoured like `bin/requests`. Backed by two new master-key lobby routes, `GET /api/system/players` and `POST /api/system/players/:name/credits/top-up`, which share the top-up helper with the admin route so both add the identical amount; accounts with nothing consumed since their last addition are reported as skipped (#3110)

## 0.162.0 — 2026-09-19

Unabated in Malice rides along with Tidings of Bold Spies; Wormsbane's body-check preview tells the truth

### Game Engine

- When Tidings of Bold Spies duplicated a site's automatic-attack into an immediate M/H-phase attack, an Unabated in Malice (ba-26) already placed openly on that not-yet-initiated automatic-attack was ignored, so the copy came in at the site's base strikes and prowess (Moria: 4/7 instead of 5/8). Per CoE Rulings Digest #61/#103 the pending modifier must be duplicated onto the new attack while the original survives to boost the real automatic-attack later, even if the Tidings copy is canceled. A new non-consuming `duplicatePendingAttackModifier` sibling of `consumePendingAttackModifier` folds the strike/prowess/body deltas and cancel protection into the Tidings attack without removing the `pending-attack-modifier` constraint. Reported from game mu85f4le-r74wq7 (#3101)
- The "need" preview shown before a creature body-check roll quoted the raw creature body, never applying the facing character's enemy-modifier body reduction (Wormsbane td-172's -2 against Dragon and Drake strikes) that the reducer already applied when resolving the roll, so the preview and the actual outcome could disagree. The reducer's body-modifier chain (strike-scoped modifier, enemy-modifier, character-creature-body-modifier constraint) is now a shared `resolveCreatureBodyForCheck` helper used by both the reducer and the legal-action preview so they cannot drift apart again. Reported from bug report a31eee5b1a000012 (#3102)

## 0.161.0 — 2026-09-19

Palm to Palm, Forod and Wielded Twice join the certified ranks; Burglary asks before it fires

### Game Engine

- Certified Palm to Palm (dm-153): a Haven-only, Wizard-less company condition via a new `target.hasWizard` company play-target filter field (backed by a `companyHasWizard` helper mirroring `companyHasRingwraith`/`companyHasBalrog`); +1 mind to every character and every ally in the company (`company-modifier` now accepts the `mind` stat and a new `appliesTo: "allies"` field folded into `allyEffectiveMind`); and a new `grant-attempt-support` DSL primitive letting company members tap in support of another member's influence attempt or corruption-removal roll for +1 — a capability CoE only grants natively for combat and end-of-game corruption checks — wired into both the faction-influence-attempt and `remove-self-on-roll` emitters via a shared `supportCharacterId` field. `company-membership-changes` gained optional `when` support ("a Wizard joins") and a new `character-splits-off-company` on-event covers CoE 2.II.3.6, fired from `split-company` and `move-to-company`. Also fixes a latent bug where the opponent-influence-attempt emitter read an ally's mind straight off its definition, ignoring `statOverride` (Ready to His Will le-220) and company-bound modifiers (#3100)
- Certified Forod (td-117): "moving without region cards" between Lindon, Forochel, Angmar, Gundabad, Grey Mountain Narrows, Withered Heath and the Iron Hills with a triple-wilderness site path and a hazard limit of -2 (floor 2) — the same mechanic as Belegaer (td-100) keyed to a different region list. Rather than a third hardcoded constant, `set-company-special-movement` gained a data-driven `named-region-crossing` mode whose region list, site-path region types and hazard-limit delta/floor ride on the granting card's effect (`crossingRegions`/`crossingSitePath`/`crossingHazardLimitDelta`/`crossingHazardLimitFloor`), so the sibling cards Harad (td-121) and Rhûn (td-147) can reuse it; threaded through the movement planner, site-path resolution, hazard-limit snapshot, declare-path and end-of-turn clearing. Belegaer keeps its existing path untouched (#3099)
- Certified Wielded Twice (td-167): a new `item-untap` DSL primitive (documented in `docs/card-effects-dsl.md` §43f) — the company-scoped sibling of `site-untap` — lets a tapping sage untap one tapped item borne by any character in his own company, with an ally sage mapped back to its host via `findAttachment`. Wired into both generic short-event dispatchers, the chain of effects and resolution via `applyShortEventItemUntap`; the card's missing `ritual` keyword was restored from the authoritative database (#3095)
- Unabated in Malice (ba-26) could only be placed on-guard, costing a hazard-limit slot, because a blanket suppression of open M/H play for from-hand modify-attack cards did not distinguish a card gated on `attack.automatic: true` — which CoE 9.3.2.3 lets target an automatic-attack "at any time while its site is in play" — from one gated on a live-attack property like `enemy.race` (Black Vapour ba-14). When the `when` condition matches a synthetic automatic-attack context and the destination site has an automatic-attack, the card is now playable openly in M/H and installs a single-use `pending-attack-modifier` constraint (mirroring Arouse Defenders' `auto-attack-boost`) that the site phase's automatic-attack initiation consumes, applying the strike/prowess/body deltas and arming cancel protection (#3098)

### Web Client

- Clicking a character during the automatic-attacks step whose only legal action was `declare-burglary` dispatched it immediately, so a player who meant to face the automatic-attack normally silently committed Pallando to a burglary attempt. Since Burglary is now directly clickable from the hand, the character-click path always shows the confirmation menu, even with a single eligible card/character combination. Reported from game mu7ik4td-ewl6us (#3097)
- Once Burglary (td-103) was declared, neither the Roll button nor the "Waiting..." indicator appeared for the `burglary-attempt` pending resolution — the pass-like whitelist in `button-classification.ts` omitted it, so the game read as frozen. It is now whitelisted with a "Roll" label, the same fix previously applied to `resolve-dice-check`, `flattery-attempt`, `seized-by-terror-roll` and `gold-ring-test-roll`. Reported from game mu77cexd-dexv27 (#3096)

## 0.160.0 — 2026-09-18

Rats!, The Border-watch and Wound of Long Burden join the hazard ranks; Burglary and The Cock Crows click again

### Game Engine

- Certified Wound of Long Burden (dm-102): a new `attach-corruption-on-strike-wound` primitive for corruption hazard-events played in the resolve-strike window whose attach is deferred until the targeted strike's outcome is known — `handleCombatPlayHazard` discards the card immediately and records `CombatState.pendingCharacterCorruptionAttach` pinning the chosen target, and `finalizeCombat` splices it back onto that character's hazards only if the strike wounded them (unlike Dragon's Curse, which attaches on play). `attack.prowess` was added to the combat play-target filter context, backing "facing a strike with a prowess of 12 or greater", and the organization-phase removal at a Haven/Darkhaven uses the existing `remove-self-on-roll` grant gated on `bearer.atHaven`. Documented in `docs/card-effects-dsl.md` §32c and `docs/certification-engine-support.md` (#3088)
- Certified The Border-watch (le-63): `resolveAttackStrikes` gained the same optional `creatureSelf` context `resolveAttackProwess` already had, so a hazard creature's own untargeted stat-modifier effects can change its strike count as well as its prowess; `chain-reducer.ts` threads `creatureSelf` into both calls. The Border-watch's printed 5 strikes drop to 2 (paired with combat-detainment) against hero and Fallen-wizard companies, the strikes modifier's `when` explicitly ORing in fallen-wizard to match the detainment branch it is paired with (rule 2.IV.vii.F1) (#3089)
- Certified Rats! (le-131): a new `discard-item-or-wound-character` DSL effect and `item-or-wound-choice` pending resolution let the defending company's controller choose between discarding one minor item or wounding an unwounded character (no body check). The company play-target filter context gained `target.itemSubtypes` so "a company containing at least one minor item" is expressible as a filter condition (#3092)
- Rats! was offered as playable on any company — including at Border-holds — because its effects array was empty and the company-targeting short-event fallback in `movement-hazard.ts` offered it unconditionally. The card now carries its play-target effect (Ruins & Lairs / Shadow-hold / Dark-hold site filter plus the minor-item requirement), with a regression test covering the reported scenario and the minor-item gate (#3093)

### Web Client

- Burglary (td-103) was legal at the automatic-attacks step but `render-hand.ts` never checked for `declare-burglary` actions on the hand card, so it rendered dimmed with no click listener — reachable only by clicking the highlighted character in the company block, which the player reported as not working. A new `findDeclareBurglaryActions` (mirroring `findBalrogSwapActions`) marks the card playable, dispatching directly when one character is eligible and otherwise opening the same disambiguation menu used for other multi-target hand plays (#3094)
- The Cock Crows did not highlight hazards attached to characters as discard targets: `buildHazardClick` checked `CHARACTER_TARGETING_MODES` (matching `targetScoutInstanceId`, never a hazard's own instance id) before `buildDiscardTargetClick`, so it returned early with zero matches. It now checks the discard target first, as `buildItemClick` already did, and `buildDiscardTargetClick` reads legal actions from the `view` argument instead of the module-level `getLastView()` cache, matching `buildTargetingModeClick` (#3090)
- Every new hero deck was seeded with four copies of "Wondrous Maps" in its Sites section, and the card showed up when browsing to add sites: `loadCardPool()` synthesizes a site-shaped companion definition for each acts-as-site resource-event (`td-171-site`), which the deck editor's Sites initializer and card browser treated as a real, obtainable hero-site. A new `isSynthesizedActsAsSiteId()` (keyed off the shared `ACTS_AS_SITE_ID_SUFFIX`) excludes these companion entries from `initialSites()` and `openCardBrowser()` (#3091)

### AI

- The new `choose-item-or-wound` action discriminant was appended to the sim's `ACTION_TYPES` vocabulary so it no longer featurizes as the reserved unknown row; appended at the end per the index-stability rule, leaving every existing index unchanged (#3092)

## 0.159.0 — 2026-09-18

Bûthrakaur the Green and Umagaur the Pale bring Orc and Troll hordes past the hazard limit

### Game Engine

- Certified Bûthrakaur the Green (dm-105): the creature's `keyedTo` now carries the named-site alternates (Moria, The Under-gates) and the Doors of Night Under-deeps clause alongside its base Shadow-land keying, and `hazard-limit-race-grant` gained `source: "faced-this-turn"` (mirroring the field of the same name on `grant-creature-keying` — the grant outlives the creature and is resolved from the card pool by name against companies that faced it) plus `nonUniqueOnly`, so any non-unique Orc or Troll creature can be played against a company that faced Bûthrakaur this turn without counting against the hazard limit. Two per-race effects grant the exemption, keeping Host of Bats' (td-31) single-race `HazardLimitRaceGrantEffect` shape unchanged (#3086)
- Certified Umagaur the Pale (dm-112): the same named-site (Moria/The Under-gates haven printings) and Doors of Night Under-deeps keying via the existing `keyedTo` fields, and the "any non-unique Orc or Troll creature can be played, not counting against the hazard limit, on a company that has faced Umagaur that turn" clause via a new `hazardLimitExempt` field on `grant-creature-keying`, threaded through `CreatureKeyingMatch` into `handlePlayHazardCard` and applied regardless of whether the creature's own native keying matched; an empty `siteFilter` on the grant now means "any site", since this grant carries no site or region qualifier. The card test drives the full keying matrix plus an end-to-end combat confirming `hazardsPlayedThisCompany` does not increment for the granted play (#3087)

## 0.158.0 — 2026-09-18

Necklace of Girion, Under-deeps extra moves and unique items under Crown of Flowers

### Game Engine

- Certified Necklace of Girion (dm-174): item play restricted to The Lonely Mountain, a target-conditional +3 direct influence against Dwarves/Men and Dwarf/Man factions (covering follower control, opponent-influence attempts and faction-influence checks), and the Free-hold/Border-hold voluntary corruption check that, on success, unlocks discarding the Necklace to play a non-special item from hand onto its bearer. `onSuccess` on `enqueue-corruption-check` previously fired only for checks forced via `on-event: self-enters-play`; it is now threaded through the grant-action path too, with a new `enqueue-item-placement-offer` onSuccess type and an `item-placement-offer` pending resolution where the character may decline or play one matching hand item (#3082)
- The site-phase item-uniqueness check only scanned items borne by characters, so a unique item paired with Crown of Flowers (dm-121) — which sits unattached in a player's `cardsInPlay` — was invisible to it and the other player could play a second copy of, for example, Orcrist (tw-295). The check now reuses `countCopiesInPlay`, already used for unique rings and long-events, which scans borne items and `cardsInPlay` across both players (#3085)
- Gold-ring items were never offered as storable at a Haven: `storeItemActions` treated only minor, major, greater and special items as generically storable, so Precious Gold Ring and other gold rings could be stored only at sites with an explicit storable-at effect. CoE 2.II.4 places no subtype restriction on storing and CoE 6.2.3 already assumes gold rings can be stored; only The One Ring is excluded, via its own no-store flag (#3084)
- Carambor's (le-5) tap for an extra movement/hazard phase, and the other grant-extra-mh-phase resources, ran an Under-deeps origin through the ordinary starter/region movement graph and offered every site within region-movement distance instead of only the sites listed as adjacent on the site card (CoE 2.II.7.iii). `extraMHMoveDestinations` now mirrors the organization-phase split and uses `getUnderDeepsReachable` for an Under-deeps origin, including the origin's own surface site. Reported from game mu5hzes8-yeaq7a where ten sites were offered instead of one (#3083)
- The Hunt (dm-143) let an ally hosted by Alatar take the strike meant for him, because the solo-defender mechanism shared with Burglary (td-103) deliberately keeps the defender's own hosted allies assignable. CRF 22 rules that even a Noble Hound does not shield Alatar, who "is still alone against them"; a new `CombatState.excludeSoloDefenderAllies` flag, set only by The Hunt, strips hosted allies from both strike-assignment pools and disables the strike-shield block so Alatar stays assignable while hosting a Noble Hound. Reported from game mu4dwlj6-tgp0q2 where Gollum received a strike (#3081)

### AI

- The new `play-item-placement-offer` action discriminant was appended to the sim's `ACTION_TYPES` vocabulary so it no longer featurizes as the reserved unknown row; appended at the end per the index-stability rule, leaving every existing index and the locked prefix hash unchanged (#3082)

## 0.157.0 — 2026-09-17

Gold ring tests in any phase, Elf-song overflow deadlock and Which Might Be Lies

### Game Engine

- Test of Form (tw-338/tw-339), Test of Lore (tw-340) and Test of Fire (le-239) carried a spurious `play-window: { phase: "organization" }` effect not supported by their card text or CoE 6.2, so they could not be played outside the organization phase; per CoE 2.1.1 a resource short-event with no play-window restriction is playable during any phase of the resource player's own turn, as the sibling Wizard's Test already was. Reported from game mu4kj7vp-pj1r4b where Test of Form was rejected during the site phase (#3079)
- Wizard's Test (tw-365) played outside the organization or site phase went through the generic hero short-event path, which offered a bare character target without crossing the Wizard with the gold rings in his company; the `enqueue-gold-ring-test` apply then silently fizzled and only the paired corruption check fired. The movement/hazard-phase path now emits the same `targetGoldRingInstanceId` crossing as the organization-phase path, also covering Test of Fire (#3078)
- CoE 3.47's end-of-organization-phase influence overflow discard kept re-offering a character protected by Elf-song (tw-223) as its only candidate: the discard fizzled, the overflow remained, and the game froze in an infinite loop. `removableCharacters` now excludes removal-protected characters, and when every candidate is protected the overflow goes unresolved instead of deadlocking, matching the existing all-avatar case. Reported from game mu4k55yg-f355xa where Elf-song kept in play via Echo of All Joy protected every character at Rivendell (#3077)
- Item salvage after an eliminated character (CoE 3.I.2) offered every item to every unwounded companion regardless of the item's own play restrictions, so a Wizard's Ring (tw-363, "Wizard only", cannot be transferred per CRF 22) could be handed to a non-Wizard. `itemSalvageActions` now skips no-transfer items entirely and any item/recipient pairing that fails the item's character filter; an item with no eligible recipient is discarded. Reported from game mu4dwlj6-tgp0q2 (#3076)
- Geann a-Lisch's (le-374) hazard-keying override, which reinterprets a company's site path as a virtual five-region path "for purposes of playing and interpreting hazards", leaked into the end-of-M/H "for each region moved through" corruption checks, so a stationary company at the site was charged five Alone and Unadvised checks (and four Lure of Nature checks) for a path it never travelled. `MovementHazardPhaseState.traveledSitePath` now records the real path before the override is applied and the corruption-check sweep reads that instead. Reported from games mu436f0m-e60pkn and a second game where Ôm-buri-Ôm was charged nine checks (#3075)
- Morgul-orcs (as-119) had an empty `playableAt` and influence number 0, so the faction could never be played at Minas Morgul; the definition now matches its printed text (playable at Minas Morgul, influence number 9, in-play influence 0, Standard Modifications Ungol-orcs -2 / Orcs of Angmar +2) (#3074)
- A second copy of Open to the Summons (wh-46) offered in lieu of a minor item during the item draft could be placed on an agent that already carried one auto-paired at draft finalize, violating "cannot be duplicated on a given character"; both the item-draft eligibility filter and the place-starting-company-event handler now honour the card's character-scoped duplication limit. Reported from game mu436f0m-e60pkn where two copies landed on Wormtongue (#3073)
- Certified Which Might Be Lies (dm-100): a hazard short-event that discards an opponent's stored resource permanent-event which required a site where a given resource (Information) is playable. New `stored-permanent-event` play target with a `requiresResource` filter scanning the marshalling-point pile, a `discard-stored-permanent-event` resolution effect routing the card to its owner's discard pile, and the "requires a site where X is playable" recogniser shared with the `permanent-event-mp` override (#3067)
- Certified Palantír of Annúminas (le-331): tap to fetch a sage-only card from the play deck or discard pile, mirroring the identical hero printing (tw-297) via the existing enqueue-pending-fetch mechanism gated on the bearer being able to use a Palantír (#3080)
- Certified Belegennon (td-185): hoard-gated item play, unconditional +1 body (max 9), the Reforging family's restore-item grant (4 MP / 3 CP when restored) shared with Horn of Defiance and Ringil, and a Warrior-and-restored-gated untap-penalty cancellation; the missing `armor` keyword was added to match the printed text (#3068)
- Certified Ôm-buri-Ôm (dm-21): +3 direct influence against Wose factions, the same pattern as Pôn-ora-Pôn (#3072)
- Certified Morgul-orcs (as-119), Hillmen (le-269) and Dunlendings (le-263): the minion factions' Standard Modification check-modifier effects (Hillmen: Dunlendings +2, Angmarim +2; Dunlendings: Hillmen +2) gated on the controller having the named faction in play, following the Easterlings precedent, with tests covering each modification individually and stacked, per-player scoping and the site restrictions (#3071, #3070, #3069)

## 0.156.0 — 2026-09-16

Carrion Birds, Thing Stolen and Orc item salvage after body checks

### Game Engine

- Certified Carrion Birds (td-7): a follow-up hazard creature playable only right after an Orc, Troll or Man attack that was itself keyed to wilderness against the same company, dealing one strike per company character with wounds requiring two independent body checks at -1. A new `followsAttackKeyedTo` creature-keying restriction (the stricter sibling of Wolf-riders' `followsAttackRaces`) matches on both the earlier attack's race and its keying, backed by a per-play `hazardsEncounteredKeying` record, and `wound-additional-body-check` is now also read self-bound off the attacking creature's own definition (#3064)
- Certified Thing Stolen (le-243): a faction-only `factionPlayedAtSite` site-phase trigger (sibling of the ally-or-faction flag) and a `stolenItemUnlocked` flag that lets one non-unique, non-hoard minor or major item be played at the site regardless of its printed playable resources and tap state, widening the War-forges pattern to major items (#3063)
- Certified Vanish in Sunlight! (td-162): -4 prowess against a Ringwraith or Undead attack when Gates of Morning is in play, -2 otherwise, using the existing from-hand defender-played modify-attack primitive (#3066)
- An Orc or Troll discarded (rather than eliminated) by a failed body check under CoE 3.I.3 had its items discarded immediately instead of offering item salvage (CoE 3.I.2) to unwounded companions; `discardCharacterAfterBodyCheck` now runs the same salvage step as the elimination path, since 3.I.3 only redirects the character's own destination pile. Reported from game mu07cgnk-i04451 where Orc Chieftain (le-32) lost his items to his printed discard body check (#3062)
- Jewel of Beleriand's (as-70) tap-roll-untap-bearer ability was missing `anyPhase: true`, so it was only offered during the organization phase instead of every phase of the resource player's turn as with Cram's untap ability (#3065)

## 0.155.0 — 2026-09-13

Bonded Andúril and Align Palantír follow their item into storage

### Game Engine

- Storing Narsil while Andúril, the Flame of the West (tw-192) was combined with it via "place Andúril with Narsil" moved only Narsil to the marshalling point pile and left Andúril attached to the bearer. `handleStoreItem` never consulted `ItemInPlay.combinedWithInstanceId`, unlike the transfer handler that already carries the companion along; it now stores the bonded item alongside its partner, and the store's corruption check (CP total, possessions list) and its failed-check pull-back path account for the companion, mirroring the existing transfer-item handling (#3061)
- Storing a Palantír with Align Palantír (tw-190) attached made the bearer's corruption check count only the stored item's own corruption points, even though CRF 22 stores Align Palantír alongside its Palantír and CoE 7.1 sums every card the character controls. The corruption-check pending resolution gained a `companionItemIds` field, threaded from the store handler's "host-item-stored" companion cards, so the legal-action CP total now includes them (#3060)

### Web Client

- The Worthy Hills (as-142) offers one activate-granted-action per eligible (sage, scout) pair, but the granted-action menu disambiguated same-action entries by the acting character's name only, so a company with two sages and several scouts rendered identically labelled untap-site buttons. Menu labels now name both the acting character and the second character when one is present (#3059)

## 0.154.0 — 2026-09-13

Dragon's Blood forced body checks and Palantír of Osgiliath

### Game Engine

- Certified Dragon's Blood (td-14): a new `force-body-check-on-strike-failure` combat primitive covers "if the strike fails, the character must still make a body check". The card is played reactively during strike resolution like Dragon's Curse but resolves and is discarded immediately; the forced check chains after the creature's own body check when one is pending, armor/shield/helmet items each give -1 from the target's borne items at resolution time, and "cannot be duplicated on a given character" is tracked with an attack-scoped constraint marker since the card never attaches to a hazard (#3057)
- Certified Palantír of Osgiliath (tw-301): 5 marshalling points when stored in a Haven, tap to force the discard of any hazard permanent-event in play, and tap to duplicate the tap ability of any other in-play hero Palantír via five sibling grant-actions (Amon Sûl, Annúminas, Elostirion, Orthanc, Minas Tirith), extending the two-ability pattern Palantír of Amon Sûl already set; no new engine primitives were needed (#3058)

### Web Client

- Playing Stay Her Appetite (le-140) against an ally no longer freezes the UI: `stay-her-appetite-roll` was missing from the pass-button whitelist of pass-like action types, so neither the Roll button nor the "Waiting..." indicator appeared even though the resolution was queued server-side — the same class of bug as the earlier Seized by Terror and gold ring test roll fixes (#3056)

### Infrastructure

- New `/merge-all-and-release` Claude command: sweeps and fixes every open pull request (conflicts, red CI, review comments) in a scratch worktree, merges them in order with a polling driver, verifies merged master and waits for its CI, then runs `/release` and deploys with `bin/update-dev`. It encodes the batch-merge lessons from earlier releases (transient UNKNOWN mergeability, keep-both-sides docs resolution, append-only sim `ACTION_TYPES`, stacking conflicting PRs, checking master first when many PRs fail identically)

## 0.153.0 — 2026-09-13

Official game lengths, bonded Narsil transfer and ally-cancel targeting

### Game Engine

- All four official game lengths (CoE 10.2) are now supported: Starter, Short, Long and Campaign each get their own marshalling-point threshold and deck-exhaustion counts via a `GAME_LENGTH_RULES` lookup table, replacing the hardcoded Short-game constants. `GameState.gameLength` is set from the players' declared `DeckList.gameLength`, reconciled to the longer of the two (#3050)
- Transferring Narsil or Andúril after they have been combined via "place Andúril with Narsil" now moves both items to the new bearer as a bonded pair; `ItemInPlay.combinedWithInstanceId` records the link and the transfer corruption-check and its failure rollback account for the companion item (#3053)
- The White Tree (tw-348) played during the site phase now binds its haven override to the explicitly targeted site instead of the active site-phase company's site; the Site-phase fallback in `buildConstraintKind` was missing the `siteDefinitionId === null` guard the M/H-phase branch already had (#3054)
- Tom Bombadil (tw-350) and Leaflock (tw-265) can no longer tap to cancel hazards that do not target a company or an entity of it, such as Wake of War; a new `mostRecentUnresolvedHazardTargetsCompany` check gates their cancel grant-action (#3055)
- Hour of Need (dm-141) now taps the diplomat before rolling, matching its documented order (#3051)
- Certified Agburanar Ahunt (td-1): 3 strikes at 13/8 against companies moving through Withered Heath, Northern Rhovanion, Iron Hills or Grey Mountain Narrows, extended to Southern Rhovanion, Dorwinion, Heart of Mirkwood and Woodland Realm under Doors of Night (#3052)

### Web Client

- Tap-to-fight strikes now show the character tapped as soon as the dice-roll effect arrives instead of after the animation: `DiceRollEffect` carries an optional `tappedCharacterId` and a new `applyTapPreview` helper updates the board and combat overlay immediately (#3051)
- Deck editor Pool section rows for characters now have a ☆/★ favourite toggle so starting-company favourites can be set in the UI rather than only via `.meccg-json` import (#3048)
- Dice-roll notifications in the message panel truncate long card and site names to 24 characters with an ellipsis so the roll numbers are no longer clipped off the left edge (#3049)

## 0.152.0 — 2026-09-11

River site-binding fixes and Doriath treasures

### Game Engine

- River (tw-84/le-134) now binds its "do nothing" restriction to the targeted site rather than the company that was hazarded: `site-phase-do-nothing` constraints carry a `boundSiteDefinitionId`, so a company that replans and arrives elsewhere is no longer restricted there (#3039)
- River's restriction no longer carries past a chained extra movement/hazard phase: `advanceAfterCompanyMH` now sweeps a company's `company-site-phase`-scoped constraints whenever it routes into another M/H phase (Forced March, Shadowfax, Gangways over the Fire and the like) instead of finalizing into the site phase they were meant for (#3040)
- A company dissolved by losing its last character now drops any active constraints targeting its ID, so a later split that recycles the same company ID no longer inherits a stale River restriction or cancel grant (#3038)
- Ringwraiths and Balrog avatars tapped as the sage for Voices of Malice and similar short-events no longer make corruption checks, per CoE rule 7.4; the three ally special-cases were unified into one `isCorruptionCheckExempt` helper (#3037)
- Storing an item at a haven now allows untapped company mates to tap in support of the bearer's corruption check (CoE 7.1.1), matching the existing transfer-item behaviour (#3042)
- Corsairs of Umbar (tw-24) can now be played against a stationary company at a site in one of its erratum coastal regions; the `keyedTo` entry now names the sites' regions in addition to the travelled coastal region type (#3041)
- Certified Necklace of Silver and Pearls (td-141): discarding it grants +3 direct influence and +5 mind until end of turn, the `character-stat-modifier` constraint gains a `mind` stat, and a new `control-cost-override` constraint freezes the bearer's influence-to-control cost at printed mind (#3047)
- Certified Emerald of Doriath (td-112): +1 direct influence against Elves and Elf factions, and +2 general influence when borne by a Wizard (#3046)

### Web Client

- Clicking a hand card that is both playable and reshufflable into the play deck (Sudden Call) now opens a choice menu instead of silently playing it (#3034)
- A targeting hint is shown when a fetch-from-pile sub-flow starts (Akhôrahil Unleashed and similar), so the optional search is no longer invisible to a player who misses the pile glow (#3035)
- The faction influence-roll need and breakdown banner is now shown while the influence attempt is still open in the chain, before both players pass priority, so enhancers can still be played (#3043)
- The Worthy Hills' untap-site granted action (and other site-sourced granted actions) now has a click target on the site card (#3044)
- The Leaf Brooch discard-substitute offer after a successful gold ring test now shows Save/Discard buttons instead of hiding the instruction panel and leaving the game stuck (#3045)

### Infrastructure

- The modular AI (H2) now prices the discard risk of region-restricted allies (Treebeard, Tom Bombadil, Leaflock, Skinbark, Last Child of Ungoliant) when scoring a movement destination, so it no longer walks them out of their allowed regions (#3036)

## 0.151.0 — 2026-09-10

Unclickable legal actions in the web client

### Game Engine

- Fell Rider (le-183) now applies its own printed +2 prowess / -3 direct influence to the Ringwraith on top of the avatar's individual mode modifier, per CoE ruling #13 Q18 ("both modifiers are applied"); Akhôrahil in Fell Rider mode is now +3 prowess instead of +1. Implemented as two `company-modifier` effects gated on the bearer being a Ringwraith, mirroring Heralded Lord (le-190); the nine Ringwraith avatar tests now assert the stacked totals (#3030)

### Web Client

- From-hand `modify-attack` hazard events (Morgul-knife, Dragon's Desolation, Forewarned Is Forearmed) are now clickable in the hand during an attack's pre-assignment window; the hand renderer had a click handler for every other combat hand action type but this one (#3029)
- Mandatory `tap-character-by-effect` actions from site reveals (Tolfalas, Himring) now have a click target: clicking the character taps it directly, or offers a "Tap (Mandatory)" menu entry when combined with other actions. Previously the phase could not advance from the board (#3031)
- The deferred "cancel a later attack for free" grant from Fifteen Birds in Five Firtrees and Darkness Wielded is now offered as a "Cancel Attack (Free)" button in the combat action stack; the action's card was already discarded, so it was reachable from neither the hand nor a scout click (#3032)
- Hazard permanent-events attached to a company's current site (e.g. Siege) are now rendered through the common in-play card helper, so they can be selected as discard targets for The Cock Crows and get the other in-play click affordances (tap-alt, granted actions, hazard-limit tap) they were missing (#3033)

## 0.150.0 — 2026-09-09

Combat cancel fixes and detainment trophies

### Game Engine

- Defeating a detainment creature (e.g. Orc-watch) now offers the trophy choice to eligible Orc/Troll characters instead of silently discarding the creature; the trophy handler looks in the attacker's discard pile as well as the defender's kill pile, and declining leaves the creature discarded with no kill MP (#3028)
- Forewarned Is Forearmed now also blocks a Slayer/Assassin's own tap-to-cancel ability once its attack has been reduced to one isolated attack, in both the hazard-chain and Great Hunt reveal paths (#3025)
- Fixed Sapling of the White Tree being playable at Shadow-holds and Dark-holds: `item-play-site` gains a `deny` mode that adds a site exclusion on top of the normal `playableResources` tier gate, applied in both legal-action generation and `isCardPlayableAtSiteDef`; the card's tests now genuinely exercise the play-resources step (#3027)
- Stored Align Palantír now scores its printed 2 misc marshalling points via `mp-in-pile` instead of losing them once it moves to the marshalling-point pile with its host (#3026)

### Web Client

- Allies can now be clicked to tap and cancel a Slayer/Assassin attack during the cancel-by-tap window; the ally click chain never checked the engine's cancel-by-tap actors (#3023)

### Infrastructure

- The heuristic AI now scores splitting off an excess leader outside a haven, so a minion company holding two leaders no longer sits stuck forever; splitting is not forced at havens where two leaders are legal (#3024)
- The sim's item-playability mirror honours the new `item-play-site` deny mode (#3027)

## 0.149.0 — 2026-09-09

Goblin-faces and Dragon's Hunger certifications

### Game Engine

- Certified Goblin-faces (wh-13): a new `rearrange-defender-deck-by-strikes` on-event apply verb on the `attack-strike-successful` event lets the attacker look at one card per successful strike from the top of the defender's play deck and split them between the deck's top and bottom in an order of their choosing. Backed by a new `rearrange-defender-deck` pending resolution and a `rearrange-defender-deck-card` action whose pile and order choices are redacted from opponent and spectator toasts (#3021)
- Certified Dragon's Hunger (td-106): `force-opponent-discard` gains a combat-window mode with `match: "hazard-creature"`, `fallbackCancelAttack` and `hazardLimitReduction`, offered as a resource short event against Dragon and Drake attacks where the "opponent" is the attacking hazard player. Wired through the combat-window short-event path alongside Alert the Folk rather than the hazard-phase chain (#3022)

### Infrastructure

- Registered the `rearrange-defender-deck-card` action in the sim featurizer's append-only `ACTION_TYPES` list so the action-discriminant coverage test passes (#3021)

## 0.148.0 — 2026-09-08

Nazgûl-summoning certification and deck list tools

### Game Engine

- Certified Out of the Black Sky (dm-77): a new `nazgul-permanent-event-attack` primitive turns an in-play Nazgûl permanent-event (either player's) into an immediate creature attack exempt from the hazard limit, with the attacker choosing defenders. On full defeat the Nazgûl is removed from play and Out of the Black Sky goes to the defender's kill pile for its own printed kill points; `initiateCreatureCombat` now scans both players' cards in play for the targeted card (#3016)
- Fixed Fireworks untapping a site locked by No Strangers at this Time or People Diminished: the `untap-site` roll result now honours `siteNeverUntapsForOwner`, so a passed roll leaves a site-locked site tapped (#3020)

### Web Client

- Added an Export button to every row of the My Decks list and the deck catalog, downloading the deck as a `.meccg-json` file without opening the editor (#3018)
- Decks can now be renamed inline from the My Decks list, and copying a catalog deck prompts for the new deck's name before the copy is made (#3017)
- Fixed an opponent's character being unclickable as the target of an influence attempt on the board: the character column and its card image share one instance id, and the generic walk claimed the column first (#3019)

## 0.147.0 — 2026-09-08

Region-keying hazard certifications and scout-ally fixes

### Game Engine

- Certified Angmar Arises (dm-44): a new `region-name-keying-grant` global environment lets creatures printed with a single Shadow-land or Dark-domain keying be keyed by name to the Angmar-area regions. Grants are injected as synthetic keying entries, so detainment and on-guard reveals still read the creature's printed keying, and the attack's by-name keying is now exposed to `attack-defeated` on-event checks for the self-discard clause (#3011)
- Certified In Darkness Bind Them (dm-65): `grant-creature-keying` gains a named-region branch and a `requiresKeyedToRegionType` gate with an exact-count qualifier that excludes double-Shadow-land creatures; the matched region name is threaded through combat so the discard-on-defeat clause only fires for grant-sourced keying (#3012)
- Certified Reaching Shadow (dm-81): the Mirkwood/Anduin sibling of In Darkness Bind Them, built on the same `requiresKeyedToRegionType` named-region grant and discard-on-defeat wiring with no new engine code (#3014)
- Certified Host of Bats (td-31): new `hazard-limit-race-grant` primitive for the per-company one-shot Orc hazard-limit exemption, and new `wound-additional-body-check` primitive that queues a second independent body check after a matching wound, including the Shadow of Mordor -2 variant at Shadow-holds and Darkholds (#3010)
- Certified Potion of Prowess (tw-304): a `company-prowess-boost` grant-action giving +1 prowess to the bearer's company until end of turn, reusing the Orc-draughts and Miruvor mechanic (#3015)
- Certified Arinmîr (tw-121): +2 direct influence against Variags of Khand via the existing faction-influence `stat-modifier` pattern (#3009)
- Concealment and other skill-gated cancel-attack cards are now offered when only an ally with the required skill is in the company, per the rule that allies count as characters for "skill only" effects (#3007)

### Web Client

- Fixed a stuck game when Long Dark Reach reveals eligible attackers: the browser now renders one "Attack with" button per candidate instead of hiding the choice (#3013)
- Allies attached to a character (for example Gollum as a scout) are now clickable as the target of Stealth and other character-targeting cards on the board (#3008)

## 0.146.0 — 2026-09-07

Dragon-hazard certifications and combat-window fixes

### Game Engine

- Certified Prowess of Age (td-55): `counter-cancel-attack-roll` gains an instant no-roll mode and a `uniqueOnly` gate so the card negates an earlier cancel of a unique Dragon manifestation's attack, and `modify-attack` gains a `trackAttackPlays` counter so the prowess bonus climbs +1/+4/+9 across the copies played on one attack (#2999)
- Certified Rumor of Wealth (td-58): a new `dragon-ambush-window` constraint, installed from hand or revealed on-guard, lets the hazard player play a Dragon creature outside the hazard limit at the site after a major or greater item is played there. `on-guard-reveal` now accepts an `add-constraint` apply, and a site-targeting on-guard reveal no longer skips its own site-filter validation (#3000)
- Certified Parsimony of Seclusion (td-52): untargeted `play-option` now supports a `sequence` apply combining a discard-to-hand `move` with a company-scoped hazard-limit modifier. Agburanar Roused (le-259) gains the missing `manifestId` so it counts as one of Agburanar's manifestations (#3001)
- Certified The Evenstar (tw-343): `region-transform` accepts a `when` gate and a turn-long duration and can be layered as a skippable extra mode on a character play-target, and `character-stat-modifier` gains an `all-matching-characters` broadcast so a short event can buff every Elf in play (#3004)
- Certified Lindion the Oronín (dm-177): tap-to-cancel Animal or Spider attacks, plus a new `company.allyNames` play-option context field so Eagle-mounts can be played on his company without a diplomat or the usual site (#3003)
- Certified Scorba (td-63), Sea Serpent (td-66), Mablung (tw-169), and Haldalam (tw-163). Sea Serpent's keying used a non-existent `coastal-sea` region type and could never be played; Mablung and Haldalam lacked their faction direct-influence bonuses (#2998, #3002, #3005, #3006)
- Gollum (tw-246) now carries the Scout skill per the CoE database, and the end-of-organization short-event path treats a skill ally as an eligible tap target per CoE 2.V.2.2, so Stealth can be played on Gollum even when his host has no scout skill (#2992)
- A Chance Meeting and We Have Come to Kill are no longer offered to a company that is mid-movement: per CoE 2.IV.5 a company with a revealed destination is not "at" any site (#2993)
- During a Slayer or Assassin cancel-by-tap window the company's ally and item self-cancel options (Noble Steed, Enruned Shield, The One Ring) are now offered alongside the tap-a-character cancel, and `cancel-strike` locates the target's first unresolved strike instead of trusting a stale strike index (#2994)
- When Alatar leaves his own haven company alone to join an attacked company, the empty origin company now dissolves immediately instead of being offered for movement with no characters in it (#2995)
- Morgul-knife, The Pale Sword, and Icy Touch can no longer be played as a no-op open hazard play outside an active Nazgûl attack; the permanent-event branch now applies the same from-hand `modify-attack` suppression as short events (#2996)
- A Fallen-wizard's group of three or more leader-control factions now yields only +1 bonus marshalling point instead of the printed +2, per CoE 10.F3 (#2997)

## 0.145.0 — 2026-09-06

Rules-exact H2 combat model and a 5x engine speedup

### Game Engine

- The cancel-attack window now closes when the defender passes strike assignment: CoE 3.iii forbids actions during the opponent's assignment step, but cancel-attack was still offered while no strike had been recorded, and the sim runner's active-player priority then forced the defender to play the cancel it had just declined. Rule 8.10 test added (#2991)
- Site region-type lookup is memoized once per card pool instead of scanning the whole pool on every call. It accounted for 69% of non-idle CPU in a random-vs-random bench; reducer steps on a combat state drop from 2.7 ms to about 0.25 ms and bench throughput rises from 124 to 686 decisions per second, with identical results (#2988)

### AI

- H2's strike model now follows the rules: a tie while staying untapped no longer taps (CoE 3.iv.7), excess strikes are −1 modifiers on the last strike rather than extra strikes against already-struck characters (CoE 3.iii), cancel-by-tap forfeits the kill MP, a refused attack is charged for the card alone, and each projected strike chooses tap-to-fight or stay-untapped as the engine offers. An exact expectimax oracle over the real reducer is checked in as a regression test on 19 new `combat-oracle/*` scenarios, and the tests that pinned the old model are re-stated against the rules (#2991)
- A defender's pass during its own strike assignment is now priced as the attacker choosing every remaining target, with the strikes already assigned opening the projected sequence. `remainingStrikes` counts the whole attack while it is still being assigned instead of only the assignments made so far, and a small `concededAssignmentTsd` margin keeps the assignment on a tie; a `handedAssignmentPessimism` tunable weights how well the attacker is credited with using it. On the human corpus H2 had answered a third of the 297 assign-strike decisions with a pass (#2987)
- The character deck draft no longer removes the whole undrafted character pool from the game: a character whose mind does not fit the currently free general influence is priced at the residual floor rather than zero, so `add-character-to-deck` is preferred to the destructive pass. Agreement on the human corpus rises from 0.0% to 43.1% and the mean characters removed per seat drops from 5.5 to 0 (#2989)
- Permanent events the `stage` module does not recognise (Return of the King and the like) are now priced through the shared `event-value` service instead of being dropped from the ranking entirely (#2990)
- The sim README records that H2's +46 Elo baseline against Heuristics 1 no longer holds: re-measured on v0.144.0 over 400 challenge-deck games, H2 is about 270 Elo behind, so the ablation tables in that section remain valid only as differences (#2991)

## 0.144.0 — 2026-09-04

Ally-cancelled attacks and duplication-chain fixes

### Game Engine

- Certified Huorn (le-79), the LE printing of the already-certified tw-45: wilderness keying plus the named-site, Mirkwood region-name, and region-scoped site-type `keyedTo` entries (#2981)
- Certified Test of Form (tw-339), the alternate-art reprint of tw-338: organization-phase sage-only gold ring test with roll modifier 0 (#2986)
- An untapped ally may now be tapped to cancel a Slayer/Assassin-style attack (and Carrion Feeders' wounded-strike cancel), per CRF 22's ruling that allies count as characters for combat actions (#2980)
- Company-scope `duplication-limit` checks (Fell Rider and siblings) now also count copies still pending on the chain, closing a race where two copies could be declared back-to-back on the same company (#2979)
- Stealth and Sneakin' `maxCompanySize` gates once again halve Hobbits and Orc scouts per the CoE "company size" glossary entry, while Alone and Unadvised keeps its raw character count (#2983)
- Great-shield of Rohan's tap-to-remain-untapped strike option now names the shield in its roll explanation instead of a generic "Dodge" label (#2982)

### Web Client

- The Game Over screen now lists the CoE 10.3.v unique-card reveal deductions (which cards, against which in-play copies), so the total no longer silently differs from the sum of the category rows (#2984)
- The auto-pass timer no longer counts `concede` as a viable action, fixing games that ended with a silent concede a few actions into the first movement/hazard phase (#2985)

### AI

- The H2 AI now resolves each character's conditional per-faction direct-influence bonus when matching characters to faction sites, so Beorn goes to the Beornings and Legolas to the Wood-elves rather than the reverse (#2978)

## 0.143.0 — 2026-09-03

Alignment-aware danger scoring and movement fixes

### Game Engine

- Certified The White Wizard (wh-36): playable on a Wizard carrying Sacrifice of Form, +2 direct influence and +1 to corruption checks, discarded when Saruman is revealed as the opposing Wizard. New DSL support: `attachedEventNames` on character play-target gates, `opponent.avatarName` in the player-state context, and `sweepDiscardSelfWhen` now also sweeps character-borne items (#2973)
- Declaring movement is no longer blocked while the sideboard fetch sub-flow (CoE 2.II.6) is open; rule 2.II.7 allows it "either before or after organizing", matching the precedent for granted-action activations (#2974)
- A character split off by Seized by Terror into a solo company at its site of origin no longer receives its own movement/hazard and site phases later in the same turn (#2975)

### AI

- Heuristics 1 region and site danger now follow the moving seat's alignment: hero seats pay most for Shadow and Dark regions, minion seats the reverse, since those attacks are detainment against minions; repeated regions of the same type each cost again up to the third, and a free-hold now costs a minion seat as much as a dark-hold costs a hero (#2976, direct commit)
- Escaped the percent signs in the `--balance-alpha` help of `train_bc.py`; Python 3.14 validates help strings at argument registration, so every invocation failed before reading a record (#2977)

### Documentation

- Heuristics 1 and Real-AI each get a full reference PDF under `docs/ai`, covering every evaluator rule, the feature spec, the network, training, gates and measured strength
- Training policy stated in CLAUDE.md and the Real-AI document: only recorded human games may teach the trained AI; AI self-play is never an imitation target
- Dropped an obsolete document and the repository lock file

## 0.142.0 — 2026-09-03

Two-Leader companies grounded

### Game Engine

- A company holding more than one Leader can no longer declare any movement, not even haven to haven; per CoE rule 2.IV.5 a moving company is not "at" a haven, so it cannot satisfy the one-Leader restriction while its move resolves. The fix applies both to the organization-phase movement offer and to extra movement/hazard phases granted by cards such as Forced March (#2972)

## 0.141.0 — 2026-09-02

Concede safeguard and company-rule fixes

### Game Engine

- Cards with a maxCompanySize play-gate (Alone and Unadvised, Stealth, Sneakin', Friend of Secret Things) now compare against the raw character count instead of the hazard-limit-halved size, so Hobbit-heavy companies can no longer play them into an immediately self-discarding state (#2967)
- Red Arrow's automatic faction influence is now honored by the pending influence-roll action, which previously showed a roll requirement even though the resolver already succeeded automatically (#2969)
- The extra movement/hazard phase granted by Forced March, Bridge and Leg It Double Quick now enforces the two-Leader company restriction, offering only haven destinations when a company holds more than one Leader; the le-202 fixture was corrected to a legal single-Leader company (#2971)

### Web Client

- Enter, Backspace and Delete no longer auto-fire the always-present concede action when it is the only viable button while waiting on the opponent, fixing silent mid-game concessions (#2968)

### AI

- The AI-Modular combat module no longer drops cancel-by-tap once strikes are assigned, so it takes cancel opportunities against multi-strike attackers such as Assassin instead of tapping a companion to support the strike (#2970)

## 0.140.0 — 2026-09-02

Lore items and site-untap rituals

### Game Engine

- Certified Look More Closely Later (td-128): new site-untap DSL primitive lets a sage untap a tapped site in play, wired through the short-event and chain-of-effects paths with the follow-up corruption check (#2961)
- Certified Petty-dwarves (as-61): faction playable at The Worthy Hills with the Elf/Dwarf influence-check modifiers (#2962)
- Certified Gift of Comprehension (td-118): taps an untapped Dúnadan at a Haven and grants the sage skill (#2963)
- Certified Lore of the Ages (td-129): bearer-tap variant of the combat company boost, with a bearer corruption check, generalizing the Great Lord of Goblin-gate mechanism (#2964)
- Certified Magic Ring of Lore (tw-272): grants sage skill and lets the bearer tap to use a Palantír they hold, via a new bearer-items grant-action scope; also restores the missing magic-ring keyword (#2965)
- Certified Twice-baked Cakes (td-160): playable at Free-holds and Border-holds even when tapped, and discardable for +2 region movement during organization (#2966)

### Documentation

- Card-effects DSL and certification-support docs updated for the new site-untap, bearer-tap boost and bearer-items scope primitives (#2961, #2964, #2965)

## 0.139.0 — 2026-09-01

Client safeguards and Elven Rope certification

### Game Engine

- Certified Elven Rope (ba-34) (#2956)
- Deck-legality errors now include the offending card's details in the validation message (#2960)

### Web Client

- The concede confirmation dialog no longer defaults to "concede" on a stray Enter keypress (#2958)
- Deck-source fetch-to-deck effects (e.g. Far-Sight) now highlight the play deck pile as the target (#2957)

### Infrastructure

- A dead Monte-Carlo pool worker no longer crashes the whole AI client; the pool recovers and play continues (#2959)
- Registered the store-creature-in-item action in the sim action-type vocabulary (#2956)

## 0.138.0 — 2026-08-31

Corruption-check support windows and stability fixes

### Game Engine

- Corruption checks triggered by hazards (movement/hazard phase) now open the tap-in-support window for same-company characters (#2949)
- Lure of Expedience's item-gain corruption check likewise offers tap-in-support before resolving (#2947)
- Fellowship-type permanent events are swept when a company member fails a corruption check and leaves the company (#2948)
- Fixed a game stuck in the untap phase when a corruption-check boost (e.g. Phial of Galadriel) was played mid-untap (#2954)
- Ringil and Horn of Defiance can be restored (recombined) during any phase of the controller's turn, not just organization (#2953)
- Crown of Flowers no longer pairs with short-events (#2946)
- Certified Staff Asunder (td-153) (#2950)

### Web Client

- Wired up the on-guard modify-attack click during automatic-attack combat (#2952)

### Infrastructure

- An AI client decision error no longer permanently hangs the game; the server recovers and the game continues (#2951)
- Behavioral-cloning training: the collate step handles decisions whose view has no entity rows (empty-board states) (#2955)

## 0.137.0 — 2026-08-31

Ring certifications and tiered action buttons

### Game Engine

- Certified Phial of Galadriel (dm-176) with three new primitives: `replace-item-on-play` (tap a named companion, remove the replaced item from the game), `modify-attack` `grantsDefenderFreeStrikeAssignment`, and `corruption-check-boost` (tap an item to modify its bearer's corruption check) (#2939)
- Certified Hour of Need (dm-141) with the `faction-influence-region-penalty` primitive: an end-of-organization faction play through a diplomat, penalised by the region distance to where the faction is normally playable (#2940)
- Certified Rumours of Rings (ba-31) (#2942)
- Certified Dwarven Ring of Drúin's Tribe (tw-215) and Dwarven Ring of Dwálin's Tribe (tw-217) (#2943, #2944)
- Fixed the general-influence tooltip to use the lowest stacked control-restriction cost (#2945)

### Web Client

- Split visual-panel action buttons into three fixed tiers (#2941)

## 0.136.0 — 2026-08-30

Andúril reforging and hazard timing fixes

### Game Engine

- Andúril (tw-192): implemented the post-combine bearer bonuses that were never applied after placing Andúril with Narsil
- Andúril (tw-192): the stored combine-with-Narsil action is now offered during any phase of the controller's turn (CoE 2.1.1), not just organization — stored-card combine grant-actions flow through the shared `anyPhase` grant-action path
- Hundreds of Butterflies no longer bypasses the chain of effects, restoring the opponent's hazard response window; chain routing is now restricted to short events the chain can fully resolve
- River (and similar arrival-only hazards) are no longer offered against a non-moving company
- Fixed rule 5.22 test to declare the move on the company, not just phase state

## 0.135.0 — 2026-08-29

Eight cards certified and on-guard reveal fixes

### Game Engine

- Certified 8 cards: Uruk-lieutenant (le-96), Morgul-horse (tw-63), Fury of the Iron Crown (tw-492), Hobbit-lore (dm-139), Bridge (tw-202), Miruvor (tw-283), Returned Exiles (td-146), and Men of Lake-town (td-139)
- New primitives: `return-chain-entry-card-to-hand` (Morgul-horse returns a tapped Nazgûl permanent-event to hand mid-chain), `force-attacker-kill-on-resolution` + `named-card-play-offer` (Fury of the Iron Crown), `company-stat-modifier` optional `max` cap (Miruvor's +2 body to a maximum of 10), and `dragonAtHomeVictorySiteIds` site tracking with `site.dragonAtHomeVictory` playability conditions and `bearer.itemNames` check modifiers (Returned Exiles)
- Fixed on-guard reveal for auto-attack-boost hazard events (Arouse Denizens)
- Fixed discarding Wake of War over-reducing "each character faces one strike" attacks
- Fixed `card-not-in-play`/`card-in-play` conditions missing named cards attached as character items

### Web Client

- Disambiguated Wizard's Test gold-ring choices in the play menu
- Hid on-guard card identity even when the instance was previously revealed

### Simulation

- Added `play-named-card-offer` to the action-type vocabulary

## 0.134.0 — 2026-08-28

21 cards certified, concede state cleanup, and virtual-site movement

### Game Engine

- Wondrous Maps `acts-as-site` + `declare-virtual-site-movement`: a resource event that functions as a company's site (#2915)
- Chance of Being Lost `roll-then-swap-new-site` + `swap-new-site-choice` (#2905); Gnaw with Words `tap-character` `requiresCompanionSkill` multi-mode (#2906)
- Dwarven Ring of Bávor's Tribe `mustPlayOrDiscard` fetch + `play-or-discard-fetched-item` resolution (#2916); Kindling of the Spirit (#2914); Warm Now Be Heart and Limb (#2917)
- Spider of the Môrlat (#2913), War-forges (#2909), Earth-tremors (#2908), In Great Wrath (#2907), Enduring Tales (#2904), Sated Beast (#2903)
- The Under-gates Balrog attack no longer reactivates after Balrog of Moria dies (#2899); Wizard's Ring accepts a Fallen-wizard's avatar (#2898)
- Conceding now clears chain/combat/pending state (#2912)
- Certified: Men of Northern Rhovanion, More Sense than You, Nimloth, King under the Mountain, Beorning Toll, Master of Wood, Water, or Hill, Anarin, Gisulf, Leamon (#2897–#2921)

### Infrastructure

- AI clients strip the concede action from the view, not just the action list (#2910)

## 0.133.0 — 2026-08-27

Concede and Resume Game, 42 cards certified, and a sweep of card-play fixes

### Game Engine

- Concede action: either player may resign in any phase or sub-state (mid-chain, mid-combat, mid-pending), ending the game via `endGame()` with a `concession` win reason; offered per human connection, never to AI/sim agents (#2887)
- No Better Use (ba-41) capture-in-lieu-of-body-check recovered and certified; empty-company cleanup no longer runs on every action (#2883)
- Horn of Defiance / Ringil `restore-item` grant-action, `restored-item-stats` and face-all-strikes option (#2863, #2864)
- Many Foes He Fought multi-strike option (#2888); Pierced by Many Wounds first-excess-strike penalty, now combat-only (#2861, #2880)
- Ordered to Kill `force-agent-attack` + `discard-unrevealed-on-guard` (#2879); Good Sense Revolts multi-target agent influence + bankable boost (#2867); Your Welcome Is Doubtful agent tap vs opponent influence (#2870)
- Winds of Wrath `swap-new-site` (#2871); Storms of Ossë coastal site-path tapping (#2853); Roäc the Raven own-hand faction influence (#2886)
- Stealth no longer blocks dual-mode creatures' (Ren, Akhôrahil) permanent-event mode (#2848, #2859); Spider of the Môrlat playable as a permanent-event (#2844)
- Legacy of Smiths exempts stored items and item MP-modifier bonuses (#2846); Dark Numbers gives its printed 1 MP (#2856); Beorning Toll region keying restored (#2845)
- Wizard's Test playable in any phase (#2847); Armory minor items no longer flagged not-playable (#2860); Ioreth's healing-affects-all extends grant-action heals (#2890)
- Call of Home item-transfer offer no longer freezes the game (#2841); (S) Await the Onset challenge deck uses the right Beornings card (#2840)
- Certified: Despair of the Heart, Night, The Pale Sword, The Precious, The Will of the Ring, Words of Power and Terror, More Alert than Most, Moon, Great Secrets Buried There, Deallus, Gergeli, Woses of Old Pûkel-land, Woses of the Eryn Vorn, Mount Slain, Cloudless Day, Wit, Wizard's Fire, Ghân-buri-Ghân, Leg It Double Quick, Morgul-blade, Tribute Garnered, Shámas, Nenya, Gold Belt of Lórien, Magic Ring of Words, Test of Lore, Scabbard of Chalcedony, Earth of Galadriel's Orchard, Mallorn (#2851–#2896)

### Web Client

- Resume Game button on the lobby screen recovers an in-progress game after the tab was closed (#2887)
- Concede button in the in-game toolbar; concessions shown on the scoreboard, admin page and result screen (#2887)
- Declare-burglary wired into the board UI (#2842); Rule 10.13 influence-reveal-play offer in hand is clickable again (#2843)
- Character-attached events render inline instead of as a corner sliver; slower dice-result hold; slightly larger board cards; bug-report modal gains a Bug Report / Improvement category (#2849)
- Deck editor keeps the card browser open after adding a card (#2850)

### Text Client

- AI client never picks the concede meta-action (#2887)

### Infrastructure

- `concede`, `enable-multi-strike-option` and `capture-in-lieu-of-body-check` appended to the sim action-type vocabulary (#2883, #2887, #2888)

## 0.132.0 — 2026-08-26

The Great Hunt fixed, Forewarned Is Forearmed UI, and h2 AI stops camping at Minas Tirith

### Game Engine

- The Great Hunt now awards kill MP for defeated creatures and honors multi-attack, attacker-chooses and tap-cancel in its attacks (#2827, #2828)
- Assassin no longer splits strikes across characters under Forewarned Is Forearmed + Rank upon Rank (#2826)
- Grant-extra-M/H-phase resource short events are routed through the chain of effects (#2825)
- Fifteen Birds' play-short-event fallback is gated on its cancel-attack when-clause (#2839)
- Great-shield of Rohan is no longer playable from hand as a strike event (#2836)
- An Unexpected Outpost can fetch agent characters again (#2829)
- Item-attached permanent events are no longer orphaned when their host item is stored (#2838)
- Undrafted wizard copies removed from the game no longer count as an eliminated avatar (#2830)

### Web Client

- Rendered the missing Forewarned Is Forearmed attack-choice UI (#2831)
- Granted actions for stored (MP pile) cards are now clickable (#2834)
- Opponent movement path readout shows all legs of a starter-movement site path (#2832)
- Deck editor pool browser excludes items that cannot start in a company (#2833)

### AI

- h2 `computeReach` recognizes starter-movement shortcuts to havens, so wounded companies detour to heal instead of camping (#2835)

## 0.131.0 — 2026-08-25

Free Council fixes: live corruption checks, turn-end sweep on Council call, and step 8 deck exhaustion

### Game Engine

- Free Council corruption checks now resolve against the character's live corruption points and possessions instead of the snapshot frozen at declare time. A Pledge of Conduct played in the support window previously left the transferred item both on its new bearer and in the discard pile, and the lowered CP never reached the roll (#2824).
- Calling the Free Council now sweeps turn-scoped constraints before handing the turn over, matching the `pass` path — effects such as Tookish Blood protection no longer leak into the opponent's final turn (#2823).
- The automatic draw at movement/hazard step 8 now exhausts and reshuffles the play deck when it runs dry, records the exhaustion, and resumes the draw, per CoE 2.4 (#2822).

### Tests

- Free Council rule tests bear real corruption-point items instead of fabricated snapshot values (#2824).
- Regression tests for Council-call constraint sweep and step 8 deck exhaustion (#2822, #2823).

## 0.130.0 — 2026-08-24

Card-conservation sweep: nineteen engine and lobby fixes for vanishing and duplicated cards

### Game Engine

- Preserve play-deck cards through the deck-exhaust reshuffle (#2807)
- Return on-guard cards and company hazards when a company dissolves (#2811)
- Dissolve the company that combat empties, and stop refusing offered actions (#2819)
- Keep a site in play when a kept company still heads there (#2818)
- Return the destination site when Seized by Terror cancels movement (#2814)
- Fix failed transfer/store corruption checks mishandling the moved item (#2820)
- Make `resolveInstanceId` see items held in combat item stores (#2816)
- Fix Free Council corruption failure dropping the character's trophies (#2802)
- Fix Free Council dropping company-scoped corruption modifiers for non-minions (#2821)
- Sweep turn-scoped effects when a turn ends via the Free Council paths (#2806)
- Fix minion resource long-events never expiring at long-event phase entry (#2801)
- Fix agent influence attempt skipping the rule 9.04 reveal bookkeeping (#2815)
- Fix creature-keying validator losing the destination site for FW/Balrog movers (#2809)
- Fix each-character strike auto-assign bailing when the company has an ally (#2808)
- Fix forced strike defeat being negated by a tie roll (#2803)
- Fix detainment strike healing an already-wounded ally to Tapped (#2800)

### Lobby / Web Client

- Fix second incoming challenge overwriting the first, deadlocking it (#2812)
- Fix Sent tab wiping the unread-mail badge (#2810)
- Fix online-list Watch/Cancel buttons blanket-disabled when no deck selected (#2804)

## 0.129.0 — 2026-08-24

Forty-five fix batch: combat and movement rules, AI planning, UI polish, lobby hardening

### Game Engine

- Combat: discriminated every attack source in `sameAttack` for the CoE 8.03 response window (#2762), chain-resolved multi-attack cancels now remove the full per-attack strikes (#2785), take-prisoner strikes are recorded as captured rather than wounded (#2787), the protect-from-strike-assignment window closes once strikes are assigned (#2757), race-restricted creature-attack boosts no longer touch raceless attacks (#2782), and Flattery/Riddling thresholds match every race a multi-race attack carries (#2781).
- Movement and hazards: hazard-limit snapshots no longer bleed onto companies they don't belong to (#2772), faced-attack races carry across the M/H → Site transition (#2789), negating a movement no longer duplicates a sibling company's site instance (#2791), the Under-deeps set-aside replay is gated on a Great Secrets host (#2773), and two mh-steps gates now treat the Balrog player as a minion (#2797).
- Rules and cards: Press-gang capture defers the follower influence charge (CoE 2.II.2.2.3, #2748), tap-character emitters exclude wounded characters (#2750), tap-cost agent abilities require untapped agents (#2752), Ancient Black Axe matches "same site" targets by name (#2769), recruitment-vehicle variants are looked up independently (#2766), trophies disperse on the wounded-discard and rule-3.22 paths (#2778), both CoE 10.3.v conditions apply to the unique-card-reveal deduction (#2796), and an opposed roll whose roller left play can be abandoned with a pass (#2771).
- Hidden information: undrafted pool identities are hidden during the item-draft step (#2793), positional deck reveals are forgotten when cards shuffle back into a play deck (#2798), a discarded agent reveal keeps the chosen home site in the deck (#2776), and private action fields are redacted from the lastAction broadcast (#2795).
- Follow-ups to the v0.128.0 deadlock fixes: the no-eligible-item discard logic is now shared between emitter and reducer (#2760), and the Deep Mines lapsed-descent regression test also asserts the rule-5.04 pass (#2764).

### AI & Simulation

- Fixed the AI assigning attacker strikes to the opponent's strongest character (#2749), boostGain crediting support events with plans they cannot improve (#2770), and marginalFor crediting candidates with support-event card prices (#2775).
- The determinizer no longer leaves the opponent sideboard as unresolvable sentinels (#2786), ACTION_TYPES caught up the 25 action types it had drifted behind the engine (#2788), and the capture-game determinize test got a realistic 120s timeout (#2799).
- Cancel-attack contexts no longer misreport region-name-keyed attacks as site-keyed (#2754).

### Web Client

- Fixed multi-target CvCC Attack buttons never being cleaned up (#2755), strike arrows showing the wound arrowhead for no-harm outcomes (#2763), followers rendering twice when winning the title-character tie-break (#2765), the on-guard placement glow appearing on every rendered site (#2780), the pile-browser modal leaking keystrokes to the game behind it (#2761), scoreboard replays opening seated as a previously viewed player (#2758), spectator Ask AI explaining the idle seat during hazard windows (#2783), the Sent-tab Delete button that could never succeed (#2767), and the markdown auto-linker nesting an anchor inside a URL-text link (#2777).
- Fixed the console draft display swapping seats when the own pool is exhausted (#2753).

### Infrastructure

- Lobby hardening: dual rejoin after a game-server crash no longer launches two servers (#2790), port allocation no longer races between check and take (#2794), and review approval no longer silently drops a renewed AI request (#2792).

## 0.128.0 — 2026-08-24

Bug-hunt sweep: engine deadlock and keying fixes, printed-attribute data fixes

### Game Engine

- Fixed two game-freezing deadlocks found by random self-play over alignment-diverse deck pairings: a planned Deep Mines (wh-55) move whose >6-stage-point descent requirement lapsed by reveal time left the game with no legal action (#2774), and Brigands' forced company-item discard was unsatisfiable when the wounded character's only attachments were permanent events placed "with" him (#2779 — now guarded at enqueue, in the emitter, and in the reducer).
- Fixed two offered-then-rejected asymmetries: `checkCreatureKeying` resolved the destination site by name restricted to the mover's alignment, so fallen-wizard and balrog companies at sites printed for other alignments rejected legal creature keyings — Rain-drake, Nameless Thing, and Shelob's Brood (#2768); and rigid pass-only M/H step handlers (order-effects et al.) rejected rule-2.1.1 permanent-event chain responses and granted-action activations, now routed by the step dispatcher's shared fallback (#2784).
- Gated Bade to Rule's (le-167) targeted Darkhaven/Ringwraith mode to the organization phase via a new per-mode `play-target.phases` gate, while its untargeted alternative keeps the any-phase allowance — closing the last known org-phase-gate audit gap (#2751).

### Card Data

- Restored printed miscellaneous marshalling points on six permanent-events imported as 0 — Dragon-lore (td-108), Map to Mithril (td-133), Stone of Erech (tw-334), Mallorn (dm-148), Stabbed Him in His Sleep (le-234), King under the Mountain (td-126) (#2756).
- Restored printed corruption points on five certified Fallen-wizard cards (A New Ringlord wh-60 — which also regained its 3 stage points — Bow of Alatar wh-90, Huntsman's Garb wh-92, Pallando's Hood wh-105, Glove of Radagast wh-111) (#2759).

### Infrastructure

- All fixes verified by deterministic seed repros, red→green regression tests, and full re-benches: ~1,100 random/heuristic self-play games and ~236k probed offered actions now pass with zero engine errors, deadlocks, or decision-limit hits.

## 0.127.0 — 2026-08-23

Seventeen certifications and a wave of engine fixes

### Game Engine

- Certified 17 more cards, most from The Wizards hazard pool: Arouse Denizens (tw-6), Arouse Minions (tw-7), Awaken the Earth's Fire (tw-11), Call of the Sea (tw-19), Drowning Seas (tw-30), Fell Beast (tw-33), Gloom (tw-41), Long Winter (tw-49), the "Lost in X" family (tw-51, tw-52, tw-54, tw-55), Recovery (tw-56), Morgul-knife (tw-64), Galadriel (tw-153), Bill the Pony sibling Noble Hound (dm-179), and Eagle-mounts (tw-220).
- New primitives along the way: `auto-attack-boost` (single automatic-attack prowess/uncancelable boost), company-targeting `play-option` with `random-discard-hand`, `nazgul-boost-pending` (Fell Beast keying/boost grants), hazard-limit modifiers keyed to site-path region counts and multipliers, `skip-untap-and-heal` (Morgul-knife wounds), and an `eagle-mounts` special-movement mode.
- Fixed undrafted unique draft leftovers blocking replay of the card — both the owner's copy (CoE 1.9 "removed from the game", #2747) and the opponent's own copy (#2722).
- Trophies now relocate when their bearer leaves play (CoE 3.IV.4) instead of disappearing.
- A dissolved company's planned destination site is returned to the location deck instead of leaking out of the game.
- Corruption-check death now defers the freed follower's mind bookkeeping correctly (CoE 2.II.2.2.3).
- Added the missing organization-phase gate to five more certified permanent events, and applied the g.wiz.F1 ruling to short hazard-event character-target filters.
- Fixed extra-M/H movement offering no destination when a sibling company already occupies the site.

### Web Client

- The opponent's revealed movement destination is now shown in the player view.
- The hazard-limit box is hidden during pre-limit M/H steps instead of showing a misleading value.
- Deck editor pool browser no longer excludes valid starting items (including Elven Cloak in the hero starting-company pool).

### Infrastructure

- `summarizeDistribution` percentiles use nearest-rank interpolation instead of collapsing to the maximum.

## 0.126.0 — 2026-08-22

Four more certifications and combat bookkeeping fixes

### Game Engine

- **No card disappears:** discard-target-character keeps the hazards
  borne by the target (#2702), CvCC attacker elimination no longer
  orphans its attached cards (#2715), and manifestation-swap /
  discard-to-recruit preserve `itemsInUse` (#2713).
- **Combat:** an ally assigned a strike is no longer offered as a
  supporter (#2717).
- **Scoring:** a Balrog player's hero items score half MP per rule
  10.B1 (#2707).
- **Mûmak keying repaired** (tw-66 v2, #2706): region names now match
  the printed region cards (Nurn, Udûn), "may also be played at sites
  in these regions" is encoded via `siteInRegionNames`, and the
  Corsairs-of-Umbar follow-up adds the Ruins & Lairs / Shadow-hold
  site-type keying with its combined region + encounter condition.

### Cards

- **Certified:** Helms of Iron (dm-64), Scimitars of Steel (dm-86),
  Pirates (le-88), and the upgraded Mûmak (tw-66) certification.

### Web Client

- Dice tray repaints when the roll changed while hidden (#2708),
  attacker card images show for all single-card combat sources
  (#2705), movement/attack action descriptions resolve company ids to
  readable names (#2711), and the deck-list favourite comparator is
  consistent (#2714).

### Infrastructure

- Console-client AI picks the argmax heuristic action instead of
  sampling (#2704), and the observer's log tail detects a rewritten
  game log that did not shrink below the read offset (#2716).

## 0.125.0 — 2026-08-22

Certification wave, agent-combat fixes, and server hardening

### Game Engine

- **Agent attacks corrected:** M/H agent attacks now honor minion
  detainment (rule 3.II.2.R3/B3, #2686) and the +1 body at-home bonus
  (#2672); a traveled face-down agent's reveal no longer destroys a
  site card or dooms the agent (#2683), and rule 8.22 marshalling
  points now apply to hunt-attack and long-dark-reach-attack (#2695).
- **Combat fixes:** no body check on defeated detainment strikes
  (CoE 3.II.1, #2699), cancel-by-tap full cancels run attack-end
  housekeeping (#2641), cancel-chain-entry no longer duplicates a
  hazard short event in discard (#2640), CvCC attacker body checks get
  the +1 already-wounded bonus (#2632), CvCC declaration is no longer
  offered from an empty company (#2661), trophy prowess bonuses never
  reduce prowess already above 9 (#2662), and `modify-attack` sees
  `enemy.name` for on-guard/played-auto attacks (#2701).
- **No card disappears:** draft collisions no longer fire for
  non-unique characters or delete pool copies (#2666), draft passes
  move leftover pool instances out-of-play (#2669), eliminateAvatar
  keeps attached hazards and followers (#2637), forced
  return-to-origin keeps the destination site card (#2638), and
  bindPrisoner removes a captured follower from its controller's list
  (#2691).
- **Deadlock and livelock fixes:** the end-of-turn forced-play
  livelock (Demon fána swap loop) is gone and council/fána permanent
  events gained their organization-phase gates (#2653, #2656),
  pending-roll deadlocks resolve when the rolling character leaves
  play (#2650), and select-card-bearer no longer deadlocks when the
  company is gone (#2648).
- **Play-legality gates:** hoard items must also satisfy the site's
  printed playableResources tier (#2665), discard-to-recruit honors
  uniqueness and manifestation gates (#2693), the "minion player" play
  ban now covers Balrog opponents (#2645), run-home is not offered
  when the nearest haven is unavailable (#2681), and on-guard creature
  keying honors when-gates and site-based key methods (#2649).
- **Dragons' region keying:** "may also be played at sites in these
  regions" is implemented (#2647 family), including The Great Goblin
  (#2644) and Huorn's region-restricted site-type keying (#2642).
- **Misc:** hazard-limit movement restrictions read the final movement
  type (#2635), Le-150 nullifies global modifiers in opponent
  influence (#2633), Where There's a Whip body-check semantics fixed
  (#2630), structural item stat fallbacks survive unrelated DSL
  modifiers (#2654), Free Council check failures discard attached
  hazards exactly once (#2657), and merge-companies keeps
  company-bound permanent events (#2698).

### Cards

- **22 new certifications:** All the Bells Ringing (as-44), Biter and
  Beater! (as-46), Belegaer (td-100), Elf-path (td-111), Trickery
  (td-159), Anduin River (tw-191), Ash Mountains (tw-194), Athelas
  (tw-195), Fair Travels in Wilderness (tw-237), Halfling Stealth
  (tw-252), Hobbits (tw-258), Crebain (tw-25), Narya (tw-290), Old
  Friendship (tw-293), Palantír of Elostirion (tw-298), Use Palantír
  (tw-355), Huorn (tw-45), Leucaruth (tw-48), Mûmak (tw-66),
  Pick-pocket (tw-79), Silent Watcher (tw-88), plus Fram Framson's +3
  prowess vs Dragon/Drake attacks (td-91).
- **De-certified:** Noble Hound (dm-179) — cancel-prisoner-taking is
  unimplemented (#2678).
- **Data fixes:** corruption points on 4 minor items (#2690),
  marshalling points on 6 permanent events (#2652), unique flags on 14
  minion sites (#2646), no-starting-company on Forgotten Scrolls and
  Lost Tome (#2639), and new data-integrity guards for card-pool
  cross-references (#2694) and shipped challenge decks (#2692).

### Lobby & Game Server

- **Security:** path traversal fixed in deck catalog lookup (#2668)
  and /api/saves routes (#2667); malformed session tokens no longer
  crash the lobby (unauthenticated DoS, #2659, #2689); mail
  recipients are validated server-side (#2655).
- **Reliability:** persistence writes are atomic (records, ratings,
  saves, json-store; #2671, #2674), reconnect races no longer evict
  players (#2696, #2697), and failed game starts release their port
  (#2664).
- **Hidden information:** spectators no longer see face-down on-guard
  cards, agents, or draft data (#2676, #2700); Pallando's discard
  override keeps explicitly revealed cards visible (#2679).

### AI / Sim

- The heuristic agent wires in the cycle guard (#2675), and the h2 AI
  draws tied action types first so item shuffling can't out-vote a
  move (#2658).

### Tests

- Rule 8.24 (combat during a chain of effects) implemented (#2688);
  rule 8.22 creature MP by alignment covered.

## 0.124.0 — 2026-08-21

CvCC combat corrections and three new certified cards

### Game Engine

- **CvCC body checks use effective body.** The attacker body check in
  company-versus-company combat compared against printed body, ignoring
  body-modifying effects (#2618); excess strikes beyond the defenders
  now correctly reduce defender prowess (#2613).
- **Veils Flung Away body-check semantics fixed** (le-146): the
  Ringwraith reveal now follows the correct body-check flow, with the
  pending shape shared across the Nazgûl unleashed family (#2621).
- **Duplication limits can no longer be evaded across printings.**
  Playing two printings of the same-named unique/limited card counted
  as different cards for duplication checks (#2617).
- **Discarding a character no longer makes its site vanish** when the
  discard empties the company during the organization phase (#2615).
- **Untap-phase granted actions are offered again.** An
  activate-granted-action available during the untap phase was
  swallowed and treated as a hazard pass (#2622).
- **Trophy-offer step fixed:** take-trophy had no click target and the
  banner incorrectly said Body Check (#2612).

### Cards

- **Certified: Long Dark Reach (dm-70)** — new chain-reducer support
  for the reveal-and-attack flow (#2620), **Palantír of Annúminas
  (tw-297)** (#2619), and **Secret Ways (dm-157)** (#2614).

### Web Client

- **The Hunt (dm-143) choose-hunt-target buttons render**, so the
  hazard player can actually pick the target (#2616).

## 0.123.0 — 2026-08-21

Engine fix wave, three new certified cards, and a broad refactoring pass

### Game Engine

- **CvCC kills now award marshalling points.** A defending character
  eliminated in company-versus-company combat never credited the
  attacker's kill MP (#2602).
- **Effective skills respected by strike modifiers.** The
  `requiredSkill` check on strike modifiers used printed skills,
  ignoring skill-granting effects (#2599).
- **Store/transfer corruption checks keep bearer-conditional item CP.**
  The corruption-check builder dropped an item's conditional CP bonus
  (e.g. Dwarven Rings) when computing the store/transfer check (#2604).
- **Creature keying keeps site-type overrides for mismatched-alignment
  movers** (#2603), and **Incite duplication is limited per site, not
  per turn** (#2601).
- **Rule 2.V.5.1 bonus item is offered at Deep Mines** (#2592), and the
  **Andúril/Narsil stored-combine action (tw-192) exists** (#2583).
- **Glove of Radagast can play an ally from the discard pile at a
  tapped site** (#2563), and **Dwarven Ring of Durin's Tribe grants its
  +1 body bonus** (#2596).
- **Ringwraith companies with an illegal mixed composition can no
  longer plan movement** (rule 3.07, #2562).
- **Beretar's Rangers of the North DI bonus applies on the
  opponent-steal path** (#2586).
- **anyPhase grant-actions (e.g. Foul-smelling Paste healing) are
  offered during the site phase's select-company and enter-or-skip
  steps** (#2561).
- Barad-dûr's storage ban and the One Ring's storage exception moved
  from engine hardcodes into data-driven site rules/play flags (#2573,
  #2572); attack-cancel site rules unified into a generic
  `cancel-auto-attacks` keyword (#2576).

### Cards

- **Certified: Wizard's Ring (tw-363), Rogrog (tw-85), and Tarcil
  (le-42)** (#2611, #2605, #2578).
- Crown of Flowers' environment reinterpretation now lives in its DSL
  effect (#2585).

### AI

- **H2 combat prices a tap that empties the company's last untapped
  body** by the resource plays it forfeits (#2575).
- Shared opportunity-plan skeleton extracted for the h2 proposers, and
  a common `scoredEvaluation` ending for the H2 modules (#2579, #2606).

### Web Client

- **The influence defend-roll toast shows the check formula and
  verdict** (#2598).
- **The Organization-phase pass button no longer says "Long-event"**
  (#2564), with the tutorial token updated to match.
- Deck browser deck-info block, generic action finder, and tutorial
  panel DOM construction deduplicated (#2589, #2568, #2566).

### Infrastructure & Refactoring

- Large deduplication pass across the engine: `guardResolution` rolled
  out to 18 pending-resolution reducers (#2577), shared
  faction-influence-check context builders (#2582), the sideboard-fetch
  family unified into one sub-flow builder (#2588), plus shared helpers
  for corruption-check possessions, same-site company resolution,
  attachment sweeps, end-of-turn dispatch, M/H agent abilities,
  alt permanent-event scaffolding, and discard-candidate collection.
- Lobby server: on-disk JSON idiom extracted into json-store helpers
  (#2607), solo-game launch and page formatters shared (#2567, #2584).
- Sim: `cliPreamble` shared by the 14 sim CLIs (#2595).
- Deck validation and private-field redaction are table-driven (#2610,
  #2609).

## 0.122.0 — 2026-08-20

Pass wins AI ties, same-site company moves fixed, and combat corrections

### AI

- **`pass` wins any tie in the h2 agent.** Design decision: an action no
  module needs in its plan is never taken — every action worth taking is
  priced strictly positive by the module whose plan needs it. This
  replaces the old "among equals, act" tie-break, which turned unmotivated
  legal actions into busywork: handing away starting items and touring a
  minor item around a whole five-character company one hop per decision,
  every organization phase (#2554, game `mt1j9m0i-5d4lze`). A module that
  prices passing strictly *below* the tied best is still respected.
- **The heuristic AI risks at most one character untapped per
  auto-attack.** It kept several characters untapped against a
  multi-strike automatic attack when one defender was enough, taking
  needless -1 modifiers on every extra strike (#2557).

### Game Engine

- **Moving a character between two companies at the same site works
  again when each company holds its own physical site-card instance.**
  `handleMoveToCompany` compared raw site instance ids where the
  legal-action generator compares site *definitions* (rule g.site.1), so
  the offered move was silently rejected — reported twice, from two games
  at Minas Morgul and after a company split (#2560, closing duplicate
  #2559).
- **Cancel-by-tap no longer discards an already-faced Assassin strike.**
  Tapping to cancel one strike of a multi-strike Assassin discarded the
  whole attack including a strike already resolved (#2556).

### Cards

- **Prophet of Doom (wh-106) awards its 3 miscellaneous marshalling
  points** (#2558).
- **Join the Hunt (P)** approved into the card pool.

### Web Client

- **The single-company view shrinks to fit large companies on screen**
  instead of overflowing (#2555).

## 0.121.0 — 2026-08-20

Whole-board organization planning and a round of AI-advice fixes

### AI

- **The organization phase is planned as one whole-board potential.**
  The h2 modular agent's shape decisions — splits, merges, follower
  stacking and un-stacking — are now priced as `u(after) − u(before)` of
  a single scored arrangement: the harm each company's size invites plus
  the goals the arrangement can serve, with committed plans reaching the
  modules for the first time. The design is cycle-free at every risk
  posture by construction (#2546, spec
  `2026-08-20-h2-organization-phase.md`, P1–P4).
- **Travel no longer prices cards the engine refuses at the
  destination.** Ally/faction `playableAt` `when` gates (e.g. War-wolf's
  "Ruins & Lairs with a Wolf automatic-attack") are honoured via the
  engine's own `siteMatchesEntry`, and the MEWH §10 cross-alignment
  site-tap rule is modelled for Fallen-wizard seats — the agent had
  recommended walking a company to Zarak Dûm to face a Dragon for a
  payoff the engine would refuse (#2551).
- **Company splits pay for the hazard slots they create.** The defence
  model now uses the engine's real hazard limit, `max(size, 2)` — the
  min-2 floor is what makes fragmentation expensive, and without it the
  arrangement scorer recommended one singleton spin-off per goal on the
  board (#2551).
- **A support-strike tap is priced by what the supporter forgoes**
  rather than a flat constant (#2553).
- **The heuristic AI no longer camps indefinitely** when its hand holds
  no site-targeted cards: a safe site's printed resource draw now
  outscores passing (#2548).

### Game Engine

- **Veils Flung Away body checks follow CoE 3.I.1 polarity.** The mass
  body check tapped/discarded on a *low* roll and spared a *high* one —
  exactly backwards; a roll at or below the (modified) body now passes.
  The eight minion-character card tests that had encoded the inverted
  polarity are flipped with it (#2549).
- **Fetch-gating honours region-type `when` conditions.** Strider- and
  Mistress Lobelia-style pile fetches now offer cards like A Panoply of
  Wings whose playability is gated on the site's region type
  (#2550).
- **Fetch-to-deck playableAtSite respects play-target site filters**
  (#2547).

### Web Client

- **The pass button no longer mislabels Hall of Fire's untap/heal
  offer** (#2552).

## 0.120.0 — 2026-08-20

Modular AI promoted in the lobby and the Fallen-wizard item family unblocked

### Game Engine

- **"Place this card on X if he is in play" items are playable without
  the wizard.** The whole eight-card Fallen-wizard item family (wh-90,
  wh-92, wh-105, wh-107, wh-111, wh-112, wh-113, wh-115) can now be
  played bare when its wizard is not yet in play — the card sits in play
  contributing its stage points and auto-attaches the moment the wizard
  is revealed, following the wh-99 / Bade to Rule pattern (#2545).
- **Awaiting the Call (le-165) is restricted to the organization
  phase** (#2538).
- **Ally play-target site filters respect site-type overrides.** A
  Noble Hound is playable at a site whose type has been overridden to
  Border-hold (#2541).

### Web Client

- **The opponent's discard-pile browser shows only revealed cards**
  when browsing under Aware of their Ways (#2540).

### AI

- **Modular AI (H2) is promoted in the lobby**, with a new stage module
  that plays stage resources (#2544).
- **H2 organization phase P1:** the turn plan's commitment now reaches
  the modules, backed by a new organization-phase spec (#2543).
- **Attack planning models visible tap-to-cancel-strike abilities**
  (Fatty Bolger-style board cancels) in the attack enumeration (#2542).

## 0.119.0 — 2026-08-20

Six new certified cards and a round of Ringwraith and targeting fixes

### Game Engine

- **Six cards certified:** Riven Gate (as-98), Some Secret Art of Flame
  (le-232), Adûnaphel Unleashed (le-161), Heralded Lord (le-190), Orcs of
  the Ephel Dúath (le-280) and Lordly Presence (tw-267). New DSL
  primitives along the way: `cancel-attack` with
  `cancelsRemainingSiteAttacks` + `influenceAtSiteModifier` (as-98),
  multiple from-hand `modify-attack` effects on one card with
  `grantAttackerChoosesDefenders`/`bodyCheckModifier` (le-161), and the
  supporting shapes for le-232 and tw-267.
- **Ringwraith mode cards follow the Ringwraith on a company split.**
  Fell Rider and other mode cards no longer stay behind with the wrong
  company (#2536).
- **Lure of the Senses can no longer target Ringwraith characters**
  (#2535).
- **Gandalf's test-gold-ring action is now offered during the
  end-of-turn phase** (#2533).
- **Whip's direct-influence discount is credited against already-held
  followers**, and restricted DI is accounted as a shared pool rather
  than a per-follower discount (#2530).
- **Aware of their Ways discard picks are revealed to the card-player**
  instead of staying hidden in the projection (#2528).

### Web Client

- **Glove of Radagast's granted ally can now be played from the discard
  pile** — the discard-pile ally click never worked (#2525).

### AI

- **Heuristic AI taps items for strike boosts** (Shield of Iron-bound
  Ash) when facing strikes (#2524).
- **Heuristic AI no longer wastes capped body/prowess items on
  characters already at the cap** (#2534).

## 0.118.0 — 2026-08-19

Cancel-window timing fixes, Wizardhaven targeting and an argmax AI

### Game Engine

- **Corpse-candle's (tw-23/le-67) company-wide corruption check no longer
  fires before the cancel-attack window closes.** The attack now opens in
  the cancel-window sub-phase and the checks are deferred via a new
  `pendingAttackBeginsCorruption` combat-state field, so a defender who
  cancels the attack (e.g. Star-glass) is not forced through corruption
  checks for an attack that never happened — per CoE rule 3.i (#2514).
- **Dual-mode discard events no longer fire their unrelated cancel-attack
  effect.** The Cock Crows (tw-342) played in its discard-in-play mode (via
  Gates of Morning) was wiping out whichever attack happened to be active;
  `shouldFireOnChainResolution` now skips the cancel-attack effect when the
  resolving entry carries a discard-mode payload (#2517).
- **Hall of Fire (dm-134) is playable on a converted Wizardhaven** — its
  play-target filter tested the printed `siteType` instead of
  `effectiveSiteType`, so a Ruins & Lairs turned into a Fallen-wizard's haven
  by Hidden Haven (wh-75) was never offered (#2515).
- **`companiesAtMatchingSite`** generator replaces five identical
  company-at-site scans in organization-events (White Tree, Return of the
  King, Fireworks, Hall of Fire / Hidden Haven, Caverns Unchoked) (#2518).
- **`filterCreaturePlaysAgainstCompany`** post-filter factors the shared
  skeleton of five creature-constraint appliers in `legal-actions/pending.ts`
  into verdict callbacks (#2519).
- **`findPlayerAllyPlayGrant`** and **`characterHomeSiteCards`** collapse the
  Wizardhaven/company-size ally-play-grant finders and the three home-site
  resolution loops in reducer-utils (#2520).
- **`raceThresholdCancelAttackActions`** / **`matchRaceThresholdEffect`**
  dedupe the Flatter a Foe (td-116) and Riddling Talk (td-148) twins in
  legal-actions/combat and the chain reducer (#2521).
- **New `engine/company-split.ts`** — `splitCharacterIntoNewCompany` is the
  single split core behind Left Behind (td-41) and
  `splitCharacterOffCompany` (as-41) (#2522).
- **`routeShortEventToChain`** folds four reveal → remove-from-hand → push
  chain-entry short-event branches in reducer-events into one helper (#2523).

### Web Client

- **Baduila's (dm-2) discard-to-return-company-to-origin power now appears
  in the agent tooltip** — `agent-discard-return-to-origin` was missing from
  the agent-action whitelist, so the engine offered it but it was unclickable
  (#2516).

### AI

- **The production heuristic AI plays its argmax move instead of sampling
  its weights.** `ai-client.ts` had its own weigh-then-pick loop that never
  received the argmax fix applied to `@meccg/sim`'s `createHeuristicAgent`, so
  a move scored half as good still won about a third of the time — e.g.
  playing Corpse-candle before The Moon Is Dead (#2513).

### Infrastructure

- The seed-7 sim game test now asserts the engine contract (scored game-over,
  victor follows final scores, `winner` null on a tie) instead of pinning one
  seed's outcome (#2514).

## 0.117.0 — 2026-08-19

Combat, scoring and Fallen-wizard bug fixes plus a reducer code-quality sweep

### Game Engine

- **A multi-attack creature is no longer counted as defeated when some of
  its attacks were merely canceled.** Assassin (tw-8) with two attacks
  canceled by Dark Quarrels and the third beaten in combat awarded its 2 kill
  MP; per CRF 22 annotation 14 every attack must be defeated, so canceled
  attacks now block the kill (#2512).
- **Fireworks (dm-130) gives its "+10 if a Wizard" untap bonus to a
  Fallen-wizard avatar sage** — the raw `race` check missed `fallen-wizard`;
  it now goes through `raceForCardTextFilter()` per g.wiz.F1 (#2508).
- **No Strangers at this Time (as-51) is no longer playable at a site
  converted into a Wizardhaven** by Chambers in the Royal Court + Guarded
  Haven; the play-target filter now tests `effectiveSiteType` instead of the
  printed type (#2509).
- **`regressable(state, action)`** replaces `viableWithRegress` and a shared
  `planMovement` builder covers the five identical plan-movement emitters in
  the organization phase (#2506).
- **`guardResolution`** (ex `guardRollResolution`) now also narrows the action
  and is reused by eleven more pending-resolution reducers (#2505).
- **`activate-granted-action` is routed once in `handleSite`** instead of in
  every one of 15 site-step handlers (#2504).
- **`removeSpentEventFromGame`** helper replaces four hand-rolled discard →
  out-of-play relocations in the chain reducer (#2507).

### Web Client

- **The Game Over "Total" row shows the authoritative `finalScores`**, so the
  unique-card-reveal penalty (rule 10.3.v) is reflected in the total (#2511).
- **Carambor's extra movement/hazard-phase tap is offered as a clickable
  button** under the company's site area; previously the legal action was
  only reachable from the debug panel and players saw nothing but "Pass"
  (#2510).

### Infrastructure

- `bin/pr-check` split out of `bin/run-ai`.

## 0.116.0 — 2026-08-19

Nine engine bug fixes and a code-quality sweep that trims 600 lines

### Game Engine

- **Hazard cards with several play-options no longer silently fire the first
  one.** Weariness of the Heart (le-149/tw-111) offers a prowess-penalty and a
  corruption-check option on the same target; the character click now presents
  a menu instead of always dispatching the prowess variant (#2500).
- **Great-shield of Rohan dodges a strike instead of cancelling it outright**
  (#2491).
- **Store-item corruption check uses the pre-storage CP**, not the 0 CP the
  character has once the item is already stored (#2492).
- **Fireworks (dm-130) is playable at a site converted into a Wizardhaven**
  by Hidden Haven (#2503).
- **An agent without a home site is discarded at the right time**, not one
  full turn late (#2502).
- **Extra movement/hazard destinations (Carambor, `grant-extra-mh-phase`)
  are enumerated correctly for mixed-alignment Fallen-wizard / Balrog decks**
  (#2497).
- **Gangways over the Fire honours Caverns Unchoked bridging consistently**:
  the legal-action offer and the reducer's validation now agree on the
  moving player's dynamic Under-deeps adjacency (#2488).
- **Heuristic AI no longer stalls forever after losing every character**
  (#2489).
- Certified **Stone of Erech (tw-334)** (#2501).

### Web Client

- **Forced item discards (Brigands, An Article Missing) are clickable again**
  — the missing click handler is wired (#2499).
- Character-targeting clicks (short-event, faction influence, ally, resource,
  permanent-event, tap-alt permanent-event, hazard) are driven by one
  `CHARACTER_TARGETING_MODES` table instead of seven copied branches (#2493).
- Two-step-selection render caches and their re-render helpers are one
  `renderCacheSlot()` factory + `reRenderFromCache()` (−183 lines, #2495).

### Code Quality

A delta scan over the ~30k lines added since 2026-07-30 folded the recurring
idioms into shared helpers, all behaviour-preserving:

- `pendingChainCards()` / `countUnresolvedChainHazards()` replace ten
  hand-rolled "unresolved, un-negated chain entry" scans (#2487).
- `siteDeckDestinations()` + `companySiteDef()` share the site-deck
  enumerators and the current-site lookup idiom (#2488).
- `rollDiceForPlayer()` replaces ten copies of roll → toast →
  `lastDiceRoll` (#2490).
- `playHazardInAltMode()` folds the four alternate-mode hazard play branches
  (#2494).
- Byte-identical Hall of Fire / Hidden Haven blocks merged (#2496);
  `agentCurrentSiteName` reused instead of re-inlined (#2498).

## 0.115.0 — 2026-08-18

Discards stay on your side of the table, and the AI finally plays its Wizard

### Game Engine

- **Discard-in-play cards reach only the caster's own characters.** Marvels
  Told, Voices of Malice, The Cock Crows and Ancient Secrets let a resource
  player force-discard a hazard permanent/long-event in play, but
  `collectDiscardInPlayTargets()` scanned hazards attached to characters
  on *both* sides, so Balin's Marvels Told could pull Rebel-talk off the
  opponent's character. Per CoE 2.IV.vii.3 an attached hazard-event always
  sits on its bearer's own side, so the character-hazard scan is now
  restricted to the acting player's characters (free-standing long-events
  such as Eye of Sauron in either player's `cardsInPlay` remain reachable).
  Two card tests (le-250, tw-342) that incidentally relied on the leak
  were corrected.
- **Fallen-wizards can fetch their own cross-alignment resources.** Smoke
  Rings and similar "bring a resource from your sideboard or discard pile
  into your play deck" cards filtered candidates by a single alignment's
  cardType, so a Fallen-wizard playing a hero-side fetch card was denied
  their own minion-typed cards (CoE 1.3.F1/F4 lets their deck mix both).
  `matchesDefinitionAcrossFallenWizardAlignment()` flips the hero-/minion-
  prefix for Fallen-wizard actors at both the legal-action enumeration
  and the validation site.
- **Deck-fetch candidates are revealed to their owner.** Mistress Lobelia
  and similar "tap to search your play deck for…" cards queued a fetch
  whose play-deck matches were never recorded in any reveal ledger, so
  the owner's pile browser showed only unpickable card backs and the only
  option was to decline. `buildSelfView` now unmasks exactly the play-deck
  instances the player's own viable fetch-from-pile legal actions target —
  computed at projection time, so nothing leaks to the opponent or
  outlives the fetch.
- **Reforging (tw-314) scores its 1 misc MP when stored.** The card
  database gives it 1 marshalling point but the local data had 0 and no
  `storable-at` override, so a stored Reforging never counted. It now
  mirrors Rescue Prisoners: base 0 while bearer-attached, `storable-at`
  declares `marshallingPoints: 1` once stored.
- `ItemInPlay.playedAtSiteDefId` is now stamped on the direct
  `play-target: character` attach path too (previously only the
  select-card-bearer path set it), so site-scoped duplication limits are
  anchored to where the card was played rather than the bearer's current
  location.

### Web Client

- **Corruption checks are clickable during Free Council.** The hand-arc's
  invisible hover catch zone sat above the all-companies overview that
  Free Council forces, swallowing clicks on any character row that landed
  in its band at the bottom of the viewport. The catch zone's
  pointer-events are disabled while free-council-mode is active; the
  fanned cards remain hoverable and playable.

### Card Data & Certification

- Certified: Vein of Arda (dm-162) — Sage-or-Dwarf permanent event
  playable at any Under-deeps site, tapping the site and the character,
  storable at a Haven for 2 misc MP, bearer cannot untap until stored,
  one per site.

### Simulation & AI

- **The h2 AI plays its avatar.** `play-character` was priced purely by
  marshalling points, so Saruman (0 MP by design) always lost the
  one-character-per-turn slot to any positive-MP character and was
  eventually discarded at the hand-size limit unplayed. A flat
  `avatarInPlayTsd` tunable now prices what an avatar in play unlocks —
  sideboard access (CoE 2.II.6) and resource-draw eligibility (CoE
  2.IV.v).

### Infrastructure

- **`bin/claude-run` — one supervisor for every headless `claude` run.**
  `handle-mail`, `run-ai` and `nightly-release` each carried their own
  copy of the supervisor loop, and the copies had drifted: a CLI change to
  the result object's key order broke the success check in one copy
  (burning ~110 good certifications), two of them passed the prompt as
  argv and hit the 128KB `MAX_ARG_STRLEN` limit, and one SIGKILLed a
  second after SIGTERM. All three now call `claude-run`, which reads the
  prompt from stdin, classifies results with jq, and shuts down
  gracefully.

## 0.114.0 — 2026-08-18

Attackers pick their targets, and Weathertop opens to Fallen-wizards

### Game Engine

- **Rule 1.10.F1 — Weathertop is a Fallen-wizard starting site.** The
  rule allows The White Towers or any Ruins & Lairs in Arthedain or
  Rhudaur, but the allowed-site list enumerated only White Towers and
  Ettenmoors, so Weathertop — a Ruins & Lairs in Arthedain — was
  rejected at starting-site selection. Both printings (tw-436 hero,
  as-169 minion) are accepted per rule 2.II.7.F1, and that completes the
  enumeration: those three are the only Ruins & Lairs in the two regions.

### Web Client

- **Characters can be discarded during organization again.** The engine
  offered `discard-character` (CoE rule 3.22 — a non-avatar character at
  a haven or her home site) but the browser client never consulted that
  action type: no getter, no click handler, no tooltip-menu entry. A
  character with no other action available — Ioreth alone in her own
  company, per two bug reports — was not even clickable. Discarding now
  asks for confirmation, since it is irreversible.
- The Pass button during play-hazards reads plain "Pass Hazards"; the
  "(N left)" suffix duplicated the HL box. In the all-companies overview
  the HL chip and the opponent status lines (name, MP/GI/SP) stay
  visible at their single-view positions, and the phase meter shows its
  two title lines — breadcrumb plus targeting hint, then the moving
  company's region path — with the phase tracks hidden, so the overview
  is no longer context-free. The tutorial's button reference was updated
  to match.

### Card Data & Certification

- Certified: Leaflock (tw-265), Skinbark (tw-328), Master of Shapes
  (wh-112), Pocketed Robes (wh-113). Skinbark also gained his missing
  `mind: 3`, and the `shapeshifter` keyword was added to the vocabulary.

### Simulation & AI

- **"Attacker chooses defending characters" is modeled.** The strike walk
  assumed the defence always answers with its best remaining parrier,
  which was wrong for the 19 creatures printing that text — Cave-drake
  among them — and wrong in both seats at once: the hazard side
  undervalued its own Cave-drake and the defending side over-rated its
  safety against one. `AttackProfile.attackerChooses` is read off the
  `combat-attacker-chooses-defenders` effect; a player who is ahead takes
  the greedy one-step target, one who is behind searches the adaptive
  optimum over the rest of the attack (bounded by `attackStateCap`). A
  character's combat-relevant card text now has a price too — tapping
  Fatty Bolger is worth more than a prowess-1 scout, because a tapped
  Fatty cannot cancel strikes. Three new unfitted tunables
  (`abilityTapDenialTsd`, `abilityLossDenialTsd`,
  `attackerChoiceSearchLambda`); not yet win-rate validated.
- Offered cards are priced by what their points add. `quote()` — the
  path fetches, draft picks and sideboard exchanges price on — computed
  a card's marginal by *subtracting* points it never held from the hand's
  projected total, so any card whose source had nothing in hand yet was
  quoted at exactly zero: a 1 MP ally at 0.0 where the point was worth
  4 TSD. The held branch (`worth()`) is unchanged; the offered branch
  adds. Also not yet win-rate validated.

## 0.113.0 — 2026-08-18

Rescues cost a tap, and banned cards buy their way out

### Game Engine

- **Rule 8.36 — a prisoner rescue now costs a tap, and pays for it.**
  Facing the host's rescue-attacks used to free the prisoners by itself.
  The rule sequences the tap *after* the attacks, so a new `rescue-tap`
  site step asks for it there: a character taps to free all of the
  hazard host's prisoners, the rescue site taps if it was untapped
  (never-taps sites excepted), and that tap opens the additional
  minor-item window — the same rule 2.V.5 flag a site-tapping resource
  play sets. `pass` walks away with the prisoners still held, which
  matters when the company's last free member was wounded facing the
  rescue-attack. Freed characters rejoin the company under general
  influence, which is the moment their mind starts being paid for again.
- **Rule 1.36 — trade a card a Balrog opponent made unplayable for a
  sideboard card.** Five cards cannot be played against a Balrog player
  and each already declared that ban itself, but the half of the rule
  that gives something back was missing: drawing one left a dead card in
  hand for the rest of the game. `swap-banned-vs-balrog` is that trade,
  in one atomic action naming both cards; per CRF 22 the banned card
  leaves for the out-of-play pile rather than the discard pile. A card
  qualifies only when the Balrog opponent is the *reason* it cannot be
  played — the restriction is re-evaluated against a counterfactual
  opponent of every other alignment, so CoE 1.35's Ringwraith family
  does not get a trade it was never granted.
- The additional-minor-item bonus (rule 2.V.5) now opens when a
  permanent- or short-event resource taps the site. The shared
  `applyTapSiteOnPlayFlag` helper never set the phase flags, so cards
  like Dreams of Lore (tw-210) and Far-sight (tw-238) silently skipped
  the bonus window that items, allies and factions all got.
- Multi-card `draw-cards` effects now reshuffle mid-draw (CoE 2.4). Dark
  Tryst (as-80) and Palantír of Elostirion (le-332) capped the draw at
  the play deck's remaining size and stopped silently, losing the owed
  cards and leaving the deck un-reshuffled. The new
  `drawCardsExhausting()` runs the full exhaust sequence when the deck
  empties mid-draw and then resumes.
- Body-check-roll previews now show an ally's own printed body. The
  legal-action preview only looked up strike targets among characters,
  so an ally struck via strike-shield fell through to the generic `9`
  fallback — the reducer already had this right.
- Influence-defend explanations now name the faction or item being
  targeted instead of "?", which had hidden what Twisted Tales (dm-96)
  and friends were actually attempting.
- `return-self-to-hand-when` joins `discard-self-when` as a way for a
  card to leave play *for its owner's hand*, and its sweep also reaches
  allies attached to a character. This closes the last `test.todo` in
  the card suite: Last Child of Ungoliant (le-153) returns to hand when
  Shelob reaches the table.
- Agent attachments generalized for Never Seen Him (dm-74): a
  `play-target: agent` kind, a `duplication-limit` scope of `agent`, and
  `extra-agent-actions` that can be scoped to one specific agent rather
  than only to the whole player or the agent's own reveal.

### Card Data & Certification

- Certified: A Merrier World (wh-59, which also extended the full
  kill-MP exemption to stage permanent-events), Golodhros (dm-14),
  Never Seen Him (dm-74), Ents of Fangorn (tw-228), Woodmen (tw-368).
- Certified reprint siblings whose data had been left inert: Fell Winter
  (tw-35), Brigands (le-64), Wolf-riders (td-87). Each carried the type
  and stats but an empty or partial `effects` array, so the second
  printing did nothing its twin did — including Fell Winter's
  duplication limit, which spans printings and had let both copies sit
  in play stacking Wolves attacks on every Border-hold.
- Modeling Woodmen's "Men (+1)" standard modification changed Wacho's
  (tw-187) influence needs at Woodmen-town; its expectations were
  updated to match.

### Simulation & AI

- The heuristic AI no longer enters a site for a permanent event it
  cannot actually play there. `handHasNoTapPlayableAt` credited any
  permanent resource event as a no-tap reason to enter, ignoring both
  the card's own site gates (`play-target: site` filter,
  `tapped-site-only` / `untapped-site-required`) and the fact that an
  event attaching to a character needs an untapped one just like an item
  does. Rescue Prisoners (tw-315) failed both ways, and companies walked
  into automatic-attacks for plays that were never legal.

## 0.112.0 — 2026-08-17

Ask the AI what it would do, and it learns what a card is worth

### Web Client

- **Ask AI.** A toolbar icon appears while an observer is attached and
  answers, in one click, what the selected agent would do in the position
  on screen: its pick, the ranked alternatives, what the engine refused,
  and the `explain` command that re-derives the whole thing offline. No
  confirmation dialog and no dev gate — asking is a read, it changes no
  state and does not mark the game cheated — and spectators get the
  control too, since watching an AI game and asking what a different
  agent would have played is a main use of it. `?` asks the first agent
  about the position; punctuation, because the letter keys all address
  hand and board targets. The follow-up questions — another agent, or
  "would it have played what I just played?" — live in the answer
  panel's action row, where there is already a ranking on screen to
  compare against. Every refusal says what to do about it: "no observer"
  prints the `bin/observe` line, a timeout suggests a cheaper agent. The
  button is disabled while a question is in flight and a late answer to
  a question the panel has moved on from is ignored.
- The active company is marked with an "Active" badge on the top-left
  corner of the site it is heading to — the destination while moving,
  the current site otherwise — instead of a green glow around its whole
  block. In the single-company view the glow had nothing to contrast
  against; the overview grid keeps it, where it does distinguish
  companies. The badge anchors to whichever wrapper the existing site
  overlays already built (agent attack, constraints, on-guard), falling
  back to wrapping the site image, so it lands on the outermost
  positioned box regardless of which overlays are present.
- Cards revealed from the opponent's hand are now shown. Palantír of Amon
  Sûl's peek-hand action grew `handRevealedInstances` and the projection
  resolved those instances to their real definition ids, but
  `getOpponentCards()` discarded that and filled the opponent arc with
  card backs unconditionally, so the reveal had nothing to show for
  itself. Unrevealed slots still carry `UNKNOWN_CARD` and render as backs.
- Hand cards whose only play is on-guard are dimmed again. Any card may
  be placed on-guard, so highlighting that branch lit up the whole hand
  and drowned out the cards with a genuine play; the click handler stays,
  so the on-guard menu is still reachable from every card.
- User actions are ignored for a short window after auto-pass fires. The
  pass button is one persistent DOM element rebound on every render, so a
  click already in flight when auto-pass acted could land after the
  re-render and silently send the *next* phase's action too.

### Game Engine

- A unique character that has been eliminated can no longer be replaced by
  the opposing player's own copy. `isUniqueCharacterInPlay()` scanned only
  in-play characters, so once (say) Balin was eliminated into its owner's
  out-of-play pile the other physical copy passed the uniqueness gate. Per
  the glossary's "unique" ruling an eliminated unique permanently occupies
  the "in play and/or removed-from-play" slot; a merely *discarded* copy is
  unaffected and stays replayable by either player. The check now scans
  both out-of-play piles, fixing play-character, organization-phase
  character play and recruit-via-event uniformly.
- Plan-movement can no longer take a two-leader company off a haven. CoE
  3.26 was enforced by move-to-company and merge-companies but never by
  `planMovementActions`, so a company holding two Leaders — legal while at
  a haven — could declare and travel to a non-haven site with both.
- A site converted into a Wizardhaven counts as either alignment for MEWH
  §10. `siteTapCrossAlignmentBlocked()` exempted only sites whose *printed*
  alignment was fallen-wizard, which blocked a Fallen-wizard from playing
  Palantír of Minas Tirith once Chambers in the Royal Court (wh-97) had
  converted the site into Gandalf's Wizardhaven.

### Cards

- **Align Palantír (tw-190)** is stored together with its Palantír, as CRF
  22 requires. `handleStoreItem` removed only the targeted item from its
  bearer, so the permanent event sharing that `character.items` slot
  vanished from game state entirely instead of following the Palantír into
  the marshalling point pile. A new `host-item-stored` on-event trigger
  scans the bearer's remaining items for a companion declaring a self-store
  `move`, mirroring the existing bearer-company-moves self-discard pattern.

### AI / Simulation

- **The long-event phase is scored at all.** `play-long-event` appeared in
  no evaluator anywhere in the repository, so the ranking on a long-event
  decision held exactly one candidate — the baseline's `pass` at zero — and
  both agents had passed the phase unconditionally in every game either has
  ever played. A whole card family was unplayable by construction rather
  than by judgement. The `events` module now owns it, being the same
  question as a short event.
- **Draws are valued.** Nothing in `packages/sim` referenced `draw-cards`,
  `new-hand` or `draw-modifier`; `travel` read a route's draws off the
  site's *printed* `resourceDraws`, so Radagast's and Alatar's extra draws,
  A Short Rest in play and Smaug at Home across the table all priced routes
  as though the cards were not on the table. A new `draw-value` service
  predicts what a company will actually draw, delegating the arithmetic to
  the engine's own `resolveDrawModifier` rather than reimplementing
  "4 − regionCount" a second time. `resourceDrawValue` is pinned to the
  floor a card in hand is worth: it had been 0.35 against the 1.00 `hand`
  charges itself to discard its deadest card, so the model held that two
  cards are worth less than one — cycling always lost to hoarding, and a
  two-draw site contributed 0.35 against the 12.0 of an item already in
  hand.
- **Companies are ordered by what the phase draws, not by what each one
  does.** A movement/hazard phase draws in two places: the moving company
  takes its site's draws, then step 8b tops *both* hands back to hand size
  after every company. Since the total does not depend on the order, only
  the first pick matters — and it should be the company drawing *least*, so
  the free top-up is not wasted. `travel` had that rule backwards. Two
  further rules `drawsAt` contradicted, both found while checking the
  first: a company moving to a **haven** draws from the site of origin (two
  phantom cards a trip on the commonest movement in the game), and a
  company with no avatar and nobody over **mind 3** draws no printed cards
  (CoE 2.IV.v) — the bar zeroes the base only, so A Short Rest still pays a
  company of hobbits.
- **Detainment attacks are played before the creatures that can be
  killed.** Both hazard agents hardcoded the detainment flag to false, so a
  detainment creature was priced as if it wounded and as if losing it
  handed the defender kill MP. `ai/detainment.ts` predicts the flag from the
  hazard seat by calling the engine's own `isDetainmentAttack` (CoE §3.II);
  H2's ordering then falls out of its sequence enumeration, and H1 gets the
  preference as a weight.
- **The hazard plan searches attack orderings** instead of inheriting the
  order it happened to pick cards in, crediting every card for what it adds
  *in that order*. At one reported position Wargs → Lesser Spiders is worth
  17.93 against 17.31 reversed; at another, a near-certain kill correctly
  still leads, because ending the company would leave the follow-up nothing
  to hit. Both are captured as scenarios.
- **A boost that names two races is visible again.** Full of Froth and Rage
  declares its condition as a race *list* and the modifier reader
  understood only a bare string, so a card whose entire text is "all Spider
  and Animal attacks receive +2 prowess" declared nothing: never played,
  never planned around, priced at nothing to keep. The plan now also
  includes support events, applies the board's existing modifiers to its
  own numbers, orders a support first, and reserves the hazard-limit slot
  the event itself spends.
- **The AI client no longer storms a dead server.** Four clients died on a
  4 GB heap in one day. `installReconnect` scheduled a retry from both the
  `close` and the `error` handler and `ws` emits *both* for a refused
  connection, so every failed attempt produced two sockets, then four, then
  eight — ~29,000 retries in a ten-second bucket, and a 512 MB lobby log.
  What set it off is that `npx` runs the client four processes deep and
  forwards no signal, so the game-exit `kill()` reaped the wrapper and left
  the client retrying a server that was gone. Now: one retry per socket,
  exponential backoff to a 30 s ceiling, give up after 15 consecutive
  failures, and spawn the client detached so the launcher can signal the
  whole process group. Adds vitest coverage to text-client, which had none.

### Infrastructure

- `bin/observe` launches a headless observer with one or more agents
  selected, asks the lobby which game is newest, attaches to that game
  server as an observer rather than a seat, and tails the game's log. The
  position comes from the log because the server never ships a full state —
  it projects per player — and the reader handles a live log's two
  properties: the last line may be half written, and `undo` truncates the
  file, so a shrink means re-read rather than append. An observer takes no
  seat, gets no state broadcasts, is absent from the watcher badge, and
  cannot keep an abandoned game alive. The server refuses an agent the
  attached observer does not offer, rather than quietly answering with a
  different one.
- `explainDecision()` renders a position, an agent's pick and its ranked
  candidates as text for every agent in one place — h2 by re-running its
  own module pipeline, everything else by asking it to choose once and
  rendering the weights it publishes. The pipeline assembly moved out of
  the explain CLI and the candidate listing out of the AI client, so the
  CLI, the lobby log and the browser panel cannot drift into explaining
  different things. Everything rendered comes from `projectPlayerView`,
  never from the state, because the text is bound for a browser.

### Documentation

- `specs/2026-08-17-ask-ai-observer.md` — the Ask AI observer design, with
  its open questions resolved: asking never marks a game cheated, the
  honesty model is social (the observer exists only when someone with the
  local master key started it, and its presence is broadcast to both
  sides), spectators may ask with no dev gate, and h2 is the default agent.

## 0.111.0 — 2026-08-17

The tutorial finds its ending, the Elo ledger its audit

### Web Client

- Chapter one of the guided tutorial is now the player's own first turn
  and ends cleanly. `TUTORIAL_STEPS` / `TUTORIAL_BEATS` stop at the
  `eot-1-end` End Turn (34 steps); the Mentor's turns and rounds 2-3 move
  to `LATER_CHAPTER_STEPS` / `LATER_CHAPTER_BEATS`, still replayed by both
  tutorial tests as a continuation so they stay engine-verified until
  released as chapters of their own. Previously a player who reached the
  end of the script had nothing left to click — `gateHumanActions` demoted
  every human action except pass-chain-priority and the panel only swapped
  its label to "Complete!". When the last beat is done the docked
  instruction panel now gives way to a card in the middle of the board:
  what the chapter taught, one line per lesson, and an "Exit Tutorial"
  button wired to `disconnect()`. `TutorialProgress` gained an optional
  `learned` list; the closing line reuses the existing `footer` field, so
  the panel still renders purely from `PlayerView.tutorial`. The lobby
  button drops its "(Not finished yet)" tag.
- A finished tutorial releases the game immediately. Exiting the
  completion card closes the WebSocket, but the session then sat in the
  no-humans grace period for a full minute before the child process
  exited — and the lobby learns a game ended only from that exit — so for
  `IDLE_EXIT_GRACE_MS` the player was still listed "In game". A finished
  tutorial now reports itself idle at once; quitting mid-chapter still
  waits out the grace period, since that player may be reloading. The
  completion card also gets its own heavier backdrop instead of sitting
  behind the continue gate's 55% one.
- The tutorial teaches the additional-minor-item bonus. The
  `site-goldberry` step played Goldberry (tapping the Old Forest) and then
  immediately passed, discarding the CoE rule 2.V.5 bonus that opens right
  there. A new `site-minor-item-bonus` step plays the spare Dagger of
  Westernesse the player's hand already held on Arwen via the bonus.
  Reported by a player via bug-report mail.
- The "Stop Existing Game" button stays pressable. Starting a game called
  `setLobbyPlayButtonsDisabled(true)`, which swept every
  `#lobby-screen .lobby-play-btn` — and `#stop-game-btn` carries that
  class — so after start-game → quit the player saw themselves listed as
  playing with no way to end it. The launch sweep now skips the stop
  button, the per-id reset moves into an exported `resetLobbyButtons()`,
  and rejected actions call it too, so "You are not in a game" no longer
  leaves the button stuck on "Stopping...".

### Game Engine

- The movement/hazard phase can end when its last company dissolves. A
  self-play batch deadlocked at seed 1157: the active player's sole
  character failed a corruption check while the phase sat at
  select-company, dissolving the company and with it every action the step
  could offer. Rule 2.IV.1's skip was applied only at the long-event → M/H
  transition. Pass is now offered at M/H select-company when no unhandled
  company remains, and accepted in the reducer.
- `isCompanyAtSite()` covers a departing company mid-sub-phase. It treated
  a company as en route only once `company.moved` flipped, missing the
  mirror-image window where a company has revealed its new site but not
  finished its own sub-phase (CoE 2.IV.5 / CRF-22 Annotation 25). A
  company at Minas Tirith that had already declared movement elsewhere was
  still offered Choice of Lúthien (dm-120) mid-sub-phase.
- Switching an item back is marked as undoing the switch. A game hit the
  25000-decision limit at seed 4029 with 23000 spent declaring two copies
  of Hauberk of Bright Mail at each other. `handleUseItem` already stored
  the displaced item as the reverse, but `matchesAction` had no `use-item`
  case, so nothing could ever set the documented `regress?: true` field.
  Seed 4029 now finishes in 1987 decisions.

### Cards

- **Icy Touch (td-33)** certified. Adds a `attachCorruptionOnWound`
  modify-attack rider for hazard events played on a company facing an
  attack that then attach to whichever character the attack wounds:
  `CombatState.pendingCorruptionAttach` marks it eligible and
  `finalizeCombat` splices it out of the discard pile onto the first
  eligible wounded character. Documented as DSL section 10e-ter.

### AI / Simulation

- Heuristics 1 plays its argmax instead of sampling its weights. The
  evaluators were written to rank candidates and the agent read their
  output as a distribution, so it chose from outside its own top-weighted
  set on 26.4% of contested decisions. Worth about +47 Elo, pooled
  2230W-1687L-80D over 3997 games across ten paired 400-game blocks, all
  ten favouring argmax. Ties break uniformly from the seeded stream with a
  relative tolerance. Sampling stays reachable as `heuristic:sample`, and
  `export-training` / `fit-winprob` ask for it by name. Note that H1 is
  the default gate champion, so every historical challenger was rated
  against the weaker version.
- The gate verifies its own working tree. Controls had been run in a `git
  worktree` or after a `git checkout` inside a compound command, and when
  the git step failed — it did, because a worktree already held `master` —
  the gate ran anyway and printed a clean-looking result for a tree it had
  never been given. `cli/tree-check` now refuses (rather than warns) if
  the code being run is not the code in this directory or the tree is
  dirty; `--allow-dirty` opts out of the second only. Every gate result
  now carries the branch and SHA it measured.
- The full ledger of what each merged change is worth, re-measured against
  a verified master: acting on ties +244 (claimed +110), favourites draft
  +51 (claimed neutral), haven healing +47 (+33), move-to-influence +26
  (+9), corruption check +20 (neutral), revisit charge +20 (+21),
  mind-priority draft 0 (+17), carried wound −18 (claimed +157, not
  merged), and #2397's tap deduction −75 (−87, reverted). Five of nine
  claims were directionally right, three inverted, one exact. Every H2
  figure from the broken harness — −96, −101, −111, −134, −155, −188,
  −211, −265 — is wrong and the conclusions resting on differences between
  them are unsupported. What survives is everything measured without a
  gate: corpus agreement rates, the `scoring-loop` funnel, `hand-flow`
  arrivals, `route-compare` shapes and the wounded/tapped/untapped splits.
- The heuristic stops burning Cram when it can already move.
- Fine-tuning inherits its parent's decode declaration. Deriving it from
  the training targets is right for a fresh clone and wrong for every RL
  candidate, which would have stamped `argmax` on a lineage cloned from
  human one-hots and gated it at a readout scoring 3.5% instead of 43%.
  `--decode` still forces it; a run without `--init` still derives.
- An opt-in `--hazard-memory` export was added and recorded as not
  helping: `plan-movement` moved from 3.3% to 3.6% against ~5% for
  guessing uniformly, still at chance. Corpus growth to 703 logs agrees —
  the pure policy improved from −83 to −47 Elo while the hybrid built on
  those weights measured −1 against the deployed hybrid's +23.

## 0.110.0 — 2026-08-16

Seven certifications and two corruption miscounts

### Cards

- **Thief (tw-102)** certified. Adds a `combat-strike-effect` DSL effect
  (`strikeEffect: "discard-item"`) for hazard creatures whose successful
  strike replaces the wound with a company item discard, generalizing the
  existing agent-attack precedent (Taladhan dm-25, An Article Missing
  dm-43) to plain creature combat in `initiateCreatureCombat`, reusing the
  shared discard-item resolution path.
- **Army of the Dead (tw-193)** certified. "May not be influenced by an
  opponent" had no engine backing. Adds `FactionCardBase.noOpponentInfluence`
  (a structural field, sibling to `requiredInfluencerName`) and gates all
  three routes by which an opponent could re-influence an in-play faction:
  the CoE 8.3 site-phase loop (`opponentInfluenceActions`), the rule-10.14
  agent-tap-influence branch (`agentInfluenceActions`), and Twisted Tales
  (dm-96)'s bespoke target enumeration.
- **Clear Skies (tw-203)** certified by composing two shipped primitives —
  a `play-condition requires: card-in-play` gate on Gates of Morning (the
  Fog tw-241 shape) and `stat-modifier target: all-characters` for +2
  prowess to every character in play (the Sun Shone Fiercely ba-25 shape).
  No engine work needed.
- **Greed (tw-42)**, **Weariness of the Heart (tw-111)**, **Ghouls
  (tw-38)** and **Barrow-wight (tw-14)** certified as reprints of already
  certified cards (le-113, le-149, le-73 and tw-015 respectively), each
  with its own card test rather than a shared one. All four were pure
  reuse of existing generic mechanics — the item-play-corruption-check
  engine path, the CoE 7.2.1 per-character corruption lock, structural
  race/strike-count fields, and the le-353 Barrow-downs
  `character-wounded-by-self` force-check.

### Card Data

- **Elf-stone (tw-224)** was missing 1 corruption point — `corruptionPoints`
  was 0 where the authoritative database lists 1, so characters carrying it
  had their effective corruption under-counted.
- **Magic Ring of Stealth (tw-274)** showed 0 corruption points instead of
  the printed 2 (matching its siblings tw-271 and tw-273). The bearer's
  effective stat was computed correctly from the field, so the wrong value
  was used silently.

### Documentation

- The deferral hypothesis behind a proposed third fix for the enter-site
  double-count is refuted. Measured over eight games, 87.0% of H2's
  resource plays happen on the turn the company entered, and Heuristics 1's
  figure is 100.0% — it never once played at a site on a later turn. A
  company plays where it arrives, on arrival, or not at all, so displaced
  plays are lost rather than deferred and pricing them as forfeited was
  right. Why two correct fixes each cost about 90 Elo remains unexplained.

## 0.109.0 — 2026-08-15

Movement risk gets a price tag

### AI / Simulation

- Travel now prices a destination's printed automatic attacks. H2 planned
  a company's movement by what a candidate destination's resources were
  worth minus the regions crossed, but never by what walking through the
  door would cost — even though `evaluateEnterSite` already prices exactly
  that once the company arrives, which is one decision too late: the
  regions are already crossed by then. `destinationValue` now charges the
  same automatic-attack harm (`automaticAttacksOf` against the roster via
  `computeDefence`) as part of the travel cost. Fixing this exposed a
  related bug — the arriving site's definition ID was re-derived from the
  action's own shape, which `cancel-movement` does not carry, so
  cancelling priced no automatic-attack risk while planning the same move
  did, breaking cancel's "exact inverse of travelling" invariant. Both now
  take an explicit `arrivingDefinitionId` set by every caller.
- Item transfers and storage are priced for corruption risk. The health
  module scored `transfer-item` and `store-item` at exactly 0 TSD whenever
  no marshalling points changed hands, tying them with `pass` — and the
  tie-break excludes `pass` whenever anything ties with it, so a
  "free" transfer always won. Per CoE 2.II.4.1 / 2.II.5 giving up an item
  unconditionally enqueues a corruption check on the bearer, a real risk
  of losing the character; the AI was shuffling items through
  intermediaries via needless checks instead of transferring once.

### Card Data

- I'll Report You (le-196) is restricted to the organization phase. The
  card text reads "Playable on a leader during the organization phase,"
  but the data was missing the play-condition phase gate that enforces it
  (compare le-210 No More Nonsense, identically restricted and correctly
  encoded), so rule 2.1.1's default "any phase" allowance for
  permanent-event resources let it be offered in the movement/hazard and
  site phases too.

### Web Client

- The hazard hand renderer no longer drops play-creature-from-discard
  actions. Exhalation of Decay (dm-55) and similar discard-pile revival
  cards produce a `play-creature-from-discard` legal action, distinct from
  `play-hazard`; the renderer only looked for the latter, so such cards
  fell through to the bare on-guard fallback and offered only "Place
  on-guard" even when the engine had computed a keyed play against the
  opponent's site path.
- The scoreboard's Replay button is disabled while the game bundle loads.
  Clicking it lazily fetches the bundle before the loading cover appears,
  so until the fetch resolved nothing indicated the click had registered.
  The button re-enables only if starting the replay fails.

### Documentation

- Recorded why the `evaluateEnterSite` tap double-count stays unfixed. It
  prices the cards entering unlocks on the pre-combat tap count, though
  automatic attacks resolve as part of entering (CoE 2.V.ii). It has been
  fixed correctly twice and both fixes were large regressions — −87 and
  −100 Elo. Two independent correct fixes costing ~90 Elo each is a
  measurement, not two mistakes; the likely cause is that displaced plays
  are deferred rather than lost. Nobody should attempt a third fix without
  measuring that assumption first.

## 0.108.0 — 2026-08-15

Five fixes and a reverted regression

### Game Engine

- Ringwraith and Balrog avatars are no longer offered corruption checks
  in the Free Council phase. Per CoE 7.4 / 10.44 a player checks each of
  their *non-Ringwraith, non-Balrog* characters; `freeCouncilActions()`
  now skips characters of race Ringwraith and the Balrog avatar, so a
  company holding one resolves only its checkable members.
- Marvels Told can now target Nazgûl played as permanent-events. Cards
  entering play through a `creature-alt-event` permanent-event mode
  (Uvatha the Horseman, Adúnaphel, …) sit in `cardsInPlay` as
  `hazard-creature`, so the discard-in-play filter's `hazard-event` check
  never saw them, contrary to rule 2.IV.vii.5 and CRF 22.
  `collectDiscardInPlayTargets` now matches such cards against an
  effective definition with `cardType: 'hazard-event'` and
  `eventType: 'permanent'`.

### Web Client

- Starting-company-event cards are playable during the item draft again.
  Orders from Lugbúrz (as-94) and its siblings are offered as a legal
  `place-starting-company-event` action throughout the draft, but the
  hand arc was populated only from unassigned draft items — these cards
  live in the play deck/sideboard, so they never appeared, and had no
  click handler even if they had. The arc now includes them and clicking
  dispatches the action, or opens a target menu for recruitment vehicles
  like Thrall of the Voice that offer one action per character.
- Exiting a replay clears the text-log panel. `#game-log-panel` is a
  `position: fixed` sibling of `#game`, so hiding `#game` left playback
  toasts floating over the page; `exitReplay()` now clears the per-game
  message log the way `disconnect()` already did.

### AI / Simulation

- Reverted the enter-site defender-tap deduction (#2397). The bug it
  fixed is real — a site's automatic attacks resolve as part of entering,
  so a lone defender cannot both parry and tap to play — but the change
  shipped ungated and cost about 87 Elo (35.8% → 25.3% win rate,
  intervals not overlapping), the largest single regression measured on
  this line. The deduction prices out every strike of every automatic
  attack regardless of threat, and H2's site-entry rate fell 56% → 45.7%.
  The sim README records the review lesson: correctness review is not a
  substitute for a gate, including for changes arriving from outside.

## 0.107.0 — 2026-08-15

Every finished game, played back

### Web Client

- The Scores page now links each completed game to a replay that plays it
  back on the ordinary game board. Every recorded line is a full state
  snapshot, so playback re-projects recorded states rather than re-running
  the reducer; a 62MB / 2302-frame log indexes in ~200ms and serves a frame
  in ~2ms, with no parsed state held in memory.
- Replay transport bar: step/jump/play, scrubber, speed, a seat switch that
  flips the board, and Exit. Arrows step, space plays, Escape leaves. The
  viewer borrows spectator mode to suppress the play affordances.
- Replay frames drive the identical render pipeline as live play — board,
  companies, chain, dice, phase meter, toasts — via the extracted
  `renderStateMessage`.
- Recordings older than several engine state fields no longer crash the
  projection on undefined piles. State and player defaults supply the values
  those games implicitly had, taking the local corpus from 152/295 to
  290/295 replayable; what still cannot project is reported as unreplayable
  rather than throwing.

### Game Engine

- New `company.destinationSiteRegionType` play-target filter context field,
  resolved from a company's declared destination site during the
  organization phase — unlike the M/H-only destination path array, it is
  available as soon as plan-movement sets a destination.
- New company-size-keyed grant-ally-play variant: a player-scoped,
  free-standing permanent-event grant (`maxCompanySize` + `allowTappedSite`)
  that lifts the untapped-site requirement for ally plays by any company
  whose effective size (CoE 3.24) is at most the given value.

### Card Data

- **tw-324 Secret Entrance** — certified. Now installs the narrower
  `no-creatures-keyed-to-site` constraint instead of Stealth's broad
  `no-creature-hazards-on-company`, matching the printed text, and
  implements the previously-missing "may not be played on a company moving
  to a site in a Dark-domain" restriction.
- **wh-109 Friend of Secret Things** — certified, adding the company-size
  tapped-site ally grant alongside its stage-points effect.
- **dm-22 Pôn-ora-Pôn** — certified, adding the +3 direct influence against
  Wose factions.

### Documentation

- The new grant-ally-play variant and destination-site region-type context
  field are recorded in the card-effects DSL and certification-support docs.

## 0.106.0 — 2026-08-15

The company goes home to heal

### Game Engine

- Fellowship (tw-240) is discarded when companies auto-merge at a non-haven
  site, as rule 2.IV.6 requires — the auto-merge path never swept the
  membership-changed events the explicit merge action does.
- The item-draft step no longer ends the moment the last unassigned item is
  taken while a starting-company-event card (e.g. Orders from Lugbúrz, as-94)
  could still be played in lieu of a minor item; the player must pass
  explicitly.
- Reforging (tw-314) is certified: its stored ability — discard the stored
  card to retrieve an item — is implemented through three new primitives, a
  `grant-action.fromStored` flag for abilities granted from the marshalling-
  point pile, a `sage-at-haven` tap cost, and a kill-pile fallback for
  `discard: "self"`.
- Treebeard (tw-353) may not be attacked by automatic-attacks or hazards keyed
  to his site, matching Quickbeam's wording; he was missing the play-flag and
  could be assigned as a strike target.
- Vile Fumes (wh-54) carries the "technology" keyword its printed card text
  designates, so Saruman's Machinery recognises it as a Technology item.
- Wormsbane (td-172) has the 2 corruption points the card database lists,
  restoring both the badge and the bearer's corruption-check total.

### Web Client

- Hall of Fire's (dm-134) untap/heal resolution is clickable on the board; the
  engine had always offered it, but the browser had no getter or click handler
  for the action.
- The Forge-master's (wh-117) menu is a two-step picker — item first, then
  recipient — instead of the full item × recipient cross product, which could
  overflow the screen with 28 unscrollable buttons.

### AI

- H2 sends a wounded company home: a haven is priced for the wounds it heals,
  worth +33 Elo, with recoveries up from 0.3 to 1.2 a game and characters
  wounded down from 34.6% to 28.0%.
- Healing is scored as certain rather than potential — a modelling correction
  that moved every proximate metric (going home when wounded 10.5% → 18.2%)
  while measuring strength-neutral, and is recorded as such.
- H2 no longer double-counts a defender's tap when entering a site: automatic
  attacks resolve before any resource can be played, so their strikes are
  deducted from the taps available to price what entering unlocks.
- The hazard bundle planner accounts for a creature's own play-order-dependent
  bonus (e.g. Orc-lieutenant's +4 prowess after a prior Orc attack), applying
  it only at the sequence position where the condition holds.
- The behaviour-cloning policy can delegate the decisions it cannot learn:
  `BcWeightsFile.route` names action types handed to another agent, taking the
  uploaded hybrid from −83 to +23 Elo against the heuristic.
- Heuristics 1, Monte-Carlo and Real-AI are documented alongside H2 under
  `docs/ai/`, each drawn as one decision end to end.

## 0.105.0 — 2026-08-14

The Hunt names its quarry

### Game Engine

- The Hunt (dm-143) is playable end to end. The named creature's identity now
  travels on the choice itself, so a candidate known only from having been
  seen attacking is no longer offered as an indistinguishable "a card"; every
  offered candidate is revealed to the naming player; and defeating the hunted
  creature awards its kill marshalling points.
- Neeker-breekers (tw-493) award kill marshalling points when defeated,
  despite the creature's tap-instead-of-wound effect.
- Sudden Call (le-235) is no longer playable during the site phase without
  meeting its endgame conditions.
- Character-targeting permanent events played in the site phase are held to
  the same site-type and Ringwraith-presence conditions as elsewhere.

### Web Client

- An item's corruption-point badge accounts for a bonus that is conditional on
  its bearer, instead of showing the unconditional value.

### AI

- H2 acts on ties, choosing uniformly among the tied candidates rather than
  taking the first — worth 110 Elo.
- A behaviour-cloning policy trained on recorded human games, read by
  action-type mass rather than by the loudest single candidate, with the
  weights file declaring how its policy should be interpreted.
- A company is charged for travelling back where it has already been, after
  route comparison showed H2 doubling back on its own path.
- Movement probes: no single destination attribute explains the movement gap —
  movement is a trade, and H2 already out-optimises the human on destination
  playability.
- How Heuristics 2 decides is written up with diagrams under `docs/ai/`.

## 0.104.0 — 2026-08-13

The agent stands on its own modules

### Game Engine

- Balrog companies can move to minion sites again. Their location deck mixes
  their own sites with minion ones, but the movement map only indexed sites of
  the player's own alignment, so every such move was negated as illegal.
- Company-bound permanent events (Fellowship and friends) are discarded when
  the character they belong to returns to hand via Call of Home.

### Web Client

- The End-of-Turn reset-hand button no longer borrows the Movement/Hazard
  wording, so the two phases' controls read distinctly.

### Cards

- Dark Quarrels (tw-208) certified.

### AI

- Heuristics 1 is gone from the modular agent. H2 now answers every decision
  with its own modules, and the `h2+<agent>` / `h2><agent>` fallback-compose
  specs are rejected rather than silently reduced.
- Corruption checks are taken instead of declined: a pending check gates every
  other organization action, so passing never avoided the roll — it only
  stalled the phase. Agreement on that decision moved 27.9% → 82.4% at no
  measurable strength cost.
- Freeing direct influence is priced by what it buys on an influence attempt
  rather than scored at a flat zero.

## 0.103.0 — 2026-08-13

Card fixes and a calmer hazard view

### Game Engine

- The Warg-king (le-158) is now playable at a tapped Ruins & Lairs site.
- The Hunt (dm-143) offers creatures revealed by attacking, not only those
  revealed by an explicit reveal effect.
- Followers can be reassigned directly between direct-influence controllers.
- The end-of-turn gold-ring auto-test is scoped to the Ringwraith's or
  Balrog's own company rather than firing across the table.

### Web Client

- The hazard view no longer jumps back to the overview mid-play, and shows
  the remaining hazard limit.
- The currently active company is highlighted with a green glow.
- The dice tray no longer vanishes after toggling the debug view.

### AI

- H2 drafts the expensive characters while the budget is there.

## 0.102.0 — 2026-08-13

Elo ratings on the Scores page

### Web Client

- The Scores page now ranks players by Elo rating, with **Rating** and **Peak**
  columns. Provisional ratings — those resting on fewer than 15 games — are
  marked with `?`, and players whose games predate the ratings sort last.
- Humans and AI seats share one rating pool, so the AI accounts act as fixed
  anchors and human ratings mean something even with few human-vs-human games.
  AI rows stay badged and can be hidden with a "Show AI players" toggle, which
  renumbers the human ladder from 1 rather than leaving gaps.
- Each game on the player detail page now shows the rating swing it caused.

### Game Engine

- Finished games produce a classic Elo rating per player: 1500 seed, K=40 while
  provisional, K=32 once established, draws worth half a point. Both sides'
  expectations come from the pre-game ratings, so the update is simultaneous.
- Ratings are folded in where the completed-game record is written — the only
  point where both player names, the outcome and the engine game id are known
  together. Updates are idempotent in the game id, so the record rewrite that
  follows an undo-then-game-over cannot double-count.
- Ratings are stored per account in `~/.meccg/players/<name>/rating.json`,
  alongside the existing `info.json` and `games.json`.

### Infrastructure

- New `bin/ratings.ts`: lists ratings, and `bin/ratings.ts rebuild` replays
  every completed-game record in the order the games ended to recompute all
  ratings from scratch. It is idempotent, supports `--dry-run`, and drops
  rating files no record backs any more. **A single run is needed on the
  server** to seed ratings from the existing game history; until then the
  Scores page reports no rating and falls back to games-played ordering.

## 0.101.0 — 2026-08-13

Fourteen cards certified, and the character draft stops flipping a coin

### Game Engine

- Balrog of Moria (tw-12) leaves play when its automatic attack is defeated by the company that owns the site. `finalizeCombat` looked for the auto-attack's source card only in the attacking player's `cardsInPlay`, so a permanent-event whose `onDefeat: 'remove-from-play'` fired while its own controller was the defender was never found, and the card sat in play for the rest of the game. Reported via game `msq88z0n-0atxav`, turn 34
- A company that fails its under-deeps movement roll still gets its hazard phase. The failure branch of `handleUnderDeepsRoll` called `advanceAfterCompanyMH` directly, finalizing the company's M/H phase without ever setting a hazard limit or offering `play-hazards`. CoE 2.IV requires all eight steps regardless of whether the company moved, and 2.IV.i.1 is explicit that a failed roll only means the company does not move — the same shape already handled correctly for illegal-movement negation. Reported via game `mspydlds-or5mv6`, turn 9

### Cards

Fourteen cards certified, several of them on new engine primitives:

- **Turning Hope to Despair** (as-41) — `modify-attack postAttackMindRollSplit` + `split-into-own-company`: a per-character post-attack mind roll that splits each failing character into his own company with a separate movement/hazard phase
- **Sacrifice of Form** (tw-321) — a from-hand Wizard-only combat permanent-event that discards the sacrificed Wizard and sets his items aside once the attack ends, with the reverse sweep to restore him if he returns to play
- **Pale Dream-maker** (dm-78) — a corruption check for every card the bearer's controller discards from hand during their own turn, instrumented as a prev/next state diff because hand discards have no single call site
- **Map to Mithril** (td-133) — `tap-at-site` + `reattach-to-item` + `activeWhileAttachedToItem`: a permanent-event that taps permanently at Moria, then moves onto a chosen weapon at a Dwarf-hold to grant its bonus
- **Magic Ring of Courage** (tw-271) — `ResolverContext.bearer.naturalSkills`, a printed-skills-only condition context so a card that grants warrior skill can still ask whether the bearer was *already* a warrior. Also restored the missing `magic-ring` keyword, without which the gold-ring play path could never offer it
- **Wrath of the West** (le-151) — an optional `threshold` on `cancel-chain-entry`
- **Armory** (dm-116), **Ent-draughts** (tw-227), **Ancient Stair** (dm-115), **Dwarven Hoard** (td-109), **Waybread** (td-165), **Magic Ring of Nature** (tw-273), **Plague of Wights** (tw-81), **Into Dark Tunnels** (dm-145)

### Web Client

- The single-company view is released when the focused company's turn ends. The hazard player can click an opponent company to focus it, but nothing reverted that focus once the company's M/H or Site turn was over — leaving a dead view showing stale buttons for a company that had already been passed. Reported via game `msq1wzcy-gwjpmx`, turn 3

### AI / Simulation

- **The character draft is no longer decided by a coin flip.** At 0–0 the tournament scorer's half-total cap (CoE 10.3 step 4) makes every marshalling-point source worth zero, so `card-price` quoted every draft candidate at 0 and the pick fell through to tie-break order. Against 150 attributed picks from the corpus, humans took a deck's favourite 75.3% of the time and chance was 40.6% — H2 managed 11.3%, *anti*-correlated with the plan of the deck it was playing. With favourites priced, that is 98.7%, and 24.0% of picks now match the human's exact card
- `corruption` owns the `support-corruption-check` window instead of leaving it to the Heuristics-1 weight soup — the first coverage gap in this line of work rather than a valuation bug. The rules make it exactly computable: supporting moves the 2d6 target down by one, so the gain is the averted failure and the cost is what tapping that character forgoes. Gated at +3 Elo [−30, +36] over 384 paired games
- **Two metric-chosen valuations reverted.** The five corpus-driven iterations of v0.100.0 were merged before their powered gates finished; the gates then put the combination at −42 Elo [−75, −10]. Gating each change individually cleared the two with a rule behind them (on-guard foreclosure, corruption support) and condemned the two picked because a metric moved — the held-card floor decomposition and the mind-does-not-fit valuation. Those two are undone; the rest stands
- `sitePhaseEvaluator` scores `play-short-event` by target. A Malady Without Healing (le-159) declares `targetScope: any-player`, so the legal-action generator correctly offers every character on both sides — and with no target-aware score they all shared the flat default weight of 1, making the AI as likely to corrupt its own character as an opponent's. Reported via game `msq1wzcy-gwjpmx`, turn 5
- `support-corruption-check` is scored in the movement/hazard evaluator. Unscored, every untapped company mate was worth as much as rolling, so the AI tapped three supporters where one already made the check unfailable — leaving two characters tapped through the site phase for no benefit. Reported via game `msq88z0n-0atxav`, turn 1

### Infrastructure

- CI runs on stacked pull requests. `ci.yml`'s `pull_request` trigger filtered on `branches: [main, master]`, so a PR based on another feature branch never ran a single job — and the failure was silent in the worst way: `gh pr view` reports an empty `statusCheckRollup` while `mergeStateStatus` still says `CLEAN`, which reads as *checks pending* rather than *checks will never run*. Two PRs reached master in v0.100.0 having never been tested once
- The README progress generator's two blind spots are closed, so the metrics `/release` publishes match what the tests and card data actually say

## 0.100.0 — 2026-08-12

Split companies held to the rules, and the agreement metric refuted

### Game Engine

- Rule 2.II.3.6 is enforced in full: companies produced by a split can no longer be rejoined during the same organization phase, and all but one of them must declare movement to a new site. Split lineage is now tracked per organization phase, merge actions exclude pairs tracing back to the same split, and `pass` is withheld while more than one member of a lineage still lacks a destination. Reported via game msp4od96-kfyqdn, where a split at Iron Hill Dwarf-hold left two companies stranded at the origin after an illegal merge

### Cards

- Durin's Axe (tw-212) carries its printed base corruption. The card recorded 0 with a +3 effect for Dwarf bearers, so a non-Dwarf bearer took no corruption from it at all; it is now 2 base with a +1 Dwarf delta, the "2(3)" the card database records and the pattern sibling Dwarven Ring of Durin's Tribe already used
- Records Unread (as-130) gains the 1 corruption point its printed card shows, which had been recorded as 0

### Web Client

- The hand is reachable during Free Council. The phase forces the all-companies overview on so support taps stay available, and the stylesheet hid the hand-arc whenever that mode was set — making CoE 10.3.i's reactive hand plays legal, in hand, and impossible to click
- Regular stored items appear in the Game Over marshalling-point breakdown. Items storable at any Haven without an explicit storable-at effect were dropped from the thumbnail row even though the authoritative total already counted them

### AI / Simulation

- A tie at the top is treated as a tie. `discriminates` compared the best-scored action to the *worst*, so a single bad outlier made the agent claim an opinion it did not have and play whichever tied candidate the sort happened to order first — in practice round-robining two starting items through every character before storing them
- The held-card floor is decomposed into the two jobs it was doing. What a card is worth to hold is a valuation and what throwing one costs is a decision, so `hand` now charges the floor **plus** the modelled worth instead of clamping the valuation. Every discard stays expensive and the cheapest card to throw is again the least valuable one
- On-guard placement is charged what it forecloses: the card comes back at cleanup, but while it sits on a site it cannot be played against a company still to move. Spurious placements fell from 154 to 116
- A character whose mind does not fit the free general influence is valued rather than zeroed — a timing fact, not a valuation, and the third instance of the same present-tense-standing-for-future-probability error
- Stealth's risk is scaled by the same belief `travel` uses, ending two models of one risk. Measuring that belief is the more useful result: it spans 0.15 across the whole corpus, so every consumer scaling by it applies a fixed discount wearing the costume of an estimate

#### The gate, and what it refutes

Five iterations of corpus-driven work raised agreement with recorded human play from 39.74% to 41.41%. Gated against `heuristic` on identical seeds with a paired side-swapped protocol, the same work moved the score from 47.9% to 41.1% and the paired Elo from -14 to -62 — 48 points the wrong way. The intervals overlap, so this is not proof of harm; there is no evidence of gain anywhere in it.

This was foreseeable and had been foreseen: H2 already agreed with humans more often than `heuristic` did while scoring a fraction of the marshalling points. **Agreement is not the objective**, and a rising agreement rate is not a better agent. The tool keeps its value as a localiser — it found the on-guard mispricing that five model changes and two gates had missed, and ruled out four hypotheses — but it is not a fitness function.

The one thing here that gated cleanly is the cycle guard: 0 unfinished games in 96, twice, against 32 of 96 before it existed.

## 0.99.0 — 2026-08-11

Automatic attacks corrected, and the AI measured against the humans who beat it

### Game Engine

- Site automatic-attacks no longer detain minion and balrog companies at shadow-holds and dark-holds. The attack was keyed so that companies of those alignments were treated as arriving at a hostile site, and a detainment attack cannot wound or kill — so an attack that should have been lethal was silently declawed. Keying now follows the company's alignment against the site's, not the site alone
- Goblin-gate's automatic-attack is no longer flagged as detainment, for the same root cause at a site whose own alignment made the mis-keying easy to miss
- Dragon "At Home" automatic-attacks perform the body check they were skipping, so a character defeated by one is resolved through the same path as any other strike rather than surviving unharmed
- Cram's untap-bearer granted action is reachable during the pre-assignment strike window. The action was computed only after strike assignment, which is exactly too late for the window the card exists to serve
- Balrog of Moria is offered for on-guard reveal at site entry; the reveal candidate was never generated, so an on-guard copy sat unplayable for the whole site phase

### Cards

- Arcane School (wh-103) is certified
- Wizard's Ring (tw-363) gains both of its missing rules: the +5 direct influence its card-database entry carries, and the on-play corruption check its printed text requires. The two were fixed on separate branches and both are now on the card — either alone would have left the other half unenforced
- Barrow-blade's corruption point is restored on Dagger of Westernesse

### Web Client

- Clicking Bow of Alatar to redirect a strike now works; the click handler resolved no action at all
- The "can only be played during combat" message no longer appears during live combat, where it was both wrong and actively misleading about why a card was refused

### AI / Simulation

- The plan layer is now live end to end: `resources` proposes, `travel` routes, and plans reach the ranking, with a plan's survival cost priced in. Gated against its own off-switch it wins 60.2% of games but **fails by 2 Elo** — reported as the null result it is, not as a win
- The cycle guard is restored, and doing so **invalidates the gate result it was meant to support** — recorded here rather than quietly re-run
- Site-deck flow diagnosed: H2 sits still, planning a move on 30% of turns against the heuristic's 43%. Three model errors are corrected on their own terms (a spurious penalty on every lateral move, a binary reach step now graded by distance, and a destination model blind to the site's own printed resource draws). None of them closes the gap; the arithmetic keeping the agent home is `regionCrossingCost`, a constant no gate has ever validated
- New `human-compare` replays recorded human games, recovers the move the human actually made by applying each candidate and hashing the result, and asks an agent what it would have done in the identical position. Over 8 games and 2642 attributed decisions, H2 agrees with the human 39.7% of the time against the heuristic's 35.4% — and `pass` is 42% of all human decisions, where agreement falls to 22.6%. The AI acts when humans do nothing
- AI-Heuristic's starting-item bearer choice respects discard and activation gates it was ignoring

### Infrastructure

- The two game-playing H2 core tests are given a budget they can meet. Each plays two full games and had 60 seconds to do it, which the work exceeds on any machine — so master and ten open pull requests were red at once, in whichever Node matrix job lost the race. Raised to five minutes. Worth remembering: vitest's `test(name, fn, timeout)` third argument overrides `--testTimeout`, so the failure reads as a hang no CLI flag can shift

## 0.98.0 — 2026-08-11

Elf-song lifts corruption, and the AI stops pacing in circles

### Game Engine

- The AI no longer loops forever splitting and re-merging a company. When a company splits, the engine records the reverse as `merge(newCompany -> oldCompany)`, but `computeLegalActions` offers both merge directions for any two companies at the same site and `isRegressive` only matched the exact stored direction — so the mirrored `merge(oldCompany -> newCompany)` read as fresh progress instead of the undo it was. A player (or AI) could split, move a character across, merge back via the unflagged direction and split again forever, with the planned destination alternating between two sites so the state never repeated. Reverses for `merge-companies` are now matched as an unordered pair of company IDs. Reported: AI-Modular stuck cycling split → plan-movement → move-to-company → merge in one organization phase (game msog03js-l8uj9s, seq ~765)

### Cards

- Elf-song (tw-223) is certified, adding two reusable DSL primitives. `offer-corruption-removal-at-site` (on self-enters-play) offers every character at a matching site — either player's — that bears a corruption card the one-time option to remove one, via a new `remove-corruption-offer` pending resolution, dispatched from a shared helper called by both `resolveLongEvent` and the generic permanent-event self-enters-play loop. `removal-protection` is a continuous, location-gated variant of the turn-scoped `protect-from-removal`: while the card is in play, a character at a matching site cannot be discarded or returned to hand for any reason. Folded into `isCharacterRemovalProtected`, it reaches every existing removal path (dice-check returns, CoE 3.47 influence overflow, body-check discards) with no per-path wiring, reproducing the CRF-22 ruling that Elf-song "will effectively stop influence attempts against characters"
- River (le-134) offers its ranger tap-to-cancel again. Its site-phase-do-nothing constraint encoded the ability as a `cancelWhen` field, a property no engine code reads, leaving affected companies locked into `pass` for the whole site phase. Its twin tw-84 already encodes the same rule correctly as a `sequence` of two add-constraint effects — the restriction plus a companion granted-action constraint — and le-134 now uses that shape. Reported: Gildor Inglorion, a ranger, could not be tapped to cancel (game msofql34-nfz3ai, seq 600-602)
- The minion printing of The Arkenstone (le-418) now carries the "Hoard item." wording every other hoard-keyword card has; the keyword itself was already correct. (The reported illegal play at Gondmaeglom is not a bug — a permanent Dragon automatic-attack makes a site contain a hoard per CoE glossary g.hoa.1.)

### Web Client

- Storing an item at a haven now asks for confirmation. The click handler fired `store-item` instantly, unlike the sibling self-discard and transfer branches that already gate on an explicit choice — and storing removes the item from play for the rest of the game, so a misclick lost it permanently. Reported: bug e05a8c55854c7e12 (game msofql34-nfz3ai, seq 774)
- The item-discard confirmation names what the discard buys. Clicking a self-discarding item's sole granted action showed a bare "Discard Cram?", ambiguous with more than one such item in play; it now reads "Discard Cram (Untap Bearer)?"
- The toolbar shows "Game X · Turn N · Phase" at all times, so a game can be identified for a bug report without opening the normally hidden debug view. Clicking it copies the text; auto-captured bug reports carry the same turn/phase info

### AI / Simulation

- New `scoring-loop` diagnostic reports the scoring chain as a funnel of offered-versus-taken per action type, separating "never offered" (a break upstream of the module owning the action) from "offered and declined" (a valuation bug, ranked by mean fractional rank). Offers are counted per decision rather than per candidate, and rank is fractional, since branching spans two orders of magnitude. The recorded baseline: `play-hero-resource` offered four times in six games — the acquisition modules are never asked, and heuristic scores 5.0 item MP a game against h2's 0.7
- Plan-layer scaffolding (spec `specs/2026-08-11-h2-plan-layer.md`, steps 0-1), inert: no module implements `proposePlans` yet. `core/plan` is the vocabulary — a plan is a commitment carrying a payoff in marginal TSD (never nominal MP, since CoE 10.3 step 4 caps a source at half the total) and a completion probability composed from existing services. `services/portfolio` is the commitment plus hysteresis: a committed plan is never dropped for being marginally out-ranked, which is what keeps the plan layer from reproducing h2's shape-change/undo alternation one level up. Both aggregation rules — bounded additive TSD (default) and rank-based voting — ship behind a constant, to be settled by the gate

## 0.97.0 — 2026-08-11

Excess strikes counted right, and the wounded finally heal

### Game Engine

- Assassin, Slayer and Nameless Thing no longer double their strikes under a global strikes boost. Rank upon Rank (dm-80) grants +1 strikes to Assassin (a Man creature), which inflated `strikesPerAttack` from 1 to 2 and multiplied the creature to 6 real strikes across its 3 attacks. Per CRF 22, "If an attack from Assassin is given more than one strike, each additional strike becomes an excess strike (-1 prowess modification) against the attacked character" — so for multi-attack "all strikes go to one target" creatures the totals now use the creature's *printed* strikes, and any boost overflow is tracked as the new `CombatState.excessStrikesPerAttack` and applied as `StrikeAssignment.excessStrikes` on each attack's single assignment
- Wounded allies heal at havens during the untap phase. The healing sweep in `performUntap()` only healed wounded (inverted) top-level characters (CoE 2.12/415); the ally branch of the untap mapping handled only tapped→untapped, leaving a wounded ally inverted forever no matter how long its company rested. CoE 2.V.2.2 treats allies as characters for healing purposes. Reported by Gamling: Gollum was wounded fighting a hazard creature and never healed across a full turn at The White Towers
- A follower is no longer discarded when its controller is removed by the CoE 3.47 end-of-organization overflow resolution. `freeOrDiscardFollowers()` checked whether the follower's mind fit under the current general-influence pool and discarded it outright if not, but CoE 2.II.2.2.3 defers the mind subtraction to the player's next organization phase regardless of GI room — the pattern already used in `combat-finalize.ts`, `combat-hazard-play.ts`, `combat-actions.ts`, `combat-strike.ts` and `reducer-organization.ts`. Reported: Balin (leader, mind 5) took his follower Bofur down with him instead of reverting Bofur to general influence
- Forewarned Is Forearmed no longer suppresses the attacks of the player who put it into play. `isReduceAttacksToOneInPlay()` scanned every player's `cardsInPlay`, so a hazard player holding their own copy (protecting their own companies elsewhere) had it reduce the multi-attack creatures and site auto-attacks *they* were playing against the opponent. The card is a defensive resource event; the check is now scoped to the defending player at both call sites
- Duplicate reveal (CoE 10.3.v) now sees unique characters, and the items and allies attached to them. `computeFinalScores` scanned only each player's `cardsInPlay`, but characters live in a separate `characters` dict — so a unique character like Gimli in play was invisible to the check, and an opponent holding a duplicate never took the -1

### Cards

- The Hunt (dm-143) is certified, implementing the new `named-creature-hunt` effect: the controller names a hazard creature the opponent has already revealed (`GameState.handRevealedInstances`) that still sits in their play deck or discard pile, forcing it to attack the bearer as a one-character company. Adds a `hunt-attack` attack source and `engine/hunt.ts` (candidate discovery, combat build, deck reshuffle on a play-deck find, post-attack tap), plus a `CombatState.spellsIneffective` flag enforced centrally — `cancelAttackActions` drops spell-keyword cancel options and the resolver skips spell-sourced creature-attack boosts. Reuses the `soloDefenderInstanceId` primitive proven by Burglary (td-103)
- Alert the Folk (td-97) is certified, extending `company-combat-boost` with two new fields: `when`, gating which attack the card may be played against (here, a Dragon or Drake attack that is not Eärcaraxë), and `costDiscard`, which computes the boost from cards the controller chooses to discard — the sum of the printed marshalling points of one or two factions playable in the four named regions. A new `costDiscardInstanceIds` on `PlayShortEventAction` carries the chosen cost cards
- Dragon-lore (td-108) is certified: play targeting taps an untapped sage and an untapped site with Information playable, and a new grant-action (cost: tap bearer + discard self), gated on `site.hasDragonAutoAttack` and `site.isTapped`, searches the play deck and discard pile for an item playable at the Dragon's lair. A new `unlockTappedSitePlay` flag on `enqueue-pending-fetch`/`fetch-to-deck` lets the fetched item be played at the already-tapped site, tracked by `SitePhaseState.tappedSiteItemUnlock` — the item-keyed sibling of Burglary's character-keyed `burglaryItemUnlock`
- Arrows Shorn of Ebony (td-99) is certified, extending the item `modify-attack` "current-strike" scope (previously tap-only and prowess-only, from Shield of Iron-bound Ash tw-327) with `cost: { discard: "self" }`, a per-strike `strikeCreatureBodyModifier` affecting only the one creature body check that strike triggers, and `cascadeDefeatOnSuccess` — once a strike carrying it is confirmed defeated, every other unresolved strike of the same attack auto-defeats via `CombatState.forcedStrikeDefeat` set mid-combat (previously only set at combat initiation, by Liquid Fire wh-52)
- Galva (tw-154) is certified: +2 direct influence against Men of Dorwinion, +6 prowess against Nazgûl and Ringwraiths, and enemy body halved (rounded up) against them. Reuses the `stat-modifier`/`enemy-modifier` pattern already certified on Peath (tw-176), Vôteli (tw-185) and Vygavril (tw-186) — no new engine support

### Web Client

- The combat situation banner says which card isolated a multi-attack. Gamling's Assassin reduced to a single uncancelable attack by an opponent's Forewarned Is Forearmed read exactly like a normal single-strike attack, and the card itself is invisible during combat because `renderCombatView` replaces the board entirely. The banner now carries an "(Isolated by \<name\> — cannot be canceled)" marker, following the existing Detainment marker

## 0.96.0 — 2026-08-10

Cards find their play windows, and every button names its target

### Cards

- Hidden Haven (wh-75) is playable during any phase, not just the site phase. Its card text carries no timing clause ("Playable on a non-Dragon's lair Ruins & Lairs…"), so rule 2.1.1 puts it in the same "any phase" family as Return of the King, Fireworks and Hall of Fire — but the site-play-target branch had no bucket matching its bare `wizardhaven-conversion` shape, so it fell through to the generic fallback that restricts site-targeting permanent events to the site phase. Reported from a Fallen-wizard company that had stayed at an eligible Ruins & Lairs into its organization phase
- Thrall of the Voice (wh-82) and Open to the Summons (wh-46) can no longer be played as bare permanent events. Both are recruitment vehicles — "Instead of a normal character… you may bring into play one character… Place this card with the character" — and the engine already models that as a `play-character` carrying `viaRecruitmentInstanceId`, but nothing stopped the generic standalone-permanent-event path from also offering them. Playing one that way put it into play unattached and spent the card for nothing. `recruitment-vehicle` now joins `play-with-stored-card` and `convert-creature-to-ally` in that path's exclusion list
- Jewel of Beleriand (as-70) is certified: a hoard item with a tap-and-roll ability that untaps its bearer on a result greater than 6, and a per-character duplication limit. Both clauses reuse existing primitives — the `roll-then-apply` grant dispatcher proven by The Ring Leaves Its Mark (le-223) and Magical Harp (td-130), and the `duplication-limit` scope from Horn of Anor (tw-259)
- Black-hide Shield (le-300) is certified after gaining the `stat-modifier` its text calls for: +1 body capped at 9, the same primitive and cap that Shield of Iron-bound Ash (tw-327) and Adamant Helmet (td-96) already use for an identical clause

### Web Client

- The Forge-master (wh-117) labels each of its organization-phase forge entries with the item and the recipient. The engine emits one action per (item, recipient) pair, but the menu builder only disambiguated same-`actionId` entries by the *acting* character — and for Forge-master every entry shares one actor, so the menu rendered a row of identical "Forge-Place-Item" buttons with no way to tell what any of them would do. Log and text-client action descriptions gained the same disambiguation
- A Strident Spawn (wh-61) can be activated from the board. Its "take one Half-orc character from your discard pile to your hand" ability was offered by the engine as a legal action, but the cards-in-play row had no click handler for `activate-org-fetch` at all — every sibling in-play activation had one — so the permanent rendered as an unclickable image and the ability was reachable only from the debug panel. `ActivateOrgFetchAction` is now re-exported from `@meccg/shared` as well
- The debug state dump shows the game ID. `PlayerView` had no `gameId` field, so the ID reached the browser only through the separate `assigned` WS message and never appeared in the shared text formatter — making it awkward to copy an ID for a bug report while working from the dump

## 0.95.0 — 2026-08-10

Ringwraiths ride alone, and the deeps attack in order

### Cards

- Angmarim (as-58) is certified: playable at Carn Dûm, influence check greater than 11, with the Standard Modifications (Wizards -5, Men +1). Its "(Muster has no effect on this attempt)" clause needed a new `block-influence-boost` DSL effect — a self-restriction living on the faction card itself, distinct from the region-scoped `faction-influence-restriction` environment that Mordor in Arms (dm-72) puts into play
- Noldo-lantern (dm-175) is certified: playable at any Under-deeps site, +2 to the bearer's under-deeps movement roll, and a tap ability giving -2 prowess and -1 strike (minimum one) to Undead, Nazgûl, Orc or Troll attacks on the bearer's company. It extends the Dwarven Light-stone (dm-168) pattern by combining the already-independent prowess and strike modifiers on a single `modify-attack`
- Dunlendings (tw-211) and Hillmen (tw-257) are certified, both porting the established faction pattern proven by Rangers of the North (tw-311) and Lossoth (tw-268): a home site, an influence number, and race-gated check modifiers
- Burglary (td-103) is no longer offered as a plain short-event after its declare-burglary window has closed. Its only effect resolves through the dedicated `declare-burglary` action during the site phase's automatic-attacks step, but the generic resource short-event enumerators didn't know that and kept offering it — so playing it later (e.g. during a combat's pre-assignment window) discarded the card for zero effect and the company still had to face the attack
- Fireworks (dm-130) offers every eligible untapped sage as a target instead of silently picking the first. The "any phase" fast path used a `find` rather than enumerating candidates, so a company with three untapped sages produced exactly one legal action
- World Gnawed by the Nameless (as-110) is no longer playable during the Organization phase. It grants an extra movement/hazard phase, and cards of that kind have their real play window enforced separately during the M/H phase — but the Organization-phase short-event enumerator was missing the exclusion its Long-event-phase sibling already had, so the card fell through to a no-op play. Forced March (le-185), Bridge (tw-202) and Leg It Double Quick (le-202) were exposed the same way

### Game Engine

- Automatic-attacks at Under-deeps sites resolve in the order printed on the site card. Sites carrying both a printed attack and a "(2nd) Opponent may play … from his hand" dynamic attack — The Under-leas, The Iron-deeps, The Gem-deeps, The Under-vaults and a dozen more across the DM/AS/BA printings — routed straight to the hand-played attack and never came back to it afterwards, so the dynamic attack was reachable only *before* the printed one. Sites with only a dynamic attack, such as Framsburg (td-175), are unaffected
- A company containing a Ringwraith and non-Ringwraith characters may not move at all, including haven-to-haven starter movement. Such a company is legal only *at* a Darkhaven (rule 3.07), and per a Council of Elrond rules ruling it is "at" neither endpoint while travelling. The engine enforced the composition rule on Organization-phase joins and on the end-of-phase forced combine, but never when an already-legal company actually set out
- The `cancel-attacks` site rule (Dol Guldur, Minas Morgul, Carn Dûm, The White Towers, Moria, The Under-gates) no longer blocks hazard plays against a company that is merely *moving toward* such a site. Per rule 2.IV.5 a company is "at" neither its origin nor its destination from the moment its new site is revealed until its site phase, and each of these sites only cancels attacks against a company "at this site" — so a company travelling between two of them was wrongly immune to every hazard for the whole trip
- Corruption checks forced at the end of the untap phase — Lure of the Senses (tw-60/le-124) and every other card using the `on-event: untap-phase-end` → `force-check: corruption` pattern — now allow tapping company-mates in support (rule 7.1.1). Every other corruption-check enqueue site in the engine already passed the flag; this one omitted it, so the check could not be supported at all
- The Under-deeps extra-item allowance (rule 2.V.5.1, "any one additional item that is playable at the site") accepts items that qualify through their own `item-play-site` restriction rather than through a subtype the site's card text lists. Dwarven Light-stone (dm-168) and Aiglos (dm-166) are playable at any Under-deeps site by their own text, but the bonus check tested only the printed `playableResources` list and rejected them with "site is already tapped"

### Web Client

- Site-bound permanent events show which site they belong to once their company has moved on. Cards like No Strangers at this Time (as-51) render beneath their bound site while a company stands there, but fall into the flat cards-in-play row with no context afterwards; they now carry a site-name badge, and the hover preview gains a "Bound to" line
- A "Stop Existing Game" button in the lobby kills a player's own lingering game server on demand. Previously a crashed tab or dropped connection left every "Play vs X" action rejected with "You are already in a game" until the 60-second idle-exit grace period expired, with nothing to click

### AI

- The heuristic AI no longer plays Dodge (tw-209) on an already-tapped character. Dodge's only benefit is that the character does not tap against a strike, which is worthless once it is tapped — leaving only the -1 body penalty on any resulting body check. The evaluator zeroed the score for already-*wounded* characters but had no equivalent check for tapped ones

## 0.94.0 — 2026-08-10

Seven field reports, seven fixes

### Cards

- Lossadan Cairn (tw-409) accepts greater Palantíri again. Both its playable-resource list and its `deny-item` site rule gated on item subtype `special` instead of `greater`, so Palantír of Amon Sûl (tw-296) was rejected outright while unrelated `special`-subtype items slipped through. The LE printing of the same site (le-388) already had the correct gate
- Minion Haradrim (as-63) and minion Wain-easterlings (as-66) now render with their own artwork instead of the hero printings' (as-59/as-60). Both pointed at the hero image filenames; the remaster repo serves the minion printings as `Haradrim2.jpg` and `Waineasterlings2.jpg`, matching the `2`-suffix convention already used by the Angmarim and Petty-dwarves hero/minion pairs in the same set

### Game Engine

- Characters whose homesite reads "Any Dark-hold" — such as Ill-favoured Fellow (wh-5) — can now be played at printed Dark-hold sites like Barad-dûr (le-352). The homesite matcher deliberately excluded Dark-hold on the assumption it was already covered by the Darkhaven path, but Darkhaven is a distinct concept (a minion *haven*), so any Dark-hold site that isn't also a haven was never offered. The Balrog-specific remap of "Any Dark-hold" to non-Dark-hold Under-deeps sites (rule 2.II.2.2.B1) still takes precedence

### Web Client

- Corpse-candle (tw-23/le-67) pre-defense corruption checks stay usable. Because combat enters `assign-strikes` before those per-character checks resolve, the client switched to the combat arena — which has no rendering for corruption checks — hiding the banner naming whose roll was pending, the tap-in-support buttons (CoE 7.1.1), and reactive plays like A Friend or Three. The company view now stays up until the pending checks resolve
- Region icons in the opponent-turn movement path readout are read from each region's own card rather than by zipping the region-name list against the site-path leg list. For starter haven-to-haven movement those two arrays are not index-parallel, so Anfalas (wilderness) was drawn with a border-land icon purely by array position

### AI

- The heuristic AI plays Ready to His Will (le-220). `convert-creature-to-ally` was missing from the combat action routing set, so it fell through to evaluators that never scored it and took the flat default weight of 1 — well under `assign-strike` — meaning the AI always fought an eligible creature instead of converting it into an ally

## 0.93.0 — 2026-08-09

Shelob stirs, and the Palantír looks upon the enemy's hand

### Cards

- Shelob (tw-86) is certified: keyed as a creature to any site in Imlad Morgul or Gorgoroth, playable as a permanent-event while Doors of Night is in play, and — new — able to convert from that permanent-event state into a full creature attack that still receives her own +1 prowess/+1 strikes bonus against Spiders and Animals
- Palantír of Amon Sûl (tw-296) is certified in full, not just its discard-on-move clause: 5 marshalling points when stored in a Haven, tap to look at your opponent's entire hand, and tap to borrow the abilities of Palantír of Annúminas or Palantír of Elostirion while either is in play (search for a "Sage only" card; remove a corruption card from an Elf or Wizard)
- Fair Sailing (tw-232) is certified: played at the end of the organization phase on a moving company, it lowers that company's hazard limit by one per Coastal Sea region in its site path, floored at two. The mechanic generalizes to its Fair Travels siblings (tw-233/235/237)
- Carambor (le-5) is certified: may tap at the end of his company's movement/hazard phase to move to one additional site, restricted to destinations whose site path contains at least one Wilderness
- Clouds (tw-22) is certified: +2 prowess to each hazard creature while Doors of Night is in play — and, unlike Sun (tw-335), correctly leaves site automatic-attacks and agent attacks alone
- Morgul-rats (td-49) is certified: 15-strike Animal keyed to Shadow-holds and Dark-holds, playable only if a character in the target company is wounded or Doors of Night is in play
- Awaken Denizens (le-104), Wake of War (le-148), Haradrim (as-59) and Lossoth (tw-268) are certified, porting mechanics already proven by their sibling printings
- A Strident Spawn (wh-61) and Saruman's Machinery (wh-120) are worth 1 marshalling point each, not 0 — both were stale data entries contradicting the card faces and the card database

### Game Engine

- The Great Hunt (wh-91) keeps **every** face-up discard visible, not just the top card of the pile. A card discarded face-up no longer becomes obscured again as soon as another card lands on top of it (Pallando's genuinely top-card-only ruling is unchanged)
- Skills granted by items are now visible to other borne items' stat modifiers: Saruman bearing both Swordmaster (granting Warrior) and Mechanical Bow (+2 prowess to Warriors) gets the bonus, where the granted skill was previously invisible to effective-stat resolution

### AI

- The heuristic AI scores region-movement paths by border-land exposure instead of picking uniformly among equal-length options, so it no longer declares a gratuitous border-land detour when an all-wilderness route of the same length exists
- Challenge decks (D) Bargain between Friends and (M) It's magic! are approved as AI opponent decks

### Infrastructure

- Fixed flaky CI timeouts in the full-game feature tests, the simulator and h2 agent tests, and the cycle-guard replay test

## 0.92.0 — 2026-08-09

Hounds guard their masters, and the Hunt strikes true

### Cards

- Grey Embassy (wh-100) is playable while Gandalf is not yet in play — the card required a Gandalf target to be played at all, contradicting its own "if he is in play" wording and CoE 5.F1 (same fix already applied to its sibling, Give Welcome to the Unexpected)
- Mistress Lobelia (dm-178) may tap to fetch an item, ally, or faction during any phase, not just the organization phase — her text carries no phase restriction (CoE 9.1.3 / 2.1.1)
- Noble Hound (dm-179) must be assigned a strike before its controlling character even when the *attacker* assigns strikes (automatic-attacks and Step 3 of strike assignment) — its "in all cases" wording takes precedence regardless of who is assigning (CoE 3.ii.3)
- The Great Hunt (wh-91) now counts "each character faces one strike" creatures correctly: a revealed Watcher in the Water faces the whole company, instead of striking only as many times as its printed strike value

### Game Engine

- Becoming a follower checks the character's *effective* mind rather than its printed mind, so a hazard-boosted character (e.g. Kíli under So You've Come Back) can no longer be recruited past the controller's direct influence

### Web Client

- Granted-action responses such as Tom Bombadil's tap-to-cancel are surfaced as buttons in the chain-of-effects panel, next to "Pass Priority" — the panel previously covered the board thumbnails that were the only way to activate them

### AI

- The heuristic AI no longer picks corruption-hazard-event targets at random: it scores candidates by existing corruption and carried value, so *Alone and Unadvised* lands on the corruptible key character rather than a throwaway follower

## 0.91.0 — 2026-08-09

The Great Hunt reveals, and destinations stay secret

### Cards

- The Great Hunt (wh-91) reveals the opponent's discards face-up, as its text requires — the passive reveal was missing, leaving the discard pile fully hidden
- Hidden Haven (wh-75) and other site-type overrides allow storing items: store-item now checks the site's effective type instead of its printed type

### Game Engine

- Plan-movement no longer leaks the identity of a destination site that had been public earlier in the game (e.g. a Wizardhaven that cycled back into the location deck) — the destination stays secret until revealed in the Movement/Hazard phase
- Plan-movement no longer drops an in-play sibling's site when a same-named site remains in the deck: site candidates are keyed by definition id rather than display name, so two printings sharing a name (hero and Wizardhaven "The White Towers") no longer clobber each other

### Web Client

- The attacking creature's card image is shown for creatures revealed and attacking via The Great Hunt, so the defender can see and target it

## 0.90.0 — 2026-08-08

Technology items, stored marshalling points, and clickable allies

### Cards

- Mechanical Bow (wh-53) is recognized as a technology item — the `technology` keyword is now spelled lowercase everywhere, matching the rest of the keyword vocabulary
- Man of Skill (wh-119) applies its marshalling-point override to permanent-events that have already been stored, not just those still in play
- Huntsman's Garb (wh-92) and similar fetch effects are offered during the end-of-turn signal-end, not skipped
- Crown of Flowers (dm-164) no longer offers site-restricted resource events when no company sits at a qualifying site
- Rebel-talk (le-132) defers its company restructuring to the owner's organization phase instead of applying it immediately
- Control-restriction costs pick the lowest-cost attached card instead of whichever was attached first (wh-84)

### Web Client

- In-play allies (e.g. Tom Bombadil) are clickable for the actions they grant
- The Lure of Nature corruption check no longer leaves the all-companies overview stuck
- Character lines show effective mind rather than printed mind

### AI

- The heuristic AI no longer plays Dodge on an already-wounded character

## 0.89.0 — 2026-08-08

Alatar's haven-join hardened and Earth-eater certified

### Cards

- Certified Earth-eater (wh-67)
- Man of Skill (wh-119) no longer misses character-borne permanent-events when applying its override
- Give Welcome to the Unexpected (wh-99) is playable before Gandalf enters play
- Guarded Haven (wh-74) gained its missing printed misc marshalling point
- Covetous Thoughts (le-107) end-of-turn corruption checks offer the tap-in-support option

### Game Engine

- Alatar's haven-join is permanent: he stays in the company he joined instead of being returned to the haven once combat ends
- Haven-join effects no longer trigger for a company that completed its own move this movement/hazard phase (CRF 22, Movement/Hazard Annotation 25)
- Alatar's forced strike is honoured when the attacker chooses defenders (Assassin)
- An attack can no longer be canceled out from under a pending forced strike
- Detainment strikes no longer heal already-wounded characters

### Web Client

- The combat view no longer reports tied, survived, canceled, or absorbed strikes as eliminations

### AI

- The heuristic AI discounts plan-movement for tapped characters that would walk into a fresh site attack

## 0.88.0 — 2026-08-07

Prisoner spells, Wild Horses, and company-view polish

### Cards

- Certified Spells of the Barrow-wights (dm-90): prisoners discard their rings on capture, and a recurring untap-phase body check can eliminate an unrescued prisoner
- Certified Wild Horses (wh-39): home-site-region standard modification (+3 for Men of the horse lands) and tap-to-grant a company +1 region of movement

### Game Engine

- Fallen-wizard Stage cards are no longer swept by the CoE 2.2.F1 elimination gate before the avatar is even played (Saruman's Machinery)
- Call of Home excludes Fallen-wizard avatars per CoE glossary g.wiz.F1
- Army of the Dead is playable after Paths of the Dead the same turn
- Hall of Fire is offered during the organization phase; Promptings of Wisdom (wh-34) no longer is outside it
- Wizard's Ring is playable at a Haven
- Site-scope duplication limits count copies already declared in the current chain
- Free Council corruption checks include company-size DSL modifiers
- William/Bert/Tom item discard no longer sweeps up attached permanent events
- Regiment of Black Crows gained its missing mind field, unblocking the An Untimely Brood grant
- A stale, never-started save is discarded instead of resurrecting the wrong decks
- Legal-action text distinguishes between play-option choices

### Web Client

- Opponent companies can be focused from the all-companies overview
- The all-companies overview is restored after combat ends mid-opponent-turn
- Merge-companies is reachable from the focused single-company view
- Hand-card clicks use the live focused-company site after board navigation
- The hand-arc catch zone no longer blocks combat-arena clicks

### AI

- Heuristic AI no longer overweights hazard creatures with multiple keying variants

### Infrastructure

- CI actions bumped (checkout and setup-node v4 → v7), fixing the Node.js 20 deprecation warning
- Deck S uses hero-site printings instead of minion-site cards

## 0.87.0 — 2026-08-06

Corruption-check support and Fallen-wizard targeting fixes

### Game Engine

- Company mates can tap in support of discard-in-play corruption checks (Marvels Told, CoE 7.1.1) and end-of-movement corruption checks (Lure of Nature)
- Resource short-events like A Friend or Three resolve properly during Free Council corruption checks instead of being discarded unresolved
- Fallen-wizard avatars are no longer targetable by hazards that filter for Wizards only; the `$in` condition operator now matches array-valued context (and Fool's Bane works again)
- Fireworks (dm-130) is playable during any phase, not just the site phase
- Site-restricted permanent events are playable before a moved company reaches its site phase
- Hazard timing window respected for companies moving while at a site
- Site-lock cards keep sibling permanent events alive instead of sweeping them as orphans

### Web Client

- Company navigation arrows show again when focused on your own company during the opponent's turn

## 0.86.0 — 2026-08-06

Fixes

### Cards

- Certified News of Doom (le-127) and In the Heart of his Realm (dm-67)

### Game Engine

- Gandalf's untap-self granted action is no longer blocked while a sideboard access is being resolved
- Corruption-card removal actions remain available during the sideboard fetch sub-flow
- Forced March's extra move now respects the Ringwraith Darkhaven/mode movement gate
- Wake of War and Voices of Malice can be discarded to boost strikes before strike assignment
- A drafted Stage resource set aside to hand at draft finalization keeps contributing its stage points until played

### Web Client

- Neeker-breekers' "need" display shows mind instead of prowess
- Character-action tooltip menus are clamped into the viewport
- The "Remove <character>" button no longer lingers after an influence-overflow discard

## 0.85.0 — 2026-08-05

Fixes

### Cards

- Barrow-blade (dm-119) regained its missing item marshalling points
- Girdle of Radagast (wh-110) regained its missing marshalling point
- Lesser Ring (tw-266) regained its missing corruption point
- Promptings of Wisdom (wh-34) now yields its corruption points
- Dwarven Light-stone is playable at Deep Mines again

### Game Engine

- Failed faction influence attempts no longer tap the site
- Company mates can again tap in support of on-play corruption checks (Andúril)
- Untap-on-play events no longer clear a character's wounded status
- Special-subtype items (e.g. Palantíri) can be stored at Havens again
- Align Palantír is no longer salvageable when its bearer is eliminated
- A tapped site no longer reverts to untapped when handed off mid-turn to an inbound sibling company
- Ringwraith companies can no longer plan or declare Region Movement
- Fell Rider and Black Rider are restricted to the organization phase (both the Ringwraith-company timing and the early site-phase steps)
- Fellowship (tw-240) is no longer playable outside the organization phase
- Dwar the Ringwraith's tap ability is no longer restricted to the organization phase
- Bade to Rule is playable before the movement/hazard company selection
- A Chance Meeting no longer discards with no effect during end-of-turn
- Records Unread's untap-site option is offered during the site phase
- A surplus Thrall of the Voice is no longer force-attached to a character that did not need its gate — it stays in hand as a recruitment vehicle
- A Fallen-wizard is no longer auto-stopped mid-draft with Stage resources stranded in the pool
- An unassigned mandatory Stage resource is no longer discarded when passing during the item draft
- The initial hand draw no longer overwrites Stage resources deferred to hand during draft finalization
- The opponent's hand view no longer leaks card identity after an influence-overflow return

### Web Client

- The combat view is no longer hidden behind the opponent-turn overview during hazard strikes
- A confirmation is asked before an item's self-discarding granted action fires
- Inactive companies are dimmed during the Free Council too
- The merge-companies targeting mode no longer switches to the all-companies view
- The arrange-deck-top pile browser stays open across picks

## 0.84.0 — 2026-08-05

Fixes

### Cards

- Certified Govern the Storms (wh-45), Sojourn in Shadows (wh-49) and Crept Along Carefully (ba-29)
- An Untimely Brood (wh-62) regained its missing marshalling point
- Blasting Fire (wh-51) regained its missing corruption points

### Game Engine

- Site-type overrides (Rebuild the Town) now replace the site's type for hazard creature keying instead of stacking additively, and keying resolution trusts the moving company's captured site type
- Fell Rider and Black Rider are again restricted to the Ringwraith's own company
- Creatures with mixed-type keying boxes (Rain-drake style) no longer offer a spurious region-type keying option
- Detainment is no longer falsely applied when a creature keys to Ruins & Lairs via a non-dark alternative
- Crown of Flowers no longer lets site-restricted allies and factions bypass their playable-at requirements
- Incite Defenders' duplicate attack keeps the each-character-faces-one-strike rule
- Combat-only short-events (Flatter a Foe) are no longer offered outside combat
- The Fellowship is discarded when its bearer's company loses a character in combat
- A Ringwraith mode card can no longer let the company hop between non-Darkhaven sites indefinitely
- Company-versus-company combat no longer loops forever when a strike is survived
- Bounty of the Hoard is no longer playable at non-hoard sites
- Return of the King is playable with correct any-phase timing instead of only during the site phase
- Permanent events are accepted during the site-phase select-company and enter-or-skip steps

### Web Client

- Clicks on opponent-company characters targeted by hazards are no longer ignored (both overview and grid view)
- A character is no longer rendered in two companies at once after a company split (Seized by Terror)
- Forced March's extra-move offer now shows clickable destination buttons
- The Fetch from Sideboard modal regained its hover card preview
- Non-active companies are dimmed again during the Site phase

### AI

- The heuristic AI no longer discards its own hazard-events with Marvels Told

### Infrastructure

- The replay round-trip CI test now gets the same timeout budget as other game-playing tests

## 0.83.0 — 2026-08-04

Rules bug-fix sweep and heuristic AI discipline

### Cards

- Certified Great Secrets Buried There (dm-63)

### Game Engine

- Bade to Rule (le-167) gained its alternative untargeted play mode and is playable with no Ringwraith in play
- Sudden Call (both resource and hazard versions) no longer ends the turn immediately
- Ready to His Will is no longer offered as a free site-phase play
- Return of the King can be played before entering the site
- Army of the Dead (tw-193) only lets Aragorn II influence the faction
- Covetous Thoughts no longer counts Stage resources as items
- Black Arrow no longer blocks real weapons from applying their prowess bonus
- Strike rerolls (Swift Strokes) no longer always tap the defender
- Fireworks' skip-next-untap can no longer be bypassed by non-phase untap effects, and the constraint no longer leaks to the other player
- Home-site-only characters can no longer be recruited elsewhere via A Chance Meeting, and comma-separated home-site lists now match correctly
- A character can now be played under general influence past the GI limit, resolving the overflow afterwards
- Character-targeted Stage resources drafted at setup now defer their placement to player choice
- No Strangers at this Time (as-51) keeps its faction-played condition across site-phase visits
- Minion-side Dragon-lair sites regained their missing hoard keyword
- Deck-exhaustion discards are no longer stranded outside the reshuffled play deck
- Agent hazards no longer disappear from their owner's board on the opponent's turn
- Saruman's spell-fetch granted action no longer leaks into the organization phase
- The cancel-by-tap window reopens between a multi-attack creature's strikes
- Ahunt-attack long-events now trigger immediately when played mid-movement
- The Secret Book untaps its site correctly during the site phase, and deck imports no longer mix up hero/minion faction versions

### AI

- The heuristic AI no longer discards the opponent's corruption cards for free
- The heuristic AI never voluntarily discards its own characters during organization
- On-guard placement is no longer over-weighted by per-card weight duplication
- The heuristic AI plays Doors of Night before An Unexpected Outpost

### Web Client

- Wounded allies are rendered visually wounded in the company view
- Remove buttons are shown for influence-overflow discard resolutions

### Infrastructure

- Lobby: MC-AI narrows to 4 candidates; Real-AI remains marked experimental
- CI stability: the replay round-trip test gets a proper timeout budget, and play-permanent-event is accepted during site-phase select-company

## 0.82.0 — 2026-08-03

Fallen-wizard draft fixes and item-handling repairs

### Cards

- Certified Herb-lore (dm-136), Gamling the Old (tw-155), Pass the Doors of Dol Guldur (dm-154) and Burglary (td-103)

### Game Engine

- Stored items no longer lose their marshalling points
- Item transfers back to any earlier bearer are flagged as regressive, ending an infinite Cram transfer-item loop
- Character-targeting Stage resources now attach to their target instead of entering play unattached at draft
- The Fallen-wizard draft no longer allows stopping while a Stage resource is still legal to pick
- Granted-action activation is routed in every site step

### AI

- The heuristic AI no longer skips haven routing when only some wounded characters can heal in place

### Web Client

- Tutorial step texts clarified and button references matched to the real UI labels

### Infrastructure

- Duplicate game-server launches for the same player are prevented
- Lobby dev mode restarts on shared/src changes via nodemon

## 0.81.0 — 2026-08-02

Five card certifications and missing-choice UI fixes

### Cards

- Certified Durin's Bane (dm-107), Darkness Under Tree (le-108), A Lie in Your Eyes (as-23), The Nazgûl are Abroad (tw-96) and Worn and Famished (td-89)

### Game Engine

- Resource permanent-events are now offered and routed correctly during the end-of-turn phase
- Characters can tap in support during Corpse-candle's forced corruption checks
- Cards being arranged on top of a deck are no longer hidden from the player choosing their order

### Web Client

- The Rule 9.21 ring-play offer (play or skip a tested ring) now shows its buttons
- The Revealed to all Watchers deck-ordering choice is now presented in the UI
- The current site card is clickable for the Great-road haven-return
- Side cards in large hands are clickable again after the hover catch-zone was lost

## 0.80.0 — 2026-08-02

New card certifications and gameplay fixes

### Cards

- Certified Far-sight (tw-238), Elven Cloak (tw-225), Riddling Talk (td-148) and Praise to Elbereth (tw-305)

### Game Engine

- Barrow-blade is no longer playable without a Dagger during the movement/hazard phase
- Resource permanent-events can now be played during the long-event phase
- Reroll strike-modifier cards no longer force tap-to-fight
- The active player is now synced when Free Council corruption checks switch players

### Web Client

- Widened the gap between stacked action buttons in the visual panel
- Fixed invisible sideboard/discard piles during a fetch-from-pile offer
- Fixed the on-guard card discard-target click for Withdrawn to Mordor
- Aware of their Ways discard-removal choice is now offered in the UI

### Infrastructure

- Fixed lobby server test mocks for the missing `toDirName` player-store export

## 0.79.0 — 2026-08-02

Goblin-town hordes and safer discards

### Cards

- Certified Orc-raiders (tw-75), Orc-warriors (tw-77), Wolf-riders (td-86), The Great Goblin (tw-95) and Hobgoblins (td-30)
- Certified Pledge of Conduct (td-144) and Lapse of Will (tw-264)

### Web Client

- Hand-card discards are now confirmed via a tooltip menu instead of dispatching instantly

### Infrastructure

- The `/release` title is now optional; nightly releases write their own headline
- Fixed lobby server test mocks for the mail store's unread counter

## 0.78.0 — 2026-08-02

Nightly Build

### Web Client

- Pass/continue button labels now name the step being skipped
- Admin: added a Send Mail to All button; unread mail badge is now seeded on connect
- Admin requests: rows are clickable and detail-page actions are labeled

### Cards

- Certified Healing Herbs (tw-255) and Dreams of Lore (tw-210)
- Fixed Glove of Radagast not being draftable as a Fallen-wizard Stage resource, and marked all draftable Stage resources with starting-item

## 0.77.0 — 2026-08-02

Nightly Build

### Game Engine

- Gated character discards behind the once-per-turn play/discard slot (rule 2.II.2)
- Fixed orphan-sweep exemption wrongly covering site-bound Invade Their Domain, and move-to-MP-pile cards being orphan-swept
- Fixed missing minion general-influence bonus in muster and call-of-home rolls
- Fixed the hazard player being offered a pass at end-of-turn signal-end with no store window open
- Fixed the non-active player being forced to store items during end-of-turn signal-end
- No-tap corruption removal is now withheld after a tap attempt the same turn
- Fixed an arriving company not inheriting its sibling company's tapped site status

### Web Client

- Added missing UI for The Great Hunt's play-deck/discard choice
- Added missing UI for choosing between Wizard's Test's two gold-ring rolls

### AI

- Heuristic AI now weighs automatic-attack risk before entering a site
- Fixed heuristic AI wasting Great Ship on landlocked companies

### Cards

- Certified Dark Numbers (dm-123), Three Golden Hairs (td-157), Dwarven Ring of Durin's Tribe (tw-216), Orc Stealth (le-217), and Woses of the Drúadan Forest (tw-370)
- Fixed The Balrog (as-71) missing its Under-gates playable-at entry

### Infrastructure

- Game autosave is now kept current after every action, not just on disconnect

## 0.76.0 — 2026-08-01

Nightly Build

### Game Engine

- Fixed A Chance Meeting / We Have Come to Kill being offered as a no-op play when no valid target exists

### Web Client

- Fixed missing Roll button for Seized by Terror pending resolution

### Cards

- Certified Here Is a Snake! (dm-137) and Whole Villages Roused (wh-31)

## 0.75.0 — 2026-08-01

Nightly Build

### Game Engine

- Fixed Alatar (and other compound-homesite characters) being unable to be revealed
- Fixed River's cancel-river action being rejected during the movement/hazard reset-hand step
- Fixed game-scope duplication limit missing copies pending on the chain of effects
- Characters can now tap in support during item-transfer corruption checks
- Fixed Liquid Fire (wh-52) rejected as not playable at a tapped site
- Fixed Were-worm (td-80) so the attacker chooses the defending characters
- Fixed Creature of an Older World (as-73) never being playable

### Web Client

- Added board UI for event-maintenance upkeep
- Fixed missing Roll button for Gandalf's gold-ring test
- Fixed on-guard-only hand cards rendering indistinguishable from dead cards

### Cards

- Certified Were-worm (td-80) and Blow Turned (le-171)
- Fixed Orc Chieftain (le-32) missing the "leader" keyword

## 0.74.0 — 2026-08-01

Nightly Build

### Game Engine

- Fixed Were-worm (td-80) not forcing an item discard when it wounds a character
- Fixed Winged Fire-drake (td-84) so the attacker chooses the defending characters
- Fixed merging companies when different instances of the same haven site are in play

### Web Client

- Fixed character self-granted actions being invisible on the board

### AI / Simulation

- AI now plays boost hazard events before the creatures they improve, and values them by the full plan instead of the marginal sliver
- Sim gate scheduler reuses the pairing it has already paid for

### Cards

- Certified Liquid Fire (wh-52), Men of Lamedon (tw-279), Block (tw-199), Wizard's Flame (tw-361) and Awaken Denizens (tw-9)
- Certified Vygavril (tw-186), Orc Chieftain (le-32) and Landroval (le-81)

## 0.73.0 — 2026-07-31

Nightly Build

### Game Engine

- Fixed Gandalf being unable to tap to test a gold ring during the untap phase
- Engine now survives a company being eliminated during order-effects resolution

### Web Client

- Moved the Pass Priority button into the chain-of-effects panel, while keeping the bottom-right Pass Priority button alongside it

### Cards

- Certified Many Sorrows Befall (td-46)

## 0.72.0 — 2026-07-31

Nightly Build

### Cards

- Certified dragons Itangast (td-36) and Agburanar (tw-3), and Daelomin (tw-26) with site-name keying
- Certified Favor of the Valar (tw-239) with a new new-hand DSL effect
- Certified The Arkenstone (tw-341) and Emerald of the Mariner (td-113)
- Certified Quickbeam (tw-308), the alternate-art printing of tw-307

## 0.71.0 — 2026-07-31

Tutorial Draft Phase

### Guided Tutorial

- Tutorial script: finer-grained steps, a rewritten battle lesson, rules fixes, and an aftermath step after the corruption check
- Tutorial browser UI: richer Mentor bubbles, inline card/token rendering, and better combat visibility
- Tutorial panel detached from the board flow into a left-docked fixed overlay
- Dramatic Mentor beats now wait behind a continue gate, with uniform one-second pacing
- Game session: paced Mentor message pump, tutorial save/load support, and a cursor in the game log
- Removed unused Lórien from the tutorial hero site deck

### Game Engine

- Fixed Flatter a Foe not asking which character makes the influence check
- Fixed The Dwarves Are upon You! being playable outside combat
- Gandalf can now test a gold ring during any phase, not just organization
- Fixed play-character joining the wrong company when two companies share a site

### Lobby & Web Client

- General influence is now shown as a ledger: pool first, per-character costs, free GI last
- Corruption-point badges are now shown on starting items during setup
- Added delete and renew buttons to the admin request detail view
- Fixed a duplicate rejoin-game launching two game-server processes
- Game-server message-handler exceptions are now logged instead of reported as "Invalid message format"

### AI & Simulation

- The modular AI never yields company-shape decisions to the fallback, and its `>` divergence numbers were corrected
- Modules can now yield to a fallback agent that can actually search

### Infrastructure

- Rebuilt the dev loop: watches the real import graph and reloads reliably
- Dev runtime resolves @meccg/shared from source instead of dist, eliminating stale-build ghosts
- Fixed the server URL in bin/update-dev

## 0.70.0 — 2026-07-31

Nightly Build

### Game Engine

- **Certified Fog (tw-241)** and fixed the Balance Between Powers (dm-118) test broken by Fog's new play-condition
- **Certified Choice of Lúthien (dm-120)** — implemented its missing effects plus the remaining discard-on-move and tap-fetch clauses
- **Certified Fifteen Birds in Five Firtrees (dm-129)** — implemented cancel-attack and the remaining clauses
- Implemented Paths of the Dead (tw-302) special movement and hazard restriction
- Implemented Pallando's top-of-discard-pile reveal (CRF 22)
- Wired up Healing Herbs' heal-company-character grant-action
- Starting-site selection now auto-resolves when only one legal site exists
- Fixed move-to-company offering moves the reducer then refused, including moves that would empty the source company
- Fixed Rescue Prisoners checking the site-duplication limit against the bearer's current site instead of the play site
- Fixed The White Tree being playable outside the site phase
- Fixed Safe from the Shadow's storing window being restricted to the active player only
- Fixed Echo of All Joy silently attaching to the wrong long-event

### Guided Tutorial

- Tutorial chapter 1: concepts, UI bubbles, direct-influence lesson, resume support, and a chapter picker
- Re-enabled the play-tutorial lobby button and moved it to the top of the Begin a Quest panel, marked as unfinished
- Fixed the tutorial script for auto-resolved starting-site selection

### Lobby & Web Client

- Added search by message ID to the admin requests tab
- Keyboard-shortcut hints are now suppressed while spectating

### AI & Simulation

- The modular AI's fallback is now a parameter (including the Monte-Carlo agent), with near-ties handed to the fallback via a decisive-margin threshold
- Divergences from the fallback are now priced (bucketed by unit) instead of only counted, with the noise floor measured
- Gates can now vary a tunable; gated tapTempoCost
- The modular AI plays its argmax and reports its distribution and head-to-head gap to the Monte-Carlo agent

### Documentation

- Added a link to the dev server in the README
- Refreshed project status metrics in the README

## 0.69.0 — 2026-07-31

Changelog etc

### Game Engine

- **Implemented rule 2.07** — a dissolved company's tapped site now goes to the site discard pile
- Resource plays and support are now offered during Free Council corruption checks
- Certified World Gnawed by the Nameless (as-110), Denethor II (tw-140), Where There's a Whip (le-254), and Goblin Earth-plumb (as-125)
- Fixed Thrór's Map untap-site ability missing from the site phase
- Hazard-event boosts are now sequenced before the creatures they'd strengthen
- Fixed Shield of Iron-bound Ash (tw-327) missing its 1 corruption point
- Fixed Cram/Gwaihir movement grants expiring during the long-event phase
- Fixed the Roll button not appearing for Flatter a Foe's flattery attempt
- Added an `orderedDecks` flag so scripted games keep the configured deck order

### Guided Tutorial

- Added the guided tutorial module: fixed decks, a 45-step script, state matcher, and driver
- Wired the tutorial end-to-end: controller, game session, lobby integration, and browser panel
- Tutorial spec: three-round curriculum (Barrow-downs, Old Forest, Edoras) with implementation notes
- The lobby's "Play the Tutorial" button is hidden until the tutorial is ready for players

### Lobby & Web Client

- Added a Changelog page to the lobby UI
- Requests can now be filed without credits; they are parked until the next top-up
- Fixed the alerting URL

## 0.68.0 — 2026-07-30

More Features

### Game Engine

- **Implemented Reforging (tw-314)** play-time conditions and effects, with a single shared reader for the board's attack modifiers so both players see the same numbers
- **Implemented the play/storage mechanic for Andúril (tw-192)** and certified the card
- Certified Echo of All Joy (td-110), which protects an attached resource long-event
- Fixed company-targeting resource permanent-events being unplayable outside the organization phase (e.g. during the site phase)
- Fixed hazard short-events swallowing the on-guard placement choice
- Fixed any-phase granted actions (e.g. Cram's untap-bearer) being unreachable during combat
- Fixed the Choking Shadows on-guard reveal never being offered or applied (rule 2.V.i)
- Fixed the -3 stay-untapped modifier being ignored on strike ties
- Fixed Noble Steed's +2 region bonus not applying in the movement/hazard phase
- Fixed The White Tree incorrectly enabling character recruiting at Minas Tirith
- Wired opponent-influence targeting for bearer-less cards in play, so opposing factions can be clicked as influence targets

### Lobby & Web Client

- Added an admin yell broadcast: system API, admin-page button, and update-dev announcements
- Dev-menu actions now ask for confirmation, and games where cheats were used are never recorded (the confirmation is skipped once a game is already marked cheated)
- Changed the admin top-up formula to 1.5× consumption rounded up to the nearest 100

### Infrastructure

- Sim hazard-planner iterations 7–9 measured at 58.8% win rate (+62 Elo) over the previous baseline
- Made the whole-vs-one ablation runnable and used it to reject the draft-value model
- Added a guided tutorial plan spec

## 0.67.0 — 2026-07-30

Various Improvements

### Game Engine

- **Implemented CoE 3.II.4** — Nazgul attacks against minion companies are now detainment
- **Implemented the Ringwraith-follower reclaim grace period** (CoE rule 3.08) with a shared follower-dispersal helper
- Fixed the defending player to roll creature and agent body checks (previously rolled by the wrong player)
- Fixed attack keying to use the hazard player's declared match instead of the full card union
- Strikes are now assigned to allies in "each character faces 1 strike" attacks, and the strike arrow renders when the defender is an ally
- Fixed a pre-assignment race that let the defender skip the attacker's modify-attack window
- Fixed Free Council auto-picking a character for corruption checks
- Fixed Flatter a Foe leaving the chain stuck in `resolving`
- Fixed Lost in Free-domains being playable without a Free-domain in the site path
- Fixed Star of High Hope (td-154) not granting its prowess bonus
- Implemented Token of Goodwill (dm-160), which had no DSL effects
- Fixed the general-influence summary ignoring in-play general-influence bonuses

### Lobby & Web Client

- AI games now appear as watchable rows instead of a bare busy label, and watchers are listed in a hover tooltip
- The game server exits once no human player is connected
- Deck import recognizes more apostrophe-like characters when matching GCCG deck lists
- Added Users/Requests tabs to the admin page, with low-balance accounts highlighted

### Rule Tests

- Implemented rule 3.14 restricted direct influence tests
- Implemented the rule 8.03 faced-attack test and print-order tests for rules 10.30 and 10.29.4 (stale todos)

### Infrastructure

- The sim hazard planner prices support events by running the plan twice, treats in-play hazard events as part of every plan, and charges for sideboard access and deck-exhaust exchanges
- Calibration runs every module that has a classifier and reports which ones ran
- Added a `--pr-check` option to `bin/run-ai`

## 0.66.0 — 2026-07-30

More UI features

### Lobby & Web Client

- **Display requests in the mail page** — the mail screen now shows the request queue alongside messages
- **Show a Detainment marker on the combat situation banner** so detainment attacks are visible at a glance
- Show the unadjusted MP total in parentheses in the MP tooltip
- Show a loading cover until the first full game state renders, avoiding a flash of partial UI
- Fixed the full-map company label to use the company's title character instead of array order
- Admin screen shows the non-system user count, and top-ups grant a 200-credit bonus
- The player guide now explains credit replenishment instead of pointing to admin top-ups

### Game Engine

- Fixed Ready to His Will (le-220) being wrongly offered as a generic playable event

### Infrastructure

- Measured the flat Monte-Carlo playout horizon in the sim harness: longer playouts buy nothing
- Fixed a pre-existing markdown lint error in the card-effects DSL docs

## 0.65.0 — 2026-07-30

Admin screen

### Lobby & Web Client

- **Added an admin screen** for user administration: lists all user accounts with their credit balances, shows each account's credit history and played games, and lets the admin top up credits. Backed by new admin-only HTTP routes and player-store queries, with the admin user configured via lobby config
- Shared the JSON-toggle helper between the pseudo-AI and player action lists, removing two divergent copies
- Shared the combat column scaffolding between attack columns and reused `createCardImageFromDefId` in the company site renderer

### Game Engine

- Centralized Movement/Hazard phase-state construction into a dedicated `mh-phase-state` module, replacing duplicated inline construction in hazard play and event reduction

### Infrastructure

- The AI reviewer now resolves its review-request mail from the PR outcome (merged/closed) instead of leaving requests dangling

## 0.64.0 — 2026-07-30

Nightly Build

### Game Engine

- **Fixed le-193 (Hoarmûrath Unleashed) being wrongly offered outside combat.** The combat-only short-event detector required every effect on a card to be in a known allowlist to skip offering it as a generic play; adding the deck-restriction effect (excluded-from-deck) to the card's effects list made the allowlist check fail, so it leaked through as playable outside its cancel-attack combat window
- **Fixed Tormented Earth (as-102) silently skipping its cancel option.** The combat view's cancel-attack scout map keyed actions only by scout instance ID, so when the engine legally offered two actions naming the same scout (cancel vs. reduce-prowess, per the card's dual-mode text), the second overwrote the first and clicking cancel always applied the prowess reduction instead
- Implemented rule 9.18 — item movement restrictions (bearer-company-moves gains a threshold gate on the moving company's size, covering the two remaining movement-restricted items)
- Implemented rules 3.42 (Fallen-wizard location-deck site usage) and 3.06 (Ringwraith minion play), the last two rule tests with no deferral rationale
- Verified rule 1.35's agent-hazard clause and its CRF carve-out — hazards requiring an agent as an active condition cannot be played against a Ringwraith opponent; already enforced per agent-effect type, now covered by a regression test
- Card certifications: tw-326 (Shadowfax), as-12 (Knights of the Prince), tw-34 (Fell Turtle), le-70 (Elves upon Errantry)
- Deduplicated the CvCC participant-resolution and hazard-limit gate clone clusters in combat legal actions, and extracted a shared `cvccSides()` helper used by six copies of the same side-resolution logic
- Collapsed the four alignment-parallel site-card and four resource-card interfaces onto shared base types, removing ~300 lines of byte-identical fields
- Unified the two company-purge helpers (`purgeCompanyAlliesAndFollowers` / `purgeCompanyFollowers`) and extracted a shared character-replacement helper used by manifestation swaps and discard-to-recruit
- Moved the deck-construction ban/restriction lists (Fallen-wizard bans, Balrog bans, designated Balrog sites, minion-site replacements) from hardcoded engine lists into the card DSL, so new expansions can declare their own restrictions
- Collapsed 30 activate-granted-action object literals into a shared builder
- Shared the view-widening core between the two search determinizers

### Lobby & Web Client

- **Fixed items with both a granted action and a transfer/store option being unclickable for the latter.** The board UI's item click handler picked granted-action-or-transfer/store exclusively, so a granted action always won and items like Cram (td-105) could never be transferred while the action was available
- **Fixed the missing Roll button for generic dice-check resolutions**, hidden because the pass-button whitelist omitted `resolve-dice-check` — affecting Muster Disperses and every other card whose effect resolves through a generic dice check
- Added a spectator-count badge to the toolbar, listing watchers by name on click; hidden outright when nobody is watching
- Stopped a finished game's autosave from blocking the next game between the same two players — the disconnect/shutdown paths wrote the autosave back unconditionally even after saves had been deleted post-acknowledgment
- Unified the marshalling-point category list and its tooltip builder, previously duplicated across five separate tables in shared, sim, and two browser renderers
- Fixed the hand sliding in from the viewport origin when returning from the all-companies overview, caused by the FLIP animation reading a display:none element's zero rect as a real position
- Shared the map marker helpers between the radar and full-screen map, removing five clone pairs of coordinate/marker logic

### Testing & Internals

- Rule tests: 283 of 336 (84.2%); card tests: 1025 of 1027 (99.8%); cards certified: 1083 of 1683 (64.3%)

## 0.63.0 — 2026-07-29

Nightly Build

### Game Engine

- **Every over-limit hazard now fizzles at resolution, not just long-events.** CoE 2.IV.iii.1 makes the hazard limit an active condition for the whole movement/hazard phase — "there must be no more declared actions that count against the hazard limit when compared to that hazard limit at resolution" — and the CRF 22 ruling on Many Turns and Doublings (td-132) spells out the consequence: with Gates of Morning in play it can cancel hazards by dropping the limit below what is resolving. The engine only checked this in `resolveLongEvent`, so a creature, hazard short-event, permanent-event or corruption card declared at the limit still resolved after the limit fell. The check is hoisted into `resolveEntry` ahead of any of the entry's effects, so a creature never reaches combat, a short event never fires its triggers, and a permanent event never enters play. Because exemptions (a no-hazard-limit play flag, or a race exempt at the destination site) are only knowable at declaration, `countsAgainstHazardLimit` is recorded on the chain entry when the count is incremented and only flagged entries are checked — which also stops the old check from firing on resource-player entries that were never subject to the limit
- **Dragon-sickness (td-18) is no longer a corruption card.** CoE 7.2 defines a corruption card as one carrying the printed *Corruption keyword*, not merely any card that forces a corruption check. Dragon-sickness only forces a check on a character bearing a major/greater item, but the stray keyword in its card data made CoE 7.2.1 (one corruption card per character per turn) treat it as one — so it both blocked, and was blocked by, a real corruption card on the same character. Keyword dropped, both directions covered by regression tests
- Fixed deck exhaustion not triggering immediately during the End-of-Turn reset-hand draw. When the draw filled the hand to size and emptied the play deck in the same step, the "hand size reached" shortcut marked the player done without starting the deck-exhaust/reshuffle sub-flow, leaving the deck empty and un-reshuffled until a later End-of-Turn cycle happened to need a card. CoE 2.4 requires exhaustion to happen the moment the last card is drawn

### Lobby & Web Client

- **On-guard placement is offered for character-targeting hazards.** CoE 2.IV.vii.4 lets the hazard player place any hand card on-guard, and the engine has always offered it, but the hand renderer's character-targeting branch swallowed the option: clicking e.g. Lure of Expedience went straight to "click a character", leaving on-guard reachable only by clicking the opponent company's site card — an unlabelled shortcut that reads as "play the hazard here". Clicking such a hazard now opens a disambiguation menu, matching the fix already applied to agent cards; the site-click shortcut still works and the targeting instruction says what it does
- **The scoreboard shows the avatar and both deck names.** The per-game table's "Wizard" and "Deck" rows were always empty. `PlayerState.wizard` is never assigned by the engine — an avatar is just a character card with no mind cost — so the record now recovers the avatar from the cards themselves (in play first, then every zone the player's cards can rest in, restricted to the player's own alignment so a Nazgûl held as a hazard creature is not mistaken for an avatar). That covers Ringwraiths, fallen Istari and the Balrog, so the row is labelled "Avatar". Deck names were missing on AI seats because lobby-spawned clients join through `loadDeckJoin`, which sent only flat card lists; it now forwards the catalog deck as `JoinMessage.deckList`, which also means an AI seat's deck-legality verdict comes from the catalog deck rather than a re-bucketed reconstruction. Records written before this keep their nulls

### Testing & Internals

- Card tests: 1021 of 1023 (99.8%); cards certified: 1079 of 1683 (64.1%)

## 0.62.0 — 2026-07-29

Nightly Build

### Lobby & Web Client

- **Per-player game history from the scoreboard.** Clicking a player name drills into their completed games — one card per game with outcome, how it was decided, turns, duration and game id, plus a side-by-side scoring table comparing both seats across every marshalling-point category, totals, stage points and final score. Where CoE 10.3 doubling/capping changed a category, the cell shows both the raw and the tournament-adjusted value. No new data is written: `playerGames` projects the same completed-game records `loadScoreboard` already aggregates, and fields older records lack stay null rather than being invented

### Game Engine

- **CoE 10.40 — the raw MP total is displayed alongside the adjusted one.** The Short Game calling threshold is checked against the unmodified total, but the display only showed the tournament-adjusted score (doubling + diversity cap), so players could not tell whether they had actually reached 25. `callableMarshallingPoints` is now plumbed through `PlayerView` and printed as e.g. `33 MP (25 unmodified)`
- Fixed strike-reduction effects (Dark Quarrels' halve-strikes and friends) cancelling a whole multi-attack creature attack instead of halving the strikes of the attack they apply to
- Implemented Little Snuffler's ranger body-reduction clause (dm-108), with a new effect type for it in the card-effects DSL

### Infrastructure

- `bin/nightly-release` releases master only when there are commits since the current version tag, driving `/release "Nightly Build"` through a headless run and verifying afterwards that the version changed and the tag exists. Exit status is chainable (0 released, 10 nothing to release, 1 error, 2 bad usage)
- `bin/update-dev` pulls `dataplug/meccg-dev:latest` on the dev host and restarts the stack, so `bin/nightly-release && bin/update-dev` deploys only on a new version

### Testing & Internals

- Card tests: 1021 of 1023 (99.8%); cards certified: 1079 of 1683 (64.1%)

## 0.61.0 — 2026-07-29

Spectators

### Lobby & Web Client

- **Game watching (spectator mode).** In-progress human games are listed as "P1 vs. P2" with a Watch button; watching mints a spectator game token (refused for a game's own players) and connects to the running game server as a spectator
- The spectator view forces the debug menu and debug-view toggle off, hides the "Waiting…" box, renders the bottom player's hand as face-down backs (identities stay hidden, no hover lift) and reveals both players' planned movement destinations, so the region paths are visible during the Organization phase
- Challenge handling: players busy in an AI game show a muted "In game" status instead of a Challenge button, every pending challenge involving a player is cancelled when they enter a game (a stale challenge can no longer be accepted against someone already playing), and a sent challenge can be withdrawn with a new Cancel button

### Game Engine

- **CoE 10.13 — play the revealed card after a successful influence attempt.** The success path of the rule 10.11 reveal variant returned the card to hand and stopped; it now enqueues an `influence-reveal-play-offer` resolution and a `play-revealed-card` action, placing the card without tapping the site, without spending the resource-per-site allowance and without the card's own playability restrictions — the exemptions the rule grants. Influence is the one cost kept, so a revealed character is offered once per controller that can actually pay
- **CoE 9.16 — item switching.** A character bearing several items in one slot was stuck with the first one it picked up. A new `use-item` organization action declares which borne item is in use; the declared item is promoted ahead of its slot-mates and the item it displaces stops contributing its effects at the same moment, on top of the existing per-slot capacity modifiers and exclusions
- **CoE 3.47 — end-of-organization-phase influence overflow.** Excess general influence (from an eliminated controller, a departed bonus, a raised mind) is now settled when the player leaves their organization phase, via an `influence-overflow-discard` resolution that removes one item at a time in the rule's priority order: characters played this phase return to hand, then characters that silently lost direct-influence control are discarded, then free choice
- **CoE 3.07 — Ringwraith company composition** is enforced on `play-character`, `move-to-company` and `merge-companies`, lifted only at a Darkhaven, with the forced end-of-movement combine discarding non-Ringwraith companies sharing the site instead of merging them; **3.33** makes fallen-wizard stored Stage resources visible to both halves of the rule, and **10.11** is covered
- Fixed a card being offered again while its own play was still pending behind an on-guard window — repeated declarations queued duplicate windows and the second one failed with "Card not found in hand". `hasPendingPlay` now suppresses it across every emitter with a `not-playable` explanation. Found in a 320-game gate run; both heuristic agents did it and neither knew
- Fixed Muster Disperses (tw-67 / le-126) and reprints being targetable on the hazard player's own faction — hazard events may only target the resource player's entities (CoE 2.IV.vii.3)
- Fixed site ownership not transferring to a sibling company when the owning company departs a shared site: the site card stayed in play but unowned, rendering as an unowned copy instead of the real card
- Environment-target collection is consolidated into one module; the three copies had drifted, and only one applied the MEAS §1 set-aside guard, which now holds uniformly on the movement/hazard and chain paths too

### Testing & Internals

- Old Forest's healing-affects-all site rule (tw-417) is now covered — the extension follows the site, not the healing card's targeting, with Rivendell as the control
- The ~90-line card-triggered-attack continuation, duplicated byte-for-byte between combat finalize and combat cancel, is extracted to a shared `continueOrDisposeCardTriggeredAttack`
- Deck validation gets one source of truth for its section lists (previously spelled out seven times) and one copies-per-card tally instead of two; region-type keying helpers are deduplicated into `reducer-utils`
- Rule tests: 280 of 336 (83.3%), up from 273

## 0.60.0 — 2026-07-29

More cards and AI

### Card Certification

- 21 further cards certified, bringing the pool to 1079 of 1683 (64.1%): Pallando the Soul-keeper, Radagast the Tamer, Saruman the Wise, Returned Beyond All Hope, Thong of Fire, Orcs of Dol Guldur, Challenge the Power, Twisted Tales, Chill Them with Fear, Plague, Hoarmûrath Unleashed, While the Yellow Face Sleeps, True Fire-drake, Wild Fell Beast, Bard Bowman, Balrog of Moria, Morgul Night, Sting, Gollum's Fate, Wizard's Voice and A New Ringlord
- New effect primitives behind them: elimination-instead-of-discard (Pallando the Soul-keeper), site-wide end-of-turn wound rolls (Plague), a named-avatar play gate in the combat window (Hoarmûrath Unleashed), race-keyed attack boosts that also cover agent attacks (Chill Them with Fear), agent-tap faction influence (Twisted Tales) and an environment region-type remap (Morgul Night)
- Card-data corrections: Wild Fell Beast's `{s}{s}` keying and True Fire-drake's playable regions, with the rule 5.09 fixtures updated to match

### AI & Training

- Heuristics 2 gains four new decision owners — `grants` (prices a granted action by its family of effect rather than card by card), `fetching` (search-and-retrieve, including both setup pools), `events` (prices an event by what its action targets) and a shared `hazard-plan` service that assigns every hazard in hand a standing purpose
- `combat` now owns strike ordering and excess-strike assignment, `travel` owns the enter-site decision, and `corruption` can shed a corruption card
- Fixed the agent handing decisions to Heuristics 1 whenever its scores were close: the partial-coverage margin now applies only when candidates are genuinely unscored, and a complete ranking acts on any strict preference. H2 now decides roughly two-thirds to three-quarters of contested decisions, up from 33.1% when the coverage CLI was written
- Measured against Heuristics 1 over 319 rated games: **+40 Elo [+3, +79]** — probably somewhat stronger, certainly not weaker. Earlier single-sample claims in the sim README were corrected downward after larger runs failed to replicate them; the horizon test shows no measurable per-module signal in either direction
- `calibrate` now checks module assumptions against the reducer, `horizon` reports when a module's number is measuring how busy it was, and new scenarios cover draft picks, enter-or-pass, strike order, excess-strike assignment and shedding corruption
- Action field spellings are consolidated in one place with a test that keeps them honest

### Game Engine

- Fixed a crash when a Forewarned-selected automatic-attack index went stale
- Fixed from-hand modify-attack short events (Unabated in Malice, Black Vapour) being offered as an open movement/hazard play and then resolving as a no-op — the buff never reached the target attack. They remain playable on the active attack, or as an on-guard card revealed against a site's automatic-attack
- Self-play surfaced an engine defect (seed 599: `engine rejected 'pass' — Card not found in hand`), now reported for investigation

### Lobby & Web Client

- The Real-AI model picker moved out of the deck row into a panel revealed by the **Play vs Real-AI** button, with its own Start button; Real-AI is now marked experimental alongside MC-AI and Modular AI
- Fixed rejoining a Real-AI game: the model file is remembered alongside the deck ID and passed back on reconnect, instead of silently seating the heuristic under a different save key

### Documentation

- Card-effects DSL guide expanded by ~300 lines; certification engine-support catalog gains the named-avatar-gate precedent
- Player guide documents the deck lifecycle and what the star on a sample deck means

## 0.59.0 — 2026-07-28

Scoreboard

### Lobby & Web Client

- New **Scores** page in the lobby: per-player tallies over every completed game — games played, wins, losses, draws, last played, with AI opponents badged. Ordered by games played until ratings arrive (`GET /api/scoreboard`)
- Every finished game now writes a complete statistics record to `~/.meccg/games/<gameId>.json` the moment the game ends — both players' raw and tournament-adjusted marshalling-point breakdowns, stage points, deck identity, human/AI flag, win reason, turns and RNG seed — so closing the tab on the result screen no longer loses the result
- Join messages carry an explicit AI marker, persisted through saved games; older AI clients are recognised by their `AI-` names
- MC-AI is promoted from a trial button to a permanent lobby opponent, and a `Play vs Modular AI` button exposes the new Heuristics 2 agent
- Fixed the missing card image when a single-card attack (e.g. Eärcaraxë Ahunt) reached the combat board

### AI & Training

- The Monte-Carlo opponent searches in parallel: `mc:jobs=N` distributes rollout rounds across worker threads with bit-identical results at a fixed rollout budget, and the lobby opponent now uses all cores but two — about 7× more rollouts inside the same 2-second think time on a 24-core host
- Heuristics 2, a modular explainable agent, built out across shared services (hazard budget, exposure, character value, corruption pricing, an opponent belief model) and decision modules (combat, travel, resources, factions, corruption, health, characters, hand, kill, endgame) — every module prices real actions in a common currency and can explain its choice
- New sim CLIs to hold it accountable: `coverage`, `compare`, `explain`, `sweep`, `horizon`, `calibrate` and a watchable `headtohead`, with calibration measured against the reducer rather than assumed

### Game Engine

- Fixed The Moon Is Dead's automatic-attack duplication persisting after the card left play: any card leaving play now sheds the lingering effects it granted, however it left
- Fixed a skipped movement/hazard phase after a company dissolved mid-phase
- Play-option short events that set character status are routed through the chain like the rest, and a company split can no longer be offered that would empty its source

### Card Certification

- 12 further cards certified: Alatar the Hunter, Akhôrahil, Bróin, Náin, Threlin, Dwarven Travelers, Hiding, Master of Esgaroth, Cracks of Doom, Test of Form, Wizard's River-horses and Wizard's Test

## 0.58.0 — 2026-07-28

Introducing more AI

### AI & Training

- New `@meccg/sim` headless harness: in-process self-play over the real engine with seeded, reproducible games, agent registry, Glicko-2 tournaments and paired-seed side-swapped rating gates
- Trained neural opponents — an action-conditioned policy/value network (behavioural cloning, then PPO self-play against a frozen league) with a pure-TypeScript forward pass, so no native runtime is needed to play against a model
- `Play vs Real-AI` in the lobby: pick any model from `~/.meccg/models`; the previous built-in opponent is now labelled `Heuristic-AI`
- New flat Monte-Carlo rollout agent (`mc`), which searches by playing the real engine forward. It is the strongest opponent available — +152 Elo over the heuristic at 8 rollouts, +352 at 16 — and unlike tree search it converts extra compute into strength
- Determinizing PUCT search agent and hidden-state determinizer, with the measured post-mortem recorded: it never separated from the raw policy at any budget
- Rollout sampling temperature is now configurable (`TEMP`), so exploration can be varied per generation and judged on the promotion gate
- Decks carry a manual `approved` flag, and a new `qualify` CLI plays every deck pairing to report which matchups the engine can actually finish
- Value head reads the global vector directly, fixing mid-game evaluations that had been no better than chance

### Game Engine

- Fixed a deadlock where a faction influence attempt whose influencer left play offered no actions at all, hanging the game for both players
- Fixed a hang when a forced-strike target was an avatar the attack excluded, and another when the active company dissolved mid-site-phase
- A character can no longer be listed twice as a follower, which previously corrupted every company built from that list
- The duplicated automatic-attack index is bounded below as well as above, fixing a crash while a site's base attacks were still resolving
- Free Council now resolves the reactive short events it offers, and an absent instance id no longer matches a company with no site
- Splitting a company can no longer empty its source; region movement, hazard limits and on-guard reveals corrected across several cards
- Corruption checks, agent withdrawal, item transfer and strike assignment fixes; race handling unified behind a single vocabulary

### Card Certification

- 74 further cards certified across all sets, taking card-test coverage to 99.7% and certified card data to 62.2% of the pool

### Web Client

- Item corruption-point badges reflect in-play modifiers, Sauron's granted actions highlight correctly, and the text log records dice rolls before the action they resolve

### Infrastructure

- Agents reset per-game state at the start of every game, so a failing seed is reproducible and tournament results are no longer contaminated by earlier games
- Action-type indices are append-only and locked by a test — inserting one mid-list silently re-labels actions for every trained model
- Weights files are rejected when their architecture does not match, instead of silently producing NaN

## 0.57.0 — 2026-07-22

All Sites Certified

### Game Engine

- Certified the remaining site cards across the sets — every site in the card pool is now certified
- Against the Shadow minion sites: Edhellond, Framsburg (new `first-minor-item-no-tap` site-rule + hoard), Grey Havens (hazard-limit +2, minion CvCC ban, Ringwraith move ban), Himring and Isles of the Dead That Live (overt/covert reveal-tap mirrors with auto-attacks), Isle of the Ulond, Lórien, Old Forest, Ovir Hollow, Rhosgobel, Rivendell (new `deny-company-move` / `deny-company-attack` site-rules), Tolfalas, and the Under-deeps chain — The Gem-deeps, The Iron-deeps, The Pûkel-deeps, The Sulfur-deeps, The Under-courts, The Under-galleries, The Under-gates, The Under-grottos, The Under-leas and The Under-vaults
- Lidless Eye minion sites: Blue Mountain Dwarf-hold, Drúadan Forest, Dunharrow, Dunnish Clan-hold, Haudh-in-Gwanûr, Henneth Annûn, Hermit's Hill, Lake-town, Lond Galen, Lossadan Cairn, Lossadan Camp, Stone-circle, The Stones, Tharbad, Urlurtsu Nurn (reanimate an Orc/Troll from discard), Vale of Erech and Wose Passage-hold
- A tied strike no longer defeats the creature or awards kill marshalling points; Balrog (tw-12) defeat tests updated for the corrected rule
- Open to the Summons now enables the agent draft when the enabler is in the pool and requires drafting the enabler before an agent
- Generalized the corruption-check target keyword to a DSL filter and migrated play-character eligibility gates to the declarative rules engine
- Combat and corruption-check internals deduplicated: extracted an `advanceStrikeOrFinalize` helper, collapsed the corruption-check discard/eliminate branches, and reused `resetCompanyMHFields` in the Gangways offer handler

### Bug Fixes

- Server deck validation now matches the deck editor's rules
- Shared site cards no longer jump between companies in the all-companies view

### AI

- The AI no longer enters a site to play an item the engine won't actually let it play there

### Infrastructure

- run-ai: PRs with UNKNOWN mergeability are polled until GitHub resolves them instead of being skipped as healthy

## 0.56.0 — 2026-07-20

Challenge Deck U

### Game Engine

- Completed the card pool for challenge deck (U) "Come by Night upon them" — all 110 cards are now certified, making the deck playable end to end
- Certified The Lidless Eye (le-203) with a Sauron play-mode: a `play-as-sauron` marker, `discard-named-in-play`, and a dual-mode organization grant (sideboard-fetch / peek-hand)
- Certified Come By Night Upon Them (le-176) with a persistent site-scoped `auto-attack-prowess-boost` (-1 prowess to all automatic-attacks at the site, -2 with Doors of Night) and a `firstItemNoTapAvailable` site-phase flag so the first item played at the site does not tap it
- Certified Faithless Steward (as-83) with a new `agent-home-site-faction-lock` effect — while the unwounded agent bearer stands at a Border-/Free-hold home site, factions are locked at any version of that site and the controller gains the card's marshalling points
- Certified The Dark Power (as-79): `player.playsAsSauron` play-condition context, an `isInfluencing` play-target pin to the character making the live influence check, and an `onFailure: shuffle-faction-into-deck` variant on the influence-check modifier
- Certified Eye Never Sleeping (as-82), a Sauron-gated costless cancel of one hazard creature attack; play-condition gates now hold on the from-hand combat cancel paths and gated cancel cards are no longer offered as do-nothing generic short events outside combat
- Certified Nobody's Friend (dm-76), the Border-hold/Free-hold sibling of Inner Cunning (dm-68), reusing the `agent-reveal-site-override` + `fetch-agent-to-hand` primitives with no new engine code
- Migrated hardcoded card logic into DSL declarations: opponent-alignment play bans (vs-Balrog / vs-Ringwraith lists) became a generic `unplayable-when` play-restriction, the Ringwraith One Ring win at Barad-dûr became an `end-of-turn-win` site-rule, A New Ringlord's roll gate moved into its own `when` condition, and the Balrog ring-test skip became a `skipForAlignments` field

### Infrastructure

- run-ai: fixed the `gh` timeout wrapper that silently broke every `gh` call (`timeout … command gh` looked up a binary named `command` and exited 127), which had prevented the open-PR sweep from ever resolving merge conflicts
- run-ai: the worker no longer dies on recoverable errors — network calls (`gh`/`curl`/`git pull`) are bounded by timeouts, an unusable OAuth token backs off and retries, a failed mail handler marks its message terminal and continues, and a dirty working tree pauses instead of exiting

## 0.55.0 — 2026-07-20

Challenge Deck T

### Game Engine

- Completed the card pool for challenge deck (T) "Feel Free" — all 110 cards are now certified, making the deck playable end to end
- Certified Await the Advent of Allies (dm-117) with two new marker effects (`general-influence-exempt`, `own-mp-not-counted`), a `resource-taps-or-requires-site` on-event trigger, and an extension of the bearer-wounded combat-finalization scan to attached items and permanent-events
- Certified Alliance of Free Peoples (as-45) with a `faction-mp-bonus` (race-diversity-gated +1 MP per in-play faction) and a new `discard-on-card-leaves-play` reactive-diff effect
- Certified Red Arrow (tw-312) with a new `auto-influence-faction` primitive — faction influence succeeds with no 2d6 check, no RNG consumed — plus a +5 direct-influence bonus against characters with Edoras as home site
- Certified Folco Boffin (dm-180) with a new `discard-to-recruit` primitive that generalizes manifestation-swap: discard the bearer at a Haven to play a filter-matching character into its company, transferring attachments and control without consuming the one-character-per-turn slot
- Certified Saw Further and Deeper (dm-156) with unrevealed-Wizard support: a `player.avatarInPlay` play-condition, an `avatar-home-site-restriction` marker, and a new `avatar-enters-play` on-event trigger
- Certified Tookish Blood (tw-104) as a dual hazard/resource card, adding a `protect-from-removal` effect and a turn-scoped `character-removal-protected` constraint that fizzles returns-to-hand and discards
- Certified The Sun Unveiled (as-56) with a new `hazards-on-target` MoveZone that removes every hazard permanent-event from a character and routes each to its owner's discard
- Certified Times Are Evil (td-76) with a new `all-in-play` check-modifier scope penalising both players' influence and offering attempts
- Certified Houses of Healing (td-125) with a healing-only variant of `site-type-override` — the site counts as a Haven for the untap-phase healing sweep only
- Certified Nenseldë the Wingild (td-142) and Marsh-drake (td-47) from existing primitives; the latter also fixed an invalid `coastal-sea` region type in its keying data
- Implemented a corruption-check cost variant of `cancel-strike` for The One Ring (tw-347), alongside coverage for Sting (tw-333) and Bard Bowman (tw-124)

### Bug Fixes

- Crown of Flowers (dm-121) no longer blocks the rest of the organization phase — resource pairing is modelled as a non-blocking organization action instead of a blocking pending resolution, and the unused `resource-play-offer` pending kind was removed
- Gates of Morning may now be replayed in response to a Twilight (CRF 22 Annotation 11): resource permanent-events are offered during movement/hazard and organization chains, and the game-scope duplication check excludes copies already targeted for discard
- A pending fetch queued above a creature entry on a collapsing chain now resolves before combat, so Smoke Rings (dm-159) is no longer silently skipped
- Fallen-wizard avatar-specific Stage resources are playable before the avatar is first brought into play (CoE 2.2.F2) — the gate now resolves the declared avatar rather than requiring it in play
- The General Influence tooltip no longer counts characters exempted by Await the Advent of Allies, matching the engine's calculation
- Ported pending-effects hazards (Despair of the Heart, Greed, Weariness of the Heart) to their previously inert sibling printings, with parity tests guarding the regression

### AI

- The heuristic AI no longer treats unusable heal/untap cards as untap sources — a restore card counts only when it can actually target a company character in the relevant status
- The AI no longer idles a healthy company in the Organization phase when a movement target hosts a directly-playable hand resource

### Web Client

- The inbox "Delete Read" button is always rendered, disabled until at least one message is read, with its state recomputed live as messages are read, deleted, or reviews resolved
- Disabled inbox action buttons are visually muted and no longer highlight on hover

### Card Data

- 11 newly certified cards (915 → 926 of 1683), completing challenge deck (T) "Feel Free" at 110/110
- Removed a phantom "cancel corruption check" todo from the Lesser Ring (tw-266) test — the card has no such printed ability

## 0.54.0 — 2026-07-19

Challenge Deck S

### Game Engine

- Completed the card pool for challenge deck (S) "Await the Onset" — all 110 cards are now certified, making the deck playable end to end
- Certified Await the Onset (wh-96), the Fallen-wizard permanent event the deck is built around: both of its marshalling-point clauses are modelled as pin-to-1 overrides (a `played-after-faction-mp-pin` and a `nonhaven-company-mp-pin`), carried per-instance via a new `mpPinned` tag. Factions are never stored on characters, so no faction-location model was needed
- Certified Gandalf as a Fallen-wizard (wh-4) with a new `fw-char-mp-full` primitive (the Fallen-wizard avatar scores full character marshalling points), alongside Gandalf's Friend (wh-98), a Gandalf-specific stage companion
- Certified Fireworks (dm-130) with a `roll-untap-site` primitive (a dice-check whose on-pass verb untaps a site) plus a skip-next-untap-on-play constraint reusing the ba-18 machinery
- Certified Peril Returned (td-54) with an environment-override primitive that locks Doors of Night / Gates of Morning, and A Pack at the Door (tw-497) with a `grant-creature-keying` region-type primitive
- Certified Grey Embassy (wh-100) and Give Welcome to the Unexpected (wh-99) with a `noncharacter-mp-override`, plus Chambers in the Royal Court (wh-97) as an "Any <site-type>" homesite
- Certified Dol Amroth (le-366) and Pelargir (le-398) MELE free-hold guardian sites, mirroring the existing le-391 detainment/overt structure
- Certified Mischief in a Mean Way (wh-77) — a site-phase Border-hold Wizardhaven conversion gated on 10+ stage points, reusing the wh-65/wh-70/wh-75 primitives

### Card Data

- 19 newly certified cards (896 → 915 of 1683), completing challenge deck (S) "Await the Onset" at 110/110
- Certified The Great Eagles (tw-344) after repairing a truncated `playableAt` list (also affecting tw-258/369/370), No Strangers at this Time (as-51), Beornings (le-261), Bill the Pony (tw-198, a run-home-to-haven ally ability), Elwen (dm-8) and Herion (dm-16), and Freca (dm-182, +1 direct influence against Riders of Rohan and Dunlendings)

### Testing & Infrastructure

- Adjusted the le-303 test to reflect the newly certified guardian sites: Pelargir now allows a gold-ring play, Dol Amroth now offers a gold-ring, and Blue Mountain Dwarf-hold is used as the free-hold-without-gold-ring fixture
- Cleaned up unused test imports flagged by lint across the dm-130, tw-497, wh-4, and wh-77 certifications

## 0.53.0 — 2026-07-17

Challenge Deck R

### Game Engine

- Completed the card pool for challenge deck (R) "The Ally-Armada" — all 110 cards are now certified, making the deck playable end to end
- Certified Radagast (wh-8), the Fallen-wizard avatar the deck is built around, with a new `ally-movement-restriction-exemption` effect (his allies ignore the normal "allies may not move" restriction) layered on the existing `faction-mp-override`, `fw-ally-mp-full`, and `draw-modifier` primitives. Note for future card data: a `$not` written as a sibling of field keys is silently dropped by the condition matcher — wrap it in an explicit `$and`
- Certified Shifter of Hues (wh-115), Radagast's Shapeshifter form: stat effects gain an `op: "set"` mode for absolute (rather than relative) values, plus `override-skills` threaded through `getEffectiveSkills`, `bearer-cannot-move` / `bearer-cannot-use-items` restrictions, and a lasting `check-modifier` scoped to the next organization phase
- Certified Radagast's Black Bird (wh-114) with two new play-flags — `no-tap-on-play` and `influences-factions` (an ally contributing direct influence to faction checks) — a `return-to-hand` effect, and `partitionLeavingAllies` so allies are correctly separated across the four leave-play sites
- Certified Girdle of Radagast (wh-110) with a new persistent `region-type-conversion` effect (named regions re-key as Wilderness) and a `supporters-in-region` play-condition
- Certified Rhosgobel (wh-57) with a new inherently-protected-Wizardhaven site-rule and an `isSiteProtectedForPlayer` helper; deck validation for rule 1.07 now also scans the sites section, which it previously skipped
- Certified Stormcrow (td-73) with a new `prohibit-company-events` primitive (discarding/prohibiting Fellowship-style company events on Wizard companies) plus the Wizard direct-influence -2/-4 modifier
- Certified Glove of Radagast (wh-111) with a new `grant-ally-play` primitive: a non-unique 1-mind ally playable at the bearer's site, supporting `fromDiscard` and `excludeBearerControlsCopy`
- Certified An Untimely Brood (wh-62), a Wizardhaven-keyed variant of `grant-ally-play` adding `atProtectedWizardhavens`, `allowTappedSite`, and `oncePerSitePhase`

### Card Data

- 11 newly certified cards (885 → 896 of 1683), concentrated on the challenge deck (R) "The Ally-Armada" pool, which reached 110/110
- Certified Barliman Butterbur (tw-125) as a dual `check-modifier` (corruption -1 and faction-influence -1), reusing the existing primitive with no engine work
- Certified Lure of Nature (tw-58) and Lure of Expedience (tw-57) as data-fix siblings of le-123 and le-122 (identical card text). Lure of Nature needed `keywords: ["corruption"]` so rule 10.08's no-tap removal applies

### Testing & Infrastructure

- Adapted the Girdle of Radagast (wh-110) tests to Rhosgobel's newly inherent protection and stage point. Gotcha worth remembering: `buildTestState` with `recompute: true` resets `stagePoints` to 0

## 0.52.0 — 2026-07-16

Challenge Deck N

### Game Engine

- Completed the card pool for challenge deck (N) "Smoke on the Water" — all 110 cards are now certified, making the deck playable end to end
- Certified Enchanted Stream (as-27), a permanent hazard-event bound to the opponent's moving company, introducing a new `company-movement-tax` effect: the company may not voluntarily split or move until it taps up to two of its untapped characters during its organization phase (new `pay-movement-tax` action, reducer, and per-org counter gating both `planMovementActions` and `splitCompanyActions`). A ranger in the company may tap to cancel it before it resolves, via a static `grant-action cancel-chain-entry` offered during movement/hazard chain declaration. Also fixed the long/permanent-event branch of `playHazardsActions`, which previously skipped the `play-condition requires: site-path` check that the short-event branch already enforced
- Certified The Ring Leaves Its Mark (le-223), a dual-mode minion short event: either fetch a Black Rider / Fell Rider / Heralded Lord from the sideboard or discard into the play deck and reshuffle, or play it on your tapped Ringwraith and roll to untap. Legal-actions emits both modes and the reducer discriminates them by the presence of `targetCharacterId`
- Certified Mechanical Bow (wh-53): the `enemy-modifier` body reduction can now gate on the bearer tapping to face a strike. `StrikeAssignment` gains a `strikeMode` field, recorded in `resolveStrikeCore` and threaded through the creature body-check path into `resolveEnemyBody`, where it is exposed as `combat.strikeMode`
- Certified Khamûl the Ringwraith (le-55) by reusing existing primitives — a race-gated intrinsic `enemy-modifier` (Elf body -2 against his strikes in character-vs-character combat) and `ringwraith-follower-slots` count 1, the single-slot sibling of The Witch-king's two-slot ability

### Card Data

- 8 newly certified cards (877 → 885 of 1683), concentrated on the challenge deck (N) "Smoke on the Water" pool
- Certified Cameth Brin (le-358), a data-twin of Raider-hold (le-399): filled in empty playable resources and the Men each-character automatic attack, plus covert-gated detainment and a `deny-item` site rule — all engine support pre-existed
- Certified Blackbole (le-152), the minion Ringwraith counterpart of the Ent ally Quickbeam: replaced the free-text `playableAt` placeholder with a structured Mirkwood-except-Dol-Guldur condition, added the `no-attack-site-keyed` play-flag, and restored the missing `mind: 3`
- Certified Smoke on the Wind (le-230), a data-only sibling of Burning Rick, Cot, and Tree (le-173) keyed to a Free-hold instead of a Border-hold; corrected printed marshalling points 0 → 3
- Certified Lieutenant of Angmar (le-20) as a data-fix sibling of le-21

### Testing & Infrastructure

- Added `bin/update-readme.mjs`, a generator that regenerates the rules and card test READMEs plus the top-level Project Status and Deck Catalog tables from the tests and card data (supports `--check` for CI-style verification)
- Fixed two rule/card tests whose premises were invalidated by new certifications: rule-9.20 now uses a warrior bearer for the Mechanical Bow's warrior-gated prowess, and the le-58 test uses Dwar as its follower-less avatar now that Khamûl has follower slots

## 0.51.0 — 2026-07-16

Challenge Deck M

### Game Engine

- Completed the card pool for challenge deck (M) "It's magic!" — all 110 cards are now certified, making the deck playable end to end
- Certified Geann a-Lisch (le-374), a dangerous minion Haven introducing two new site-rules: `no-storage` ("resources may never be stored here") and `hazard-site-type-override` (the site counts as a Ruins & Lairs with Carn Dûm's site path for hazard keying only, re-exposing companies to hazards that a Haven would otherwise block emergently); its "no characters unless this is their home site" rule needed data only, via the existing `deny-character` rule with an empty filter
- Certified Bree (le-356) with a new `allow-agent-play` site-rule, letting agent characters be brought into play under a controlling character's *direct* influence (overriding rule 2.II.2.2.5's home-site confinement) while leaving Ringwraith/Fallen-wizard alignment gating unchanged; also filled in Bree's materially incomplete data (playable resources, Dúnedain auto-attack, covert-gated detainment)
- Certified The Balance of Things (tw-93) with a new `corruption-source-multiplier` effect: a game-wide long-event that doubles each character's *smallest* corruption source (the controlling player minimises), with N in-play copies scaling the N smallest sources; the Balrog avatar is excluded
- Certified Forced March (le-185) with a new `grant-extra-mh-phase` primitive, granting an extra movement/hazard phase to a company that moved to a Darkhaven
- Certified Akhôrahil the Ringwraith (le-51) with a new magic-discard-to-deck passive, recycling the caster's magic cards to the play deck instead of the discard pile
- Certified Akhôrahil Unleashed (le-162): the move fetch now accepts a `deck` source, enabling a magic-card self-tutor across play deck and discard with a reshuffle
- Certified A Malady Without Healing (le-159), adding a cross-player play-target, a standalone body check, and hero kill MP via `bonusKillMarshallingPoints`
- Certified Shadow-cloak (le-344) with a cancel-strike attack-keying when-context primitive

### Card Data

- 12 newly certified cards (865 → 877 of 1683), concentrated on the challenge deck (M) "It's magic!" pool
- Certified Half-trolls (le-267), an Orcs-of-Udûn leader-control faction sibling of le-262 — data fix only
- Certified Cave-drake (le-66) as a data-fix sibling of tw-020: added the `combat-attacker-chooses-defenders` effect and corrected its keying to `{w}{w}` (two wildernesses)
- Certified Ice-drake (td-32), a plain region-name-keyed hazard Drake encoded via a single `keyedTo.regionNames` entry — no engine work
- Certified Belegorn (le-2) — restored the missing "can use spirit-magic" skill

## 0.50.0 — 2026-07-15

Challenge Deck L

### Game Engine

- Completed the card pool for challenge deck (L) "Wolves!" — all 110 cards are now certified, making the deck playable end to end
- Certified Black Rider (le-170), a Ringwraith-mode card introducing a new `alsoDiscardCompanyFollowers` purge primitive
- Certified Words of Menace and Deceit (le-258), a spirit-magic short event granting +5 direct influence for the rest of the turn and −4 corruption (unless a Ringwraith); extended the duplication-limit character scope to cover non-attaching short events
- Certified Smaug Roused (le-285), adding Dragons "Roused" faction primitives: influence modification (discard an item for +N), cancel-manifestation-attacks, and faction `manifestId` uniqueness
- Certified Dunlending Raiders (td-19), a region-keyed vanilla creature with R&L-in-regions folded into `regionNames`

## 0.49.0 — 2026-07-15

Challenge Deck K

### Game Engine

- Complete the card pool for challenge deck (K) "Lord of Rings" — all 110 cards are now certified, making the deck playable end to end; also corrected illegal/unplayable card counts in decks K and Q against the source PDFs
- New gold-ring and ring-item primitives: `enqueue-gold-ring-test` active org-phase sage ring test (Test of Fire le-239), a game-wide `in-play-item-modifier` boosting CP/MP on filtered ring items (Rumor of the One le-224), and support for the special ring cards Bright Gold Ring (le-303), Gold Ring that Sauron Fancies (le-312), The Oracle's Ring (le-327), and Trifling Ring (le-346, "+3 direct influence against characters")
- New auto-attack manipulation primitives: `auto-attack-boost` (Arouse Defenders le-101), doubled auto-attack strikes at Shadow/Dark-holds (Awaken Minions tw-10, Awaken Defenders le-103 with detainment→normal at Free/Border-holds), and dual-mode auto-attack control (FEAR! FIRE! FOES! as-29)
- New site and creature behaviours: region-type remap plus permanent-event auto-attack (Fell Winter le-111), gold-ring-only site with wound-corruption check (Gladden Fields le-375), Amon Hen (le-349) Barrow-downs-style Info+minor test, Dúnedain region-keyed creatures (Arthadan Rangers le-60), and Incite Denizens (le-116)
- New dual-mode tap-character short hazard-event with a region/site arrival override (New Moon tw-68)
- Direct-influence and combat modifiers: Súrion +2 DI vs Dúnedain/Southern-Gondor (dm-24), Gulla +1 prowess against Orcs and Elves (le-13), Mine or No One's +10 Balrog opponent-influence booster (ba-68), People Diminished (ba-72), Ren the Ringwraith (le-56), Woodmen manifestation uniqueness (le-295), Variags of Khand Standard Modifications + manifestation uniqueness (le-292), and Woodmen-town (le-414)

### Card Data

- 24 newly certified cards (837 → 861 of 1683), concentrated on the challenge deck (K) "Lord of Rings" pool plus supporting Lidless Eye gold-ring, ring-item, and faction cards

### Infrastructure

- Regenerate card-test and rule-test coverage reports (card tests 781 → 805 of 813)

## 0.48.0 — 2026-07-15

Balrog Deck #2

### Game Engine

- Complete the card pool for challenge deck #2 "Balrog's Host" — 119 of its 121 cards are now certified, making the Balrog's second challenge deck playable end to end
- New capture mechanic: `press-gang-capture` (Press-gang ba-22) holds a captured character outside any company in a new `character-pressed` state, with `engine/press-gang.ts` providing `findCapturingPressGang` and `sweepPressGang`
- New Balrog site and Under-deeps primitives: `eddy-lock` site-locking permanent-event with a pay-site-tax action (Eddy in Fate's Tide ba-57), `site-storm-devastation` CvCC devastation (Crowned with Storm ba-54), `site-path-reduction` active constraint (Roam the Waste ba-73), dynamic Under-deeps adjacency rolls (Ancient Deep-hold ba-83), and the remaining Under-deeps sites ba-90, ba-94, ba-96, ba-104
- New combat primitives: `combat-cancel-weapon` (Whip of Many Thongs ba-82), `combat-discard-opponent-item` (Scourge of Fire ba-75), `flee-from-strike` with a one-shot `skip-next-untap` (Fled into Darkness ba-18), a strike-mode prowess gate (Stabbing Tongue of Fire ba-81), Demon fána company-untap (Strangling Coils ba-76), and a roller-agnostic `wound-or-eliminate` dice-check verb
- New `cvcc-attack-permission` effect: an in-play permanent can grant company-vs-company attacks (Invade Their Domain ba-64, Lord and Usurper ba-65)
- Direct-influence and corruption support: attach-to-leader DI with body checks (Obey Him or Die ba-69), `discardBodyCheck` and DI effects for Umagaur (ba-9) and Old Troll (le-29), Bolg's +2 DI against Balrog-specific characters (ba-4), Uchel's +4 DI against the Hillmen (le-47), and faction influence-check modifiers (Orcs of Angmar le-274)
- New card behaviours from the wider pool: environment discard of all resource environments (Doors of Night le-110), self-granting Ringwraith followers with recall-to-deck (Ûvatha le-57), R\&L-gated creature-keying restrictions (Down Down to Goblin-town le-181), detainment with a prowess penalty vs. hero (Durin's Folk as-8), and a limit-1 M/H combat window split out as its own phase (Left Behind td-41)
- Fixes: Balrog starting resources no longer vanish from the starting company; Great Fissure (ba-61) is no longer offered as a plain short-event outside its combat modes; Flatter a Foe is no longer playable outside combat; the combat trophy-offer phase no longer stalls the game when no valid actions exist; the eliminated-avatar −5 MP penalty is now reflected in the running total

### Card Data

- 38 newly certified cards (799 → 837 of 1683), concentrated on the Balrog's Host pool plus supporting Lidless Eye, Against the Shadow, and Dark Minions cards
- Complete missing data on Wellinghall (as-170) and the Iron Hill Dwarf-hold (le-383)

### Web Client

- Add a rename control to the deck editor title

### Infrastructure

- `run-ai` now serves the request queue by topic priority and resets an interrupted request back to `new` on Ctrl+C/SIGTERM
- Pass the skill prompt to headless Claude on stdin rather than argv
- Move the certify engine-support catalog out of the skill prompt into its own document

## 0.47.0 — 2026-07-12

Balrog Deck #1

### Game Engine

- Complete the card pool for challenge deck #1 "The Shadow-deeps" — every card in the deck is now certified, making the Balrog's Great Shadow form fully playable
- New Balrog and Under-deeps primitives: `balrog-surface-region-movement` (Out He Sprang ba-71), `join-combat-force-strike` (Vanguard of Might ba-79), `surface-site-roll-zero` (Breach the Hold ba-50), `site-instance-transform` for the Darkhaven/Shadow-hold split (Roots of the Earth ba-74), `surface-region-adjacency` (Caverns Unchoked ba-51), repeated Under-deeps M/H phases (Gangways over the Fire ba-60), and Balrog self-attack events with lingering buffs (Descent through Fire ba-56)
- New combat primitives: bearer-combat body-check modifiers for parrying defenders and CvCC attackers (Flame of Udûn ba-58), one-strike-per-wounded with tap-to-cancel-strike (Carrion Feeders ba-11), attacker-attack-option with Spawn auto-attack (Ungoliant's Progeny ba-27), dynamic-race trigger attacks (Tempest of Fire ba-77), counter-cancel of Under-deeps attacks (Great Fissure ba-61), and the weapons-ineffective rule (Dwarven Light-stone dm-168)
- New resource/hazard primitives: `reveal-deck-choose-penalty` (Desire All for Thy Belly ba-16), `reveal-remove-from-discard` (Aware of their Ways dm-46), `convert-creature-to-ally` (Memories of Old Torture ba-67), `reveal-and-attack` with ongoing discard triggers (The Great Hunt wh-91), `company-tap-characters` on a Spawn-count threshold (The Reek ba-23), dual-mode from-hand modify/cancel combat short-events (Darkness Wielded ba-55), sideboard self-relocation with player-scoped influence modifiers (Terror Heralds Doom ba-78), company-scoped corruption-check modifiers (I'll Be At Your Heels le-195), and end-of-org hazard-limit modifiers (Cloaked by Darkness ba-53)
- Add Fallen-Wizard support for Alatar (wh-1) and Pallando (wh-7): full-kill MP, detainment-as-normal attacks, Wizardhaven joining, FW faction-MP override, and the associated squire/item family (wh-90, wh-92, wh-93, wh-95, wh-104, wh-105)
- Add agent recruitment via Open to the Summons (wh-46) and coastal keying-bypass for the Drowning-deeps (ba-89) and Remains of Thangorodrim (ba-95)
- Enforce the starting-company pool restriction (rule 1.7) in `validateDeck`

### Card Data

- 100 newly certified cards (699 → 799 of 1683), including the full Balrog Under-deeps site set (ba-84 through ba-101), Ungoliant/Spawn creature line, Trolls, and the White Hand hunt cycle
- Fix illegal sample-deck pools: relocate excess and start-company-forbidden characters
- Add the seven missing challenge decks (#1, #2, K–N, T, U); the deck catalog now covers all 24

### AI Player

- Fix the AI getting stuck by accepting resource short-events during site select-company and enter-or-skip
- Offer on-guard placement for agent cards held in hand
- Make character placement monotonic to stop endless company shuffling

### Infrastructure

- Fix `run-ai` silently abandoning broken PRs forever; bound PR-fix retries

## 0.46.0 — 2026-07-07

More Cards

### Game Engine

- Add creature↔event dual-mode play: creature↔permanent-event (Adûnaphel tw-2, Ûvatha tw-107) and creature↔short-event with return-to-origin (Mouth of Sauron tw-65, Beorning Skin-changers ba-10)
- Model event-based agent deployment: re-cast mis-typed hazard-event cards as deployable agents (Lobelia dm-28, My Precious dm-29) and implement agent-attack-outcome rules (§5–6)
- New DSL primitives shipped with certifications: `agent-tap-return-character` (Pilfer as-33), `reveal-choose-shuffle` dig (Eyes of Mandos dm-126), `cycle-hand` + arrange-deck-top (Revealed to all Watchers dm-85), `cancel-card-effects` with Under-deeps return (The Way is Shut dm-98), ally self-tap chain cancellation (Tom Bombadil tw-350), grouped ahunt attacks + faction-influence-restriction (Mordor in Arms dm-72), displace-stored-item (dm-73), force-opponent-discard (Rolled down to the Sea wh-29), withdraw-agent (Withdrawn to Mordor dm-165), and agent-discard-return-to-origin (Baduila dm-2)
- Add corruption failure downgrade (eliminate → discard) for The Roving Eye (le-135)
- Count agent-manifestation hazards as half a creature per rule 1.5.1, and fix deck validation to match
- Combat fixes: wound (and remove) an agent when its strike is defeated; allow revealing on-guard modify-attack hazards on automatic attacks; preserve fresh phaseState when clearing ahunt group outcomes
- Route influence-check-boost short events through the chain of effects; reject Withdrawn to Mordor (dm-165) with no valid target
- Resolve raw player/company/instance codes in legal-action text so action labels read naturally

### Web Client

- Add a setup-step instruction banner for deck-draft clarity and a select-company prompt banner in the all-companies view
- Add GCCG `.deck` file import and Markdown deck notes (type, challenge-deck data) to the decks page
- Hide face-down deck-top order after "Revealed to all Watchers" (dm-85); show revealed opponent hand cards to the viewing player
- Board UI fixes: tap Adûnaphel/Ûvatha permanent-events, make item-borne cancel-attack (Torque of Hues) clickable in combat, fix the combat arena collapsing the site card onto defenders, and fix Daelomin at Home (td-11) discard button and hazard-limit display
- Fix strange `p1`-style code labels on deck-arranging actions

### Cards

- Certify ~35 more cards across all sets — characters, factions, items, agents, and hazards — including Strider (ba-1), Khamûl the Easterling (tw-47), Círdan (tw-137), Merry (tw-170), Elves of Lindon (tw-226), Palantír of Minas Tirith (tw-299), Southrons (tw-329), Variags of Khand (tw-357), Smaug Ahunt (td-70), Inner Cunning (dm-68), Longbottom Leaf (ba-30), To Fealty Sworn (ba-33), and Unabated in Malice (ba-26)

### Infrastructure

- run-ai: retry transient outages instead of dying silently, reset (not burn) requests on API capacity/usage limits, and sweep open PRs each loop to fix conflicts, comments, and failing CI, with a visible heartbeat
- Mail: add success/failed end states and finalize processed messages by PR outcome
- Resolve PR merge/close state via the `state` field; preserve unknown fields in `secrets.json` across lobby-server restarts
- Test policy: run only changed tests locally; full suites move to PR review

## 0.45.0 — 2026-07-02

Challenge Deck V

### Game Engine

- Implement the MEBA (The Balrog) rules spec: The Balrog bears but cannot use items (§3), Balrog movement restrictions with Barad-dûr exceptions (§6/§7), Challenge the Power 9–10 band and per-turn limit (§8), destination-based card draws even at Darkhavens (§11), Balrog organization-phase rules (§12–16), the opponent ban on Balrog-banned cards (§17), and ignoring Balrog automatic-attacks once the Balrog is in play or defeated (§18)
- Add avatar-specific sweep-and-gather (rule 3.09), follower influence protection (3.08), and the mid-strike hazard limit (8.12)
- Add the mirror-match ban exemption (3.10), Fallen-wizard avatar declaration (1.37), and a discard-character organization action (3.22)
- Defer follower general-influence subtraction while the follower relationship is suspended in combat (3.13/3.46/8.21)
- Real engine fixes uncovered by rules work: end-of-turn site replacement (7.02), combat fixes for rescue attacks and prisoner handling (8.31/8.36), and alignment-based item usage (9.20) with fixture fixes for as-122/le-304
- Add movement/hazard engine work for illegal movement, region-modification effects, and hazard-limit rules (5.04/5.09/5.21)
- Add the balrog-specific keyword to BA cards marked as such in their text
- Refuse to start an AI game without a selected deck

### Rules & Tests

- Rule-test coverage rises to 267/330 (80.9%): remaining deck-construction tests (section 01), the last untap-phase tests (02, now 100%), twelve more organization-phase tests (03), eleven movement/hazard tests (05), seven site-phase tests (06), end-of-turn (07, now 100%), combat tests (08), agents/events/items tests (09), and the corruption/influence/actions-timing/endgame suite (10)
- Add MEBA confirmation tests for item bearing (§3) and automatic attacks (§18)

### Card Certifications & Data

- Certify 20 cards: The Balrog's avatars and Under-deeps sites — Bûthrakaur (ba-5), Crook-legged Orc (ba-6), Great Shadow (ba-62), Orders from the Great Demon (ba-70), Moria (ba-93), The Under-gates (ba-100), The Under-leas (ba-102), The Under-vaults (ba-103) — plus Ancient Black Axe (as-122), Iron Shield of Old (as-127), Thrall-ring (as-133), Troll Lout (le-44), Barrow-wight (le-61), Wild Trolls (le-100), Call of Home (le-105), Muster Disperses (le-126), War-warg (le-156), Catch an Elusive Scent (le-175), Broad-headed Spear (le-304), and Glittering Caves (le-376)
- Add the Balrog challenge deck V (Great Shadow) from the CCG Challenge Decks Guide, fully data-complete and certified
- Remove the development-only decks and the sample all-hero-sites deck
- Move Ill-favoured Fellow to characters in challenge deck O
- Fix Cracks of Doom (tw-205) image filename casing

### Infrastructure

- Stop gating card certification on the full test suite
- Make certify-card's PR title and verified-status update mandatory and self-checked

## 0.44.0 — 2026-07-01

Challenge Deck O

### Game Engine

- Restrict Fallen-wizard avatar play to its declared home site (rule 2.II.2.1.F1) and count a Fallen-wizard as their declared avatar before it enters play
- Treat Fallen-wizard companies as hero for detainment purposes (rule 2.IV.vii.F1)
- Fix Fallen-wizard movement across mixed-alignment sites
- Hidden Haven: pair its Ruins & Lairs site at draft time, force site selection before the draft proceeds, auto-skip starting-site selection when it set the site, keep factions/allies naming the site playable, and cancel M/H keyed-creature attacks at Hidden Haven sites
- Thrall of the Voice: gate one drafted character per recruitment vehicle and draft it without spending a separate character pick
- Draft a Fallen-wizard Stage resource as the round's action so the game proceeds, and play site-targeting Stage resources during the organization phase (rule 5.F1)
- Restrict stage-resource permanent events to the organization phase
- Implement Fallen-wizard free general influence and surface stage points in the player metrics
- Add a generic dice-check resolution and collapse muster, glamour, cvcc ally-discards, call-of-home, and body-check onto it (P08); add a return-character-to-hand verb
- Route long-event and permanent-event enters-play and the discard-self verb through the move primitive; add in-play destinations and a chain source (P06)
- Generalize prisoner rescue to take-prisoner cards (Troll-purse dm-95, Flies and Spiders dm-58)
- Offer a cancel window for each-character automatic attacks; fix The Worthy Hills (le-415) each-character auto-attack
- Fix the trophy no-disappear bug and complete `resolveInstanceId` plus the no-card-disappears invariant check (P03)
- Fix influenced characters' hazards being dropped instead of discarded, and Free Council corruption checks discarding attached hazards twice
- Fix Brigands offering non-item cards as discard targets and Stone Trolls' leader-control influence variant
- Default site-targeting permanent events (Double-dealing) to the focused company

### Card Certifications & Data

- Certify Eyes of the Shadow (dm-56), Troll-purse (dm-95), and Variag Camp (le-411)
- Add the remaining 81 The Balrog (BA) cards via `add-card.mjs`

### Web Client

- Highlight the name of the player whose turn it is and fix browser focus when the opponent has the first turn
- Add a stage-points (SP) breakdown tooltip to the view header and show effective mind in the GI tooltip with printed mind in parentheses
- Fix the GI info-box tooltip ignoring the control-restriction cost (Wizard's Myrmidon)
- Render on-guard cards above the site-attachment strip and site-bound cards beneath their site
- Surface Power Built by Waiting tap/untap on the game board and render Thrall of the Voice beside its drafted character
- Fix resolve-strike button labels for wounded and untapped characters
- Reveal drafted Hidden Haven and its paired site to the opponent in the draft projection

### Text Client

- Emit body-check outcomes as text notifications so they show in the log

### Infrastructure

- Gate the card tests in CI (P01) and add an architecture roadmap planning doc
- Break the engine↔barrel import cycle with a lint guard (P02) and invert the chain↔movement-hazard cycle (P09)
- Close `TriggeredAction`'s `type` discriminant into a literal union and discriminate its verb families (P05)
- Brand id-keyed state records with `ById<V>` (P12) and split the site-rule effect family out of `types/effects.ts` (P04)
- Split `test-helpers` into a pure re-export barrel over focused modules (P13)
- Extract combat, movement/hazard, agent, and prisoner subsystems out of the monolithic reducers (P09); colocate pending-resolution kinds in a registry (P07)
- Delete dead engine code and consolidate many duplicated constraint, factory, and rendering helpers across engine and client
- Make commit/push/PR deterministic so a skill can't leave work unpushed; harden `run-ai` and `handle-mail` against headless-auth (401) failures

## 0.43.0 — 2026-06-24

The White Hand Rules

### Game Engine

- Implement The White Hand (MEWH) Fallen-wizard rules: stage points and Wizardhavens (§1, §3), Fallen-wizard marshalling points (§4), corruption-class resolution (§6), forced region movement (§7), attack permissions (§8), site-tap alignment matching (§10), Fallen-wizard mind-5 character limit (§11), and Fallen-wizard-leaves-play discard (§12)
- Implement MEWH Orc/Troll company composition and the no-hero-permanent-event / hero-item-on-Orc-Troll-bearer restrictions (§9)
- Implement the MEWH stage-resource discard action (§2), confirm the One Ring victory gate (§5), and apply the gold-ring −1 corruption modifier (§10)
- Add the White Hand (MEWH) rules implementation spec; mark §13 optional rules out of scope
- Add the anti-Fallen-wizard sideboard (MEWH, 10 cards) with combined deck limits
- Implement Fallen-wizard free general influence (CoE 3.09)
- Draft Stage resources during the character draft and enforce the agent-draft restrictions (rules 1.41, 1.42, 1.44, 1.45)
- Reveal drafted Stage resources simultaneously with the opponent's pick; keep them draftable while a character pick is pending
- Hidden Haven: pair a Ruins & Lairs site at draft time (CRF 22) and allow pairing while a character pick is pending
- Route fetch-to-deck and draw-cards short events (e.g. Dark Tryst) through the chain of effects
- Make site movement alignment-aware for multi-printing locations
- Announce both players' alignments in the text log when the game begins

### Card Certifications

- Certify the core White Hand cards: Saruman (wh-9), Isengard (wh-56), The White Towers (wh-58), A Strident Spawn (wh-61), Double-dealing (wh-66), The Fortress of Isen (wh-68), Fortress of the Towers (wh-69), Gatherer of Loyalties (wh-70), Great Patron (wh-72), Guarded Haven (wh-74), Hidden Haven (wh-75), Thrall of the Voice (wh-82), Wizard's Myrmidon (wh-84), Half-orcs (wh-87), The Forge-master (wh-117), Man of Skill (wh-119), Saruman's Machinery (wh-120), and The White Hand (wh-122)
- Certify additional hero, minion, and dragon cards across TW, LE, DM, TD, and AS sets (Swordmaster, Ambusher, Old Man Willow, Slayer, Vôteli, Wacho, A Chance Meeting, Dark Tryst, Misty Mountain Wargs, Stone Trolls, Hall of Fire, Redoubled Force, and more)
- Build the recruitment-vehicle and Wizardhaven-conversion mechanics behind Thrall of the Voice and Hidden Haven

### Card Data

- Port the full Against the Shadow (AS) card set into the engine data
- Define the remaining White Hand (WH) cards

### Web Client

- Scale the hand arc to fit so large hands stay on-screen
- Give UI card copies a distinct id so FLIP animations don't slide them from the original
- Show general influence and stage points for Fallen-wizard avatars in the card-zoom info; use a dash for missing values
- Show drafted Stage resources during the draft and clear the stale Hidden Haven hint
- Add a deck-editor error for uncertified cards; rename the editor section to "FW Sideboard" and support stage-card browsing
- Resolve card names in the reserve-creature action description

### Infrastructure

- Make card certification robust against a dirty working tree blocking the loop

## 0.42.0 — 2026-06-21

Against the Shadow

### Game Engine

- Implement Against the Shadow (MEAS) rule mechanics: creature-as-auto-attack, hoard items, off-to-the-side cards, region movement limits, and under-deeps sites
- Add the Against the Shadow rules implementation spec
- Enforce the hazards-equal-resources play-deck rule (CoE 1.5)
- Make site movement alignment-aware for multi-printing locations
- Fix item click forcing store over transfer in the browser UI

### Card Data

- Define all Against the Shadow (AS) cards
- Define all The Lidless Eye (LE) cards
- Define all The Dragons (DM) cards
- Define all The Dark Minions (TD) cards

### Web Client

- Add a phase progress meter to the game board
- Remove the instruction-text slot and relocate hints to the phase meter
- Use action wording for the strike tap choice
- Brighten company-nav arrows and label them in the shift overlay

### Infrastructure

- Add bug-report / feature-request icons to the lobby nav

## 0.41.0 — 2026-06-20

Challenge Deck J

### Card Certification

- Certify the full Challenge Deck J (Seducing Nations of Men) minion pool to 100%
- Certify the Easterling/Southron faction set: Easterlings (le-264), Southrons (le-287), Haradrim (as-63), Wain-easterlings (as-66), Corsairs of Rhûn (as-114), Balchoth (le-260), and Asdriags' Southron Oasis (le-404)
- Certify minion leaders Jerrek (le-17), Odoacer (le-28), Hador (le-14), and Indûr the Ringwraith (le-54)
- Certify minion resources Ready to His Will (le-220), Isengard (le-384), Crooked Promptings (le-178), The Tormented Earth (as-102), Hold Rebuilt and Repaired (as-88), Skies of Fire (le-228), Weariness of the Heart (le-149), and Focus Palantír (le-184)
- Certify minion items Palantír of Orthanc (le-334) and Secret Book (as-131)
- Certify Corpse-candle (le-67) and minion sites Easterling Camp (le-371) and The Wind Throne (le-413)

### Game Engine

- Fix off-by-one influence numbers on 9 factions and refresh stale influence-need expectations
- Fix Rebel-talk to defer general-influence subtraction to the next organization phase
- Record canceled attacks as faced (e.g. Orc-lieutenant +4 prowess)
- Allow sage allies (e.g. Treebeard) to tap for skill-only cards
- Fix The White Tree to find a stored Sapling in the marshalling-point pile
- Fix Little Snuffler (dm-108) body check
- Fix organization phase locking out movement after an end-of-org play

### Web Client

- Fix Marvels Told discard tooltip showing "?" for the target card
- Fix Poisonous Despair magic skill and allow searching skills in the deck editor

### Card Data

- Add the missing The Wizards (TW) cards, completing the set at 500/500
- Mark magic on the relevant cards

## 0.40.0 — 2026-06-15

Challenge Deck I

### Card Certification

- Certify the full Challenge Deck I (Morgul Rallying Cry) minion pool to 100%
- Certify The Witch-king (le-58), Orc Brawler (le-30), and Horseman in the Night (le-16)
- Certify leader-controlled factions le-262/275/279/281/282/291, including Orcs of Udûn (le-282) and Nûrniags (le-273)
- Certify Asdriags (as-111), That Ain't No Secret (le-240), Gifts as Given of Old (le-188), and Awaiting the Call (le-165)
- Certify Last Child of Ungoliant (le-153)
- Certify Doors-of-Night hazards Foul Fumes (tw-36), Long Winter (le-117), and Snowstorm (tw-91)
- Certify Cruel Caradhras (td-9), Scatha Ahunt (td-61), Withered Lands (td-85), and Above the Abyss (as-77)
- Certify minion sites Minas Tirith (le-391), Cirith Gorgor (le-361), Cirith Ungol (le-362), and Nûrniag Camp (le-396)
- Certify Helm of Fear (as-126) and Great Bats (as-74)

### Game Engine

- Implement CoE rule 5.31 force-return-to-origin and the Doors of Night site-tap subsystems
- Expose the owning player's alignment to tap-sites-in-play effects
- Allow `buildForceReturnMHState` to accept the moving player's alignment
- Improve site validation

### Text Client

- Share the `parseServerMessage` helper across text clients

### Web Client

- Share `escapeHtml` across lobby browser modules

### Infrastructure

- Consolidate duplicated rule-test fixtures into `test-helpers` (`buildTwoCompaniesAt` and others)
- Unify duplicate `resolvePath` into a shared path-resolver module
- Reduce duplication and unsafe casts in `recompute-derived`
- Add typed effect-finder helpers, an `asViable` helper, and a `notPlayable()` builder for legal-actions

## 0.39.0 — 2026-06-11

Deck Editor and Validator

### Web Client

- Add a card browser to the deck editor with [+] buttons on the Pool, Resources, Hazards, and Sideboard sections
- Card browser filters: alignment and type groups, character category icons, resource category toggles, starting-item toggles, and a clear-all button
- Card browser search matches card name, card text, and keywords
- Add a starting-items selector and an Add All button to the card browser
- Add site browsing to the deck editor with distinct hero/minion site colors
- Add a new-deck button to My Decks with a pre-filled sites section
- Run deck validation in the deck editor
- Add clear-section buttons to deck editor sections and always confirm section clears
- Unify ally/faction colors, split the minion resource palette, and render The Balrog avatar in deep red
- Card browser polish: corner X close button, "Add a card" title, uncut hover outline, fixed collapsing name boxes, and the target section named in the browser title
- Re-enable deck editing buttons and reserve preview image space while loading

### Game Engine

- Announce deck legality to both players when a game starts
- Fix minion challenge deck pools exceeding the 10-character limit

### Card Data

- Add The Balrog and fallen-wizard avatar card data
- Add the starting-item keyword and tag eligible cards, narrowing the category per card rules
- Fix card data per CoE database checks
- Mark all region cards as certified

### Infrastructure

- Code-quality refactors (PRs #918–#926): shared tooltip-menu helper, browser JSON API helpers, shared dialog builder, company-count helpers, shared text-client plumbing, lobby route auth/error scaffolding, attachment reducer helpers, server connection/child-process dedup, and logEvaluated consolidation

## 0.38.0 — 2026-06-10

Challenge Deck H

### Card Certification

- Certify the Uruk-hai and Half-orc characters: Ill-favoured Fellow (wh-5), Lugdush (wh-6), Sly Southerner (wh-10), Grishnákh (le-12), Orc Tracker (le-34), Ufthak (le-48) — race keywords plus body-check discard rules
- Certify Hoarmûrath the Ringwraith (le-53) — Darkhaven hand-size bonus and per-mode stats
- Certify the Undead creatures: Ghouls (le-73), Stirring Bones (le-92), Wisp of Pale Sheen (dm-113), Plague of Wights (le-130), Ghosts (le-72) — and Orcs of Mirkwood (le-277)
- Certify minion sites: Dead Marshes (le-364), Mount Doom (le-393), Mount Gram (le-394), Sarn Goriwing (le-401), Shelob's Lair (le-402)
- Certify Strange Rations (le-345), Blasting Fire (wh-51), Records Unread (as-130), Snaga-hai (le-286), Sneakin' (le-231), War-wolf (le-157), Great Lord of Goblin-gate (as-75)
- Certify Fell Rider (le-183), Vile Fumes (wh-54), Exhalation of Decay (dm-55)
- Challenge Deck H (Stealthy Tribe) is now 100% certified

### Game Engine

- Implement The One Ring win conditions for all four alignments
- Wire Ringwraith avatars' per-mode stat modifiers
- Fix Orc-scout half-size omission; read Barad-dûr gold-ring modifier from card data

### Web Client

- Deck editor: add +/− quantity buttons to card rows and a near-fullscreen character card browser with name search, hover preview, and deck-alignment filtering (temporarily hidden behind a CSS flag)

### Infrastructure

- Deduplicate company/character text rendering, in-play checks, and site-grouping logic; extract item/ally context-building helpers

## 0.37.0 — 2026-06-08

Challenge Deck G

### Card Certification

- Certify Dwar the Ringwraith (le-52), Bold Thrust (le-172), Burning Rick, Cot, and Tree (le-173), Diversion (le-180), I'll Report You (le-196), Under His Blow (le-247), Swarm of Bats (le-237), Swift Strokes (le-238)
- Certify Grey Mountain Goblins (le-266), Ice-orcs (le-270), Orcs of Gundabad (le-276)
- Certify Gleaming Gold Ring (le-311), The Arkenstone (le-418), Thrór's Map (as-134)
- Certify Dire Wolves (le-68), Giant Spiders (le-75), Wargs (le-98), Watcher in the Water (le-99), Wolves (tw-114)
- Certify Summons from Long Sleep (as-39), Stay Her Appetite (le-140), Bûrat (as-1), Orders from Lugbúrz (as-94)

### Game Engine

- Fix a large class of "card disappearance" bugs: dispatch hazards attached to characters that are eliminated, discarded, influenced away, or removed during combat (including CvCC) to the hazard player's discard pile
- Revert followers to general influence (or discard their hazards) when their controlling character dies or is discarded
- Return the destination site to the location deck when a moving company is merged into another
- Stored items now go to the marshalling-point (kill) pile
- Add missing `findIndex`/`-1` guards across site, organization, untap, movement-hazard, event, influence, and sideboard reducers to prevent crashes
- Implement `validateDeck()` with structured per-section `DeckValidationError`, covering deck-construction rules (unique/mind limits, avatar alignment, banned cards, faction race, location-deck site types, pool limits)

### Rules Tests

- Implement rule tests across deck construction (1.04, 1.05, 1.09, 1.10, 1.12, 1.13, 1.14, 1.16, 1.17, 1.19, 1.20, 1.26, 1.27, 1.28, 1.50), organization (3.04, 3.05, 3.41), combat (8.25, 8.27, 8.39), and events (9.09, 9.11)
- Specs for the One Ring win condition across every alignment, plus result recording

### Web Client

- Show "no tap, −3 to roll" label for the noTap grant-action variant
- Remove the "You have NEW mail" system notification on mail delivery

### Decks

- Remove unplayable Palantír/Scroll resources from Challenge Deck F; fix incorrect site card IDs in minion challenge decks

### Infrastructure

- Guard the pseudo-AI launcher against `ERR_IPC_CHANNEL_CLOSED`
- Add a Game Saving section to the player guide

## 0.36.0 — 2026-06-04

Challenge Deck F

### Card Certification

- Certify Lagduf (le-18), Lieutenant of Morgul (le-22), Muzgash (le-25), Tros Hesnef (le-46), Radbug (le-38), Orc Veteran (le-35)
- Certify Tûma (as-5), Wûluag (as-6): implement troll-trio buddy mechanics
- Certify Dancing Spire (as-143), Gold Hill (as-148), Irerock (as-151)
- Certify Caves of Ûlund (le-360), Dale (le-363), Gondmaeglom (le-379), The Lonely Mountain (le-387), Mount Gundabad (le-395), Raider-hold (le-399)
- Certify Minor Ring (le-324), Sable Shield (le-341): implement absorb-wound effect
- Certify Stench of Mordor (le-141), By the Ringwraith's Word (le-174)
- Partial implementation: Bûrat (as-1), Orders from Lugbúrz (as-94)

### Game Engine

- Implement absorb-wound DSL effect for Sable Shield
- Implement troll-trio buddy-play mechanics for Tûma, Wûluag, and Bûrat characters
- Recognize `play-deck` as a valid source token in fetch-from-pile actions
- Remove duplicate effects arrays from troll trio character data

### Web Client

- CvCC combat UI improvements
- Add End key shortcut to toggle full-screen map
- Show Pass button in relevant combat step

### Infrastructure

- Remove snapshot and reset features from dev mode
- Add player guide with instructions for credits, bug reports, and feature requests

## 0.35.0 — 2026-06-02

The Liddless Eye

### Game Engine

- Implement company composition rules 3.24–3.26: company size limits, race-mixing restriction, and leader restriction
- Implement rule 9.23: gold ring EOT automatic test at darkhavens
- Implement rule 2.09: both piles empty triggers play-deck exhaustion check
- Implement rule 8.22: creature MP awarded by alignment of defeating company
- Implement rule 2.07: permanent events discarded when company loses all characters
- Implement 6 missing MELE (Lidless Eye) features: Ringwraith body check, covert/overt modes, trophies, item MP by alignment, One Ring win condition, and audience reveal at darkhavens
- Extend `cancel-influence` DSL effect with `requiredSkill` and `targetKindFilter` fields
- Add site-phase gold ring auto-test DSL support
- Fix CvCC: use site-name comparison for declare-company-attack reducer
- Fix CvCC: match opponent companies by site name for initiation check
- Fix CvCC: Eagles' Eyrie attacker-chooses-defenders rule not applied
- Fix combat: treat `modify-attack` as combat-only in short-event playability checks
- Fix le-174: enforce ringwraith-at-same-site condition for By the Ringwraith's Word
- Fix le-174: require character target for play
- Fix sideboard: prevent card identity leak via lastActionCardDefs on exchange

### Web Client

- Add Attack button for declare-company-attack step in CvCC
- Fix cancel-river tooltip to include character name when multiple rangers can act
- Add two-step target selection for character-targeting permanent events

### Card Certification

- Certify le-7: Dôgrib
- Certify le-219: Poisonous Despair
- Certify le-278: Orcs of Moria
- Certify le-333: Palantír of Minas Tirith
- Certify le-339: Red Book of Westmarch (minion)
- Certify le-343: Scroll of Isildur (minion)
- Certify le-352: Barad-dûr
- Certify as-68: Bow of the Galadhrim
- Certify as-76: Regiment of Black Crows
- Certify as-123: Dwarven Ring of Thélor's Tribe
- Certify as-124: Dwarven Ring of Thrár's Tribe
- Certify dm-109: Nameless Thing
- Certify td-27: From the Pits of Angband
- Certify wh-43: Crept Along Cleverly
- Certify wh-47: Piercing All Shadows

### Card Data

- Add card data for le-334: Palantír of Orthanc

### Infrastructure

- Fix challenge decks F, I, J: correct card counts and wrong-alignment palantírs/scrolls
- Fix AI runner: log and retry on next_request_id failure instead of silent exit

## 0.34.0 — 2026-05-31

Company vs Company Combat

### Game Engine

- Implement Company vs Company Combat (CvCC) — rules 8.38–8.42: declare company attack, three-phase strike assignment (defender-untapped → attacker-untapped → defender-any), attacker rolls and can be wounded, CvCC strike sequence, alignment restrictions, and hazard restrictions
- Implement company covert/overt status computed from company composition (Orc/Troll/Balrog-avatar presence)
- Block wizard/balrog players from playing agent characters (rules 1.3.W2, 2.II.2.2.5)
- Fix: wizard avatar eliminated (not discarded) on corruption-check roll equal to CP
- Split victory pile into separate MP pile and eliminated pile
- Scale unhandled roll actions by dice success probability (AI improvement)
- Fix: `company.moving` filter incorrectly true for stationary companies
- Add Under-deeps / surface map schematic with level-based company visibility
- Fix: agent character restoration — default agents to `[]` when restoring older saves

### Card Certification

- Certify le-179: Deeper Shadow (site-path transform, hazard-limit, conditional corruption check)
- Certify le-212: Not Slay Needlessly
- Certify le-225: Ruse (diplomat/covert cancel-attack)
- Certify le-226: Secrets of Their Forging
- Certify le-241: That's Been Heard Before Tonight (partial; general-influence permanent-event)
- Certify le-246: To Satisfy the Questioner
- Certify le-253: Weigh All Things to a Nicety
- Certify le-296: Woses of the Eryn Vorn
- Certify as-90: Join With That Power
- Certify as-101: Tokens to Show (new faction card)
- Certify as-108: Well-preserved

### Documentation & Specs

- Add local CRF 22 copy; use it in bug-report skill
- Add MELE missing-features spec (`specs/2026-05-31-mele-missing-features.md`)
- Update CvCC plan to match current codebase file structure

## 0.33.0 — 2026-05-27

Map

### Web Client

- Add Middle-Earth map image stitched from Heinrich-Barth tile set
- Implement radar minimap overlay (fixed bottom-right, matches map aspect ratio)
- Implement full-screen map overlay with zoom, pan, and keyboard dismiss
- Show current company locations and destination dots on both radar and full map
- Show opponent company locations and destinations on full map
- Show agents on map radar and full-screen overlay
- Add Under-deeps schematic and movement overlay
- Add two-line tooltip (company name + site name) on full-map dots
- Spread overlapping company dots radially
- Generalize visual-mode action buttons into a panel above the radar
- Fix radar not appearing; fix keyboard crash on undefined `e.code`

### Game Engine

- Fix: faction-influence-roll free DI not available when follower is present
- Fix: Muster (and influence-boost events) shown as playable before influence attempt declared
- Fix: Torque of Hues in hand must not be offered for cancel-attack
- Fix: summon-card collision — scan characters/agents when minting instance ID
- Fix: `activeConstraints` not included in faction-influence-roll need calculation

### Infrastructure

- Unify `dodge-strike`, `modify-strike`, `reroll-strike` into `strike-modifier` DSL effect
- Unify `modify-attack-from-hand` into `modify-attack` with `fromHand` flag
- Replace hardcoded palantír text/name checks with `can-use-palantir` flag
- Merge `tap/untap-hazard-limit` into `hazard-limit-swap`; keyword-based One Ring check
- Fold three zero-field effects into `play-flag`
- Generalize two single-use DSL types to reduce engine special-cases
- Add 17 named engine helpers (`defById`, `playerById`, `findById`, `companyById`, `hazardPlayer`, `activePlayerState`, `setupStepContext`, `diceRollEffect`, `companySubphaseScope`, `matchesDefinition`, `matchesContext`, `resolveDef`, `cardName`, `characterEntries`, `characterIds`, `characterEntries`, `countConstraintsFromDefinition`)
- Remove dead engine exports; simplify redundant double casts on branded IDs

### AI

- Fix: AI scores movement toward sites where resource events can be played
- Fix: AI movement score boost to fix AI staying idle with playable items

## 0.32.0 — 2026-05-25

Challenge Deck E

### Card Certification

- Certify tw-122 (Arwen): +7 DI usable only against Aragorn II
- Certify tw-129 (Bergil): character with no special effects
- Certify tw-149 (Faramir): +2 DI against Rangers of Ithilien faction
- Certify tw-151 (Forlong): check-modifier effects
- Certify tw-166 (Imrahil): +2 DI against Knights of Dol Amroth
- Certify tw-196 (Beautiful Gold Ring): fix corruptionPoints, add test
- Certify tw-224 (Elf-stone): +2 DI vs Elf character/faction, no duplication per character
- Certify tw-266, tw-274 (grant-skill effect)
- Certify tw-289 (Narsil): +1 prowess and +1 direct influence, 2 CP
- Certify tw-316 (Return of the King): Aragorn II only, Minas Tirith, +3 DI, blocked by Denethor II
- Certify tw-330 (Star-glass): cancel-attack/modify-attack with bearer-tap cost
- Certify tw-349 (Thorough Search): extra scout item play without site tap
- Certify tw-352 (Tower Guard of Minas Tirith): +1 DI vs Dúnedain, influenceNumber 8
- Certify tw-82 (Pûkel-men): base keying {S}{D}, alt keying 10 named Pûkel regions
- Certify le-71 (Ent in Search of the Entwives): detainment vs hero/covert
- Certify le-91 (Sons of Kings): playable only against minion companies
- Certify le-128 (Nothing to Eat or Drink): company-targeting permanent hazard with -1 prowess/body
- Certify as-34 (Power Built by Waiting): tap for +1 hazard limit, no-auto-untap
- Certify td-4 (Bairanax Ahunt): ahunt Dragon attack, base regions + Doors of Night extension
- Certify td-34 (Incite Denizens): duplicate auto-attack at R&L sites

### Game Engine

- Implement grant-skill DSL effect (tw-266, tw-274)
- Implement gold ring test replacement mechanic (Rules 9.21/9.22)
- Auto-advance through set-hazard-limit and order-effects steps in MH phase
- Fix: Muster (tw-288) not playable during movement-hazard phase
- Fix: game hang when corruption checks queued for eliminated character
- Fix: Tidings of Bold Spies incorrectly offered against stationary companies
- Fix: Noble Steed cannot cancel strike when it is itself the strike target
- Fix: New Friendship shown as playable during movement-hazard phase
- Fix: Goldberry cancel-attack not offered when card is in hand
- Fix: ally play-target site filter not evaluated during site phase
- Fix: correct all straight-apostrophe mismatches in card data
- Fix: correct card name accents and punctuation (Bert/Tom/William troll trio)

### Web Client

- Toggle between all-companies view and combat arena during battle

### AI

- Recognize DSL-based items as playable at movement destinations
- Preserve AI deck selection when lobby deck list refreshes
- Use hero Beorn's House in Radagast challenge deck

### Infrastructure

- Fix: show opponent sideboard count instead of always zero
- Docs: add game map visualization spec

## 0.31.0 — 2026-05-23

Challenge Deck D

### Card Certification

- Certify tw-119 (Annalena): unique elf character with no special effects
- Certify le-143 (Tidings of Bold Spies): implement duplicate-site-auto-attacks effect
- Scaffold le-142 (Thrice Outnumbered) and as-68 (Bow of the Galadhrim)

### Game Engine

- Implement duplicate-site-auto-attacks DSL effect (le-143)
- Fix A Friend or Three to allow DI boost during influence-attempt chain
- Fix Great-road haven-return to properly handle site card lifecycle
- Fix Great-road to use `targetCompanyId` for company-targeted short events
- Fix Hundreds of Butterflies to restrict to characters in the active moving company
- Fix Dwarves Are upon You! to not be offered as chain response before combat starts
- Fix Lucky Search: enforce play-window `siteTypes` restriction at haven
- Generalize 5 single-card DSL effect types into shared primitives (removes ~240 LOC)
- Extract `getOnEventEffects` helper to eliminate on-event scanning boilerplate
- Remove duplicate and orphaned JSDoc blocks across engine reducers

### Rules Tests

- Implement rules 1.04 (unique card limits), 1.05 (agent mind limit), 1.57 (dice rolling)

### AI

- Use MP-based scoring in AI movement planner
- Skip store-item action when it yields no additional marshalling points
- Improve Foolish Words play strategy (target character with highest free DI)

### Infrastructure

- Fix set haven/darkhaven site qty to 1 in all deck files
- Restore missing 2nd Promptings of Wisdom in challenge-deck-d sideboard
- Improve test readability across rules tests

## 0.30.0 — 2026-05-19

Challenge Deck C

### Card Certification

- Certify (hazard creatures): Abductor (tw-1), Brigands (tw-17), Lawless Men (le-82), Stout Men of Gondor (as-21), Sellswords Between Charters (le-89), Rank upon Rank (dm-80), Horse-lords (le-78), Thrice Outnumbered (le-142), Wain-easterlings (as-60)
- Certify (hazard events): Glamour of Surpassing Excellance (as-49)
- Certify (resources): Bow of the Galadhrim (as-68), Torque of Hues (tw-351), Beornings (tw-197), Easterlings (tw-222), New Friendship (tw-292), A Friend or Three (tw-189), Men of Dorwinion (tw-278), Hundreds of Butterflies (dm-142), Fellowship (tw-240), Quickbeam (tw-307), Thranduil (tw-184), Halbarad (tw-162), Háma (tw-165), Beorn (tw-126)
- Certify (items): Noble Steed (wh-33), Bow of Dragon-horn (td-102), Thrór's Map (td-158), Wormsbane (td-172), Bounty of the Hoard (td-101), Lucky Search (tw-269), Great-road (tw-249), Flatter a Foe (td-116), Men of Dale (td-138)
- Certify (hazard/event): The Under-galleries (dm-37)

### Game Engine

- Implement `force-discard-one-company-item` effect (Brigands tw-17)
- Implement `discard-on-wound` engine support (Abductor tw-1)
- Implement `cancel-attack` for items with self-and-bearer cost (Torque of Hues tw-351)
- Implement `cancel-strike` for mounts (Noble Steed wh-33)
- Implement `check-modifier` for Dúnedain influence (Easterlings tw-222)
- Implement `no-attack-site-keyed` flag (Quickbeam tw-307)
- Implement `deck-search-attack` engine (Lucky Search tw-269)
- Implement `ahunt-attack` effect (Scorba Ahunt td-64)
- Implement `flattery-cancel-attack` mechanic (Flatter a Foe td-116)
- Implement `stolen-knowledge` site rule (The Under-galleries dm-37)
- Implement `discard` on Thrór's Map to untap Dragon lair site
- Implement `company-modifier` and membership-change discard (Fellowship tw-240)
- Implement `hoard-bounty` site-phase event (Bounty of the Hoard td-101)
- Implement taking-prisoner rules (CoE 8.35/8.36), certify Flies and Spiders hazards (dm-58, dm-179)
- Implement `company.containsDiplomat` for New Friendship (tw-292)
- Implement `subtract` op for `enemy-modifier` (Wormsbane td-172)
- Implement `strikesModifier` on `modify-attack` (Bow of Dragon-horn td-102)
- Implement `end-of-org` haven restriction and movement bonus (Great-road tw-249)
- Implement rule 1.53 hand-size-modification tests
- Fix: `players` field changed to tuple — fix type error
- Fix: `perf` incremental TypeScript build cache (5s → 0.4s on no-op)
- Fix: creatureRace test assertions normalized to 'man' for Men creature cards

### Infrastructure

- `run-ai`: add `max-iterations` argument and fail-fast on handle-mail error

## 0.29.0 — 2026-05-12

Dark Minions Rules

### Game Engine

- Implement under-deeps movement: organization actions, M/H reveal, roll step, and Balrog sites (rules 10.1–10.3)
- Implement generalized auto-attack system: dynamic second auto-attacks from hand (DM Under-deeps), permanent-event-sourced attacks (Balrog, Spawn), and Nazgûl permanent-event attacks
- Implement `discard-item` strike effect (dm-43 An Article Missing)
- Implement `discard-minors-for-major` site rule (dm-32 Hermit's Hill)
- Implement `cancel-first-attack-if-in-play` effect (dm-38 The Under-gates)
- Implement short-event `on-event: self-enters-play → add-constraint` for `site-phase-do-nothing` (tw-53 Lost in Free-domains)
- Fix: faction influence using full DI instead of free DI
- Fix: under-deeps sites incorrectly offered via region movement
- Fix: strike-event and reroll-strike cards resolve immediately (no spurious sub-chain)
- Fix: `play-short-event` routing when both chain and combat are active (hazard chain responses now reach correct handler)
- Fix: nightly test failures from uncomputed effectiveStats and stale baseline
- Fix: Unicode hazard name matching in creature DSL conditions (curly quotes, û)
- Refactor: remove `corruptionModifier` field — replaced by generic `check-modifier` DSL effect
- Add Roll button and dice feedback UI for under-deeps movement
- Certify: Lost in Free-domains (tw-53), An Article Missing (dm-43), The Gem-deeps (dm-30), The Iron-deeps (dm-33), The Pûkel-deeps (dm-34), The Sulfur-deeps (dm-35), The Under-courts (dm-36), The Under-gates (dm-38), The Under-grottos (dm-39), The Under-leas (dm-40), The Under-vaults (dm-41), Urlurtsu Nûrn (dm-42), Hermit's Hill (dm-32), Haudh-in-Gwanûr (dm-31), The Dwarves Are upon You! (dm-124)
- Certify (hazard creatures): Cave Worm (td-8), Giant Spiders (tw-40), Lesser Spiders (td-42), Neeker-breekers (tw-493), Wargs (tw-109), Watcher in the Water (tw-110)
- Certify (hazard events): Despair of the Heart (tw-27), Full of Froth and Rage (as-30), Cunning Foes (dm-50), The Dwarves Are upon You! (dm-124)
- Certify (characters): Boromir II (tw-134), Dori (tw-141), Fíli (tw-150), Gimli (tw-159), Glóin (tw-160), Kíli (tw-167), Óin (tw-172), Pallando (tw-175), Thorin II (tw-183), Drór (dm-6), Bill Ferny (dm-3), Wormtongue (dm-27), The Grimburgoth (dm-15), Fori the Beardless (dm-11)
- Certify (resources): Durin's Axe (tw-212), Iron Hill Dwarves (tw-261), The Old Thrush (tw-346), Not at Home (td-143)
- Certify (sites, 30+): multiple TW hero sites, AS minion sites, DM sites, TD sites

### Bug Fixes

- Fix: dodge reveal card identity to opponent when played
- Fix: hide fetched card identity from opponent toast for fetch-from-pile
- Fix: hazard short event incorrectly placed in cardsInPlay during fetch resolution
- Fix: bearer-cannot-untap must not block healing at a haven
- Fix: allow regular items to be stored at Havens
- Fix: short events not accepted during end-of-turn discard and signal-end steps
- Fix: wire tap-item-for-strike action to combat UI item click handler
- Fix: Halfling Strength heal option incorrectly offered outside organization phase
- Fix: reclassify Alone and Unadvised as hazard-event so Marvels Told can target it
- Fix: Orc-lieutenant on-guard +4 prowess not applied when site auto-attack already faced
- Fix: bearer-cannot-untap inverted — blocked healing instead of allowing it

## 0.28.0 — 2026-05-08

Agent Basics

### Game Engine

- Implement full agent hazard lifecycle: state model, play-agent-hazard, reveal-agent, turn actions (move, return-home, heal, untap, face-down, key-creatures), agent combat with face-down prowess/body modifiers, and agent discarded at end of turn (rules 9.01–9.08)
- Implement agent influence attempt during M/H phase (rule 10.14)
- Implement agent-tapped-for-hazard-effect (rule 9.06) and alignment-specific movement (rule 9.08)
- Implement creature hazard playing and combat resolution via creature-race-choice (rules 5.18–5.19)
- Fix: agent movement limited to same/adjacent region (rule 9.02); haven restriction on reveal (rule 9.07)
- Fix: Choking Shadows not playable when no effect can trigger (rule 5.1.2)
- Fix: Slayer cancel-by-tap allows the defending character to tap ("any one character")
- Fix: rule 2.II.7.1 same-origin check uses site definition ID, not instance ID
- Fix: short events can be discarded during end-of-turn phase
- Fix: Vilya and resource short-events playable during combat
- Fix: sideboardAccessedDuringUntap reset at start of each new turn
- Fix: decrement multiAttackCount when cancelling a multi-attack strike (Assassin)
- Fix: on-guard creature reveal requires site-type keying, not region-type
- Fix: agents untap during active player's untap phase
- Refactor: replace underDeeps boolean flag with `under-deeps` keyword on all sites
- Refactor: consolidate 4 single-use DSL effect types into `play-flag` / `stat-modifier`
- Certify: Great Need or Purpose (dm-62) + AgentInPlay remainingActions

### Card Data

- Add all 31 Dark Minions characters to card data
- Add 3 agent hazard events; fix `unique`/`eventType`/`name` across 14 data files
- Add `agent` keyword to DM characters; seed dm-characters with sample agents
- Add 31 new sites: 22 Under-deeps (DM set), 9 hero sites (TW/AS/TD sets)

### Web Client

- Render agents as virtual company blocks in all-companies view
- Highlight agent cards in hand when play-agent-hazard action is legal
- Show both players' actions in the game log panel
- Show dimmed "Waiting…" indicator in action panel when no viable actions exist
- Fix: combat arena z-index so battle info renders above opponent arc
- Fix: AI opponent no longer stuck in setup after game-server rejoin
- Fix: hide hazard limit chip in all-companies view; restore debug scrolling

### Infrastructure

- Add sample agent deck (dwarf characters for development testing)
- Add sample deck containing all 97 hero sites

## 0.27.0 — 2026-04-28

Test Coverage

### Game Engine

- Implement rules 2.07/5.27/5.28/6.17: same-site company cleanup, hazard-player resume, skip empty M/H and site phases
- Fix: allow resource short events in M/H chain; fizzle hazards exceeding limit at resolution
- Fix The Windlord Found Me not tapping the site on play
- Fix The Cock Crows discarding hazard to wrong player's pile

### Web Client

- All-companies view: hide hand arcs, deck boxes, text log, and action buttons; reclaim vertical space
- View toggle button fixed-positioned for consistent placement across modes
- Text log hidden when switching to debug view
- Highlight select-card-bearer characters in company view
- Use highlight-and-click flow for discard-target short events
- Show card-triggered-attack source in combat view
- Increase AI delay for combat actions for better followability
- Correct challenge deck card counts to match official 119-card format

### Rules Tests

- Implement rule tests batch 1: convert 57 `test.todo()` stubs to passing tests (rules 1.x, 2.x, 3.x, 5.x, 6.x, 8.x, 9.x, 10.x)

### Docs

- Glossary: add Score Box entry
- Clarify AI roles and MECCG complexity in README intro

## 0.26.0 — 2026-04-26

Challenge Deck B

### Game Engine

- **Escape fix:** Escape no longer offered as a play-short-event action outside combat (rule enforcement).
- **Corruption card removal:** Tapped bearer correctly applies −3 penalty when attempting corruption-card removal (rule 10.08).
- **Corruption card limit:** Enforced one-corruption-card-per-character-per-turn limit (CoE 7.2.1).
- **Corruption rules 10.07–10.08:** Implemented corruption-cards test and removing-corruption-cards rules.
- **Rescue Prisoners auto-attack:** Bearer selected post-attack; bearer-cannot-untap constraint enforced; clickable store-item shown in browser UI.

### DSL & Cards

- **New DSL primitives:** `cancel-chain-return-to-origin` (Goldberry), `cost-evaluator` unification, `wound-target-character` (Escape), `character-gains-item` event (Lure of Expedience), `pair-resource-with-cof` (Crown of Flowers), `attack-not-canceled` boost (Chill Douser), `reduce-attacks-to-one` + `uncancelable-attack` (Forewarned Is Forearmed), haven-join DSL primitive (Alatar).
- **Challenge Deck B — certified this release (~60 cards):**
  - Hero characters — Gildor Inglorion (tw-158), Beretar (tw-128), Bofur (tw-132), Elladan (tw-143), Elrohir (tw-144), Erkenbrand (tw-148), Orophin (tw-174).
  - Hero resources/items — Rescue Prisoners (tw-315), Escape (tw-229), Muster (tw-288), Shield of Iron-bound Ash (tw-327), Great-shield of Rohan (tw-250), Red Book of Westmarch (tw-313), The Cock Crows (tw-342), Orcrist (tw-295), Sword of Gondolin (tw-336), Book of Mazarbul (tw-201), Blue Mountain Dwarves (tw-200), Gollum (tw-246), Goldberry (tw-245), Corpse-candle (tw-23), Ghosts (tw-37), The Ring's Betrayal (tw-99).
  - Hero sites — Blue Mountain Dwarf-hold (tw-377), Carn Dûm (tw-380), Goblin-gate (tw-398), Lossadan Cairn (tw-409), Mount Gram (tw-415), Mount Gundabad (tw-416).
  - Minion cards — Lure of Expedience (le-122), Lure of Nature (le-123), Veils Flung Away (le-146), Rebel-talk (le-132), Searching Eye (le-136), Covetous Thoughts (le-107), Orc Quarrels (le-216), Ambusher (le-59), Cave Worm (le-65), Hobgoblins (le-77), Marsh-drake (le-84), Slayer (le-90), True Fire-drake (le-95), Goblins of Goblin-gate (le-265), Foolish Words (le-112).
  - Dragons set — Dragon-sickness (td-18), Itangast Ahunt (td-37), Rain-drake (td-57), Sand-drake (td-59), From the Pits of Angband (td-27, partial), Eärcaraxë Ahunt (td-21).
  - Hazards — Seized by Terror (dm-88), Stirring Bones (dm-111), The Moon Is Dead (dm-71), Chill Douser (dm-106), The Windlord Found Me (dm-164), Crown of Flowers (dm-121), Forewarned Is Forearmed (dm-132), Corsairs of Umbar (tw-24).
  - Minion wizard — Alatar (tw-117, haven-jump via DSL primitive).
  - Against the Shadow — Safe from the Shadow (as-54).
  - Vilya (tw-358): stat modifier + conditional fetch + deferred corruption check.

### Web Client

- **Game log panel:** Redesigned as top-right panel with per-game history and scroll.
- **Dice rolls:** Opponent dice rolls shown in game log panel; separate explicit roll actions per player.
- **Hazard limit:** Remaining hazard limit shown instead of total.
- **Card highlighting:** Goldberry and cancel-attack allies/characters highlighted in combat view; Lucky Strike highlighted in hand arc during combat.
- **Combat UI:** Instruction text added for cancel-window sub-phase.
- **Score labels:** HL and small labels added to score displays.
- **Bug fixes:** Eliminated allies sent to eliminated pile (not discard).

### Infrastructure

- **Browser bundles split:** Lobby, game, and deck-editor bundles built separately (esbuild); dev server restart loop fixed.
- **AI strategy code:** Moved from `@meccg/shared` to `@meccg/text-client`; AI client scripts moved from `@meccg/lobby-server` to `@meccg/text-client`.
- **Mail timestamps:** `updatedAt` field added to mail messages.
- **CLAUDE.md:** Split into per-package files for clarity.
- **Cost DSL unification:** All `ActionCost` payments routed through `cost-evaluator.ts`.

## 0.25.0 — 2026-04-23

Dragons Sample Deck

### Game Engine

- **Strike sequence priority (rule 8.12):** Attacker now receives Step 1 priority during strike sequences, matching CoE timing.
- **Skill-required resources (rule 3.iv.5):** Enforce one skill-required resource per strike.
- **Additional minor item (rule 6.13):** Allow an additional minor item after a site-tapping resource.
- **Combat-time permanent events:** Support playing permanent events during combat with a strike prowess modifier path.
- **Visibility model:** Generic `revealedInstances` projection replaces per-case visibility flags; pinned by regression tests for place-on-guard and discard-card.
- **Follower hazards:** Render hazards attached to follower characters.

### DSL & Cards

- **New DSL primitives:** `ward-bearer` (Adamant Helmet), `modify-attack` (Black Arrow), `modify-strike` (Risky Blow), site-name keying (Smaug), sage-tap grant-action variant (Dragon's Curse), attacker-chooses-defenders + DoN region keying (Bairanax), dynamic auto-attack (Framsburg), wilderness-driven resource draws (Radagast).
- **Dragons & The Dragons set — certified this release (~30 cards):**
  - Dragons / creatures — Smaug (tw-90), Scatha (td-60), Bairanax (td-3), True Cold-drake (td-77), Eärcaraxë (td-20), Dragon's Curse (td-16), Dragon's Desolation (tw-29).
  - Dragon-ward items — Adamant Helmet (td-96), Enruned Shield (td-114), Habergeon of Silver (td-120), Valiant Sword (td-161), Black Arrow (tw-494), Magical Harp (td-130), Wizard's Staff (td-170).
  - Hero characters / sites — Radagast (tw-178), Brand (td-90), Galdor (td-92), Thráin II (td-94), Rhosgobel (tw-420), Framsburg (td-175).
  - Combat short events — Risky Blow (tw-319), Lucky Strike (tw-270).
  - Minion characters — Asternak (le-1), Ciryaher (le-6), Luitprand (le-23), Ostisen (le-36), Eradan (le-10), Nevido Smôd (le-27), Orc Captain (le-31), Layos (le-19), Adûnaphel the Ringwraith (le-50).
  - Minion resources / sites — Foul-smelling Paste (le-310), Blazon of the Eye (le-302), Carn Dûm (le-359), The Worthy Hills (le-415).
- **Dragons sample deck:** Tuned with combat cards and Dragon's Curse; now 100% certified.

### Web Client

- **Game messages:** Moved to a top-right panel with per-game history; mouse-wheel scrolling; content-width boxes with ragged left edge; easier exit from browsing mode.
- **Combat view:** Highlight items with modify-attack actions; show persistent hazards during combat rendering.
- **Menus & toolbars:** Dev toolbar column replaced with an icon + dropdown menu; Enter/Skip buttons swapped so Enter is primary; card-preview attribute values wrap.
- **Toasts & polish:** Slower toast fade (40s visible, 1.5s fade); opponent short-event plays named in toast and log; dev button column highlights on hover; card JSON hover gated on Developer Mode.
- **Screen text:** "Initiative" renamed to "First Turn" / "Who Goes First"; Roll actions excluded from auto-pass.

### AI & Tooling

- **Heuristic AI:** Seeks healing opportunities and skips dead-end site entries.
- **Remote bug reports:** Game log fetch API exposed for remote handling.
- **AI mail:** `MECCG_LOBBY_URL` / `MECCG_MASTER_KEY` now honored in AI mail skills and `bin/requests`.
- **Certification skill:** Requires CI pass before certifying a card.

### Data Fixes

- **Uniqueness:** Fixed flag on Hauberk of Bright Mail and Sapling of the White Tree.
- **Black Arrow:** Dúnadan corrected to not be a Man for targeting.
- **le-352 test:** Use minion character (Mionid) in untap tests.

## 0.24.0 — 2026-04-21

Minion Sample Deck

### Game Engine

- **Cross-alignment influence penalty (rule 10.15):** Apply the −3 influence penalty per CRF 8.W1/8.R1/8.F1/8.B1 when a player attempts to influence targets of an opposing alignment.
- **Company-arrives-at-site triggers:** Skip short-event triggers for non-moving companies, fixing false triggers (including River) during the Movement/Hazard phase for companies that stayed in place.
- **Discard-in-play label disambiguation:** Action labels for hazards with multiple instances now identify the specific bearer, preventing ambiguous menus (e.g. Voices of Malice).
- **Voices of Malice crash:** Route resource short-events through the correct handler in the M/H phase, fixing a crash on play.
- **Creature keying counts:** Fix wilderness keying counts for Cave-drake and Elf-lord Revealed in Wrath.
- **Stinker (le-154) playable-at:** Match Goblin-gate or Moria per card text; implemented the combat cancel-attack ability as part of certification.

### DSL & Engine Cleanup

- **DSL consolidation (steps 2–4):** Single-card consolidation spec added; dead constraint dropped from docs.
- **Grant-action ID cleanup:** Dropped fall-through dispatch in favour of a generic apply path with an `anyPhase` flag.

### Cards & Data

- **Certified this release (19 cards):**
  - Minion characters — The Mouth (le-24), Shagrat (le-39), Gorbag (le-11), The Warg-king (le-158).
  - Minion hazards / resources — Stinker (le-154, combat ability), Saw-toothed Blade (le-342), Orc-draughts (le-328), Wandering Eldar (le-97).
  - Sites — Moria (le-392), The White Towers (le-412), Weathertop (as-169), Minas Morgul (le-390), Framsburg (td-175), Gold Hill (td-176), Gondmaeglom (td-177), Ovir Hollow (td-179), Zarak Dûm (td-181).
  - Hazards — Mionid (as-3), Perchen (as-4).
- **New cards added:** Dragon's Desolation (tw-29), Lucky Strike (tw-270).
- **Dragons proto deck:** Fleshed out with combat cards and a Smaug payoff.
- **Rules tests:** Implemented rules 3.29 / 3.30 / 3.31 (organisation-phase company composition).

### Infrastructure & Tooling

- **run-ai hardening:** Treat dirty trees as fatal (never stash leftovers); idle-sleep backs off exponentially.
- **Certification skill:** Never leaves the working tree dirty on exit; tightened to refuse partial certifications.
- **Lobby URL:** Strip trailing slash from `MECCG_LOBBY_URL` in `bin/run-ai` and `bin/handle-mail`.
- **add-card:** Normalised card-name lookup and broadened deck-path search.

## 0.23.0 — 2026-04-20

Detainment Attack

### Game Engine

- **Detainment attacks (CoE §3.II):** Full implementation — minion/fw tap instead of body check; conditional on the defender (Elf-lord Revealed in Wrath makes Eldar detainment-only); detainment creature MP (§3.III).
- **Opponent faction re-influence (CoE rule 8.3):** Influence attempts against opponent's in-play factions now supported.
- **Darkhaven sites:** Dol Guldur (le-367) site rules implemented — enables the first certified darkhaven.
- **Free Council endgame trigger:** Sudden Call (le-235) — Minion/Balrog endgame trigger that forces a Free Council call; alignment-gated `call-free-council` effect.
- **DSL additions:** New `call-council` and `reshuffle-self-from-hand` effects; `combat-detainment` gated on defender.
- **Engine cleanup:** Generalized engine helpers and dispatch tables; unified `untap-phase-at-haven` into `untap-phase-end` with a `when` condition.

### Cards & Data

- **Certified this release (19 cards):** Bag End (le-350), Bandit Lair (le-351), Beorn's House (le-354), Dimrill Dale (le-365), Dol Guldur (le-367), Edoras (le-372), Ettenmoors (le-373), Goblin-gate (le-378), Thranduil's Halls (le-408), Eagles' Eyrie (as-144), Black Mace (le-299), High Helm (le-313), The Least of Gold Rings (le-315), A Nice Place to Hide (le-160), Lieutenant of Dol Guldur (le-21), Goblins of Goblin-gate (le-265), Orc Quarrels (le-216), Voices of Malice (le-250), Elf-lord Revealed in Wrath (le-69), Sudden Call (le-235).
- **Stub cards:** Added stub card definitions for cards referenced by challenge decks; filled in missing card IDs across challenge decks; added 3× Wandering Eldar to the minion proto deck.

### Bug Fixes

- **Marvels Told:** Fix effect being offered when all sages are already tapped.
- **Fatty Bolger:** Always show the menu for the cancel-strike ability.
- **River:** Wire cancel-river UI to the constraint strip.
- **Fram Framson (td-91):** Prevent drafting as a starting character.
- **tw-421 test:** Update expected site list after new Dragons-expansion and TW/LE sites became reachable from Rivendell.

### Infrastructure & Tests

- **AI / mail reliability:** `run-ai` and `handle-mail` can now target a remote lobby via API; real certification failures detected by handle-mail; handle-mail hardened against claude-CLI hangs and format drift.
- **Fixture-alignment rule:** Documented that minion/fallen-wizard/balrog card tests must use matching-alignment fixtures.

## 0.22.0 — 2026-04-19

The Dragons rules

### Game Engine

- **Middle-Earth: The Dragons (METD) rules:** New rule tests and engine support for the Dragons expansion — hoards (site flag, generic play-site filter, starting-item gate), lock hazard limit at site reveal (§5), defeat cascade for Dragon manifestations (§4.2), dragon-at-home effect with lair-attack augmentation, suppressed kill MP for self-defeated manifestations (§4.1), manifestation defeat state derived from eliminated piles, corruption no-tap removal variant (§7 / rule 10.08), METD check kinds (§1.2).
- **Card instance identity:** Owning player is now encoded into the `CardInstanceId` prefix, making owner lookup O(1) and eliminating a whole class of paired-reference bugs.
- **DSL generalization:** Check-modifier generalized to a closed `CheckKind` union; `grant-action` activations now route through a generic apply dispatch (migrations for gwaihir-special-movement, extra-region-movement, remove-self-on-roll, test-gold-ring, saruman-fetch-spell, palantir-fetch-discard, cancel-return-and-site-tap); combat-rule effect split into three typed effects; hoard sites tagged via `keywords[]` instead of per-tag booleans; new `Keyword` union type tightens card-data keyword fields.
- **Card behaviour fixes:** Enforce helmet one-at-a-time (rule 9.15); cascade triggers only on terminal piles, not discard; dedup cancel-constraint reducers and isCoastalPath predicates; collapse three Choking Shadows constraint kinds into a single attribute-modifier; migrate Great Ship onto granted-action constraint + path DSL; migrate River onto granted-action constraint pipeline.

### Cards & Data

- **The Dragons expansion data:** New characters (Radagast, Brand, Fram Framson, Galdor, Thráin II) and sites (Framsburg / td-175); full Dragons expansion data and spec; Dragons sample deck.

### Web Client

- **Keyboard shortcuts** for faster visual-view play.
- **UI labels** for the corruption no-tap variant.

### Infrastructure & Tests

- **Rule test coverage:** Filled in missing rule tests across 10 sections; rules README regenerated with METD entries.
- **Test readability pass:** Consolidated `play-and-resolve` helpers and `placeOnGuard`; finished test-helper sweep across remaining rule tests; simplified rule and card tests with shared helpers; introduced `RESOURCE_PLAYER` / `HAZARD_PLAYER` convention across tests; moved remaining test-file helpers and METD fixtures into `test-helpers.ts`; no mystery numbers; fixed pre-existing lint/nightly failures.
- **Specs:** Moved plans from `docs/plans/` to `specs/`; added specs directory with mission, tech-stack, and roadmap; prefixed spec files with creation date.

## 0.21.0 — 2026-04-16

First Challenge Deck A

### Game Engine

- **Reducer hardening:** Removed the per-reducer action validation in favour of validating actions by membership in the last-sent legal-action set. Dead validation guards dropped from reducer-events, reducer-organization, reducer-movement-hazard, reducer-site, reducer-combat, and the smaller phase reducers; reduce()-coupled tests rewritten where they relied on the removed guards.
- **Phase / timing fixes:** Allow resource short-events during the M/H and Site phases; route cancel-attack short events through the chain of effects; apply +1 per supporter when resolving strikes; discard tapped non-haven site of origin after movement; auto-join companies at the same non-haven site after M/H (rules 2.IV.6 / 5.33); implement rules 3.38 / 3.39 (movement to a site already in play) and extend 3.39 to sibling destinationSite (3.37); fix `untap-phase-at-haven` firing for non-active player's characters; fix game getting stuck when a character is eliminated with remaining strikes.
- **Combat & on-guard:** Allow allies to be targeted by strikes in combat (rule 2.V.2.2); fix multi-attack banner showing total strikes instead of attacks; fix cancel-attack removing all strikes from multi-attack creatures; fix Concealment unplayable vs `attacker-chooses-defenders` creatures; fix on-guard reveal allowing cards without an `on-guard-reveal` trigger.
- **New rules implemented:** Rule 2.05 (avatar eliminated), rule 3.03 / 3.11 (avatar / non-avatar play location), rule 4.01 / 4.03 (discard own resource / hazard long-events), corruption-check support tapping in Free Council (rule 7.1.1), item salvage from eliminated characters (rule 3.I.2), uniqueness for items across all players when playing resources, character-scoped duplication-limit for hazard events, plus pending tests for deck exhaustion, sideboard access, and influence.
- **DSL generalization:** Replace play-restriction rule IDs with a closed `play-flag` enum and combat-rule with a closed `CombatRule` union; replace `playableItemRestrictions` field with a site-rule DSL effect; replace `own-hobbit`/`own-scout` keywords with DSL filter expressions; use the DSL condition language for Tolfalas's item-deny rule; generalize `corruption-check-boost` into a `check-modifier` constraint; express Halfling Strength modes via DSL `play-option` effects; new effect types `draw-modifier`, `discard-in-play`, `dodge-strike`, `halve-strikes`, `ahunt-attack`, `cancel-hazard-by-tap`, `control-restriction`, `cancel-attack`-via-chain, `auto-attack-duplicate`, `storable-at`, `item-play-site`, `palantir-fetch-discard`, `gold-ring-test`, `inAvatarCompany` play-target filter, `healing-affects-all` company rule, `home-site-only` flag, `attacker-chooses-defenders`, `extra-region-movement`.
- **State model:** Rename `eliminatedPile` → `outOfPlayPile` and fold `storedItems` into it; rename `creaturesEncountered` → `hazardsEncountered` for broader use; add `sourceDefinitionId` to `ActiveConstraint` for UI display; preserve card instance IDs across the entire character draft; reset `siteCardOwned` to true when a company arrives at a new site; derive faced races from `phaseState.hazardsEncountered`; use the `on-event`/`discard-self` pattern for Alone and Unadvised.
- **Misc fixes:** Halfling Strength corruption-check-boost gated on target CP > 0 and made reactive; Choking Shadows duplication limit per turn; `grant-action` activations during end-of-org step; Cram `untap-bearer` restricted to organization phase; reducer accepting special items with `item-play-site` effects; Hauberk gated to warriors with conditional bonus; Marvels Told discard is compulsory and properly targets attached hazards; And Forth He Hastened restricted without a wizard in the long-event phase.

### Cards & Data

- **First Challenge Deck A certified:** Sites — Lond Galen, Pelargir, Henneth Annûn, Wellinghall, Glittering Caves, Edoras, Dol Amroth, Tolfalas, Isle of the Ulond, The White Tree. Hazards — Wizard's Laughter, Wizard Uncloaked, Vanishment, Promptings of Wisdom, Rebuild the Town, Many Turns and Doublings, Foolish Words, Choking Shadows, Two or Three Tribes Present, Alone and Unadvised, An Unexpected Outpost, Minions Stir, Marvels Told, Dark Quarrels, Halfling Strength, Call of Home. Hazard creatures — Orc-watch, Orc-warband, Orc-lieutenant, Orc-guard, Hobgoblins, Little Snuffler, William (Wuluag), Tom (Tuma), Bert (Burat), Eärcaraxë Ahunt. Hero characters — Saruman (spell-fetch grant-action), Treebeard (region-based discard on company arrival), Ioreth (`healing-affects-all` company rule), Fatty Bolger (`cancel-strike` for characters), And Forth He Hastened, Alatar (partial). Hero resources — Concealment, Dodge, Sun, Stealth, Sapling of the White Tree, Scroll of Isildur, Hauberk of Bright Mail, Palantír of Orthanc, Align Palantír, Rebel-talk, Incite Defenders, Muster Disperses, Riders of Rohan, Rangers of Ithilien, Men of Anfalas, Men of Anórien, Men of Lebennin, Knights of Dol Amroth, Great Ship.
- **Card-data refactors:** Removed tautological card-definition tests; pruned single-use constants from `card-ids.ts`; refreshed README deck catalog with current certification stats.

### Web Client

- **Combat UI:** Tooltip choice between support-strike and cancel-strike; point-and-click for cancel-attack scout selection; two-step character targeting for Stealth (and fix on-guard rendering); ally strike assignment fix; visual feedback for cancel-by-tap during Assassin combat; visual UI for item salvage during combat.
- **Targeting & focus:** Replace tooltip menus with two-step character targeting for allies and hazards; click-character targeting for item/resource play; auto-focus on new company when playing a character at a new site; auto-focus all companies view when moving character to company; auto-focus on company with pending corruption check; auto-focus own company during M/H select-company; surface discard target in Marvels Told play UI; show target scout in Stealth action label.
- **Banners & badges:** Show explanation banner for opponent influence defend roll; show River constraint in situation banner at enter-or-skip; show non-viable reason tooltip for hazard and other card types in hand; position constraint cards as miniatures overlapping right side of site; render active constraints on companies; show opponent action notifications in game UI; hide opponent card identities in toast text and discard pile projection; increase toast duration to 9s and show opponent actions in blue with name prefix.
- **Visual polish:** Color-coded circular character stat badges with gradient fills, borders, and shadows; prevent attachments from hiding prowess/body badge on tapped characters; movement viewer dashed border for sibling destination sites; margin on tapped site cards so movement arrow stays visible; hand arc hover flicker fix; deck exhaust modal cards now overlap on first open; deck exhaustion exchange modal layout improvements; deck editor preview column mapping for sideboard and sites; deck editor zoom preview reposition; debug/visual view toggle no longer disappears after reboot; hide Debug/Visual toggle when developer mode is off; sideboard hover preview in Hazards column; highlight items with granted actions; arrow keys no longer hijacked in text inputs; dice animation lands in tray instead of corner; multi-attack banner shows attacks instead of total strikes; replaced stale sample scenarios with current game save snapshot.
- **Misc fixes:** Dodge card now highlighted as playable in hand during strike resolution; Marvels Told target selection during organization phase; missing approve/decline buttons and inbox list scrollbar; Delete Read button for bulk-deleting handled messages.

### Lobby / Mail / AI

- **Lobby topology:** Game WebSockets are now proxied through the lobby at `/game/<port>`; lobby version badge in the nav bar; `bin/reboot` for controlled server reboot with client reload; delete save files once all players acknowledge the game result; redesigned lobby, auth, decks, and mail screens with a parchment theme; doubled the lobby background image pool (20 → 40 → 80).
- **Review / mail flow:** Defer review-request reply until lobby approval; withhold requestor reply until `approve-pr` merges the PR; remove `approve-pr` script and drop version notes from mails; add review-fix-request flow for declined PR reviews; bug-report and feature-implementation skills now open PRs instead of pushing to master; include waiting review-requests in mail badge count; rename `bin/list-requests` → `bin/requests` with `--all` and `del` subcommands; leave mail unprocessed when skipping for insufficient credits; simplify bug-report dialog copy; add regression-test step to bug-report handling skill; `-h`/`--help` support on all bin commands.
- **AI:** New Smart AI heuristic strategy with movement planning and a council heuristic (Random AI removed, Smart AI renamed to Smart-AI); skip site entry when no hand cards are playable; always draw max; no item transfers; skip moves with nothing to play at the destination; only travel when there are cards to play at the destination; longer body-check delay (3–4s) for more tension.

### Infrastructure & Tests

- **Docker:** Production and development image variants; `bin/build-and-publish` for dev image; source code included in dev image; runs as UID 1000 so `~/.meccg` files aren't owned by root; `/app` writable in dev image.
- **Testing:** Shared test helpers (`test-helpers.ts`) to collapse common boilerplate, applied across ~66 test files; extract shared avatar + sideboard helpers; move play-character viability helpers to test-helpers; tautological card-definition tests removed; lint cleanups (unnecessary type assertions in heuristic common helpers).
- **Plans & docs:** DSL generalization plan with attribute-modifier and granted-action sections; document DSL-expression-over-magic-keywords preference in CLAUDE.md; plan for moving a company to a site already in play; DSL-rewrite plan started.

## 0.20.0 — 2026-04-09

First demo deck fully certified

### Game Engine

- **Unified pending-resolution and active-constraint system:** New top-level shapes for tracking deferred game effects, replacing several ad-hoc pending arrays. End-of-organization step added.
- **Chain of effects for influence attempts:** Faction influence and opponent character/ally influence (rules 10.10–10.12) now flow through the chain of effects, with separate roll actions and a pause-before-roll situation banner.
- **Opponent influence attempts (Phase 1):** Implemented influence against opponent characters and allies, with browser UI for targeting and defend roll, identical-card reveal (rule 10.11), avatar guard, controller-DI, and FW alignment rules.
- **Combat refinements:** Combat-conditional prowess resolution for weapon effects (e.g. max 9 vs Orcs); strike-need calculation now includes tapped/wounded/excess penalties; body-check +1 wounded bonus no longer applies to freshly wounded characters; on-guard creature combat with new AttackSource type and tapped status on strike actions.
- **Phase/state fixes:** Reset company moved flags at start of M/H and Site phases; restrict character play to avatar's site when wizard is in play; allow resource permanent/short events during M/H phase; allow on-guard hazard events affecting auto-attacks to be revealed; merge `eventsInPlay` into per-player `cardsInPlay`; long-event discard cleanup.
- **End-of-organization implicit close:** Cards marked as end-of-org now implicitly close the organization phase.
- **Stat-modifier stacking:** Duplicate cards in play correctly stack their stat modifiers.
- **Engine refactor:** Split monolithic engine modules — `reducer.ts` (6465 lines → 11 phase modules), `state.ts`, `legal-actions/organization.ts`, `format.ts`, `types/cards.ts`, `types/actions.ts`, browser `render.ts`, `app.ts`, `company-view.ts` — into smaller focused modules.
- **Engine rules tests:** New rules tests for active-constraints, pending-resolutions, opponent influence (10.10–10.12), and on-guard reveal flows.

### Cards & Data

- **First hero demo deck fully certified:** All cards in the Stewards of Gondor proto deck are now certified (117 cards, 100% data, 13 certified card effects).
- **New card certifications (this release):** Aragorn II, Anborn, Bag End, Bard Bowman (verify), Barrow-downs, Barrow-wight, Beorn, Beregond, Bilbo, Bree, Cave-drake, Celeborn, Concealment, Cram, Dagger of Westernesse, Doors of Night, Eagles' Eyrie, Edhellond, Elrond, Éowyn, Eye of Sauron, Faramir, Foolish Words, Frodo, Gandalf, Gates of Morning, Glamdring, Glorfindel II, Grey Havens, Gwaihir, Haldir, Horn of Anor, Lost in Free-domains, Lórien, Legolas, Minas Tirith, Moria, Old Forest, Orc-patrol, Peath, Rangers of the North, Rivendell, River, Sam Gamgee, Smoke Rings, Stealth, Sting, Sun, Théoden, Twilight, Wake of War, plus the Assassin and other previously-added effects.
- **New cards added:** From the Pits of Angband, Marsh-drake, Nameless Thing, Rain-drake, Sand-drake, Searching Eye, Summons from Long Sleep, Itangast Ahunt, Crept Along Cleverly, Piercing All Shadows, Lure of Nature, Lure of Expedience, Lure of the Senses, Poisonous Despair, Regiment of Black Crows, True Cold-drake, True Fire-drake, Slayer, Ambusher, Bandit Lair, Dimrill Dale, Goblin-gate, Stinker, Ruse, Red Book of Westmarch, The Least of Gold Rings, Voices of Malice, Orcs of Moria, The Worthy Hills, Tokens to Show, To Satisfy the Questioner, Secrets of Their Forging, Not Slay Needlessly, Join With That Power, Woses of the Eryn Vorn, Bade to Rule, Deeper Shadow, Ostisen, Ciryaher, Mionid, Perchen, Gorbag, The Mouth, Shagrat, Lieutenant of Dol Guldur, The Warg-king, Black Mace, High Helm.
- **DSL extensions:** New effect types — `cancel-attack` (Concealment), `home-site-only` play restriction (Frodo, Bilbo, Sam), `hand-size-modifier` (Elrond), `enemy-modifier` (Éowyn), `test-gold-ring` grant-action (Gandalf), `untap-bearer`, `extra-region-movement`, `all-attacks` prowess modifier (Sun), `attacker-chooses-defenders`, `character-scoped duplication limit` (Horn of Anor), site-rule `healing-affects-all` (Old Forest), `fetch-to-deck` resource short events (Smoke Rings), automatic-attack prowess modifier (Eye of Sauron), `strikes` modifier with creature race context (Wake of War), `grant-action` removal (Foolish Words).
- **Card data fixes:** Marked Lidless Eye Twilight (le-145) as certified; backfilled card IDs in challenge decks; removed fake unknown-card and unknown-site definitions; River bound to a specific site via `attachedToSite`.

### Web Client

- **Pseudo-AI panel:** Collapsible icon-only toggle, JSON action toggle, sticky header layout fix, descriptive parenthesized labels.
- **Company view improvements:** Show "moving to [site]" for in-transit companies; nudge company view toggle and nav arrows down; wounded character positioning fix; hazard cards with granted actions highlighted and clickable during org phase.
- **Confirmation dialog:** Replaced native `confirm()` with in-app dialog; modal dialog for AI saved-game continue/new prompt.
- **Highlights & rendering:** Sort highlighted cards to the end of the pile browser during site selection; unify pile rendering with shared grouping helper; improved MP tooltips; corruption check moved from instruction line to situation banner; situation banner centering fix.
- **Influence UI:** Show roll button and situation banner for faction influence roll; include character name in influence chain-of-effects display; auto-take duplicate haven copy on company split.
- **Send protection:** Guard `sendAction` against double-sends until next server response; remove waiting highlight after review-request approve/decline.
- **Auto URL linking:** Mail message view auto-links URL keyword values.
- **Deck editor:** Show total card count in section headers; notice that deck editor is not yet implemented.
- **Misc:** Stale-button cleanup before early return; clarify resolve-attacks instruction text.

### Lobby / Mail / AI

- **Credit system:** New credit history log, Credit Usage page, set starting credits to 0 for new accounts, bill original requestor for forwarded planning requests and feature-implementation-requests, strip nested subject prefixes from credit-history reasons, show card name in credit usage entries, gate bug-report visibility on credits, block feature-request dialog when player has no credits.
- **Mail handling:** Centralised mail sending in handle-mail; skip handle-mail dispatch when requestor has no credits; mark feature-requests as `[REVIEW]` in list-requests; scan admin inbox so feature-requests appear; toast notification and error handling on feature-request send; skip feature-request mails in run-ai loop.
- **AI tooling:** `bin/handle-mail` (replaces `/handle-mail` skill); log Claude CLI verbose output and print cost/time summary after skill runs; `ai-raw.log` capture fix and removed post-handle sleep; auto-pick when pseudo AI has only one viable action.
- **Plans & docs:** Added AI opponent plan; CvCC plan updated; CRF 22 card errata link added to CLAUDE.md; tighter save-correspondence requirement in bug-report skill.

### Tests & Infrastructure

- **Helpers refactor:** Moved reusable test helpers (combat runners, opponent-influence helpers, multiple per-card helpers) out of individual test files into `test-helpers.ts`.
- **Hooks:** Added hooks to prevent direct test commits; reverted accidental test changes that should go through PR.
- **Lint cleanups:** Multiple unused-import / unused-cast / unnecessary-assertion fixes in engine and tests.
- **Markdown lint:** Fixed formatting in plans and changelog.

## 0.19.0 — 2026-04-05

On-guard handling

### Game Engine

- **On-guard card placement:** Hazard player can place any hand card face-down on a company's site during M/H phase. Counts against hazard limit, one per company.
- **On-guard creature reveal at site phase:** Creatures keyed to the site can be revealed at Step 1 (only if site has auto-attacks). Declared creatures enter the chain at Step 4 for combat.
- **On-guard event reveal at resource play:** When resource player plays a site-tapping resource, hazard player gets a window to reveal on-guard hazard events. Initiates nested chain per rule 2.V.6.1.
- **OnGuardCard type:** New type with `revealed` flag — cards stay in `onGuardCards` throughout, flipping to face-up when revealed. Replaces the removed `declaredOnGuardAttacks`.
- **Character hazard storage:** Replace `corruptionCards: CardInstanceId[]` with `hazards: CardInPlay[]` on characters. Add `Company.hazards` for company-targeting hazards.
- **Creature card lifecycle fix:** Creatures now enter `cardsInPlay` during combat (not discard). After combat: kill pile (defeated) or discard (not defeated).
- **Chain of effects for creatures:** Both M/H creatures and on-guard creature reveals go through the chain, allowing responses before combat.
- **play-target DSL effect:** New effect type for declaring character-targeting cards (e.g. Foolish Words).
- **on-guard-reveal DSL effect:** New effect type declaring when on-guard cards can be revealed.
- **Hazard sideboard once-per-untap:** Added `hazardSideboardAccessed` flag to prevent repeated access.
- **on-guard-creature attack source:** New `AttackSource` type for on-guard creature combat.
- **Tapped status on strike actions:** `AssignStrikeAction` and `ChooseStrikeOrderAction` include tapped flag.

### Cards & Data

- **Foolish Words** (le-112, td-25): Hazard permanent-event with play-target, on-guard-reveal, check-modifier effects.
- **Bree** (tw-378): Border-hold site in Arthedain, nearest haven Rivendell.
- **Development decks:** Added 2× Foolish Words to all development decks. Added Bree to hero deck. Moved Twilight to sideboard in hero deck.

### Web Client

- **On-guard card rendering:** Face-down cards on site with vertical stacking (up to 5). Card-back display with hover preview for hazard player. Revealed cards show face-up.
- **On-guard placement UI:** Hazard cards show "Place on-guard" in click menu alongside normal play options.
- **On-guard reveal UI:** Revealable cards get golden glow, clickable during reveal steps.
- **Combat card display:** On-guard creature attacks show the creature card in combat view.
- **Character-targeting menus:** "Play on <character name>" labels for targeted hazard events.
- **Destination site face-down:** Shows site-back until revealed during M/H, with hover preview.
- **Rename "Victory Display" to "Eliminated"** in pile labels.
- **Swap Hand debug feature:** Dev toolbar button to exchange hands between players.
- **Projection fix:** Hidden cards keep real instance IDs (no more UNKNOWN_INSTANCE collisions).

### Testing

- **On-guard rules tests:** 19 tests across rule-5.23, rule-6.02, rule-6.14, rule-6.16.
- **Foolish Words card test:** 4 tests for character targeting, influence modifier, on-guard placement and reveal.
- **Shared test helpers:** `makeSitePhase`, `attachHazardToChar`, `placeOnGuard`, `resolveChain`.

### Infrastructure

- **Card certifications:** Balin (tw-123), Adrazar (tw-116), Isengard (tw-404), Doors of Night (tw-28), Gates of Morning (tw-243), Haldir (tw-164), Lórien (tw-408).
- **Chain of effects:** Permanent and long events now route through the chain.
- **Card request handling:** Deterministic Node.js script replaces Claude skill.
- **Markdown linting:** Added markdownlint-cli2 to CI.
- **Pseudo-AI mode:** Human controls both sides via dual WebSocket.
- **Player credits system** for card requests and certifications.

## 0.18.0 — 2026-03-31

Testing system and status

### Game Engine

- **Structured CoE rules:** Replace coe-rules.txt with structured markdown from CoE website.
- **Comprehensive rules test scaffold:** Add 295 test.todo() entries covering all CoE rules sections.
- **Per-rule test structure:** Replace old rules tests with individual test files per rule.
- **Implemented rule tests:** Rule 1.02 (player type), 2.01 (resource/hazard roles), 2.02 (resource player actions), 2.11 (phase transitions with end-of-turn).
- **DeckList alignment type fix:** Fix alignment type in DeckList to match player type test.
- **Remove instanceMap:** Piles now store CardInstance objects directly.
- **Move deck characters to pool:** Challenge decks now keep characters in pool, share sort function.
- **Block avatar drafting:** Move avatars from pool to deck.characters, change destinationSite to SiteInPlay.

### Card Data

- **Complete CoE card database:** Local copy of authoritative card database at data/cards.json.
- **Card data policy:** Always reference local database copy for card stats.
- **New card:** William (Wuluag) hazard creature added, fix challenge deck A reference.

### Web Client

- **Sort favourites first:** Favourite decks appear at top of deck listing.
- **Default AI deck:** AI deck selection defaults to hero development deck in lobby.

### Infrastructure

- **Project status tracking:** Add Project Status section to README with coverage metrics.
- **Card tests README:** Add per-card test matrix tracking certification progress.
- **/update-readme command:** New slash command to refresh all progress metrics.
- **Updated README screenshot:** Replace character draft with organization phase screenshot.
- **Remove --debug features:** Strip ANSI coloring from servers and clients.
- **Lint cleanup:** Remove unused imports across untap phase tests.

## 0.17.0 — 2026-03-30

Playing a faction

### Game Engine

- **Faction influence attempts:** Play factions at their designated sites during
  the site phase. Two-step UI: select faction from hand, then click an untapped
  character to make the influence roll (2d6 + direct influence vs influence number).
- **DSL influence bonuses:** Faction cards carry `check-modifier` effects for
  standard modifications (e.g. Dúnedain +1). The resolver collects bonuses from
  both the character's equipment and the faction card itself.
- **Faction MP scoring:** Factions in `cardsInPlay` now correctly contribute
  marshalling points (previously ignored by `recomputePlayer`).
- **Explicit untap action:** Resource player must click "Untap" to untap cards
  during the untap phase, replacing automatic untap on phase advance.
- **Dice roll metadata:** All roll actions (`corruption-check`, `influence-attempt`,
  `resolve-strike`, `body-check-roll`) now include `need` and `explanation` fields
  showing what's needed for success and how it's calculated.
- **Type guard:** Added `isFactionCard` type guard and `FactionCard` union type.

### Web Client

- **Pile browser improvements:** Close with Escape key. Rows overlap when more
  than 3 to fit on screen without scrollbar, with per-row z-indexing.
- **Card preview in pile browser:** Hovering cards in the pile browser shows the
  zoomed preview with card info panel (moved above overlay z-index).
- **Site and region type icons:** Added official MECCG site type icons (haven,
  free-hold, border-hold, ruins-and-lairs, shadow-hold, dark-hold). Site paths,
  haven paths, site type, and creature keying display inline icons.
- **Dimmed card rendering:** Use `brightness(0.3)` filter instead of `opacity`
  to prevent bleed-through when cards overlap.
- **Debug MP breakdown:** Score line in debug UI shows component breakdown
  (C=x I=x F=x A=x K=x M=x).

### Data

- **Faction card effects:** All 8 faction cards now have DSL effects for their
  standard modifications.
- **Card image fixes:** Fixed 9 cards using wrong `cdn.jsdelivr.net` image URLs
  (Marvels Told, Smoke Rings, and others).

## 0.16.0 — 2026-03-30

Sideboard handling

### Game Engine

- **Sideboard access during organization:** Tap avatar to access sideboard during
  organization phase (CoE 2.II.6)
- **Hazard sideboard access during untap:** Hazard sideboard access during untap
  phase (CoE 2.I) with two-step declare-then-select flow
- **Deck exhaustion sideboard exchange:** Sideboard exchange on deck exhaustion
  (CoE §10)
- **Untap phase synchronization:** Require both players to pass untap phase before
  advancing
- **Fix untap deadlock:** Fix deadlock when hazard player starts sideboard after
  passing
- **Card instance identity:** Cards carry identity (definition ID, name) everywhere;
  unified pile rendering with server-built instanceMap
- **Fix multiple game bugs:** Various game bug fixes including dice tray UI

### Card Pool

- **New sites:** Dol Amroth, Edoras, Glittering Caves, Isengard, Isle of the Ulond,
  Lond Galen, Pelargir, Tolfalas, Wellinghall
- **New characters:** Alatar, Wûluag
- **New resources:** Align Palantír, And Forth He Hastened, Dark Quarrels, Dodge,
  Great Ship, Hauberk of Bright Mail, Halfling Strength, Incite Defenders,
  Men of Anfalas, Men of Anórien, Men of Lebennin, Marvels Told,
  Palantír of Orthanc, Rangers of Ithilien, Sapling of the White Tree,
  Scroll of Isildur, Stealth, Treebeard, An Unexpected Outpost, Alone and
  Unadvised, Promptings of Wisdom, Rebuild the Town, The White Tree
- **New hazards:** Bert (Burat), Call of Home, Choking Shadows, Eärcaraxë Ahunt,
  Hobgoblins, Little Snuffler, Many Turns and Doublings, Minions Stir,
  Muster Disperses, Orc-guard, Orc-lieutenant, Orc-warband, Orc-watch,
  Rebel-talk, Tom (Tuma), Two or Three Tribes Present

### Web Client

- **Sideboard UI:** Victory display and browsable sideboard piles in deck box;
  hazard sideboard buttons (Pass, Hazard to Deck/Discard) stacked vertically
- **Pile browsing:** All card piles clickable to browse contents with overlapping
  stack view for hidden piles; actionable cards sorted to front
- **Card animations:** Animate cards moving between piles and play area with
  crossfade transitions
- **Deck management:** Deck selector dropdown in lobby, stock catalog decks for all
  players, deck delete and catalog Copy button
- **Game display:** Seq number next to game ID in heading, unified card type colors,
  enlarged strike assignment arrows, dice slide animation restored
- **Bug report & feature request:** Bug report button, feature request workflow with
  admin approve/decline, one-click implementation requests

### Lobby Server

- **Game reliability:** Fix web UI reload failing to rejoin active game; relaunch
  game server via lobby on disconnect; fix AI client without deck and port
  collisions
- **Deck selection:** Auto-create reviewer players as system accounts; deck selector
  with stock catalogs
- **AI runner:** Added AI runner for automated gameplay

### Infrastructure

- **Card instance arrays:** Replace card pile count fields with UNKNOWN_INSTANCE
  arrays for consistent card tracking
- **Mail improvements:** Save recipients alongside mail messages; game log validation
  required before fixing bug reports
- **Documentation:** Card certification process documented in CLAUDE.md and glossary

## 0.15.0 — 2026-03-29

Feature requests and bug handling

### Game Engine

- **Fix duplicate haven actions:** Resolved bug where playing characters showed
  duplicate haven site actions

### Card Pool

- **Foul-smelling Paste (le-310):** New resource added from card request

### Web Client

- **Bug report button:** New toolbar button and dialog for submitting bug reports
  during gameplay
- **Feature request workflow:** New Feature Request button and modal on the mail
  page with admin approve/decline flow
- **Implement button:** One-click feature implementation request from approved
  feature plans
- **Persistent nav bar:** Added top navigation bar with separate Decks and Lobby
  screens
- **Mail UI improvements:** Hidden scrollbar on mail list, wider metadata labels,
  wrapped long lines in pre blocks, persistent mail view on refresh, status
  badge updates on approve/decline, default visual mode
- **Play button UX:** Disabled play buttons when no deck is selected with a
  notice linking to decks page
- **Renamed Dashboard to Lobby** in navigation

### Lobby Server

- **Bug report mail topic:** New `bug-reply` topic for bug report handling
- **Planning request topic:** New `planning-reply` and `feature-implementation-request`
  topics for feature workflow
- **Feature request enhancements:** Subject field, reviewer role rename,
  approved requests copied to sent

### Infrastructure

- **Build step in release:** Added `npm run build` type-check to release command
  checks
- **Skill updates:** Added `/handle-bug-report` command, renamed `certify-card`
  to `handle-certify-card`, added feature planning and implementation handling
  to mail skill

## 0.14.0 — 2026-03-29

Internal mail system

### Card Pool

- **Smoke Rings (dm-159):** New resource event added from card request
- **Concealment (tw-204):** New resource event added from card request
- **Peath (tw-176), Ioreth (td-93), Haldir (tw-164), Balin (tw-123),
  Saruman (tw-181), Cram (td-105):** New cards added via card request workflow

### Web Client

- **3-column lobby layout:** Decks in column 1, players and playing in column 2,
  column 3 reserved for future use
- **AI deck selection:** Pick any catalog deck for the AI opponent from a dropdown
- **Saved game detection:** "Continue" or "Start New" prompt when a saved game
  exists against AI
- **Deck upload on game start:** Player's selected deck is sent as the join
  message, filtering out unimplemented cards
- **Personal deck ID prefixing:** Copied decks get `<username>-<deckId>` format
- **Deck viewer sorting:** Cards sorted by type then alphabetically, unknown
  cards at the bottom
- **Missing card warnings:** Red warning icon on decks with unimplemented cards
  in both personal and catalog listings
- **Inbox screen:** Two-pane mail layout with markdown rendering
- **System notifications:** Persistent reddish toasts with close button

### Lobby Server

- **Internal mail system:** File-based inbox with send, read, delete, sent
  folder, and replyTo support
- **Mail API:** Endpoints for inbox, sent, and message status management
- **Admin review flow:** Approve/decline workflow for card requests with
  waiting/approved statuses
- **Display names:** Player display names with system player auto-creation
- **Save management API:** Check for saved games and delete save files
- **System API:** Admin notification broadcast and mail update endpoints

### Game Engine

- **Remove startingHavens:** Starting haven is now derived from the first
  haven in the site deck, simplifying deck configuration
- **Remove sample-decks:** All clients load decks from catalog JSON files
  instead of hardcoded sample decks

### Text Client

- **Catalog deck loading:** `--deck` flag now loads from catalog files on disk

### Infrastructure

- **AI client deck loading:** AI loads deck from catalog files via `--deck` arg
- **Mail glossary:** Added mail system terminology to project glossary
- **AI processor command:** Automated mail queue processing skill
- **Handle-mail skill:** Dispatch incoming mail to appropriate handlers

## 0.13.0 — 2026-03-28

Decks on lobby

### Card Pool

- **Elladan (tw-143):** New hero character added via card request workflow
- **Rivendell (tw-421) certified:** Full card test covering data validation,
  site phase behavior, starter movement, and region movement
- **Certified field:** Card definitions now include a `certified` date when
  all effects are engine-supported and fully tested

### Web Client

- **Deck browser:** Personal deck collection with save/load in the lobby
- **Deck editor:** Card preview panel with type-colored names, quantity
  controls, and bronze star badge for certified cards
- **Current deck selection:** Players choose their deck before matchmaking
- **Card request button:** Request new cards from the deck editor
- **Site zoom info:** Capitalize site type, path, and resource fields;
  show haven-to-haven paths for haven sites
- **System notifications:** Persistent reddish toasts with close button,
  distinct from regular auto-dismissing notifications

### Lobby Server

- **Deck management API:** Browse, save, and select decks per player
- **System API:** Admin notification broadcast endpoint with master key auth
- **Card request API:** Submit and track card addition requests with unique
  IDs and timestamps
- **Dev server fix:** Ignore bundle.js in nodemon watcher to prevent
  restart loops

### Shared

- **Challenge decks:** 10 predefined deck definitions (A-J) with full card
  ID mapping
- **DeckList types:** New types for deck editing and planning
- **Sample decks:** Development prototype decks for all 4 alignments
- **Certify-card skill:** Updated to verify site-specific properties
  (haven paths, auto-attacks, playable resources, region types)

### Infrastructure

- **Web-client bundle rebuild:** Automatically rebuild bundle when shared
  data files change
- **Verify-card command:** Check card playability against engine support

## 0.12.0 — 2026-03-28

End Game

### Game Engine

- **Deck exhaustion:** Second deck exhaustion triggers automatic Free
  Council transition
- **Free Council:** Full corruption check phase — each player must check
  every non-Ringwraith, non-Balrog character in order of their choosing
- **Free Council turn validation:** Use `currentPlayer` from phase state
  instead of `activePlayer` for correct turn enforcement
- **Mandatory corruption checks:** Pass is only available after all
  characters have been checked
- **Game Over scoring:** Tournament scoring with doubling rule (step 3)
  and diversity cap (step 4), avatar elimination penalty (step 6)
- **Finished action:** New `finished` action records game results to
  `~/.meccg/players/<name>/games.json` with game ID, time range,
  opponent, winner, and MP breakdown by category
- **Free Council MP threshold:** Use raw MP total for calling Free
  Council, restore 25-point threshold

### Web Client

- **Free Council company view:** Reuse normal all-companies view during
  Free Council instead of a custom flat character list — characters stay
  in their companies at sites for correct tapping support
- **Corruption check UI:** Click glowing characters to roll corruption
  checks; golden glow highlights available characters; green checkmarks
  on passed characters
- **Game Over scoring table:** MP categories as rows, both players as
  columns, adjusted/raw scores, mini card images for contributing cards
- **Finished button:** Returns to lobby after acknowledging game result
- **No dimming during Free Council:** Both players' companies visible
  at full brightness
- **Free Council debug panel:** Shows step, current player, checked and
  unchecked characters with colored hoverable card names
- **Dice cleared on Game Over:** No floating dice on the scoring screen
- **Deck boxes and hand hidden on Game Over**

### Infrastructure

- **Game reconnection:** Browser persists game port/token in
  sessionStorage; game server keeps state alive on disconnect and
  accepts immediate reconnection; AI client always reconnects
- **Dev server reload:** `bin/run-dev-server` runs esbuild watch with
  proper cleanup on exit, preventing orphaned watcher processes

## 0.11.0 — 2026-03-27

Lobby-server

### Infrastructure

- **Lobby server:** New `@meccg/lobby-server` package with player
  registration, authentication (scrypt-hashed passwords, JWT session
  cookies), online presence tracking, and matchmaking
- **Game lifecycle:** Lobby spawns game-server child processes on demand,
  signs short-lived game tokens, and signals browsers to connect directly
- **AI opponents:** Play against a random AI opponent from the lobby
- **Token auth:** Game servers verify JWT tokens when JWT_SECRET is set
  (backward compatible — standalone mode still works without auth)
- **Server launcher:** Unified server launch infrastructure
- **End-game plan:** Design for end-game scoring and victory conditions

### Web Client

- **Lobby UI:** Login, register, and lobby screens with challenge flow
- **Snapshot remapping:** Snapshot loading remaps player names so
  snapshots work across different game sessions
- **AI reconnect:** AI client handles restart/reconnect for save/load

## 0.10.0 — 2026-03-27

Combat and auto-attacks

### Game Engine

- **Combat framework:** Full combat phase implementation — creature chain
  resolution, strike assignment, defender-chooses-strike-order, prowess/body
  checks, kill/elimination marshalling points
- **Automatic attacks:** Implement automatic attack combat during site phase
  for entering non-free sites
- **Strike rules:** Attacker-chooses-defenders creatures skip defender strike
  assignment; per-keying-match creature hazard actions with disambiguation
- **Healing:** Heal wounded characters at havens during untap phase
- **Allies in combat:** Allow allies to tap for combat support
- **Company cleanup:** Remove empty companies after M/H and Site phase
  transitions; discard tapped sites from empty companies
- **Long-event phase:** Restrict to active player only; remove body-check-roll
  button
- **Player view:** Add startingPlayer and stateSeq to PlayerView

### Web Client

- **Combat UI:** Combat visual view with action buttons, instruction text,
  creature race display, and chain frame integration
- **Tapped/wounded display:** Fix character card rendering when tapped or
  wounded; rotate stat badges with card orientation; collapse empty space
  below tapped cards for item alignment
- **Dev snapshots:** Snapshot loader button, modal with character/site card
  images, and server endpoint for browsing dev snapshots
- **Debug view:** Collapsible raw JSON viewer with card hover and inline atoms;
  compact debug action buttons with right-panel padding
- **Combat projections:** Fix combat UI projections, pile rendering, buttons,
  and resource play during combat

### Infrastructure

- **Package renames:** server→game-server, client-text→text-client,
  client-web→web-client (directories and npm package names)
- **Save files:** Separate manual and automatic save files

## 0.9.0 — 2026-03-26

Chain of Effects

### Game Engine

- **Chain of effects framework:** Full chain-of-effects implementation across
  8 phases — types/plumbing, initiation/priority, resolution loop, short-event
  wiring, creature hazard wiring, passive conditions with nested chains,
  order-passives step, and phase boundary scanning
- **Twilight (tw-106):** Implement environment-canceling short event playable
  during organization and M/H play-hazards phases by either player; does not
  count against hazard limit; targets environments in play or on the chain
- **Chain resolution:** LIFO resolution with fizzle detection when targets are
  already removed; second Twilight can target first on the chain
- **Ally play:** Support ally play during site phase with site tapping
- **Save/restore:** Restore undo history from game log when loading a save
- **Card data:** Add keywords field to card types and data; add Twilight card

### Web Client

- **Chain of effects UI:** Visual chain panel showing declared/resolving entries
  with priority indicators and response actions
- **FLIP card animations:** Smooth card movement animations between positions
  with distance-scaled duration; fix hand arc CSS transform conflicts
- **Company view redesign:** Single-company default view with arrow cycling,
  keyboard navigation, flash effects; auto-switch to all-companies on opponent
  turn; auto-focus opponent's selected company for M/H and Site phases
- **Deck box UI:** 4-pile deck box per player with MP score, GI display, hover
  tooltips, and sideboard pile in debug view
- **Hazard player improvements:** Highlight all playable hazard cards in hand
  during M/H phase; show movement path with region type icons in instruction
  line; allow Twilight play targeting environments
- **Instruction text:** Phase-specific instruction text for all game phases and
  M/H steps with 75vw max width and text wrapping
- **Cards in play:** Never dim cards outside companies (environments, long events)
- **Set-aside display fix:** Resolve set-aside instance IDs through
  visibleInstances so cards render during character draft
- **UI polish:** Pass button moved to bottom-right; card preview zoom requires
  hover; copy-to-clipboard for game code; broadcast cheat usage to all players;
  consolidated z-index CSS custom properties; stacked dev toolbar

### Infrastructure

- **Sample decks:** Remove Sting, Thrall of the Voice, and one Horn of Anor
  from all sample deck draft pools
- **Card tests:** Twilight card tests covering cancel, chain interactions,
  multiple targets, and M/H play-hazards behavior
- **Plans:** Chain of effects and combat implementation plans

## 0.8.0 — 2026-03-24

End of Turn phase

### Game Engine

- **End-of-turn phase:** Implement 3-step state machine for end-of-turn
  processing (CoE 2.VI) covering discard, hand refill, and cleanup

## 0.7.0 — 2026-03-24

Site phase basic flow

### Game Engine

- **Site phase state machine:** Step-based site phase with company selection,
  item play with site tapping, and phase entry steps
- **Untap phase:** Implement untap logic to untap active player's cards at
  start of turn
- **Site tapping model:** Replace CardInstance.status with SiteInPlay for
  site tapping, enabling proper site state tracking
- **Company ID generation:** Fix duplicate company ID generation after merge

### Infrastructure

- **Pre-commit checks:** Note parallel execution for pre-commit checks in
  CLAUDE.md and fix lint error

## 0.6.0 — 2026-03-24

Movement and Hazard basics

### Game Engine

- **Movement/Hazard phase:** Full implementation of MH steps including company
  selection, site reveal, path declaration with region resolution, hazard limit,
  order effects, card drawing, playing hazard long-events, and interactive hand
  reset
- **Path declaration:** Compute and offer movement path options with site path
  resolution, sorted by shortest length and fewest distinct regions
- **Play hazards:** Creature placeholders with keying validation, permanent-event
  hazards support, and hazard duplication limits
- **DSL rules:** Maximum region distance rule for Movement/Hazard phase
- **Card data:** Added Doors of Night card, Wake of War duplication limit, and
  resource/hazard draw counts for all sites

### Web Client

- **Movement UI:** Path choice buttons under origin site, region types shown on
  path buttons, dimmed non-active companies, debug info box for MH sub-steps
- **UX improvements:** Press Enter to activate single action button, improved
  instruction line readability over cards in play, non-playable hazards shown
  with reasons
- **Dev tools:** Summon button to create any card in hand, server engine logs
  forwarded to web client in dev mode

### Infrastructure

- **Project README** added

## 0.5.0 — 2026-03-23

Long-event phase done

### Game Engine

- **Long-event phase:** Play long-events to cardsInPlay with full phase handler
  and UI support
- **Global stat-modifier effects:** DSL effects with `target: "all-characters"`
  now apply to character effective stats (e.g. Sun granting +1 prowess to Dúnadan)
- **Placeholder phase handlers:** Added stub handlers for movement, site, and
  end-turn phases
- **Precise undo tracking:** Replace touched-cards heuristic with precise reverse
  actions for cleaner state rollback
- **Card data:** Added Sun, Eye of Sauron, and Wake of War cards; preliminary DSL
  effects for Sun; glossary entry for DSL Effect

### Web Client

- **Corruption points badge:** Items in company view now show a CP badge overlay
  when they have corruption points
- **Site selection UI:** Replaced auto-opening site deck viewer with highlighted
  pile during site selection
- **Verbose flag:** Full state output gated behind `--verbose` flag

## 0.4.0 — 2026-03-23

Organization phase basics done

### Game Engine

- **Organization phase:** Play characters, split/merge companies, transfer items,
  plan movement, cancel movement, move characters between general and direct
  influence, and pass to advance phases
- **Corruption checks:** Required after item transfer; eliminated pile and
  pre-computed corruption check fields added to state
- **Merge companies:** Join two companies at the same site with regress tracking
- **Split companies:** Simplified to single characterId action; character movement
  between companies
- **Movement planning:** Plan-movement and cancel-movement actions with movement
  arrow visuals; movement map CLI tool with precalculated site reachability
- **Permanent events:** Play permanent-event resources (Gates of Morning) with
  duplication-limit enforcement
- **Move-to-influence:** Reassign characters between general and direct influence
- **Starting item limit:** Enforced in reducer (max 2 starting items)
- **Organization phase tests:** Explicit state builder for organization phase
  rules-as-specification tests
- **Card data cleanup:** Removed tw-other.json, moved cards to proper data files;
  removed alignment field from region cards; removed movementType/regionPath from
  PlanMovementAction

### Web Client

- **Company view:** Three view modes for play phases with leader-first rendering,
  dice-colored labels, horizontal card layout, faded non-bottom cards, items
  side-by-side
- **Character cards:** Mind badge overlay, follower stat badges, direct influence
  badge, playable card highlighting with golden halo
- **Two-step selection:** Targeting instruction text for character play and item
  transfer flows
- **Site browser:** Dialog with card zoom/info panel style; site deck viewer modal
  replacing hand arc for site selection
- **Movement:** Opponent's hidden movement shown as site card back; movement viewer
  with action JSON toggle
- **Turn notifications:** Shown when entering Untap phase; next phase name on pass
  button
- **Settings dialog:** Developer Mode toggle, Auto-pass setting to auto-take sole
  viable action
- **Toast notifications:** In both debug and visual view modes
- **Dice:** Buffered state updates until dice animation completes; clear on
  disconnect/save; cheat roll feature (dev-only)
- **UI polish:** Dark overlay z-index fix, click-empty-space to exit single view,
  persistent selected company via localStorage, dimmed inactive player companies,
  character action tooltip modal, hand arc hover fix, non-viable card reasons
  display, deck pile count badge, collapsible card lists in debug view

### Text Client

- **Dice display:** Track and show last dice roll
- **Pool size:** Shown during setup phases for both players

### Infrastructure

- **Package reorganization:** Moved game engine and tests from server to shared
  package
- **API documentation:** JSDoc generation with typedoc
- **Testing:** Rules-as-specification tests replacing unit tests; card test
  placeholders for all 36 cards with effects; separate nightly test run
- **Testing plan:** Full testing plan and extracted CoE rules reference
- **Skills:** Added /investigate skill; /release skill tracked in version control
- **Dev mode:** Gated dev operations behind --dev flag with server-driven
  confirmations; undo button; reseed RNG button
- **Card data:** Added ally and faction resources, 5 new hero sites, non-unique
  hazard limit (3 copies per deck)
- **Pre-push checklist:** Added to CLAUDE.md

## 0.3.0 — 2026-03-21

Fully functional setup phase for hero

### Game Engine

- **Untap phase:** Both players pass to advance to organization phase
- **Two-step item draft:** Select item, then pick target character
- **Separate deck shuffle and initial draw:** Split into distinct setup steps
  with explicit Shuffle and Draw actions
- **Card effects DSL:** Declarative condition matcher and resolver engine for
  card effects
- **Effective stats:** `EffectiveStats` on `CharacterInPlay` with item modifier
  computation
- **Detailed logging:** Full legal-actions logging with arguments, visual
  divider lines, and card status symbols
- **Card uniqueness enforcement:** Sample play deck respects uniqueness rules
- **Card data expansions:** Added cards from LE, AS, WH sets; minion resources;
  fallen-wizard and balrog sample decks; Thrall of the Voice (wh-82)
- **Game IDs and sequence numbers:** State tracking for client-side logging
- **Alignment starting sites:** Correct per-alignment allowed starting sites

### Web Client

- **Visual board:** Middle-Earth backgrounds (20 total), card art, dark overlay,
  hand arc (dynamic per phase), opponent hand arc, player names with scores
- **Dice system:** Red/black dice pairs, slide-to-name animation, initiative
  roll trigger, persistent overlays
- **Card preview:** Fixed right-side panel with attribute info, clear on click
- **Setup rendering:** Characters on table during drafts, sites during selection,
  company assignment in placement phase, item attachment display
- **Deck piles:** Draw deck and site deck piles for both players, shuffle
  animation
- **Interactive actions:** Clickable playable cards with golden halo, phase
  instruction text, pass/done button, set-aside cards display, GI counter
- **Favicon:** One Ring and card motif
- **Local fonts:** Medieval-themed local fonts

### Infrastructure

- **Save location:** Moved saves to `~/.meccg/`
- **Case-insensitive player names** with validation
- **tsx as root dev dependency**

## 0.2.0 — 2026-03-20

Complete pre-game setup flow, alignment system, and visual feedback.

### Game Engine

- **Setup phase consolidation:** All pre-game steps (character draft, item draft,
  deck draft, site selection, character placement, shuffle, draw, initiative roll)
  merged into a single `Phase.Setup` with `SetupStep` discriminant
- **Alignment system:** `Alignment` enum (wizard, ringwraith, fallen-wizard, balrog)
  with per-alignment rules: max starting company size, allowed starting sites,
  max starting sites
- **Alignment rules module:** `alignment-rules.ts` with extensible per-alignment constants
- **Item draft:** Players assign starting minor items to characters, with definition
  ID-based deduplication for duplicate items
- **Character deck draft:** Players add remaining pool characters to play deck
  (max 10 non-avatar characters)
- **Starting site selection:** Players choose sites from site deck filtered by
  alignment-allowed havens
- **Character placement:** When 2 sites selected, players distribute characters
  between companies; empty companies cleaned up with sites returned to deck
- **Deck shuffle:** Explicit `shuffle-play-deck` action (reusable for future phases)
- **Initial hand draw:** Explicit `draw-cards` action for 8-card starting hand
- **Initiative roll:** 2d6 roll to determine first player, with tie rerolling
- **Visual effects system:** `GameEffect` / `EffectMessage` for client-side feedback,
  starting with dice roll results broadcast from reducer
- **Save/Load/Reset:** Explicit save with backup copy, load from backup, and
  full reset with client reconnection
- **Card data corrections:** Character stats verified against Council of Elrond database

### Web Client

- Card image hover preview on card names (ID-based lookup via STX markers)
- Card back images for unknown cards/sites
- Live-reload in dev mode (esbuild watch + SSE)
- Save/Load/Reset toolbar buttons (hidden in visual mode)
- Draft section hidden after character draft step
- Card names with hover in log messages
- Animated 3D dice roller styled after MECCG Lidless Eye dice
- Debug/visual view toggle persisted in localStorage

### Text Client

- Number-only action selection (removed text commands)
- Reset command for game state
- Pretty-printed debug JSON (over 80 chars)
- AI strategy handles optional actions to avoid infinite loops

### Infrastructure

- Tests moved to `packages/server/src/tests/`
- `/release` slash command for automated releases
- Card data policy in CLAUDE.md (fetch from authoritative database)
- All lint errors resolved

## 0.1.0 — 2026-03-19

First milestone release. The core technical stack is functional end-to-end:
game server, text client, web client, card images, and CI.

### Game Engine

- Pure reducer architecture: `(state, action) -> state`
- Character draft with simultaneous picks, collision handling, and set-aside
- Company management: formation, splitting, merging, movement planning
- Combat system: strike assignment, resolution, support, tap-to-fight
- Site phase: play resources, items, factions; influence attempts
- Corruption checks with modifiers
- Marshalling point scoring across all categories
- General influence tracking and overflow detection
- Free Council endgame trigger
- Card draw, discard, and sideboard fetch

### Shared Types & Data

- Full card definition types for all 10 card categories
- Card data (JSON) for The Wizards base set (characters, items, creatures, sites, regions)
- Card image URLs pointing to council-of-rivendell/meccg-remaster repository
- Card back images (standard + site) bundled locally
- Player view projection with hidden information redacted

### Server

- WebSocket game server with two-player sessions
- Spectator support
- Game state save/load
- Auto-restart on code changes (dev mode)

### Text Client

- Interactive terminal client over WebSocket
- ANSI-colored card display by type
- Numbered action selection
- Pluggable AI strategy system with random baseline and smart draft
- Auto-reconnect on server restart
- Debug mode for raw message inspection

### Web Client

- Browser client with HTTP static serving + WebSocket proxy to game server
- Debug view: game state, draft info, action buttons, log panel
- Visual view: card image display (proof of concept)
- Card image hover preview on card names in debug view (ID-based lookup)
- Server-side card image caching proxy (GitHub -> local disk)
- Live-reload in dev mode (esbuild watch + SSE file change notification)
- Persistent view mode and player name in localStorage
- ANSI-to-HTML color conversion for rich text display

### Infrastructure

- TypeScript strict mode throughout
- npm workspaces monorepo
- GitHub Actions CI (lint + test on push)
- ESLint with typescript-eslint
- Vitest test suite
