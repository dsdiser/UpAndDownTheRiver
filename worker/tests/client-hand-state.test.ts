import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai/vanilla';
import { applyHandMessage, applyHandSizeMessage } from '../../client/hooks/websocket-hand-state';
import { finishResultAtom, trickResultAtom, currentTrickAtom, playerBetsAtom, playerHandAtom, playerHandSizesAtom } from '../../client/state/gameAtoms';
import { applyRoomMessageAtom } from '../../client/state/room-message-atom';
import { GameState } from '../../client/types/gameState';
import { MessageType, type CardPlayedMessage, type GameStateSyncMessage } from '../../types/messages';

const base = { userId: 'u1', roomId: 'r1', id: 'm1', timestamp: 1 };

describe('hand updates from game messages', () => {
  it('removes the played card and replaces the hand on the next-round sync', () => {
    const played: CardPlayedMessage = {
      ...base,
      type: MessageType.CardPlayed,
      card: 'hearts_04',
      activePlayerId: null,
      trick: [{ userId: 'u1', card: 'hearts_04', timestamp: 1 }],
      remainingHandCount: 0,
    };
    const nextRound: GameStateSyncMessage = {
      ...base,
      type: MessageType.GameStateSync,
      phase: GameState.Betting,
      roundNumber: 2,
      handSize: 2,
      roundDirection: 'up',
      maxHandSize: 10,
      trumpCard: 'clubs_A',
      activePlayerId: 'u1',
      turnOrder: ['u1'],
      roundStartingPlayerId: 'u1',
      roundTricksWon: { u1: 0 },
      roundHistory: [],
      trick: [],
      playedCards: [],
      playerHandSizes: { u1: 2 },
      scores: { u1: 0 },
      playerHand: ['spades_02', 'diamonds_J'],
      playerBets: { u1: null },
    };

    const afterPlay = applyHandMessage(['hearts_04'], 'u1', played);
    expect(afterPlay).toEqual([]);
    expect(applyHandMessage(afterPlay, 'u1', nextRound)).toEqual(['spades_02', 'diamonds_J']);

    const store = createStore();
    const observedHands: number[] = [];
    const unsubscribe = store.sub(playerHandSizesAtom, () => {
      observedHands.push(store.get(playerHandAtom).length);
    });
    store.set(applyRoomMessageAtom, nextRound);
    store.set(applyRoomMessageAtom, { ...base, type: MessageType.Joined, hasGame: false });
    unsubscribe();

    expect(observedHands).toEqual([2, 0]);
  });

  it('does not remove another player’s card', () => {
    const played: CardPlayedMessage = {
      ...base,
      userId: 'u2',
      type: MessageType.CardPlayed,
      card: 'hearts_04',
      activePlayerId: 'u1',
      trick: [],
      remainingHandCount: 0,
    };
    expect(applyHandMessage(['hearts_04'], 'u1', played)).toEqual(['hearts_04']);
  });

  it('updates the played player’s visible card count from the server message', () => {
    const played: CardPlayedMessage = {
      ...base,
      type: MessageType.CardPlayed,
      card: 'hearts_04',
      activePlayerId: 'u2',
      trick: [{ userId: 'u1', card: 'hearts_04', timestamp: 1 }],
      remainingHandCount: 0,
    };

    expect(applyHandSizeMessage({ u1: 1, u2: 1 }, played)).toEqual({ u1: 0, u2: 1 });
  });
});

it('applies ordered bet and card deltas and replaces them on a full update', () => {
  const store = createStore();
  const bet = { ...base, type: MessageType.BetPlaced as const, bet: 1 };
  store.set(applyRoomMessageAtom, bet);
  store.set(applyRoomMessageAtom, { ...bet, userId: 'u2', bet: 0 });
  expect(store.get(playerBetsAtom)).toEqual({ u1: 1, u2: 0 });
  const play = { ...base, type: MessageType.CardPlayed as const, card: 'clubs_03',
    remainingHandCount: 0, activePlayerId: 'u2' };
  store.set(applyRoomMessageAtom, play);
  store.set(applyRoomMessageAtom, { ...play, userId: 'u2', card: 'clubs_K' });
  expect(store.get(currentTrickAtom).map(c => c.card)).toEqual(['clubs_03', 'clubs_K']);
  store.set(applyRoomMessageAtom, { ...play, trick: [] });
  expect(store.get(currentTrickAtom)).toEqual([]);
});

it('keeps in-flight tricks ordered while accepting newer plays and ignores stale completions', () => {
  const store = createStore();
  store.set(playerHandAtom, ['clubs_K']);
  const resolved = {
    ...base, type: MessageType.TrickResolved as const,
    completedTrick: [{ userId: 'u1', card: 'hearts_04', timestamp: 1 }],
    winnerId: 'u1', activePlayerId: 'u1', roundTricksWon: { u1: 1 },
  };
  store.set(applyRoomMessageAtom, resolved);
  const first = store.get(trickResultAtom)!;
  store.set(applyRoomMessageAtom, {
    ...base, type: MessageType.CardPlayed, card: 'clubs_K', remainingHandCount: 0, activePlayerId: null,
  });
  expect(store.get(currentTrickAtom)[0].card).toBe('clubs_K');
  expect(store.get(trickResultAtom)).toBe(first);
  store.set(applyRoomMessageAtom, {
    ...resolved, completedTrick: store.get(currentTrickAtom), roundTricksWon: { u1: 2 },
  });
  store.set(playerHandAtom, ['spades_A']);
  expect(first.hand).toEqual(['clubs_K']);
  store.set(finishResultAtom, first);
  store.set(finishResultAtom, first);
  expect(store.get(trickResultAtom)?.won.u1).toBe(2);
  store.set(applyRoomMessageAtom, { ...base, type: MessageType.Joined, hasGame: true });
  expect(store.get(trickResultAtom)).toBeNull();
});
