import { guestIdFromSecret } from '../../types/guest-identity';
import { MAX_PLAYERS, ROOM_FULL_CLOSE_CODE } from '../../types/game-limits';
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
  room.webSocketMessage(socket as any, JSON.stringify({ type: 'join', roomId, userId, id: 'join', credential: { kind: 'guest', secret } }));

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
    await send({ type: 'bet:placed', bet: 0 });
    expect(restored.currentTrick[0].userId).toBe(user1);
    await send({ type: 'card:play:request', card: restored.playerHands[user2][0] });
    expect(await room.games.getRoomGameState('r1')).toMatchObject({ roundNumber: 2, turnOrder: [user2] });
    expect(state.storage.getAlarm()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
