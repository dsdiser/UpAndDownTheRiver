import { DurableObjectClass, DurableObjectState, WebSocket } from '@cloudflare/workers-types';
import { MessageType } from '../types/messages';
import type {
  PlayedCard,
  GameStartMessage,
  CardPlayRequestMessage,
  BetPlacedMessage,
} from '../types/messages';
import {
  RoomMember,
  RoomGameState,
  isRecord,
  isJoinMessage,
  isGameStartMessage,
  isCardPlayRequestMessage,
  isBetPlacedMessage,
  gameStateKey,
  buildInitialGameState,
  buildGameStateSyncMessage,
  buildCardPlayedMessage,
  buildTrickResolvedMessage,
  buildBetPlacedMessage,
  isString,
  isRoundComplete,
  dealCardsForRound,
  isLegalCardPlay,
  resolveTrickWinner,
  applyRoundScore,
  GAME_STATE_KEY_PREFIX,
} from './helpers/room-do-helpers';
import { GameState } from '../client/types/gameState';

type AnyRecord = Record<string, unknown>;

export class RoomDO implements DurableObjectClass {
  state: DurableObjectState;
  env: AnyRecord;
  connections: Map<string, Set<RoomMember>>;
  roomStates: Map<string, RoomGameState>;

  constructor(state: DurableObjectState, env: AnyRecord) {
    this.state = state;
    this.env = env;
    this.connections = new Map<string, Set<RoomMember>>();
    this.roomStates = new Map<string, RoomGameState>();

    // Rehydrate any accepted websockets after hibernation if supported
    try {
      const websockets = this.state.getWebSockets() || [];
      if (!websockets) return;

      for (const ws of websockets) {
        // Recreates rooms after hibernation based on serialized attachment
        let meta = ws.deserializeAttachment();
        if (!meta || !meta.roomId || !meta.userId) continue;
        this.addMemberToRoom(meta.roomId, { userId: meta.userId, avatar: meta.avatar, ws });
      }
    } catch (e) {
      console.debug('RoomDO: websocket rehydration failed', e);
    }

    this.state.storage
      .list({ allowConcurrency: true })
      .then((stored) => {
        let keysToDelete: string[] = [];
        for (const key of stored.keys()) {
          if (!key.startsWith(GAME_STATE_KEY_PREFIX)) continue;
          const roomId = key.split(':')[1];
          if (!this.connections.has(roomId)) {
            keysToDelete.push(key);
          }
        }
        return Promise.resolve(keysToDelete);
      })
      .then((keysToDelete) => {
        if (keysToDelete.length > 0) {
          return this.state.storage.delete(keysToDelete);
        }
        return Promise.resolve(0);
      })
      .then((modifiedCount) => {
        console.debug(
          `RoomDO: deleted game state for ${modifiedCount} rooms with no active connections`
        );
      });
  }

  private async getRoomGameState(roomId: string): Promise<RoomGameState | null> {
    if (this.roomStates.has(roomId)) return this.roomStates.get(roomId)!;
    const state = await this.state.storage.get<RoomGameState>(gameStateKey(roomId));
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

  private async saveRoomGameState(roomId: string, gameState: RoomGameState): Promise<void> {
    gameState.lastUpdated = Date.now();
    this.roomStates.set(roomId, gameState);
    await this.state.storage.put(gameStateKey(roomId), gameState);
  }

  private hasMember(roomId: string, userId: string) {
    const members = this.connections.get(roomId);
    if (!members) return false;
    return Array.from(members).some((m) => m.userId === userId);
  }

  private async handleGameStart(msg: GameStartMessage) {
    const { roomId, userId } = msg;
    if (!this.hasMember(roomId, userId)) return;

    const existingState = await this.getRoomGameState(roomId);
    if (existingState) {
      this.syncRoomGameState(roomId, existingState);
      return;
    }
    const seed = Math.floor(Math.random() * 1_000_000);
    const gameState = buildInitialGameState(roomId, seed, this.listMembers(roomId));
    await this.saveRoomGameState(roomId, gameState);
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

  private async handleBetPlaced(msg: BetPlacedMessage) {
    const { roomId, userId, bet } = msg;
    if (!this.hasMember(roomId, userId)) return;

    const gameState = await this.getRoomGameState(roomId);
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
    await this.saveRoomGameState(roomId, gameState);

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
    if (!this.hasMember(roomId, userId)) return;

    const gameState = await this.getRoomGameState(roomId);
    if (!gameState) return;

    if (gameState.phase !== GameState.PlayingTricks) {
      console.warn('Attempted to play a card outside the playing phase');
      return;
    }

    if (gameState.activePlayerId !== userId) return;
    const hand = gameState.playerHands[userId] || [];
    const cardIndex = hand.indexOf(card);
    if (cardIndex === -1 || !isLegalCardPlay(hand, gameState.currentTrick, card, gameState.trumpCard)) {
      console.warn(`Rejected illegal card play from ${userId}`);
      return;
    }

    const playedCard: PlayedCard = {
      userId,
      card,
      timestamp: msg.timestamp ?? Date.now(),
    };
    gameState.playerHands[userId] = [...hand.slice(0, cardIndex), ...hand.slice(cardIndex + 1)];
    gameState.currentTrick = [...gameState.currentTrick, playedCard];
    gameState.playedCards = [...gameState.playedCards, playedCard];

    const completedTrick = gameState.currentTrick.length === gameState.turnOrder.length;
    let trickWinnerId: string | null = null;
    if (completedTrick) {
      const winner = resolveTrickWinner(gameState.currentTrick, gameState.trumpCard);
      if (!winner) return;
      trickWinnerId = winner.userId;
      gameState.roundTricksWon[trickWinnerId] = (gameState.roundTricksWon[trickWinnerId] ?? 0) + 1;
      gameState.currentTrick = [];
      gameState.activePlayerId = trickWinnerId;
    } else {
      const currentIndex = gameState.turnOrder.indexOf(userId);
      const nextIndex = (currentIndex + 1) % gameState.turnOrder.length;
      gameState.activePlayerId = gameState.turnOrder[nextIndex];
    }

    const playedMessage = buildCardPlayedMessage(roomId, gameState, playedCard,
      completedTrick ? gameState.playedCards.slice(-gameState.turnOrder.length) : gameState.currentTrick);
    const trickResolvedMessage = completedTrick && trickWinnerId
      ? buildTrickResolvedMessage(roomId, playedMessage.trick, trickWinnerId, gameState.roundTricksWon)
      : null;

    const broadcastPlayedAndResolution = () => {
      this.broadcast(roomId, JSON.stringify(playedMessage));
      if (trickResolvedMessage) this.broadcast(roomId, JSON.stringify(trickResolvedMessage));
    };

    // Check if round is complete (all hands are empty)
    if (isRoundComplete(gameState)) {
      applyRoundScore(gameState);
      const currentMembers = this.listMembers(roomId);
      const nextRoundState = dealCardsForRound(gameState, currentMembers);

      if (nextRoundState === null) {
        // Game has ended (going down the river and hand size was 1)
        gameState.phase = GameState.GameEnded;
        await this.saveRoomGameState(roomId, gameState);
        broadcastPlayedAndResolution();
        this.syncRoomGameState(roomId, gameState);
        return;
      }

      // Deal new round
      await this.saveRoomGameState(roomId, nextRoundState);

      broadcastPlayedAndResolution();

      // Then broadcast the new game state (with new cards dealt and moving to Betting phase)
      this.syncRoomGameState(roomId, nextRoundState);
      return;
    }

    await this.saveRoomGameState(roomId, gameState);

    broadcastPlayedAndResolution();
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
    if (client && typeof client.addEventListener === 'function') {
      client.addEventListener('close', () => this.removeSocketFromAllRooms(client));
      client.addEventListener('error', () => this.removeSocketFromAllRooms(client));
    }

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
    try {
      const msg: unknown = JSON.parse(data.toString());
      if (!isRecord(msg) || !isString(msg.roomId)) return;

      if (isJoinMessage(msg)) {
        const existing = Array.from(this.connections.get(msg.roomId) ?? [])
          .find((member) => member.ws === ws);
        if (existing && existing.userId !== msg.userId) return;
        for (const [otherRoom, members] of this.connections) {
          if (otherRoom !== msg.roomId && Array.from(members).some((member) => member.ws === ws)) return;
        }
        this.addMemberToRoom(msg.roomId, { userId: msg.userId, avatar: msg.avatar, ws });
        this.broadcast(
          msg.roomId,
          JSON.stringify({
            type: MessageType.Presence,
            userId: 'server',
            roomId: msg.roomId,
            id: `${msg.roomId}:${Date.now()}`,
            timestamp: Date.now(),
            members: this.listMembers(msg.roomId),
          })
        );

        // If the player is joining, we just sync them to the current game state.
        // This could happen if a user disconnects and reconnects.
        const gameState = await this.getRoomGameState(msg.roomId);
        if (gameState) {
          ws.send(JSON.stringify(buildGameStateSyncMessage(msg.roomId, gameState, msg.userId)));
        }
        return;
      }
      // for other message types, the user must already be a member of the room
      if (!msg.userId || !isString(msg.userId) ||
          !Array.from(this.connections.get(msg.roomId) ?? []).some(
            (member) => member.ws === ws && member.userId === msg.userId
          )) return;

      if (msg.type == MessageType.GameStart && isGameStartMessage(msg)) {
        await this.handleGameStart(msg);
      } else if (msg.type == MessageType.BetPlaced && isBetPlacedMessage(msg)) {
        await this.handleBetPlaced(msg);
      } else if (msg.type == MessageType.CardPlayRequest && isCardPlayRequestMessage(msg)) {
        await this.handleCardPlayRequest(msg);
      } else {
        // For any other message types, we just broadcast them to the room.
        this.broadcast(msg.roomId, JSON.stringify(msg));
      }
    } catch (err) {
      console.warn('RoomDO: Failed to handle message', err);
    }
  }

  webSocketClose(ws: any, code: number, reason: string, _wasClean: boolean) {
    ws.close(code, reason);
    this.removeSocketFromAllRooms(ws);
  }

  webSocketError(ws: any, _error: unknown) {
    ws.close(1011, 'Websocket error');
    this.removeSocketFromAllRooms(ws);
  }

  addMemberToRoom(roomId: string, member: RoomMember) {
    if (!this.connections.has(roomId)) this.connections.set(roomId, new Set<RoomMember>());
    const set = this.connections.get(roomId)!;
    // A reconnect replaces the old socket for the same player.
    for (const m of set) {
      if (m.ws === member.ws || m.userId === member.userId) {
        set.delete(m);
        if (m.ws !== member.ws) {
          try { m.ws.close(1000, 'Reconnected'); } catch { /* Already closed. */ }
        }
      }
    }
    set.add(member);
    member.ws.serializeAttachment({
      roomId,
      userId: member.userId,
      avatar: member.avatar,
    });
  }
  removeSocketFromAllRooms(ws: any) {
    for (const [roomId, set] of this.connections.entries()) {
      // if m is in set with ws, delete it then broadcast a presence update
      const member = Array.from(set).find((m) => m.ws === ws);
      if (!member) continue;
      set.delete(member);
      if (set.size === 0) {
        // delete the game state from memory and storage if no members are left in the room
        this.roomStates.delete(roomId);
        this.state.storage.delete(gameStateKey(roomId));
        this.connections.delete(roomId);
      }
      this.broadcast(
        roomId,
        JSON.stringify({
          type: 'presence',
          roomId: roomId,
          members: this.listMembers(roomId),
        })
      );
    }
  }

  listMembers(roomId: string) {
    const set = this.connections.get(roomId);
    if (!set) return [];
    return Array.from(set).map((m) => ({ id: m.userId, avatar: m.avatar }));
  }

  broadcast(roomId: string, message: string) {
    const set = this.connections.get(roomId);
    if (!set) return;
    for (const member of Array.from(set)) {
      try {
        if (member.ws.readyState === 1) member.ws.send(message);
        else {
          set.delete(member);
        }
      } catch (e) {
        console.warn('RoomDO: failed to send to member', e);
        set.delete(member);
      }
    }
    if (set.size === 0) {
      // delete the game state from memory and storage if no members are left in the room
      this.roomStates.delete(roomId);
      this.state.storage.delete(gameStateKey(roomId));
      this.connections.delete(roomId);
    }
  }

  private syncRoomGameState(roomId: string, gameState: RoomGameState) {
    const members = this.connections.get(roomId);
    if (!members) return;

    for (const member of Array.from(members)) {
      try {
        if (member.ws.readyState === 1) {
          member.ws.send(JSON.stringify(buildGameStateSyncMessage(roomId, gameState, member.userId)));
        } else {
          members.delete(member);
        }
      } catch (e) {
        console.warn('RoomDO: failed to send game state to member', e);
        members.delete(member);
      }
    }

    if (members.size === 0) {
      this.roomStates.delete(roomId);
      this.state.storage.delete(gameStateKey(roomId));
      this.connections.delete(roomId);
    }
  }
}
