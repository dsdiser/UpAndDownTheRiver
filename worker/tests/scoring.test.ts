import { describe, expect, it } from 'vitest';
import { GameState } from '../../client/types/gameState';
import type { PlayedCard } from '../../types/messages';
import { RoomDO } from '../room/room-do';
import { applyRoundScore } from '../game/scoring';
import { buildInitialGameState, dealCardsForRound } from '../game/state';
import { isLegalCardPlay, playCard, resolveTrickWinner } from '../game/tricks';

const played = (userId: string, card: string): PlayedCard => ({ userId, card, timestamp: 1 });

describe('trick resolution and legality', () => {
  it('awards the highest led-suit card when no trump is played', () => {
    const trick = [played('u1', 'clubs_K'), played('u2', 'hearts_A'), played('u3', 'clubs_A')];
    expect(resolveTrickWinner(trick, 'spades_04')?.userId).toBe('u3');
  });

  it('awards the highest trump card even when a higher led-suit card was played', () => {
    const trick = [played('u1', 'clubs_A'), played('u2', 'spades_02'), played('u3', 'spades_K')];
    expect(resolveTrickWinner(trick, 'spades_04')?.userId).toBe('u3');
  });

  it('uses the led suit when there is no trump card', () => {
    const trick = [played('u1', 'diamonds_Q'), played('u2', 'clubs_A'), played('u3', 'diamonds_K')];
    expect(resolveTrickWinner(trick, null)?.userId).toBe('u3');
  });

  it('allows free leads and discards but never a card outside the hand', () => {
    const hand = ['hearts_03', 'diamonds_A'];
    const trick = [played('u1', 'clubs_02')];
    expect(isLegalCardPlay(hand, [], 'hearts_03')).toBe(true);
    expect(isLegalCardPlay(hand, [], 'clubs_A')).toBe(false);
    expect(isLegalCardPlay(hand, trick, 'hearts_03')).toBe(true);
  });

  it('requires following suit when possible', () => {
    const trick = [played('u1', 'clubs_02')];
    const hand = ['clubs_03', 'spades_A'];
    expect(isLegalCardPlay(hand, trick, 'spades_A')).toBe(false);
    expect(isLegalCardPlay(hand, trick, 'clubs_03')).toBe(true);
  });

  it.each([
    ['hearts_03', 'u1'],
    ['spades_A', 'u2'],
  ])('allows playing %s while holding trump but no led suit', (card, winner) => {
    const game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    game.activePlayerId = 'u2';
    game.currentTrick = [played('u1', 'clubs_02')];
    game.trumpCard = 'spades_05';
    game.playerHands.u2 = ['hearts_03', 'spades_A'];
    expect(playCard(game, 'u2', card, 2)?.trickWinnerId).toBe(winner);
  });
});

describe('round scoring and starter rotation', () => {
  it('adds trick points and the exact-bet bonus to the running score', () => {
    const game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    game.playerBets = { u1: 2, u2: 1 };
    game.roundTricksWon = { u1: 2, u2: 0 };
    game.scores = { u1: 4, u2: 7 };

    const result = applyRoundScore(game);

    expect(result.playerScores.u1).toEqual({
      bet: 2,
      tricksWon: 2,
      trickPoints: 2,
      exactBetBonus: 10,
      roundPoints: 12,
      cumulativeScore: 16,
    });
    expect(result.playerScores.u2.roundPoints).toBe(0);
    expect(game.scores).toEqual({ u1: 16, u2: 7 });
    expect(game.roundHistory).toEqual([result]);
  });

  it('awards the exact-bet bonus for correctly predicting zero tricks', () => {
    const game = buildInitialGameState([{ id: 'u1' }]);
    game.playerBets = { u1: 0 };
    game.roundTricksWon = { u1: 0 };
    expect(applyRoundScore(game).playerScores.u1.roundPoints).toBe(10);
  });

  it('retains each round breakdown and cumulative totals across several rounds', () => {
    let game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    game.playerBets = { u1: 1, u2: 0 };
    game.roundTricksWon = { u1: 1, u2: 0 };
    applyRoundScore(game);

    game = dealCardsForRound(game)!;
    game.playerBets = { u1: 0, u2: 2 };
    game.roundTricksWon = { u1: 0, u2: 1 };
    applyRoundScore(game);

    expect(game.roundHistory).toHaveLength(2);
    expect(game.roundHistory.map(({ roundNumber }) => roundNumber)).toEqual([1, 2]);
    expect(game.roundHistory[1].playerScores.u1.roundPoints).toBe(10);
    expect(game.roundHistory[1].playerScores.u1.cumulativeScore).toBe(21);
    expect(game.scores).toEqual({ u1: 21, u2: 11 });
  });

  it('rotates the first player one seat each round', () => {
    let game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }]);
    expect(game.roundStartingPlayerId).toBe('u1');
    game = dealCardsForRound(game)!;
    expect(game.roundStartingPlayerId).toBe('u2');
    game = dealCardsForRound(game)!;
    expect(game.roundStartingPlayerId).toBe('u3');
    expect(game.activePlayerId).toBe('u3');
  });

  it('deals a full trip up and down the river without depleting the deck', () => {
    const members = Array.from({ length: 8 }, (_, index) => ({ id: `u${index}` }));
    let game = buildInitialGameState(members);
    const expectedHandSizes = [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

    for (const [index, expectedSize] of expectedHandSizes.entries()) {
      expect(game.handSize).toBe(expectedSize);
      const hands = Object.values(game.playerHands);
      expect(hands.map((hand) => hand.length)).toEqual(members.map(() => game.handSize));
      const cards = [...hands.flat(), ...game.drawPile!, ...(game.trumpCard ? [game.trumpCard] : [])];
      expect(cards).toHaveLength(52);
      expect(new Set(cards).size).toBe(52);

      const next = dealCardsForRound(game, members);
      if (index === expectedHandSizes.length - 1) {
        expect(next).toBeNull();
      } else {
        expect(next).not.toBeNull();
        expect(next!.shuffledDeck).not.toEqual(game.shuffledDeck);
        game = next!;
      }
    }
  });

  it('adds late joiners to the next deal and carries forward existing scores', () => {
    const members = [{ id: 'u1' }, { id: 'u2' }];
    const game = buildInitialGameState(members);
    game.scores.u1 = 11;
    expect(game.playerHands).not.toHaveProperty('u3');

    const next = dealCardsForRound(game, [...members, { id: 'u3' }])!;
    expect(next.turnOrder).toEqual(['u1', 'u2', 'u3']);
    expect(next.playerHands.u3).toHaveLength(2);
    expect(next.playerBets).toEqual({ u1: null, u2: null, u3: null });
    expect(next.scores).toEqual({ u1: 11, u2: 0, u3: 0 });
  });
});

class MockWS {
  readyState = 1;
  sent: string[] = [];
  attachment: unknown;

  send(message: string) { this.sent.push(message); }
  serializeAttachment(value: unknown) { this.attachment = value; }
  deserializeAttachment() { return this.attachment; }
}

function createMockState() {
  const values = new Map<string, unknown>();
  return {
    getWebSockets: () => [],
    acceptWebSocket: () => {},
    storage: {
      list: async () => new Map(),
      get: async (key: string) => values.get(key),
      put: async (key: string, value: unknown) => { values.set(key, value); },
      delete: async (key: string | string[]) => {
        if (Array.isArray(key)) return key.reduce((count, item) => count + Number(values.delete(item)), 0);
        return values.delete(key);
      },
    },
  } as any;
}

describe('RoomDO scoring flow', () => {
  it('returns all players to a durable lobby only after a game ends', async () => {
    const state = createMockState();
    const room = new RoomDO(state, {});
    const sockets = [new MockWS(), new MockWS()];
    const members = sockets.map((ws, i) => {
      const id = 'u' + i;
      room.connections.addMemberToRoom('r1', { userId: id, ws: ws as any });
      return { id };
    });
    const send = (type: string, payload = {}) => room.webSocketMessage(sockets[0] as any,
      JSON.stringify({ type, roomId: 'r1', userId: 'u0', id: 'message', ...payload }));
    const game = buildInitialGameState(members, 3);
    await room.games.setLobbyRoundCount('r1', 3);
    await room.games.saveRoomGameState('r1', game);
    await send('lobby:return');
    expect(await room.games.getRoomGameState('r1')).toBe(game);

    game.phase = GameState.GameEnded;
    await room.games.saveRoomGameState('r1', game);
    await send('lobby:return');
    await send('lobby:return');
    for (const socket of sockets) {
      expect(socket.sent).toHaveLength(1);
      expect(JSON.parse(socket.sent[0]).type).toBe('lobby:return');
    }
    const restored = new RoomDO(state, {});
    expect(await restored.games.getRoomGameState('r1')).toBeNull();
    expect(await restored.games.getLobbyRoundCount('r1', 2)).toBe(3);
    await send('lobby:round-count', { roundCount: 7 });
    await send('game:start');
    expect(await room.games.getRoomGameState('r1')).toMatchObject({
      phase: GameState.Betting, roundNumber: 1, roundCount: 7, turnOrder: ['u0', 'u1'],
    });
  });

  it('resizes an active game within its bounds without replacing the current hand', async () => {
    const room = new RoomDO(createMockState(), {});
    const socket = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: socket as any });
    const send = (message: object) => room.webSocketMessage(socket as any, JSON.stringify({
      roomId: 'r1', userId: 'u1', id: 'message', ...message,
    }));
    await send({ type: 'game:start' });
    await send({ type: 'bet:placed', bet: 1 });
    const first = (await room.games.getRoomGameState('r1'))!;
    await send({ type: 'card:play:request', card: first.playerHands.u1[0] });
    const second = (await room.games.getRoomGameState('r1'))!;
    const hand = [...second.playerHands.u1];
    expect(second.roundNumber).toBe(2);
    await send({ type: 'lobby:round-count', roundCount: 99 });
    expect(second.roundCount).toBe(19);
    await send({ type: 'lobby:round-count', roundCount: 1 });
    expect(second.roundCount).toBe(2);
    expect(second.playerHands.u1).toEqual(hand);
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({ type: 'game:round-count', roundCount: 2 });
    await send({ type: 'bet:placed', bet: 2 });
    for (const card of hand) await send({ type: 'card:play:request', card });
    const ended = (await room.games.getRoomGameState('r1'))!;
    expect(ended.phase).toBe(GameState.GameEnded);
    expect(ended.roundHistory).toHaveLength(2);
  });

  it('plays exactly the configured number of rounds and scores the final round', async () => {
    const room = new RoomDO(createMockState(), {});
    const socket = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: socket as any });
    const send = (message: object) => room.webSocketMessage(socket as any, JSON.stringify({
      roomId: 'r1', userId: 'u1', id: 'message', ...message,
    }));

    await send({ type: 'lobby:round-count', roundCount: 1.5 });
    expect(await room.games.getLobbyRoundCount('r1', 1)).toBe(5);
    await send({ type: 'lobby:round-count', roundCount: 4 });
    await send({ type: 'game:start' });
    for (const [index, size] of [1, 2, 2, 1].entries()) {
      const game = (await room.games.getRoomGameState('r1'))!;
      expect(game.roundNumber).toBe(index + 1);
      expect(game.playerHands.u1).toHaveLength(size);
      await send({ type: 'bet:placed', bet: size });
      for (const card of [...game.playerHands.u1]) {
        await send({ type: 'card:play:request', card });
      }
    }
    const game = (await room.games.getRoomGameState('r1'))!;
    expect(game.phase).toBe(GameState.GameEnded);
    expect(game.roundHistory).toHaveLength(4);
  });

  it('rejects moves sent through another player’s socket', async () => {
    const room = new RoomDO(createMockState(), {});
    const u1 = new MockWS();
    const u2 = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: u1 as any });
    room.connections.addMemberToRoom('r1', { userId: 'u2', ws: u2 as any });
    const game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    await room.games.saveRoomGameState('r1', game);
    await room.webSocketMessage(u1 as any, JSON.stringify({
      type: 'bet:placed', roomId: 'r1', userId: 'u2', bet: 0, id: 'spoof',
    }));
    expect(game.playerBets.u2).toBeNull();
  });

  it('replaces a reconnected socket without removing its seat when the old socket closes', async () => {
    const room = new RoomDO(createMockState(), {});
    const oldSocket = new MockWS();
    const newSocket = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: oldSocket as any });
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: newSocket as any });
    await room.removeSocketFromAllRooms(oldSocket);
    expect(room.connections.listMembers('r1')).toEqual([{ id: 'u1', avatar: undefined }]);
  });
  it('accepts one integer bet per player and rejects duplicate or fractional bets', async () => {
    const room = new RoomDO(createMockState(), {});
    const u1 = new MockWS();
    const u2 = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: u1 as any });
    room.connections.addMemberToRoom('r1', { userId: 'u2', ws: u2 as any });
    const game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    await room.games.saveRoomGameState('r1', game);

    const bet = (ws: MockWS, userId: string, value: number) => room.webSocketMessage(ws as any, JSON.stringify({
      type: 'bet:placed', roomId: 'r1', userId, bet: value, id: `${userId}-${value}`,
    }));
    await bet(u1, 'u1', 0.5);
    expect(game.playerBets.u1).toBeNull();
    await bet(u1, 'u1', 1);
    await bet(u1, 'u1', 0);
    expect(game.playerBets.u1).toBe(1);
    await bet(u2, 'u2', 0);
    expect(game.phase).toBe(GameState.PlayingTricks);
    expect(game.activePlayerId).toBe(game.roundStartingPlayerId);
  });

  it('resolves a completed final trick, scores once, and syncs the round history', async () => {
    const doState = createMockState();
    const room = new RoomDO(doState, {});
    const u1 = new MockWS();
    const u2 = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: u1 as any });
    room.connections.addMemberToRoom('r1', { userId: 'u2', ws: u2 as any });

    const game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    Object.assign(game, {
      phase: GameState.PlayingTricks,
      handSize: 1,
      roundDirection: 'down',
      maxHandSize: 1,
      trumpCard: null,
      playerHands: { u1: ['hearts_A'], u2: ['hearts_02'] },
      playerBets: { u1: 1, u2: 0 },
      activePlayerId: 'u1',
    });
    await room.games.saveRoomGameState('r1', game);

    const play = (ws: MockWS, userId: string, card: string) => room.webSocketMessage(ws as any, JSON.stringify({
      type: 'card:play:request', roomId: 'r1', userId, card, id: `${userId}-${card}`,
    }));
    await play(u1, 'u1', 'hearts_A');
    await play(u2, 'u2', 'hearts_02');

    const finalState = (await room.games.getRoomGameState('r1'))!;
    expect(finalState.phase).toBe(GameState.GameEnded);
    expect(finalState.scores).toEqual({ u1: 11, u2: 10 });
    expect(finalState.roundHistory).toHaveLength(1);
    expect(finalState.roundHistory[0].playerScores.u1.roundPoints).toBe(11);
    expect(finalState.roundTricksWon).toEqual({ u1: 1, u2: 0 });
    expect(u1.sent.map((message) => JSON.parse(message).type)).toContain('trick:resolved');
    const finalSync = u1.sent.map((message) => JSON.parse(message)).find((message) => message.type === 'game:state:sync');
    expect(finalSync.roundHistory).toHaveLength(1);
    expect(finalSync.scores).toEqual({ u1: 11, u2: 10 });
  });

  it('sets the previous trick winner as the next trick lead', async () => {
    const room = new RoomDO(createMockState(), {});
    const u1 = new MockWS();
    const u2 = new MockWS();
    room.connections.addMemberToRoom('r1', { userId: 'u1', ws: u1 as any });
    room.connections.addMemberToRoom('r1', { userId: 'u2', ws: u2 as any });
    const game = buildInitialGameState([{ id: 'u1' }, { id: 'u2' }]);
    Object.assign(game, {
      phase: GameState.PlayingTricks,
      handSize: 2,
      trumpCard: null,
      playerHands: { u1: ['clubs_A', 'hearts_02'], u2: ['clubs_02', 'hearts_A'] },
      playerBets: { u1: 1, u2: 1 },
      activePlayerId: 'u1',
    });
    await room.games.saveRoomGameState('r1', game);

    const play = (ws: MockWS, userId: string, card: string) => room.webSocketMessage(ws as any, JSON.stringify({
      type: 'card:play:request', roomId: 'r1', userId, card, id: `${userId}-${card}`,
    }));
    await play(u1, 'u1', 'clubs_A');
    await play(u2, 'u2', 'clubs_02');

    expect(game.roundTricksWon.u1).toBe(1);
    expect(game.activePlayerId).toBe('u1');
    expect(game.currentTrick).toEqual([]);
  });
});
