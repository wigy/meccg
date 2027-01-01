# Player Guide

## Card Lifecycle

Not all cards in the game are fully playable yet. Each card goes through several stages before it works correctly:

1. **Created** — the card's data is defined (name, stats, card text). The card exists in the game but its special effects do nothing.
2. **Certified** — the AI verifies that every effect on the card is implemented and working. Certification costs credits and takes time. Only certified cards are considered reliable to play.
3. **Tested and tuned** — even after certification, edge cases may surface during real games. Bug reports drive further fixes until the card is fully playable in all situations.

You can see how many cards are created and certified in the project status table in the README. If a card you want to play behaves incorrectly, filing a bug report is the fastest way to get it fixed — it will usually be addressed and released in the next release.

## Deck Lifecycle

There are some sample decks marked with a star. Those are more or less considered stable. At least
they have been played successfully through complete game without any bug reports. If you are
using sample deck without a star or your own deck, i recommend running it versus any AI until
you can finish complete game without bug reports. Tell admins to mark it with the star if it is
a sample deck included.

## Sealed Play

In sealed play you open a pool of virtual packs and build a deck from what you find, so card choice and improvisation matter more than a tuned deck.

1. Open **Sealed** in the lobby navigation and pick a mode. It decides which starter deck and boosters you get and whether you play the hero or the minion side. You can change the mode until you open the first pack.
2. Open the packs one at a time or all at once.
3. Press **Build a deck**. The editor shows only your opened cards. **Auto-build** makes a legal deck for you, from the cards that players choose most. You can play it as it is or use it as a start.
4. Press **Play with it** on the Sealed page. This selects the deck and takes you to the lobby.

The deck is smaller than usual: at least 25 resources and as many hazards, with at least 10 creatures. If you opened too few cards of a kind, you play all you have. You always have all hero sites or all minion sites, depending on your starter, so there are no sites to pick. Every unused card may go in the sideboard. The game is over sooner too: the Council can be called at 18 marshalling points, and the game ends at the latest when both players have run out of cards once.

Good to know:

- Packs have the contents of the real ones. They can include cards of the other side, which are of no use to you, and cards that are not certified yet, which are marked with a warning. **Request Certification** under such a card asks the AI to certify it.
- A pool lasts **7 days**. Until then you cannot open a new one. After that the deck can no longer be played, but you can still download it.
- Sealed decks play only other sealed decks. Players who have one selected are marked **Sealed** in the list of online players.
- The AI has a sealed deck of its own, in a random mode, and builds a new one every Friday at 00:00 UTC. With a sealed deck selected, any AI opponent except Pseudo-AI plays that deck.
- Sealed games have their own ratings, on the **Sealed** tab of the Scores page. They do not affect your other rating.

## Reporting a Bug

Click the **bug icon** during a game to file a report. Bug reports can only be submitted from within an active game.

You do not need to describe the game situation. The AI has full access to the complete game log and state, so it already knows everything about what happened. Just describe what you observed or expected and let the AI figure out the context.

Good bug reports:

- "The hazard limit showed 2 but I counted 3 hazards played."
- "Gandalf's special ability did not trigger when expected."
- "The game froze after I clicked Enter Site."

You will receive a reply in your inbox once the report has been processed.

## Requesting a Feature

Open **Mail** from the lobby navigation and click the **Feature Request** button. Describe the feature as clearly as you can.

Processing flow:

1. The AI analyses the request, estimates effort, and creates a planning reply.
2. The admin reviews and either **approves** or **declines** it.
3. If approved, the AI schedules implementation and you receive a follow-up.

Feature requests are not guaranteed to be implemented, and implementation order is decided by the admin. You will be kept informed through replies in your inbox.

## Rules

Click **Rules** in the navigation bar to look up the official Council of Elrond rules. Search by rule number (for example `1.3.2`) or by words (for example `hazard limit`); results appear as you type.

## Dice rolls in the game log

Each dice roll in the game log starts with a header line naming the roll, such as `── Strike: Beorn ──`, so a series of rolls is easy to tell apart. Strike rolls and body checks end with a bold result line: a green ✔ (`✔ SUCCESS — strike defeated`, `✔ Body check PASSED — survives`) or a red ✘ (`✘ FAILURE — strike succeeds`, `✘ Body check FAILED — eliminated`). The result is always told for the character or creature named in the header, so both players see the same colour. In company-versus-company combat the pair of rolls ends with a `RESULT — …` line. Corruption checks and influence attempts also end with a ✔ or ✘ result line giving the total against the target, such as `✔ SUCCESS — 7 vs 4 CP — passed` or `✘ FAILURE — 5 vs influence 8 — failed`: the check passed or failed, or the influence attempt succeeded or failed.

## Scenarios

The **Scenarios** page lists short practice situations: a company about to move, an attack at a site, a corruption check. Each card shows its difficulty, a description of the position and the goal to try for. Press **Play** and the game starts in exactly that position, with the goal shown in a banner at the top of the game screen.

The opponent only passes — it never plays a hazard — so a scenario starts the same way every time and plays out only as your own moves decide. Scenario games are not saved, so leaving one ends it, and they do not count for the scoreboard, Elo ratings or **My Games**. A plain scenario has no pass/fail result; judge the goal yourself.

### Puzzles

A **puzzle** is a scenario whose goal the server checks. The **Puzzles** group of the Scenarios page lists them; each card shows the goal, the action budget, how many attempts you have made and, once solved, "Solved in N actions" (your best result). While you play, a banner shows your count ("Actions: 3 / 7"). Only your own actions count, not passing chain priority. When the goal is met within the budget the banner says **Solved in N actions**; when the budget runs out or a failure condition happens (for example a character is lost) it says **Failed** with the reason. After a result the game accepts no more moves: press **Retry** to start a fresh copy, or **Back to puzzles**. Your best result is only ever improved. Puzzles do not count for the scoreboard, Elo ratings or **My Games**.

The starter puzzles are:

- **Reach the pass** (easy): bring the company from Rivendell to Goblin-gate in at most 7 actions (the shortest route takes seven counted actions, so the budget is 7, not 6).
- **Survive the strike** (medium): travel to the Barrow-downs and win the combat without losing a character, in at most 14 actions.
- **The weight of temptation** (hard): pass Aragorn's corruption check and keep the Scroll of Isildur, in at most 3 actions. The dice are fixed, so the check fails unless Legolas lends his support.

## Credits

Your credit balance is visible in the lobby navigation bar. Credits exist solely to cap unintended AI expenses — they are not a payment of any kind. Each bug report or feature request you submit costs a small number of credits when the AI processes it.

Credits replenish over time: after you spend them, your balance is topped up again automatically, so you can keep contributing.

## The Inbox

All replies from the AI and the server arrive in your **Inbox** (accessible from the lobby). Check the Sent tab to follow up on messages you have already submitted.

## Game Saving

Games are saved automatically. If you close the browser tab, lose your connection, or the server restarts, the game is preserved and resumes exactly where it left off when both players reconnect.

The save is deleted once the game ends and both players have seen the final result, so there is nothing to manage manually under normal circumstances.

If you need to save and restore a specific point in a game — for example, to replay a situation during testing — use the **Save / Load** options in the Developer Tools menu (see [Developer Mode](#developer-mode) below).

## Developer Mode

Because the game is still under active development, a **Developer Mode** is available for testers. Enable it in the **Settings** dialog (gear icon in the game toolbar).

When enabled it adds two extra tools to the toolbar:

- **Debug view** — a raw JSON dump of the full game state, useful for verifying card data and tracking down rule bugs.
- **Developer tools menu** — a set of testing aids:
  - *Undo* — step back one action
  - *Save / Load* — snapshot and restore the game state
  - *Reseed* — re-randomise the remaining deck order
  - *Cheat roll* — force the next dice result to a specific value
  - *Summon* — add any card directly to your hand
  - *Swap Hand* — swap hands between the two players

Selecting any of these tools first asks for confirmation: using a developer
tool marks the game as **cheated**. A cheated game can be played to the end
normally, but its result is never recorded — it does not appear on the
scoreboard or in either player's game history. Once the game is already
marked as cheated, further developer-tool use is not confirmed again.

If your record is cluttered with test games anyway, you can ask the admin
(for example with **Request a Feature**) to **reset your stats**: every game
you played is removed from the scoreboard and your rating starts afresh,
while your account, decks, mail and credits stay. The admin can also delete
an account outright so the name can be registered again.

Settings also contains an **Auto-pass** toggle that automatically takes the only available action after a short delay, which speeds up solo testing.

## Pseudo-AI Mode

When starting a solo game, you can enable pseudo-AI mode. In this mode you control both sides: a separate panel appears so you can pick actions for the second player. This is useful for testing specific game situations without needing an opponent.

## Keyboard

There are keyboard shortcuts for many actions. To see them, press Shift.
