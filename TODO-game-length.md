# TODO — Estimate game length in the lobby

Help players decide how many rounds to play before starting a game.

- [ ] Show a single estimate below the round selector, such as **Estimated play time: ~12 minutes** for four players and seven rounds.
- [ ] Recalculate locally when players join or leave or the selected round count changes. Use the existing lobby state and round limits.
- [ ] Test odd and even round counts, including the repeated peak in a six-round game (1, 2, 3, 3, 2, 1).
- [ ] Compare estimates with actual game durations and adjust the timing assumptions if needed.

## Timing assumptions

Players bet at the same time. Count betting once per round, allowing 15 seconds plus 5 seconds per card in the starting hand. Add 2 seconds for each player beyond two because the group waits for everyone to finish.

Players take turns playing cards. Allow 5 seconds per player with one card left, plus 0.5 seconds for each additional card still in hand. Add 2 seconds per trick for the collection animation.

These are initial estimates. To err on the high side, add **20%** to the full game duration, then round up to the next whole minute.

## Proposed TypeScript

```ts
function estimateMinutes(players: number, rounds: number): number {
  let seconds = 0;

  for (let round = 1; round <= rounds; round++) {
    const cards = Math.min(round, rounds - round + 1);
    seconds += 15 + cards * 5 + Math.max(0, players - 2) * 2;

    for (let remaining = cards; remaining > 0; remaining--) {
      seconds += players * (5 + (remaining - 1) * 0.5);
      seconds += 2; // Collect the trick.
    }
  }

  return Math.ceil((seconds * 1.2) / 60);
}
```

## Expected estimates in minutes

| Rounds | 2 players | 4 players | 6 players | 8 players |
|---:|---:|---:|---:|---:|
| 3 | 3 | 4 | 5 | 6 |
| 5 | 5 | 7 | 10 | 12 |
| 7 | 8 | 12 | 16 | 20 |
| 9 | 12 | 19 | 25 | 31 |
| 11 | 17 | 26 | 35 | 45 |
