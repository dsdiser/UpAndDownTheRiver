import { test, expect, vi } from 'vitest';
import { RoomDO } from '../room/room-do';

test('restores socket membership from its hibernation attachment', async () => {
  const socket = {
    readyState: 1,
    send: vi.fn(),
    serializeAttachment: vi.fn(),
    deserializeAttachment: () => ({ roomId: 'r1', userId: 'u1', verified: true }),
  };
  const state = {
    getWebSockets: () => [socket],
    storage: { list: async () => new Map(), delete: vi.fn() },
  };
  const room = new RoomDO(state as any, {});
  room.broadcast('r1', 'hello');
  expect(room.connections.listMembers('r1')).toEqual([{ id: 'u1', avatar: undefined }]);
  expect(socket.send).toHaveBeenCalledWith('hello');
});
