import { isLegalCardPlay } from '../game/tricks';
import { GameState } from '../../client/types/gameState';
import { guestIdFromSecret } from '../../types/guest-identity';
import { MAX_PLAYERS, ROOM_FULL_CLOSE_CODE, roundCountBounds } from '../../types/game-limits';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomDO } from '../room/room-do';
import { buildInitialGameState } from '../game/state';
import { gameStateKey } from '../room/storage';

const secret1 = '1'.repeat(64);
const secret2 = '2'.repeat(64);
const user1 = await guestIdFromSecret(secret1);
const user2 = await guestIdFromSecret(secret2);

class Socket {
  readyState = 1;
  sent: any[] = [];
  attachment: unknown;
  closeCode?: number;
  send(message: string) { this.sent.push(JSON.parse(message)); }
  close(code?: number) {
    this.closeCode = code;
    this.readyState = 3;
  }
  serializeAttachment(value: unknown) { this.attachment = value; }
  deserializeAttachment() { return this.attachment; }
}

function makeState(sockets: Socket[] = [], values = new Map<string, any>()) {
  let alarm: number | null = null;
  const storage = {
    get: async (key: string) => values.get(key),
    put: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); },
    delete: async (key: string | string[]) => Array.isArray(key)
      ? key.filter((entry) => values.delete(entry)).length
      : values.delete(key),
    list: async (options?: { prefix?: string }) =>
      new Map([...values].filter(([key]) => key.startsWith(options?.prefix ?? ''))),
    setAlarm: async (time: number) => { alarm = time; },
    deleteAlarm: async () => { alarm = null; },
    getAlarm: () => alarm,
  };
  return { getWebSockets: () => sockets, storage, values };
}

const join = (room: RoomDO, socket: Socket, roomId: string, userId: string, secret = userId === user1 ? secret1 : secret2) =>
  room.webSocketMessage(socket as any, JSON.stringify({ type: 'join', roomId, userId, id: 'join', deltas: true, credential: { kind: 'guest', secret } }));

describe('room reconnect grace period', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-01')); });
  afterEach(() => vi.useRealTimers());

  it('rejects a ninth player and keeps offline seats available to returning players', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const players = await Promise.all(Array.from({ length: MAX_PLAYERS + 1 }, async (_, index) => {
      const secret = index.toString(16).repeat(64);
      return { id: await guestIdFromSecret(secret), secret, socket: new Socket() };
    }));
    const seated = players.slice(0, MAX_PLAYERS);
    const extra = players[MAX_PLAYERS];
    await Promise.all(seated.map(({ id, secret, socket }) => join(room, socket, 'r1', id, secret)));
    await join(room, extra.socket, 'r1', extra.id, extra.secret);
    expect(extra.socket.closeCode).toBe(ROOM_FULL_CLOSE_CODE);
    expect(room.connections.listMembers('r1')).toHaveLength(MAX_PLAYERS);

    const returning = seated[0];
    await room.webSocketMessage(returning.socket as any, JSON.stringify({
      type: 'lobby:round-count', roomId: 'r1', userId: returning.id, id: 'rounds', roundCount: 19,
    }));
    await room.webSocketMessage(returning.socket as any, JSON.stringify({
      type: 'game:start', roomId: 'r1', userId: returning.id, id: 'start',
    }));
    expect((await room.games.getRoomGameState('r1'))?.roundCount).toBe(11);
    await Promise.all(seated.map(({ socket }) => room.removeSocketFromAllRooms(socket as any)));
    const rejected = new Socket();
    await join(room, rejected, 'r1', extra.id, extra.secret);
    expect(rejected.closeCode).toBe(ROOM_FULL_CLOSE_CODE);
    expect(state.storage.getAlarm()).not.toBeNull();

    const replacement = new Socket();
    await join(room, replacement, 'r1', returning.id, returning.secret);
    expect(replacement.sent.find(({ type }) => type === 'game:state:sync').playerHand).toHaveLength(1);
    expect(state.storage.getAlarm()).toBe(Date.now() + 60_000);
  });

  it('restores the same hand and round after the last player reconnects', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const first = new Socket();
    await join(room, first, 'r1', user1);
    const game = buildInitialGameState([{ id: user1 }]);
    await state.storage.put(gameStateKey('r1'), game);
    const disconnecting = room.removeSocketFromAllRooms(first);
    const next = new Socket();
    const reconnecting = join(room, next, 'r1', user1);
    await Promise.all([disconnecting, reconnecting]);
    const sync = next.sent.find((message) => message.type === 'game:state:sync');
    expect(sync.playerHand).toEqual(game.playerHands[user1]);
    expect(sync.roundNumber).toBe(game.roundNumber);
    expect(state.storage.getAlarm()).toBeNull();
  });

  it('expires empty rooms and preserves rooms that reconnected', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const first = new Socket();
    await join(room, first, 'r1', user1);
    await state.storage.put(gameStateKey('r1'), buildInitialGameState([{ id: user1 }]));
    await room.removeSocketFromAllRooms(first);
    vi.advanceTimersByTime(300001);
    await room.alarm();
    expect(await state.storage.get(gameStateKey('r1'))).toBeUndefined();
  });

  it('retains an empty room across object restart until its deadline', async () => {
    const state = makeState();
    const firstRoom = new RoomDO(state as any, {});
    const first = new Socket();
    await join(firstRoom, first, 'r1', user1);
    const game = buildInitialGameState([{ id: user1 }]);
    await state.storage.put(gameStateKey('r1'), game);
    await firstRoom.removeSocketFromAllRooms(first);
    const restarted = new RoomDO(state as any, {});
    const next = new Socket();
    await join(restarted, next, 'r1', user1);
    expect(next.sent.find((message) => message.type === 'game:state:sync').playerHand)
      .toEqual(game.playerHands[user1]);
  });

  it('schedules the earliest deadline across rooms and keeps later rooms intact', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const first = new Socket();
    const second = new Socket();
    await join(room, first, 'r1', user1);
    await join(room, second, 'r2', user2);
    await state.storage.put(gameStateKey('r1'), buildInitialGameState([{ id: user1 }]));
    await state.storage.put(gameStateKey('r2'), buildInitialGameState([{ id: user2 }]));
    await room.removeSocketFromAllRooms(first);
    const firstDeadline = Date.now() + 300000;
    vi.advanceTimersByTime(10000);
    await room.removeSocketFromAllRooms(second);
    expect(state.storage.getAlarm()).toBe(firstDeadline);
    vi.advanceTimersByTime(290000);
    await room.alarm();
    expect(await state.storage.get(gameStateKey('r1'))).toBeUndefined();
    expect(await state.storage.get(gameStateKey('r2'))).toBeDefined();
    expect(state.storage.getAlarm()).toBe(firstDeadline + 10000);
  });

  it('does not restore a room after its deadline even if the alarm has not fired', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const first = new Socket();
    await join(room, first, 'r1', user1);
    await state.storage.put(gameStateKey('r1'), buildInitialGameState([{ id: user1 }]));
    await room.removeSocketFromAllRooms(first);
    vi.advanceTimersByTime(300001);
    const next = new Socket();
    await Promise.all([join(room, next, 'r1', user1), room.alarm()]);
    expect(next.sent.some((message) => message.type === 'game:state:sync')).toBe(false);
  });

  it('retains a disconnected player’s hand while another player remains', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const first = new Socket();
    const second = new Socket();
    await join(room, first, 'r1', user1);
    await join(room, second, 'r1', user2);
    const game = buildInitialGameState([{ id: user1 }, { id: user2 }]);
    await state.storage.put(gameStateKey('r1'), game);
    await room.removeSocketFromAllRooms(first);
    expect(state.storage.getAlarm()).toBe(Date.now() + 60_000);
    expect((await room.games.getRoomGameState('r1'))?.turnOrder).toEqual([user1, user2]);
    const reconnected = new Socket();
    await join(room, reconnected, 'r1', user1);
    expect(reconnected.sent.find((message) => message.type === 'game:state:sync').playerHand)
      .toEqual(game.playerHands[user1]);
  });
});

it('accepts a null avatar and never sends the shuffle or another hand', async () => {
  const room = new RoomDO(makeState() as any, {});
  const first = new Socket();
  await room.webSocketMessage(first as any, JSON.stringify({
    type: 'join', id: 'join', roomId: 'r1', userId: user1, avatar: null,
    credential: { kind: 'guest', secret: secret1 },
  }));
  expect(first.sent.at(-1).type).toBe('room:joined');
  await join(room, new Socket(), 'r1', user2);
  await room.webSocketMessage(first as any, JSON.stringify({
    type: 'game:start', id: 'start', roomId: 'r1', userId: user1,
  }));
  expect(first.sent.find(m => m.type === 'game:state:sync').playerHand).toHaveLength(1);
  for (const message of first.sent) {
    for (const key of ['seed', 'playerHands', 'drawPile', 'shuffledDeck']) {
      expect(message).not.toHaveProperty(key);
    }
  }
});

it('covers an offline seat after hibernation and omits it on the next deal', async () => {
  vi.useFakeTimers();
  try {
    const first = new Socket();
    const second = new Socket();
    const state = makeState([second]);
    let room = new RoomDO(state as any, {});
    await join(room, first, 'r1', user1);
    await join(room, second, 'r1', user2);
    const game = buildInitialGameState([{ id: user1 }, { id: user2 }], 5);
    await room.games.saveRoomGameState('r1', game);
    await room.removeSocketFromAllRooms(first as any);
    vi.advanceTimersByTime(59_999);
    await room.alarm();
    expect(game.playerBets[user1]).toBeNull();
    room = new RoomDO(state as any, {});
    vi.advanceTimersByTime(1);
    await room.alarm();
    const restored = (await room.games.getRoomGameState('r1'))!;
    expect(restored.playerBets[user1]).toBe(0);
    const send = (message: object) => room.webSocketMessage(second as any, JSON.stringify({
      roomId: 'r1', id: 'move', userId: user2, ...message,
    }));
    const saves = vi.spyOn(state.storage, 'put');
    await send({ type: 'bet:placed', bet: 0 });
    expect(saves).toHaveBeenCalledTimes(1);
    expect(state.values.get(gameStateKey('r1')).currentTrick[0].userId).toBe(user1);
    expect(restored.currentTrick[0].userId).toBe(user1);
    await send({ type: 'card:play:request', card: restored.playerHands[user2][0] });
    expect(await room.games.getRoomGameState('r1')).toMatchObject({ roundNumber: 2, turnOrder: [user2] });
    expect(state.storage.getAlarm()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps early bets private through reconnect and reveals them in the rotated turn order', async () => {
  const first = new Socket();
  const second = new Socket();
  const third = new Socket();
  const secret3 = '3'.repeat(64);
  const user3 = await guestIdFromSecret(secret3);
  const state = makeState([first, second, third]);
  let room = new RoomDO(state as any, {});
  await join(room, first, 'r1', user1);
  await room.webSocketMessage(second as any, JSON.stringify({
    type: 'join', roomId: 'r1', userId: user2, id: 'join', credential: { kind: 'guest', secret: secret2 },
  }));
  await join(room, third, 'r1', user3, secret3);
  const game = buildInitialGameState([{ id: user1 }, { id: user2 }, { id: user3 }]);
  game.roundStartingPlayerId = user2;
  game.activePlayerId = user2;
  await room.games.saveRoomGameState('r1', game);

  const sendBet = (socket: Socket, userId: string, bet: number) =>
    room.webSocketMessage(socket as any, JSON.stringify({
      type: 'bet:placed', roomId: 'r1', userId, id: 'bet', bet,
    }));
  const secondMessageCount = second.sent.length;
  await sendBet(first, user1, 0);
  await sendBet(third, user3, 1);
  await sendBet(third, user3, 0);
  expect(first.sent.at(-1)).toMatchObject({ type: 'bet:queued', userId: user1, bet: 0 });
  expect(third.sent.at(-1)).toMatchObject({ type: 'bet:queued', userId: user3, bet: 1 });
  expect(second.sent).toHaveLength(secondMessageCount);

  room = new RoomDO(state as any, {});
  const returning = new Socket();
  await join(room, returning, 'r1', user1);
  const sync = returning.sent.find(message => message.type === 'game:state:sync');
  expect(sync).toMatchObject({
    queuedBet: 0, activePlayerId: user2, playerBets: { [user1]: null, [user2]: null, [user3]: null },
  });
  expect(sync).not.toHaveProperty('queuedBets');
  await room.removeSocketFromAllRooms(third as any);
  await sendBet(second, user2, 0);

  const revealed = second.sent.filter(message => message.type === 'bet:placed');
  expect(revealed.map(message => [message.userId, message.bet, message.activePlayerId])).toEqual([
    [user2, 0, user3], [user3, 1, user1], [user1, 0, user2],
  ]);
  expect(revealed[0].playerBets).toEqual({ [user1]: null, [user2]: 0, [user3]: null });
  expect(returning.sent.filter(message => message.type === 'bet:placed')
    .map(message => [message.userId, message.bet])).toEqual([[user2, 0], [user3, 1], [user1, 0]]);
  expect(revealed.at(-1).allBetsPlaced).toBe(true);
  expect(await room.games.getRoomGameState('r1')).toMatchObject({
    phase: GameState.PlayingTricks, activePlayerId: user2, queuedBets: undefined,
  });
});

it('bounds storage calls for a full eight-player game and room cleanup', async () => {
  const state = makeState();
  const get = vi.spyOn(state.storage, 'get');
  const put = vi.spyOn(state.storage, 'put');
  const list = vi.spyOn(state.storage, 'list');
  const schedule = vi.spyOn(state.storage, 'setAlarm');
  const remove = vi.spyOn(state.storage, 'delete');
  const room = new RoomDO(state as any, {});
  const sockets = new Map<string, Socket>();
  for (let i = 0; i < 8; i++) {
    const secret = String(i).repeat(64);
    const id = await guestIdFromSecret(secret);
    const socket = new Socket();
    await join(room, socket, 'cost', id, secret);
    sockets.set(id, socket);
  }
  const send = (userId: string, type: string, data = {}) =>
    room.webSocketMessage(sockets.get(userId) as any, JSON.stringify({
      type, userId, roomId: 'cost', id: 'move', ...data,
    }));
  await send([...sockets.keys()][0], 'game:start');
  for (let move = 0; move < 112; move++) {
    const game = (await room.games.getRoomGameState('cost'))!;
    if (game.phase === GameState.Betting) {
      await send(game.activePlayerId!, 'bet:placed', { bet: 0 });
    } else {
      const id = game.activePlayerId!;
      const hand = game.playerHands[id];
      const card = hand.find(c => isLegalCardPlay(hand, game.currentTrick, c));
      await send(id, 'card:play:request', { card });
    }
  }
  expect(state.values.get(gameStateKey('cost')).phase).toBe(GameState.GameEnded);
  expect(put).toHaveBeenCalledTimes(113); // Start, 40 bets, 72 card plays.
  expect(state.values.get(gameStateKey('cost'))).not.toHaveProperty('shuffledDeck');
  const bytes = JSON.stringify([...sockets.values()].map(s => s.sent)).length;
  expect(bytes).toBeLessThan(800_000); // Full broadcasts used about 1.29 MB.
  for (const socket of sockets.values()) await room.removeSocketFromAllRooms(socket as any);
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(300001);
    await room.alarm();
    expect(state.values.size).toBe(0);
    expect(get.mock.calls.length).toBeLessThanOrEqual(12);
    expect(list.mock.calls.length).toBeLessThanOrEqual(4);
    expect(put).toHaveBeenCalledTimes(114);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the first alarm when later rooms add or remove deadlines', async () => {
  const state = makeState();
  const room = new RoomDO(state as any, {});
  const schedule = vi.spyOn(state.storage, 'setAlarm');
  const list = vi.spyOn(state.storage, 'list');
  const first = Date.now() + 10000;
  await room.games.setReconnectTimes('first', { a: first });
  await room.games.setReconnectTimes('later', { b: first + 1000 });
  await room.games.setReconnectTimes('later', {});
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(list).not.toHaveBeenCalled();
  expect(state.storage.getAlarm()).toBe(first);
});

it('does not publish or retain a bet when persistence fails', async () => {
  const state = makeState();
  const room = new RoomDO(state as any, {});
  const socket = new Socket();
  await join(room, socket, 'r1', user1);
  await room.games.saveRoomGameState('r1', buildInitialGameState([{ id: user1 }], 3));
  vi.spyOn(state.storage, 'put').mockRejectedValueOnce(new Error('save failed'));
  await room.webSocketMessage(socket as any, JSON.stringify({
    type: 'bet:placed', roomId: 'r1', userId: user1, id: 'bet', bet: 1,
  }));
  expect(socket.sent.some(m => m.type === 'bet:placed')).toBe(false);
  expect((await room.games.getRoomGameState('r1'))?.playerBets[user1]).toBeNull();
});

it('commits simultaneous timeout bets and consecutive automatic plays once per event', async () => {
  const state = makeState();
  const room = new RoomDO(state as any, {});
  const socket = new Socket();
  await join(room, socket, 'batch', user1);
  const missing = Array.from({ length: 7 }, (_, i) => ({ id: 'offline' + i }));
  const game = buildInitialGameState([...missing, { id: user1 }], 5);
  await room.games.saveRoomGameState('batch', game);
  await room.games.setReconnectTimes('batch', Object.fromEntries(missing.map(({ id }) => [id, Date.now()])));
  const saves = vi.spyOn(state.storage, 'put');
  const gameWrites = () => saves.mock.calls.filter(([key]) => key === gameStateKey('batch')).length;

  await room.alarm();
  expect(gameWrites()).toBe(1);
  expect(socket.sent.filter(m => m.type === 'bet:placed')).toHaveLength(7);
  await room.webSocketMessage(socket as any, JSON.stringify({
    type: 'bet:placed', roomId: 'batch', userId: user1, id: 'bet', bet: 0,
  }));
  expect(gameWrites()).toBe(2);
  expect(socket.sent.filter(m => m.type === 'card:played')).toHaveLength(7);
  const restored = await new RoomDO(state as any, {}).games.getRoomGameState('batch');
  expect(restored?.activePlayerId).toBe(user1);
  expect(restored?.currentTrick.map(play => play.userId)).toEqual(missing.map(m => m.id));
});

describe('mid-round spectators', () => {
  it('counts seated players instead of spectators for active round limits', () => {
    const members = Array.from({ length: 8 }, (_, i) => String(i));
    expect(roundCountBounds(members).max).toBe(11);
    expect(roundCountBounds(members, 2, members.slice(0, 4)).max).toBe(19);
  });

  it('does not offer a seat after the final deal', async () => {
    const room = new RoomDO(makeState() as any, {});
    const viewer = new Socket();
    const game = buildInitialGameState([{ id: user1 }], 1);
    await room.games.saveRoomGameState('r1', game);
    await join(room, viewer, 'r1', user2);
    await room.webSocketMessage(viewer as any, JSON.stringify({
      roomId: 'r1', userId: user2, id: 'seat', type: 'game:next-round-seat', roundNumber: 1, join: true,
    }));
    expect(game.nextRoundSeats).toBeUndefined();
  });

  it.each(['watch', 'cancel', 'join'])('deals only to volunteers after a spectator chooses to %s', async choice => {
    const player = new Socket();
    const viewer = new Socket();
    const state = makeState();
    const room = new RoomDO(state as any, {});
    await join(room, player, 'r1', user1);
    const game = buildInitialGameState([{ id: user1 }], 5);
    await room.games.saveRoomGameState('r1', game);
    await join(room, viewer, 'r1', user2);
    const send = (socket: Socket, message: object) => room.webSocketMessage(socket as any, JSON.stringify({
      roomId: 'r1', userId: socket === player ? user1 : user2, id: 'action', ...message,
    }));
    const seat = { type: 'game:next-round-seat', roundNumber: 1, join: true };
    expect(viewer.sent.find(m => m.type === 'game:state:sync').playerHand).toEqual([]);
    await send(viewer, { type: 'lobby:round-count', roundCount: 1 });
    await send(viewer, { type: 'bet:placed', bet: 1 });
    await send(viewer, { ...seat, roundNumber: 2 });
    expect(game.roundCount).toBe(5);
    expect(game.playerBets[user2]).toBeUndefined();
    expect(game.nextRoundSeats).toBeUndefined();
    if (choice !== 'watch') await send(viewer, seat);
    if (choice === 'cancel') await send(viewer, { ...seat, join: false });

    const reconnected = new Socket();
    await join(room, reconnected, 'r1', user2);
    const snapshot = reconnected.sent.find(m => m.type === 'game:state:sync');
    expect(!!snapshot.joiningNextRound).toBe(choice === 'join');
    expect(snapshot.playerHand).toEqual([]);
    await send(player, { type: 'bet:placed', bet: 1 });
    await send(player, { type: 'card:play:request', card: game.playerHands[user1][0] });
    const next = (await room.games.getRoomGameState('r1'))!;
    expect(next.turnOrder).toEqual(choice === 'join' ? [user1, user2] : [user1]);
    expect(next.roundHistory[0].playerScores[user2]).toBeUndefined();
    expect(next.playerHands[user2]?.length ?? 0).toBe(choice === 'join' ? 2 : 0);
    expect(next.nextRoundSeats).toBeUndefined();
  });
});
