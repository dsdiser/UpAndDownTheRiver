import type { DurableObjectClass, DurableObjectState, WebSocket } from '@cloudflare/workers-types';
import { MessageType } from '../../types/messages';
import { MAX_PLAYERS, ROOM_FULL_CLOSE_CODE, roundCountBounds } from '../../types/game-limits';
import type { BetPlacedMessage, CardPlayRequestMessage, GameStartMessage } from '../../types/messages';
import { GameState } from '../../client/types/gameState';
import { buildInitialGameState, dealCardsForRound, isRoundComplete, type RoomGameState } from '../game/state';
import { playCard } from '../game/tricks';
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
    return this.enqueue(() => this.games.expireRooms((roomId) => this.connections.has(roomId)));
  }

  private async handleGameStart(msg: GameStartMessage) {
    const { roomId, userId } = msg;
    if (!this.connections.hasMember(roomId, userId)) return;

    const existingState = await this.games.getRoomGameState(roomId);
    if (existingState && existingState.phase !== GameState.GameEnded) {
      this.syncRoomGameState(roomId, existingState);
      return;
    }
    const seed = Math.floor(Math.random() * 1_000_000);
    const members = this.connections.listMembers(roomId);
    if (members.length > MAX_PLAYERS) return;
    const roundCount = await this.games.getLobbyRoundCount(roomId, members.length);
    const gameState = buildInitialGameState(roomId, seed, members, roundCount);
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
        seed,
      })
    );
  }

  private async setRoundCount(roomId: string, requested: unknown) {
    if (typeof requested !== 'number' || !Number.isSafeInteger(requested)) return;
    const game = await this.games.getRoomGameState(roomId);
    const activeGame = game?.phase === GameState.Betting || game?.phase === GameState.PlayingTricks
      ? game
      : null;
    const connectedIds = this.connections.listMembers(roomId).map(({ id }) => id);
    const { min, max } = roundCountBounds(connectedIds, activeGame?.roundNumber, activeGame?.turnOrder);
    const roundCount = Math.max(min, Math.min(requested, max));
    if (activeGame) {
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

  private async handleBetPlaced(msg: BetPlacedMessage) {
    const { roomId, userId, bet } = msg;
    if (!this.connections.hasMember(roomId, userId)) return;

    const gameState = await this.games.getRoomGameState(roomId);
    if (!gameState) return;
    if (!gameState.turnOrder.includes(userId)) return;

    // Only accept bets during betting phase
    if (gameState.phase !== GameState.Betting) {
      console.warn('Attempted to place bet outside of betting phase');
      return;
    }

    if (gameState.playerBets[userId] !== null && gameState.playerBets[userId] !== undefined) {
      console.warn(`Player ${userId} already submitted a bet for this round`);
      return;
    }

    // Validate a single integer bet within the current hand size.
    if (!Number.isInteger(bet) || bet < 0 || bet > gameState.handSize) {
      console.warn(`Invalid bet amount: ${bet} (valid range: 0-${gameState.handSize})`);
      return;
    }

    // Store the bet
    gameState.playerBets[userId] = bet;

    // Check if all bets are placed
    const allBetsPlaced = gameState.turnOrder.every((playerId) =>
      Number.isInteger(gameState.playerBets[playerId])
    );

    // If all bets are placed, transition to playing phase
    if (allBetsPlaced) {
      gameState.phase = GameState.PlayingTricks;
      gameState.activePlayerId = gameState.roundStartingPlayerId;
    }

    // Save the updated state
    await this.games.saveRoomGameState(roomId, gameState);

    // Broadcast the bet to all players with allBetsPlaced flag
    const betMessage = buildBetPlacedMessage(
      roomId,
      userId,
      bet,
      gameState.playerBets,
      allBetsPlaced
    );
    this.broadcast(roomId, JSON.stringify(betMessage));
  }

  private async handleCardPlayRequest(msg: CardPlayRequestMessage) {
    const { roomId, userId, card } = msg;
    if (!this.connections.hasMember(roomId, userId)) return;

    const gameState = await this.games.getRoomGameState(roomId);
    if (!gameState) return;

    if (gameState.phase !== GameState.PlayingTricks) {
      console.warn('Attempted to play a card outside the playing phase');
      return;
    }

    const play = playCard(gameState, userId, card, msg.timestamp ?? Date.now());
    if (!play) return;

    const { playedCard, trick, trickWinnerId } = play;
    const playedMessage = buildCardPlayedMessage(roomId, gameState, playedCard, trick);
    const trickResolvedMessage = trickWinnerId
      ? buildTrickResolvedMessage(roomId, trick, trickWinnerId, gameState.roundTricksWon)
      : null;

    const roundComplete = isRoundComplete(gameState);
    let nextState = gameState;
    if (roundComplete) {
      applyRoundScore(gameState);
      const nextRound = dealCardsForRound(gameState, this.connections.listMembers(roomId));
      if (nextRound) nextState = nextRound;
      else gameState.phase = GameState.GameEnded;
    }

    await this.games.saveRoomGameState(roomId, nextState);
    this.broadcast(roomId, JSON.stringify(playedMessage));
    if (trickResolvedMessage) this.broadcast(roomId, JSON.stringify(trickResolvedMessage));
    if (roundComplete) this.syncRoomGameState(roomId, nextState);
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
    if (isJoinMessage(message) && !await verifyPlayerIdentity(message)) {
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
        this.connections.addMemberToRoom(msg.roomId, { userId: msg.userId, avatar: msg.avatar, ws });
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
        return;
      }
      // for other message types, the user must already be a member of the room
      if (!msg.userId || !isString(msg.userId) ||
          !this.connections.hasMember(msg.roomId, msg.userId, ws)) return;

      if (msg.type == MessageType.GameStart && isGameStartMessage(msg)) {
        await this.handleGameStart(msg);
      } else if (msg.type === MessageType.LobbyRoundCount) {
        await this.setRoundCount(msg.roomId, msg.roundCount);
      } else if (msg.type == MessageType.BetPlaced && isBetPlacedMessage(msg)) {
        await this.handleBetPlaced(msg);
      } else if (msg.type == MessageType.CardPlayRequest && isCardPlayRequestMessage(msg)) {
        await this.handleCardPlayRequest(msg);
      } else if (msg.type === MessageType.EndStalledGame) {
        await this.endStalledGame(msg.roomId, msg.userId);
      }
    } catch (err) {
      console.warn('RoomDO: Failed to handle message', err);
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
    await this.games.saveRoomGameState(roomId, game);
    this.syncRoomGameState(roomId, game);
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
      if (this.connections.has(roomId)) await this.broadcastPresence(roomId);
      else await this.games.retainEmptyRoom(roomId);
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

  private sendToMembers(roomId: string, messageFor: (userId: string) => string) {
    this.connections.sendToMembers(roomId, messageFor, (ws) => {
      const cleanup = this.removeSocketFromAllRooms(ws);
      this.state.waitUntil?.(cleanup);
    });
  }
}
