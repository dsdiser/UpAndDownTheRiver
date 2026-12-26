import type { DurableObjectState, WebSocket } from '@cloudflare/workers-types';

interface RoomMember {
  userId: string;
  avatar?: string;
  ws: WebSocket;
  deltas?: boolean;
}

export class RoomConnections {
  private readonly rooms = new Map<string, Set<RoomMember>>();

  constructor(state: DurableObjectState) {
    try {
      for (const ws of state.getWebSockets() ?? []) {
        const meta = ws.deserializeAttachment();
        if (!meta?.roomId || !meta.userId || meta.verified !== true) {
          if (meta && ws.readyState === 1) ws.close(1012, 'Reconnect required');
          continue;
        }
        this.addMemberToRoom(meta.roomId, { userId: meta.userId, avatar: meta.avatar, deltas: meta.deltas, ws });
      }
    } catch (error) {
      console.debug('RoomDO: websocket rehydration failed', error);
    }
  }

  has(roomId: string) {
    return this.rooms.has(roomId);
  }

  canJoin(roomId: string, userId: string, ws: WebSocket) {
    for (const [joinedRoomId, members] of this.rooms) {
      for (const member of members) {
        if (member.ws === ws) return joinedRoomId === roomId && member.userId === userId;
      }
    }
    return true;
  }

  hasMember(roomId: string, userId: string, ws?: WebSocket) {
    return Array.from(this.rooms.get(roomId) ?? []).some(
      (member) => member.userId === userId && (ws === undefined || member.ws === ws)
    );
  }

  addMemberToRoom(roomId: string, member: RoomMember) {
    if (!this.rooms.has(roomId)) this.rooms.set(roomId, new Set<RoomMember>());
    const set = this.rooms.get(roomId)!;
    // A reconnect replaces the old socket for the same player.
    for (const m of set) {
      if (m.ws === member.ws || m.userId === member.userId) {
        set.delete(m);
        if (m.ws !== member.ws) {
          try { m.ws.close(4001, 'Reconnected'); } catch { /* Already closed. */ }
        }
      }
    }
    set.add(member);
    member.ws.serializeAttachment({
      roomId,
      userId: member.userId,
      avatar: member.avatar,
      verified: true,
      deltas: member.deltas,
    });
  }

  removeSocket(ws: WebSocket) {
    const affectedRooms: string[] = [];
    for (const [roomId, members] of this.rooms) {
      const member = Array.from(members).find((entry) => entry.ws === ws);
      if (!member) continue;
      members.delete(member);
      if (members.size === 0) this.rooms.delete(roomId);
      affectedRooms.push(roomId);
    }
    return affectedRooms;
  }

  listMembers(roomId: string) {
    const set = this.rooms.get(roomId);
    if (!set) return [];
    return Array.from(set).map((m) => ({ id: m.userId, avatar: m.avatar }));
  }

  sendToMembers(
    roomId: string,
    messageFor: (userId: string, deltas: boolean) => string,
    onDisconnect: (ws: WebSocket) => void
  ) {
    for (const member of Array.from(this.rooms.get(roomId) ?? [])) {
      try {
        if (member.ws.readyState === 1) {
          member.ws.send(messageFor(member.userId, member.deltas === true));
          continue;
        }
      } catch (error) {
        console.warn('RoomDO: failed to send to member', error);
      }
      onDisconnect(member.ws);
    }
  }
}
