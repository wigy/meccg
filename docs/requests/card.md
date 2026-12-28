# Handling a card request

This is a **card request**: a player wants a card in their deck that the game's
data doesn't have yet. It is handled as a small feature: add the card. The title
or text gives the card's name and the player's deck.

- First check whether the card is in `packages/shared/src/data/` already, also
  under a slightly different spelling. If it is, there is nothing to change.
- Then check that `data/cards.json` (the Council of Elrond database) has it. If
  it doesn't, there is nothing to change: say so, and name close matches.
- The card is added with the script made for it, not by hand:

  ```sh
  node bin/add-card.mjs "<card name>" <deck id> --no-push
  ```

  It maps the fields, writes the card's data file, updates the stock decks that
  name the card, checks the types and commits the change to the current branch.
  Never leave out `--no-push`. When several versions of a card exist, the script
  picks one by the deck's alignment: check that it is the right one.
- Fix the script, rather than the card's data, when it maps something wrong.
- That is all. Adding a card doesn't implement its special abilities; a
  certification request does that. Don't set the `certified` field.
- One spec is enough. The card's data needs no test of its own: never write
  tests that repeat the JSON.
