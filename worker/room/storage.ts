import type { DurableObjectStorage } from '@cloudflare/workers-types';
import type { RoomGameState } from '../game/state';
import { DEFAULT_ROUND_COUNT, maxRoundsForPlayers } from '../../types/game-limits';

const GAME_STATE_KEY_PREFIX = 'gameState:';

export function gameStateKey(roomId: string) {
  return `${GAME_STATE_KEY_PREFIX}${roomId}`;
}

const RECONNECT_PREFIX = 'reconnect:';
const ROOM_EXPIRY_PREFIX = 'roomExpiry:';
const LOBBY_ROUNDS_PREFIX = 'lobbyRounds:';
const EMPTY_ROOM_GRACE_MS = 5 * 60 * 1000;

function earliest(times: Record<string, number>) {
  return Math.min(Infinity, ...Object.values(times).filter(time => time > 0));
}

export class RoomStorage {
  // These caches are owned by the serialized room event queue and refilled after hibernation.
  private readonly reconnects = new Map<string, Record<string, number>>();
  private readonly lobbyRounds = new Map<string, number>();
  private readonly roomStates = new Map<string, RoomGameState>();

  constructor(private readonly storage: DurableObjectStorage) {}

  async getLobbyRoundCount(roomId: string, playerCount: number) {
    const preferred = this.lobbyRounds.get(roomId) ??
      await this.storage.get<number>(LOBBY_ROUNDS_PREFIX + roomId) ?? DEFAULT_ROUND_COUNT;
    this.lobbyRounds.set(roomId, preferred);
    return Math.min(preferred, maxRoundsForPlayers(playerCount));
  }

  async setLobbyRoundCount(roomId: string, roundCount: number) {
    if (this.lobbyRounds.get(roomId) === roundCount) return;
    await this.storage.put(LOBBY_ROUNDS_PREFIX + roomId, roundCount);
    this.lobbyRounds.set(roomId, roundCount);
  }

  // Keep the room and its round preference when the players leave the standings.
  async clearGame(roomId: string) {
    await this.storage.delete(gameStateKey(roomId));
    this.roomStates.delete(roomId);
  }

  private async deleteRoom(roomId: string) {
    this.roomStates.delete(roomId);
    this.reconnects.delete(roomId);
    this.lobbyRounds.delete(roomId);
    await this.storage.delete([gameStateKey(roomId), LOBBY_ROUNDS_PREFIX + roomId]);
  }

  async reconnectTimes(roomId: string) {
    const times = this.reconnects.get(roomId) ??
      await this.storage.get<Record<string, number>>(RECONNECT_PREFIX + roomId) ?? {};
    this.reconnects.set(roomId, times);
    return times;
  }

  async setReconnectTimes(roomId: string, times: Record<string, number>) {
    const previous = await this.reconnectTimes(roomId);
    if (Object.keys(previous).length === Object.keys(times).length &&
        Object.keys(times).every(id => previous[id] === times[id])) return;
    if (Object.keys(times).length) await this.storage.put(RECONNECT_PREFIX + roomId, times);
    else await this.storage.delete(RECONNECT_PREFIX + roomId);
    this.reconnects.set(roomId, times);
    await this.updateAlarm(earliest(previous), earliest(times));
  }

  // Scan other rooms only when removing or delaying the current earliest deadline.
  private async updateAlarm(previous: number, next: number) {
    if (previous === next) return;
    const scheduled = await this.storage.getAlarm() ?? Infinity;
    if (next < scheduled) await this.storage.setAlarm(next);
    else if (previous === scheduled && next > scheduled) await this.scheduleNextExpiry();
  }

  private async scheduleNextExpiry() {
    const deadlines = await this.storage.list<number>({ prefix: ROOM_EXPIRY_PREFIX });
    const reconnects = await this.storage.list<Record<string, number>>({ prefix: RECONNECT_PREFIX });
    let next = Infinity;
    for (const time of deadlines.values()) next = Math.min(next, time);
    for (const times of reconnects.values()) {
      for (const time of Object.values(times)) {
        if (time > 0) next = Math.min(next, time);
      }
    }
    if (next === (await this.storage.getAlarm() ?? Infinity)) return;
    if (Number.isFinite(next)) await this.storage.setAlarm(next);
    else await this.storage.deleteAlarm();
  }

  async retainEmptyRoom(roomId: string) {
    const previous = await this.reconnectTimes(roomId);
    const expiry = Date.now() + EMPTY_ROOM_GRACE_MS;
    if (Object.keys(previous).length) await this.storage.delete(RECONNECT_PREFIX + roomId);
    this.reconnects.delete(roomId);
    await this.storage.put(ROOM_EXPIRY_PREFIX + roomId, expiry);
    await this.updateAlarm(earliest(previous), expiry);
  }

  async dueRooms() {
    const rooms = await this.storage.list<Record<string, number>>({ prefix: RECONNECT_PREFIX });
    return [...rooms].filter(([, times]) => Object.values(times).some(t => t > 0 && t <= Date.now()))
      .map(([key]) => key.slice(RECONNECT_PREFIX.length));
  }

  async expireRooms(hasConnections: (roomId: string) => boolean) {
    const deadlines = await this.storage.list<number>({ prefix: ROOM_EXPIRY_PREFIX });
    for (const [key, deadline] of deadlines) {
      if (deadline > Date.now()) continue;
      const roomId = key.slice(ROOM_EXPIRY_PREFIX.length);
      if (!hasConnections(roomId)) {
        await this.deleteRoom(roomId);
      }
      await this.storage.delete(key);
    }
    await this.scheduleNextExpiry();
  }

  async getRoomGameState(roomId: string): Promise<RoomGameState | null> {
    if (this.roomStates.has(roomId)) return this.roomStates.get(roomId)!;
    const state = await this.storage.get<RoomGameState>(gameStateKey(roomId));
    if (!state) return null;
    const restoredState: RoomGameState = {
      ...state,
      roundStartingPlayerId: state.roundStartingPlayerId ?? state.turnOrder[0] ?? null,
      roundTricksWon: state.roundTricksWon ?? Object.fromEntries(state.turnOrder.map((id) => [id, 0])),
      roundHistory: state.roundHistory ?? [],
    };
    this.roomStates.set(roomId, restoredState);
    return restoredState;
  }

  async saveRoomGameState(roomId: string, gameState: RoomGameState): Promise<void> {
    gameState.lastUpdated = Date.now();
    const { shuffledDeck, drawPile, ...snapshot } = gameState;
    try {
      await this.storage.put(gameStateKey(roomId), snapshot);
      this.roomStates.set(roomId, gameState);
    } catch (error) {
      // Actions mutate the warm copy. Reload the last committed state on retry.
      this.roomStates.delete(roomId);
      throw error;
    }
  }

  async reopenRoom(
    roomId: string,
    hasConnections: boolean,
    canJoin: (game: RoomGameState | null) => boolean
  ): Promise<RoomGameState | null | undefined> {
    const expiryKey = ROOM_EXPIRY_PREFIX + roomId;
    const expiry = hasConnections ? undefined : await this.storage.get<number>(expiryKey);
    if (expiry !== undefined && expiry <= Date.now() && !hasConnections) {
      await this.deleteRoom(roomId);
    }
    const game = await this.getRoomGameState(roomId);
    if (!canJoin(game)) return undefined;
    if (expiry !== undefined) {
      await this.storage.delete(expiryKey);
      await this.updateAlarm(expiry, Infinity);
    }
    return game;
  }
}
