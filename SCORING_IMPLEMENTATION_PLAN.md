# Scoring Implementation Plan

## Round and trick state

- Keep each player's current-round trick wins and the round's starting player in the authoritative server game state.
- Preserve a result for every completed round, containing each player's bet, tricks won, trick points, exact-bet bonus, round points, and cumulative total.
- Keep this history for the lifetime of the room's game so clients can show results across rounds.

## Trick resolution and lead order

- When every player has played a card, award the trick to the highest card in the led suit, unless trump was played; then the highest trump wins. Ace is high.
- Increment the winner's round trick count, clear the active trick, and make the winner lead the next trick.
- Start the first round with the first player in turn order. Rotate the starting seat forward by one for each new round, wrapping at the end of the order.

## Round scoring

- At round end, award one point per trick won, plus ten points if the player's trick total equals their bet.
- Add the round points to the player's cumulative score and append the per-player breakdown to round history.
- Examples: 3 tricks on a bet of 3 earns 13 points; 3 tricks on a bet of 2 earns 3 points.
- Settle each round exactly once, including the final round when the game ends.

## Client sync and display

- Include current-round trick counts and completed-round history in authoritative game-state sync so reconnecting clients restore the scoreboard.
- Show a round-by-round breakdown of bet, tricks won, trick points, exact-bet bonus, and round points alongside cumulative scores.
- Keep the raft's last-played card separate from the active trick so clearing a completed trick does not remove the displayed card.
- Publish trick resolution data, including winner and next active player, so all clients advance consistently.

## Validation and tests

- Validate bets on the server as integers from zero through the round's hand size, and accept only one bet per player per round.
- Validate card legality on the server using the current client rules: follow suit when possible, and play trump when unable to follow suit if holding trump.
- Test trick winners with led suit, off-suit cards, trump, no trump, and rank ordering.
- Test exact and missed bets, zero-trick bets, cumulative scores across multiple rounds, and one-time settlement at round/game end.
- Test that the trick winner leads next, the round starter rotates one seat per round, and reconnect sync includes the score history.

## Assumptions

- Scores accumulate across rounds within one room game; history is retained for that game and follows the room's existing lifecycle.
- The current client card-legality rules are the intended rules and will be enforced by the server for authoritative scoring.
