import { guestIdFromSecret } from '../../types/guest-identity';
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
  send(message: string) { this.sent.push(JSON.parse(message)); }
  close() { this.readyState = 3; }
  serializeAttachment(value: unknown) { this.attachment = value; }
  deserializeAttachment() { return this.attachment; }
}

function makeState(sockets: Socket[] = [], values = new Map<string, any>()) {
  let alarm: number | null = null;
  const storage = {
    get: async (key: string) => values.get(key),
    put: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); },
    delete: async (key: string) => values.delete(key),
    list: async (options?: { prefix?: string }) =>
      new Map([...values].filter(([key]) => key.startsWith(options?.prefix ?? ''))),
    setAlarm: async (time: number) => { alarm = time; },
    deleteAlarm: async () => { alarm = null; },
    getAlarm: () => alarm,
  };
  return { getWebSockets: () => sockets, storage, values };
}

const join = (room: RoomDO, socket: Socket, roomId: string, userId: string) =>
  room.webSocketMessage(socket as any, JSON.stringify({ type: 'join', roomId, userId, id: 'join', credential: { kind: 'guest', secret: userId === user1 ? secret1 : secret2 } }));

describe('room reconnect grace period', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-01')); });
  afterEach(() => vi.useRealTimers());

  it('restores the same hand and round after the last player reconnects', async () => {
    const state = makeState();
    const room = new RoomDO(state as any, {});
    const first = new Socket();
    await join(room, first, 'r1', user1);
    const game = buildInitialGameState('r1', 3, [{ id: user1 }]);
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
    await state.storage.put(gameStateKey('r1'), buildInitialGameState('r1', 1, [{ id: user1 }]));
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
    const game = buildInitialGameState('r1', 7, [{ id: user1 }]);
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
    await state.storage.put(gameStateKey('r1'), buildInitialGameState('r1', 1, [{ id: user1 }]));
    await state.storage.put(gameStateKey('r2'), buildInitialGameState('r2', 2, [{ id: user2 }]));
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
    await state.storage.put(gameStateKey('r1'), buildInitialGameState('r1', 1, [{ id: user1 }]));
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
    const game = buildInitialGameState('r1', 4, [{ id: user1 }, { id: user2 }]);
    await state.storage.put(gameStateKey('r1'), game);
    await room.removeSocketFromAllRooms(first);
    expect(state.storage.getAlarm()).toBeNull();
    expect((await room.games.getRoomGameState('r1'))?.turnOrder).toEqual([user1, user2]);
    const reconnected = new Socket();
    await join(room, reconnected, 'r1', user1);
    expect(reconnected.sent.find((message) => message.type === 'game:state:sync').playerHand)
      .toEqual(game.playerHands[user1]);
  });
});
