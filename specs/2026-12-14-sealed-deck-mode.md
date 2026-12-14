# Sealed Deck Mode

## Goal

A limited format: a player picks a sealed **mode**, opens a starter and a set of
boosters, builds a deck **only from the opened cards**, and plays it against another
player's sealed deck or against an AI with any approved catalog deck.

### Modes

| Mode id          | Alignment | Products                                    |
|------------------|-----------|---------------------------------------------|
| `tw-4tw`         | hero      | METW starter + 4 × METW booster             |
| `le-4le`         | minion    | MELE starter + 4 × MELE booster             |
| `tw-mixed`       | hero      | METW starter + TW, TD, DM, AS boosters      |
| `le-mixed`       | minion    | MELE starter + 2 × LE, DM, AS boosters      |

Modes are data, not code: adding a fifth mode (e.g. WH or BA) must be a new entry in
the mode table only.

### User-facing flow

1. **Sealed** entry in the lobby navigation → mode picker.
2. Starting a mode creates a *sealed session* holding unopened products. If the player
   already has a sealed pool, a confirmation warns that the old pool **and** the old
   sealed deck are wiped (only one sealed deck per player).
3. **Opening screen**: products are shown as closed packs; clicking one opens it with a
   card-reveal animation and lists its contents. An "Open all" button skips the
   animation. Opened contents stay browsable on this screen.
4. **Build**: once all products are open, the deck editor opens in *sealed mode* with
   the pool as the card browser.
5. **Play**: the sealed deck becomes the current deck; the player challenges another
   player or starts an AI game.

---

## Current State (relevant pieces)

- **Card data**: every printed card of TW/TD/DM/AS/LE/WH/BA exists in
  `packages/shared/src/data/*.json` (8 TW printings — Barrow-wight, "Bert", Cave-drake,
  Orc-guard, Orc-lieutenant, Orc-patrol, Orc-warband, Orc-watch — are missing under
  their `tw-N` id and must be checked). ~90% are certified. Our card definitions carry
  **no rarity**.
- **Rarity** lives only in the authoritative DB `data/cards.json` (`card.rarity`):
  - TW: `CA`/`CA2`/`CB`/`CB2` (commons on sheets A/B, ×2 = double frequency), `U`, `R`,
    `F1`–`F5` (fixed starter sheet, number = copies on the sheet), `P` (promo).
  - LE: `R`, `U`, `CB` (booster common), `CB+CS1`/`CB+CS2` (booster common + starter
    common ×1/×2), `F1`–`F5`, `U+F1`, `CB+F5`, `P`.
  - TD/DM/AS/WH: `C1`–`C4`, `U2`/`U3`, `R1`–`R3` (number = sheet frequency), `P`.
  - BA: fixed-content set (`C1`..`C6`) — not in any mode for now.
- **Decks**: `DeckList` (`packages/shared/src/types/cards-deck.ts`), personal decks in
  `~/.meccg/players/<name>/decks/*.json` via `players/store.ts`; current deck is
  `PlayerRecord.currentDeck`. Validation: `validateDeck` in
  `packages/shared/src/deck-validation.ts` (30-resource minimum, hazard parity, etc.).
- **Deck editor**: `browser/deck-editor.ts` + `browser/deck-browser.ts`, plan in
  `specs/2026-04-26-deck-editor-plan.md`.
- **Games**: challenges use each side's current deck. AI games take a `deckId`
  (`random` = uniform over `approved` catalog decks) resolved by `resolveAiDeckId` in
  `lobby/lobby.ts`.

---

## Design

### 1. Product & rarity model (`@meccg/shared`, new `src/sealed/`)

`data/sealed/products.json` (shipped in shared) describes every product:

```typescript
interface ProductDefinition {
  id: 'tw-starter' | 'tw-booster' | 'td-booster' | 'dm-booster' | 'as-booster'
    | 'le-starter' | 'le-booster';
  name: string;              // "Middle-earth: The Wizards Starter Deck"
  set: 'TW' | 'TD' | 'DM' | 'AS' | 'LE';
  image?: string;            // pack art for the opening screen
  slots: ProductSlot[];
}

interface ProductSlot {
  count: number;             // cards drawn for this slot
  sheet: SheetId;            // which weighted sheet to draw from
  distinct?: boolean;        // no duplicates within the slot
}
```

A **sheet** is a weighted card list generated at build time from `data/cards.json`
rarity codes (script `tools/build-sealed-sheets.ts` → `data/sealed/sheets.json`), e.g.
`tw-common` (CA×1, CA2×2, CB×1, CB2×2), `tw-uncommon`, `tw-rare`, `tw-fixed` (F1..F5,
weight = the F number), `le-starter-common` (`CS1`×1, `CS2`×2), `le-booster-common`,
etc. Each sheet entry maps DB id → our `CardDefinitionId`. Promos (`P`) are excluded.
The script fails if a sheet card has no card definition.

**Phase 0 must confirm the historical compositions** against product information (CoE
product pages / collector lists) before the numbers are fixed. Working defaults:

| Product        | Contents (default, to verify)                                         |
|----------------|-----------------------------------------------------------------------|
| TW booster     | 15: 1 rare, 3 uncommon, 11 common                                     |
| TD/DM/AS boost | 15: 1 rare, 3 uncommon, 11 common (per-set sheets)                    |
| LE booster     | 15: 1 rare, 3 uncommon, 11 common                                     |
| TW starter     | 76: fixed-sheet portion (2 Wizards, havens/sites, characters) + random commons/uncommons + 1–2 rares |
| LE starter     | 76: fixed-sheet portion (Ringwraith, Darkhavens, characters) + random starter commons/uncommons + rares |

Starters must guarantee a playable base: at least one avatar (TW: Wizard, LE:
Ringwraith) and the alignment's havens. If the fixed sheet is not enough for that, the
starter slot list gets explicit `guaranteed` entries.

`ModeDefinition` (`data/sealed/modes.json`):

```typescript
interface ModeDefinition {
  id: string;                    // 'tw-4tw'
  name: string;
  alignment: 'hero' | 'minion';
  products: ProductDefinition['id'][];   // in opening order, starter first
}
```

### 2. Pack generation (`src/sealed/open-product.ts`, pure)

`openProduct(product, sheets, rng) → CardDefinitionId[]`. Pure and seeded: the server
draws a seed per product when the session is created and stores it, so a pool is
reproducible and auditable (bug reports can regenerate it). Contents are generated
**server-side at open time** from the stored seed and never sent before the click, so
the browser cannot peek at unopened packs.

### 3. Sealed session storage (lobby-server)

One file per player: `~/.meccg/players/<name>/sealed.json`

```typescript
interface SealedSession {
  modeId: string;
  createdAt: string;
  products: { productId: string; seed: number; opened: string[] | null }[];
  /** Union of opened cards with quantities — the build pool. */
  pool: { card: CardDefinitionId; qty: number }[];
}
```

The sealed deck is a normal personal deck with the fixed id `<player>-sealed` and a new
`DeckList.sealed?: { modeId: string; createdAt: string }` marker.

Starting a new session (after confirmation):

1. delete `sealed.json` and the `<player>-sealed` deck,
2. if the deleted deck was `currentDeck`, clear `currentDeck`,
3. write the new session.

Endpoints (`http/routes.ts`):

| Method | Path                        | Purpose                                         |
|--------|-----------------------------|-------------------------------------------------|
| GET    | `/api/sealed/modes`         | mode + product list for the picker              |
| GET    | `/api/sealed`               | current session (opened contents only) or 404   |
| POST   | `/api/sealed`               | `{ modeId }` → start session (wipes old pool + deck) |
| POST   | `/api/sealed/open/:index`   | open one product, return its cards              |
| PUT    | `/api/sealed/deck`          | save the sealed deck (validated against pool)   |

Normal `/api/my-decks` POST/DELETE must refuse the `-sealed` id and any deck carrying a
`sealed` marker, so the pool constraint cannot be bypassed by the regular editor. Copying
the sealed deck to a normal deck is allowed (drops the marker).

### 4. Sealed validation (`deck-validation.ts`)

`validateDeck(deck, { sealedPool })` adds a *sealed profile*:

- **Pool constraint**: every non-site card's quantity ≤ its quantity in the pool
  (starting pool + play deck + sideboard combined).
- **Sites**: open question (below). Default proposal — sites come from the pool like
  everything else, but havens of the mode's alignment are unlimited (a sealed pool
  rarely has a functional site deck otherwise).
- **Size minimums relaxed**: the 30-resource / 12-creature / hazard-parity minimums are
  replaced by sealed limits (default proposal: play deck ≥ 40 cards incl. characters,
  hazards ≥ 12, no parity rule; sideboard = remaining pool, no max). Exact numbers are a
  config table in the mode file so they can be tuned without code.
- Everything else (uniqueness of the avatar, alignment legality, agent mind limit,
  starting company rules) is unchanged.
- Opened cards of the wrong alignment (hero resources in a minion pool from DM/AS) are
  simply unusable — they stay visible in the pool, greyed out with a tooltip.

`game-server` deck-legality announcement and the lobby join check both receive the pool
for sealed decks, so a hand-edited JSON cannot smuggle cards in.

### 5. Opening screen (browser, new `browser/sealed-page.ts`)

- Grid of closed packs (pack art per product; starter shown larger).
- Click → `POST /api/sealed/open/:i` → cards fly out face-down, flip one by one
  (rare last, with a highlight); click to skip.
- Opened product becomes a collapsible panel listing its cards (image hover preview via
  the existing preview component; rarity badge C/U/R/F).
- "Open all" opens remaining products without animation.
- Bottom bar: pool summary by type, "Build deck" enabled when all products are open.
- Reloading the page restores state from `GET /api/sealed`.

### 6. Deck editor sealed mode

`deck-editor.ts` gets a `mode: 'normal' | 'sealed'` input:

- Card browser shows **only the pool**, each card with "used / owned" count; add is
  disabled at the owned limit.
- Unusable-alignment cards greyed out.
- Deck name fixed ("Sealed — <mode name>"), no rename/duplicate/delete controls;
  "Start new sealed" link routes back to the mode picker with the wipe warning.
- Validation panel uses the sealed profile.
- Saving goes through `PUT /api/sealed/deck`.
- "Auto-build" helper (optional, phase 6): fills characters/havens/sites and a balanced
  resource/hazard split from the pool, for players who want to jump straight in.

### 7. Playing

- **vs AI**: the sealed deck is the human's current deck; the AI picker is unchanged and
  offers approved catalog decks or `random`. Sealed pools are not `approved`, which is
  fine — the AI side plays an approved deck; the human side is the sealed one (same as
  playing any personal deck today).
- **vs human**: a regular challenge. Add an optional `sealedOnly` flag on
  `ChallengeMessage`; when set, accepting requires the acceptor's current deck to be a
  sealed deck. The online-players list shows a "sealed" badge for players whose current
  deck is sealed, so opponents are easy to find.
- **Separate scoreboard**: sealed games are recorded with `format: 'sealed'` (absent =
  `constructed`) in the game record and get their **own scoreboard and Elo**, fully
  separate from the constructed one:
  - `games/ratings.ts` keeps one rating store per format (sealed ratings in their own
    file, e.g. `ratings-sealed.json`); a sealed game never moves a constructed rating
    and vice versa.
  - `aggregateScoreboard` / `loadScoreboard` / `loadPlayerGames` in
    `games/scoreboard.ts` take a `format` filter.
  - `GET /api/scoreboard?format=sealed` and
    `GET /api/scoreboard/players/:name?format=sealed`; default stays constructed.
  - `browser/scoreboard-page.ts` gets a Constructed / Sealed tab; the per-player page
    shows the format of each game.
  - Sealed rows can additionally show the mode (`tw-4tw`, …) per game.
- **AI training**: sealed games against humans are still human games; the
  `export-human` path keeps them (human seats only, per CLAUDE.md policy). Tag them with
  the format so training can filter if needed.

---

## Phases

| # | Phase | Deliverable |
|---|-------|-------------|
| 0 | Research | Verify starter/booster compositions and rarity-code meaning per set; fix the 8 missing TW printings; write findings into this spec. |
| 1 | Shared model | `products.json`, `modes.json`, sheet builder script + `sheets.json`, `openProduct` with seeded RNG; unit tests: deterministic output, slot counts, rarity distribution over many seeds, starter guarantees. |
| 2 | Sealed validation | Sealed profile in `validateDeck`; tests for pool overflow, havens, relaxed minimums, wrong-alignment cards. |
| 3 | Lobby storage + API | `sealed.json`, endpoints, wipe semantics, guards on `/api/my-decks`; tests incl. "new session wipes old deck and clears currentDeck" and "unopened contents never returned". |
| 4 | Opening screen | Mode picker, wipe confirmation, pack opening UI with animation + "open all". |
| 5 | Deck editor sealed mode | Pool-restricted browser, owned counts, sealed save path. |
| 6 | Play integration | `sealedOnly` challenge flag, sealed badge, game-record format tag; optional auto-build. |
| 6b | Sealed scoreboard | Per-format rating store, `format` filter in scoreboard aggregation + API, Constructed/Sealed tab; tests that sealed games never touch constructed Elo. |
| 7 | Docs | `docs/player-guide.md` section on sealed play; changelog. |

Phases 1–2 are pure shared code and can land independently; 3 depends on 1–2; 4 and 5
can proceed in parallel after 3.

---

## Open Questions

1. **Exact product compositions** (Phase 0) — especially TW/LE starter fixed portion
   and whether DM/AS boosters were 15 or 12 cards.
2. **Sites**: strictly from the pool, havens unlimited (proposed), or the whole site
   list of the mode's sets free? Real-world sealed events usually let players use any
   sites; that would make pools far more playable.
3. **Deck size limits** for the sealed profile (proposal: play deck ≥ 40, hazards ≥ 12,
   no parity).
4. **Uncertified cards** in packs: include them (faithful distribution, a badge warns)
   or reroll them out of sheets? Proposed: include — ~90% are certified and the rest
   are mostly working.
5. **Cost**: free and unlimited re-rolls, or charge credits per new session
   (`PlayerRecord.credits`) to discourage rerolling for bombs?
6. **Mixed modes and alignment**: `tw-mixed` / `le-mixed` boosters contain cards of the
   other alignment (e.g. hero resources in DM/AS for a minion pool). Accept as dead
   cards (proposed), or let the player pick alignment after opening?
