# MECCG

A web-based implementation of the **Middle-Earth Collectible Card Game** (MECCG), widely regarded as the most complex trading card game in existence, set in Tolkien's Middle-earth. Built entirely by AI using Claude Code, across three roles:

- **coding**: game engine, rules enforcement, browser UI
- **gameplay**: AI opponents you can play against
- **workflow**: AI agents manage the full development lifecycle. They triage bug reports, plan features, implement fixes, certify cards and open pull requests.

The server manages game state and enforces the rules. The browser client is a presentation layer. Because the server handles all rules, new players can focus on strategy without memorizing the rulebook.

## Mission

A fully playable MECCG with:

- Option to play against a decent AI opponent.
- Option to watch games others are playing.
- A good deck editor.
- A system for running tournaments.
- A great tool for learning the game, since it knows every rule.

## Pillars (from the roadmap)

1. **Fully Playable MECCG**: a complete implementation of the official Council of Elrond (CoE) ruleset for all alignments (hero, minion, fallen-wizard, balrog) and every expansion: The Wizards, The Dragons, Dark Minions, The Lidless Eye, Against the Shadow, The White Hand, The Balrog. Card behaviour is expressed in a declarative card-effects DSL, and tests follow a *rules-as-specification* approach: each test maps to a sentence in the official rules.
2. **Decent AI Opponent**: a challenging solo experience and a driver for automated testing. Planned work includes stronger evaluation, coverage of every alignment and difficulty tiers.
3. **Spectating Games**: watch live games played by others, and replay finished games from their logs.
4. **Good Deck Editor**: first-class deck construction in the browser, with validation and import of existing collections.
5. **Tournament System**: run organised, multi-round events (Swiss, round-robin, single-elim) with the lobby as the host, including pairings, standings and locked deck registration.
6. **Learning Tool**: use the engine's knowledge of every rule to teach the game. This includes a "Why?" on every legal or illegal action, guided tutorials, rule lookup and puzzle mode.
7. **Cross-cutting quality**: keyboard support, release discipline, Docker images and docs kept in sync with the engine.

## Architectural principles

- **Pure reducer game engine**: every game state transition is free of side effects, `(state, action) → state`.
- **Server-authoritative**: full game state stays on the server. A projection function produces each player's view with hidden information redacted.
- **AI training policy**: only recorded human games may be used for imitation learning. Self-play and RL learn from game outcomes. Every training change is judged by head-to-head win rate.

## Open epics (TODO)

Tournaments · Super Good AI · Tutorial · Scenarios. There is also an evergreen goal: generalize and shorten the code, and move more behaviour into the DSL.
