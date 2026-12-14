import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai/vanilla';
import { applyHandMessage, applyHandSizeMessage } from '../../client/hooks/websocket-hand-state';
import { playerHandAtom, playerHandSizesAtom } from '../../client/state/gameAtoms';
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
