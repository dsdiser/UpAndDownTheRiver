import type { DurableObjectClass, DurableObjectState, WebSocket } from '@cloudflare/workers-types';
import { MessageType } from '../../types/messages';
import { MAX_PLAYERS, ROOM_FULL_CLOSE_CODE, roundCountBounds } from '../../types/game-limits';
import type { GameStartMessage, BetPlacedMessage, BetQueuedMessage, CardPlayRequestMessage, CardPlayedMessage, TrickResolvedMessage } from '../../types/messages';
import { GameState } from '../../client/types/gameState';
import { buildInitialGameState, dealCardsForRound, isRoundComplete, remainingBettingOrder, type RoomGameState } from '../game/state';
import { isLegalCardPlay, playCard } from '../game/tricks';
import { applyRoundScore } from '../game/scoring';
import { RoomConnections } from './connections';
import {
  buildBetPlacedMessage,
  buildCardPlayedMessage,
  buildGameStateSyncMessage,
  buildTrickResolvedMessage,
  isBetPlacedMessage,
  isCardPlayRequestMessage,
  isGameStartMessage,
  isJoinMessage,
  isRecord,
  isString,
} from './messages';
import { RoomStorage } from './storage';
import { verifyPlayerIdentity } from './identity';

type MoveEvent = BetPlacedMessage | CardPlayedMessage | TrickResolvedMessage;

export class RoomDO implements DurableObjectClass {
  readonly connections: RoomConnections;
  readonly games: RoomStorage;
  private events = Promise.resolve();

  constructor(private readonly state: DurableObjectState, _env: Record<string, unknown>) {
    this.connections = new RoomConnections(state);
    this.games = new RoomStorage(state.storage);
  }

  // Keep membership changes and alarm cleanup ordered across storage awaits.
  private enqueue(action: () => Promise<void>) {
    const pending = this.events.then(action);
    this.events = pending.catch((error) => console.warn('Room event failed', error));
    return pending;
  }

  alarm() {
    return this.enqueue(async () => {
      for (const roomId of await this.games.dueRooms()) {
        await this.advanceRoom(roomId);
        await this.updateReconnects(roomId);
        await this.broadcastPresence(roomId);
      }
      await this.games.expireRooms((roomId) => this.connections.has(roomId));
    });
  }

  private async handleGameStart(msg: GameStartMessage) {
    const { roomId, userId } = msg;
    if (!this.connections.hasMember(roomId, userId)) return;

    const existingState = await this.games.getRoomGameState(roomId);
    if (existingState && existingState.phase !== GameState.GameEnded) {
      this.syncRoomGameState(roomId, existingState);
      return;
    }
    const members = this.connections.listMembers(roomId);
    if (members.length > MAX_PLAYERS) return;
    const roundCount = await this.games.getLobbyRoundCount(roomId, members.length);
    const gameState = buildInitialGameState(members, roundCount);
    await this.games.saveRoomGameState(roomId, gameState);
    this.syncRoomGameState(roomId, gameState);
    this.broadcast(
      roomId,
      JSON.stringify({
        type: MessageType.GameStart,
        userId,
        roomId,
        id: `${roomId}:${Date.now()}`,
        timestamp: Date.now(),
      })
    );
  }

  private async setRoundCount(roomId: string, userId: string, requested: unknown) {
    if (typeof requested !== 'number' || !Number.isSafeInteger(requested)) return;
    const game = await this.games.getRoomGameState(roomId);
    const activeGame = game?.phase === GameState.Betting || game?.phase === GameState.PlayingTricks
      ? game
      : null;
    if (activeGame && !activeGame.turnOrder.includes(userId)) return;
    const connectedIds = this.connections.listMembers(roomId).map(({ id }) => id);
    const { min, max } = roundCountBounds(connectedIds, activeGame?.roundNumber, activeGame?.turnOrder);
    const roundCount = Math.max(min, Math.min(requested, max));
    if (activeGame) {
      if (activeGame.roundCount === roundCount) return;
      activeGame.roundCount = roundCount;
      activeGame.maxHandSize = Math.ceil(roundCount / 2);
      await this.games.saveRoomGameState(roomId, activeGame);
    } else {
      await this.games.setLobbyRoundCount(roomId, roundCount);
    }
    this.broadcast(roomId, JSON.stringify({
      type: activeGame ? MessageType.GameRoundCount : MessageType.LobbyRoundCount,
      userId: 'server',
      roomId,
      id: `${roomId}:${Date.now()}`,
      roundCount,
    }));
  }

  // Commit an incoming action and any forced moves together. Keep each event's
  // intermediate values, but publish nothing until the final state is durable.
  private async advanceRoom(roomId: string, action?: BetPlacedMessage | CardPlayRequestMessage) {
    const game = await this.games.getRoomGameState(roomId);
    if (!game || game.phase === GameState.GameEnded || !this.connections.has(roomId)) return;
    const deadlines = game.turnOrder.every(id => this.connections.hasMember(roomId, id))
      ? {} : await this.games.reconnectTimes(roomId);
    const now = Date.now();
    const absent = (id: string) => deadlines[id] <= now && !this.connections.hasMember(roomId, id);
    const events: MoveEvent[] = [];

    const play = (id: string, card: string) => {
      if (game.phase !== GameState.PlayingTricks) return false;
      const result = playCard(game, id, card, Date.now());
      if (!result) return false;
      const { playedCard, trick, trickWinnerId } = result;
      events.push(buildCardPlayedMessage(roomId, game, playedCard, trick));
      if (trickWinnerId) {
        events.push(buildTrickResolvedMessage(roomId, trick, trickWinnerId, { ...game.roundTricksWon }));
      }
      return true;
    };

    let acceptedBet: BetPlacedMessage | undefined;
    if (action?.type === MessageType.CardPlayRequest) play(action.userId, action.card);
    if (game.phase === GameState.Betting) {
      const order = remainingBettingOrder(game);
      if (action?.type === MessageType.BetPlaced && order.includes(action.userId) &&
          game.queuedBets?.[action.userId] == null &&
          Number.isInteger(action.bet) && action.bet >= 0 && action.bet <= game.handSize) {
        (game.queuedBets ??= {})[action.userId] = action.bet;
        acceptedBet = action;
      }
      for (const [index, id] of order.entries()) {
        const value = game.queuedBets?.[id] ?? (absent(id) ? 0 : undefined);
        if (value === undefined) break;
        if (game.queuedBets) delete game.queuedBets[id];
        game.playerBets[id] = value;
        const next = order[index + 1];
        if (next === undefined) {
          game.phase = GameState.PlayingTricks;
          game.queuedBets = undefined;
        }
        game.activePlayerId = next ?? game.roundStartingPlayerId;
        events.push(buildBetPlacedMessage(roomId, id, value, { ...game.playerBets }, next === undefined, game.activePlayerId));
      }
    }
    while (game.phase === GameState.PlayingTricks && game.activePlayerId && absent(game.activePlayerId)) {
      const id = game.activePlayerId;
      const hand = game.playerHands[id];
      const card = hand.find(c => isLegalCardPlay(hand, game.currentTrick, c));
      if (!card || !play(id, card)) break;
    }
    if (!events.length && !acceptedBet) return;
    const roundComplete = isRoundComplete(game);
    let nextState = game;
    if (roundComplete) {
      applyRoundScore(game);
      // Only connected volunteers and existing seats take part in the deal.
      const members = this.connections.listMembers(roomId).filter(({ id }) =>
        game.turnOrder.includes(id) || game.nextRoundSeats?.includes(id));
      for (const [id, until] of Object.entries(deadlines)) {
        if (until > now && !this.connections.hasMember(roomId, id)) members.push({ id, avatar: undefined });
      }
      const nextRound = dealCardsForRound(game, members);
      if (nextRound) nextState = nextRound;
      else game.phase = GameState.GameEnded;
    }

    await this.games.saveRoomGameState(roomId, nextState);
    for (const event of events) this.broadcastMove(roomId, event);
    if (roundComplete) {
      this.syncRoomGameState(roomId, nextState);
      await this.updateReconnects(roomId);
    }
    if (acceptedBet && game.queuedBets?.[acceptedBet.userId] != null) {
      const { userId, id, bet } = acceptedBet;
      const receipt: BetQueuedMessage = { type: MessageType.BetQueued, roomId, userId, id, bet };
      return receipt;
    }
  }

  private broadcastMove(roomId: string, event: MoveEvent) {
    // Existing sockets still expect full snapshots. New clients accumulate
    // ordered deltas until the next full sync on deal or reconnect.
    const compact = JSON.stringify(event, (key, value) =>
      key === 'playerBets' || key === 'trick' ? undefined : value);
    let full: string | undefined;
    this.sendToMembers(roomId, (_, supportsDeltas) =>
      supportsDeltas ? compact : (full ??= JSON.stringify(event)));
  }

  // fetch is used as the handoff for websocket upgrades from the Worker
  async fetch(request: Request) {
    const upgradeHeader = request.headers.get('upgrade') || '';
    if (upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected Upgrade: websocket', { status: 426 });
    }

    const pair = new (globalThis as any).WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];

    // Accept the server side so Cloudflare can hibernate the DO when idle
    this.state.acceptWebSocket(server);

    try {
      // In Cloudflare Workers this is valid: status 101 with webSocket
      return new Response(null, { status: 101, webSocket: client } as any);
    } catch (err) {
      // If the environment (e.g., node test runner) doesn't support 101 responses,
      // fall back to a harmless 200 response so the caller doesn't crash.
      console.warn('RoomDO: returning fallback response because environment rejected 101:', err);
      return new Response('Websocket upgrade not supported in this environment', { status: 200 });
    }
  }

  // Durable Object Hibernation API handlers
  async webSocketMessage(ws: WebSocket, data: string) {
    let message: unknown;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (isRecord(message) && message.type === MessageType.Join &&
        (!isJoinMessage(message) || !message.roomId || !await verifyPlayerIdentity(message))) {
      if (ws.readyState === 1 && !ws.deserializeAttachment()) ws.close(4003, 'Identity could not be verified');
      return;
    }
    return this.enqueue(() => this.handleMessage(ws, message));
  }

  private async handleMessage(ws: WebSocket, msg: unknown) {
    try {
      if (ws.readyState !== 1 || !isRecord(msg) || !isString(msg.roomId)) return;

      if (isJoinMessage(msg)) {
        if (!this.connections.canJoin(msg.roomId, msg.userId, ws)) return;
        const gameState = await this.games.reopenRoom(msg.roomId, this.connections.has(msg.roomId), (game) => {
          const occupiedSeats = new Set(this.connections.listMembers(msg.roomId).map(({ id }) => id));
          if (game && game.phase !== GameState.GameEnded) {
            for (const id of game.turnOrder) occupiedSeats.add(id);
          }
          return occupiedSeats.has(msg.userId) || occupiedSeats.size < MAX_PLAYERS;
        });
        if (gameState === undefined) {
          ws.close(ROOM_FULL_CLOSE_CODE, 'Room is full');
          return;
        }
        this.connections.addMemberToRoom(msg.roomId, { userId: msg.userId, avatar: msg.avatar ?? undefined, deltas: msg.deltas === true, ws });
        if (gameState) await this.updateReconnects(msg.roomId);
        await this.broadcastPresence(msg.roomId);

        // If the player is joining, we just sync them to the current game state.
        // This could happen if a user disconnects and reconnects.
        if (gameState) {
          ws.send(JSON.stringify(buildGameStateSyncMessage(msg.roomId, gameState, msg.userId)));
        }
        ws.send(JSON.stringify({
          type: MessageType.Joined,
          roomId: msg.roomId,
          userId: 'server',
          id: msg.id,
          hasGame: Boolean(gameState),
        }));
        if (gameState) await this.advanceRoom(msg.roomId);
        return;
      }
      // for other message types, the user must already be a member of the room
      if (!msg.userId || !isString(msg.userId) ||
          !this.connections.hasMember(msg.roomId, msg.userId, ws)) return;

      if (msg.type == MessageType.GameStart && isGameStartMessage(msg)) {
        await this.handleGameStart(msg);
      } else if (msg.type === MessageType.ReturnToLobby) {
        const game = await this.games.getRoomGameState(msg.roomId);
        if (game?.phase !== GameState.GameEnded) return;
        await this.games.clearGame(msg.roomId);
        this.broadcast(msg.roomId, JSON.stringify({
          type: MessageType.ReturnToLobby,
          roomId: msg.roomId,
          userId: 'server',
          id: `${msg.roomId}:${Date.now()}`,
        }));
      } else if (msg.type === MessageType.LobbyRoundCount) {
        await this.setRoundCount(msg.roomId, msg.userId, msg.roundCount);
      } else if (msg.type === MessageType.NextRoundSeat && typeof msg.join === 'boolean') {
        const game = await this.games.getRoomGameState(msg.roomId);
        if (!game || game.phase === GameState.GameEnded || game.turnOrder.includes(msg.userId) ||
            msg.roundNumber !== game.roundNumber || game.roundNumber >= (game.roundCount ?? Infinity)) return;

        const queued = new Set(game.nextRoundSeats);
        if (queued.has(msg.userId) !== msg.join) {
          if (msg.join) queued.add(msg.userId);
          else queued.delete(msg.userId);
          game.nextRoundSeats = [...queued];
          await this.games.saveRoomGameState(msg.roomId, game);
        }
        ws.send(JSON.stringify({
          type: MessageType.NextRoundSeat, userId: 'server', roomId: msg.roomId,
          id: msg.id, roundNumber: game.roundNumber, join: msg.join,
        }));
      } else if (isBetPlacedMessage(msg) || isCardPlayRequestMessage(msg)) {
        const receipt = await this.advanceRoom(msg.roomId, msg);
        if (receipt) ws.send(JSON.stringify(receipt));
      } else if (msg.type === MessageType.EndStalledGame) {
        await this.endStalledGame(msg.roomId, msg.userId);
      }
    } catch (err) {
      console.warn('RoomDO: Failed to handle message', err);
    }
  }

  // A positive deadline reserves a seat. Zero means the server covers the
  // remainder of the hand. Empty rooms instead use their five-minute expiry.
  private async updateReconnects(roomId: string) {
    const game = await this.games.getRoomGameState(roomId);
    const previous = await this.games.reconnectTimes(roomId);
    const deadlines: Record<string, number> = {};
    if (game && game.phase !== GameState.GameEnded && this.connections.has(roomId)) {
      const now = Date.now();
      for (const id of game.turnOrder) {
        if (this.connections.hasMember(roomId, id)) continue;
        const until = previous[id] ?? now + 60_000;
        deadlines[id] = until <= now ? 0 : until;
      }
    }
    if (Object.keys(previous).length || Object.keys(deadlines).length) {
      await this.games.setReconnectTimes(roomId, deadlines);
    }
  }

  private async endStalledGame(roomId: string, userId: string) {
    const game = await this.games.getRoomGameState(roomId);
    if (!game?.turnOrder.includes(userId)) return;
    const blockedBy = game.phase === GameState.Betting
      ? game.turnOrder.filter((id) => game.playerBets[id] == null)
      : game.phase === GameState.PlayingTricks && game.activePlayerId ? [game.activePlayerId] : [];
    if (!blockedBy.some((id) => !this.connections.hasMember(roomId, id))) return;

    game.phase = GameState.GameEnded;
    game.activePlayerId = null;
    game.queuedBets = undefined;
    await this.games.saveRoomGameState(roomId, game);
    this.syncRoomGameState(roomId, game);
    await this.updateReconnects(roomId);
  }

  webSocketClose(ws: WebSocket, code: number, reason: string, _wasClean: boolean) {
    return this.closeSocket(ws, code === 1005 || code === 1006 ? 1000 : code, reason);
  }

  webSocketError(ws: WebSocket, _error: unknown) {
    return this.closeSocket(ws, 1011, 'Websocket error');
  }

  private async closeSocket(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } finally {
      await this.removeSocketFromAllRooms(ws);
    }
  }

  removeSocketFromAllRooms(ws: WebSocket) {
    return this.enqueue(() => this.disconnect(ws));
  }

  private async disconnect(ws: WebSocket) {
    for (const roomId of this.connections.removeSocket(ws)) {
      if (this.connections.has(roomId)) {
        await this.updateReconnects(roomId);
        await this.advanceRoom(roomId);
        await this.broadcastPresence(roomId);
      } else await this.games.retainEmptyRoom(roomId);
    }
  }

  private async broadcastPresence(roomId: string) {
    const members = this.connections.listMembers(roomId);
    const roundCount = await this.games.getLobbyRoundCount(roomId, members.length);
    this.broadcast(roomId, JSON.stringify({
      type: MessageType.Presence,
      userId: 'server',
      roomId,
      id: `${roomId}:${Date.now()}`,
      timestamp: Date.now(),
      members,
      reconnectUntil: await this.games.reconnectTimes(roomId),
      roundCount,
    }));
  }

  broadcast(roomId: string, message: string) {
    this.sendToMembers(roomId, () => message);
  }

  private syncRoomGameState(roomId: string, gameState: RoomGameState) {
    this.sendToMembers(roomId, (userId) =>
      JSON.stringify(buildGameStateSyncMessage(roomId, gameState, userId))
    );
  }

  private sendToMembers(roomId: string, messageFor: (userId: string, deltas: boolean) => string) {
    this.connections.sendToMembers(roomId, messageFor, (ws) => {
      const cleanup = this.removeSocketFromAllRooms(ws);
      this.state.waitUntil?.(cleanup);
    });
  }
}
