# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MECCG is a web-based implementation of the Middle-Earth Collectible Card Game (MECCG). It uses a client/server architecture where the server manages game state and rules enforcement, and the client provides the browser-based UI.

For implementation-specific terminology (mail, game state, card instances, etc.), see `docs/glossary.md`.

## Tech Stack

- **Language:** TypeScript (strict mode)
- **Runtime:** Node.js
- **Architecture:** Client/server
  - **Server:** Game engine, state management, rules enforcement, WebSocket API
  - **Client:** Browser-based UI communicating with the server over WebSockets

## Build & Development Commands

- **Install dependencies:** `npm install`
- **Build (type-check all packages):** `npm run build`
- **Type-check shared only:** `npx tsc --noEmit -p packages/shared/tsconfig.json`
- **Run tests:** `npm test` (excludes card tests)
- **Run card tests (nightly):** `npm run test:nightly`
- **Lint:** `npm run lint` (auto-fix: `npm run lint:fix`)
- **Build API docs:** `npm run docs` (outputs to `docs/api/`)
- **Start server:** `npm run start -w @meccg/game-server -- <player1> <player2>` (two player names required)
- **Start text client:** `npm run start -w @meccg/text-client -- <name>`
- **Hot reload:** Use `dev` instead of `start` (e.g. `npm run dev -w @meccg/game-server -- Alice Bob`)
- **Start lobby server:** `npm run start -w @meccg/lobby-server` (serves on port 8080 with auth + matchmaking, includes browser UI)
- **Lobby dev mode:** `npm run dev -w @meccg/lobby-server` (hot-reload, spawns game servers on demand)

### Verification During Development

Do NOT run tests or lint after making changes. Verification happens once before pushing, not during development.

### Test Policy: Changed Tests Only

**Never run the full test suite (`npm test` or `npm run test:nightly`) as part of development, committing, pushing, or card certification.** Full-suite runs are slow; waiting for them is part of the **review process** — the reviewer and branch CI run and wait for the full suites during PR review, not the author.

Instead, run only the tests that changed: the test files added or modified by your work. Find them and run them directly:

```sh
git diff --name-only origin/master...HEAD -- '*.test.ts' | xargs npx vitest run
```

(Include uncommitted test files too: `git status --porcelain -- '*.test.ts'`.)

### Pre-Commit Checklist

Before every commit, run:

1. `npm run build` — type-check (must pass)

### Pre-Push Checklist

Before every push, run these **in parallel** and fix any failures:

1. `npm run build` — type-check (must pass)
2. Changed tests only — the test files added/modified on the branch (see Test Policy above); must pass
3. `npm run lint` — linting (fix with `npm run lint:fix`)
4. `npm run lint:md` — markdown linting (fix with `npm run lint:md:fix`)

Do NOT run `npm test` or `npm run test:nightly` before pushing — full suites run during PR review (reviewer + branch CI).

### Git Policy

- **NEVER rebase.** Do not use `git rebase` under any circumstances.
- **NEVER amend commits.** Do not use `git commit --amend`. Always create new commits.
- No history-rewriting operations of any kind (`rebase`, `amend`, `reset --hard`, `filter-branch`, etc.).
- To move a commit to another branch, use `git cherry-pick` and create a new revert commit on the original branch.
- In PRs, always push new fix commits — never squash or rewrite.

## Architecture

- **Monorepo** using npm workspaces: `packages/shared`, `packages/game-server`, `packages/text-client`, `packages/lobby-server`
- **`@meccg/shared`** — Pure TypeScript types, constants, and the game engine (pure reducer: `(state, action) → state`). Engine code in `src/engine/`, phase handlers in `src/engine/legal-actions/`. Tests in `src/tests/`.
- **`@meccg/game-server`** — WebSocket server, game session management, and state projection. Re-exports engine from shared.
- **`@meccg/text-client`** — Text console client over WebSocket.
- **`@meccg/lobby-server`** — Lobby server with player registration, auth, online presence, matchmaking, game lifecycle management, and browser UI. Spawns game-server child processes on demand.
- **State model:** Full game state (server-only) → projection function → player view (per-player, hidden info redacted).
- Project references: game-server and clients reference shared via `tsconfig.json` references + path mappings.

### Mail System API

- When calling `/api/system/mail`, the `recipients` field **must** be a JSON array of strings (e.g. `["wigy"]`), never a plain string. Passing a string causes it to be split into individual characters, sending mail to wrong users.

### Player requests

- Bug reports, wishes, card and certification requests go to Shipwerk, which needs `SHIPWERK_API_URL` and `SHIPWERK_API_TOKEN` (its production deployments set them): `packages/lobby-server/src/requests/`. The guide for each kind is in `docs/requests/`; it is sent along with the request, so changing how requests are handled means editing the guide. The admin page's Requests tab lists the open ones with their progress from Shipwerk (`listAdminRequests`). Without the variables a request is refused with a 503. Releases and deployments are made in Shipwerk too.

### Test API

- `POST /api/test/position` lets testers start a game in a prepared position (`packages/shared/src/scenarios/position.ts`, `packages/lobby-server/src/games/test-position.ts`). `POST /api/test/state` does the same with a `state-<sequence>.json` file of a bug report (`reported-state.ts`). They exist only on test servers: `TEST_API` is set in `shipwerk.yml`, and `testApiEnabled` also refuses where `SHIPWERK_API_TOKEN` is set (production). Never set `TEST_API` elsewhere.
- `test.guide` in `shipwerk.yml` tells Shipwerk's spec writer and QA agent how to test the app. Keep it in step with the test API and with how players register and start games.
- Test servers start with the accounts in `packages/lobby-server/src/players/test-accounts.ts` (`service.seed` in `shipwerk.yml` runs `src/seed.ts`; a failure fails the deployment). When testing a new feature needs data testers can't make quickly, add it there and to the guide. Keep it small, fixed and made up: never copy players' data.

## AI Training Policy

- **Only recorded human games may teach the trained AI.** Behavioural-cloning targets come from `export-human` (human seats in lobby logs) and nothing else. Never export Heuristics 1 (or any other AI agent) self-play as imitation data: no AI seat has ever won a game against a human, so cloning one only reproduces a losing policy.
- Self-play/RL updates learn from game outcomes, not from another agent's choices; AI agents may still serve as opponents, league members and gate baselines.
- Judge every training change by head-to-head win rate, never by agreement with a heuristic.
