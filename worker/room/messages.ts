import { MessageType } from '../../types/messages';
import { GameState } from '../../client/types/gameState';
import type {
  PlayedCard, JoinMessage, CardPlayRequestMessage, GameStateSyncMessage,
  CardPlayedMessage, TrickResolvedMessage, GameStartMessage, BetPlacedMessage,
} from '../../types/messages';
import { remainingBettingOrder, type RoomGameState } from '../game/state';

type AnyRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null;
}

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}

export function isJoinMessage(value: unknown): value is JoinMessage {
  return (
    isRecord(value) &&
    value.type === MessageType.Join &&
    isString(value.userId) &&
    isString(value.roomId) &&
    isString(value.id) &&
    (value.avatar == null || isString(value.avatar))
  );
}

export function isGameStartMessage(value: unknown): value is GameStartMessage {
  return (
    isRecord(value) &&
    value.type === MessageType.GameStart &&
    isString(value.userId) &&
    isString(value.roomId) &&
    isString(value.id)
  );
}

export function isCardPlayRequestMessage(value: unknown): value is CardPlayRequestMessage {
  return (
    isRecord(value) &&
    value.type === MessageType.CardPlayRequest &&
    isString(value.userId) &&
    isString(value.roomId) &&
    isString(value.card) &&
    isString(value.id)
  );
}

export function isBetPlacedMessage(value: unknown): value is BetPlacedMessage {
  return (
    isRecord(value) &&
    value.type === MessageType.BetPlaced &&
    isString(value.userId) &&
    isString(value.roomId) &&
    isNumber(value.bet) &&
    isString(value.id)
  );
}

export function buildGameStateSyncMessage(
  roomId: string,
  gameState: RoomGameState,
  recipientUserId: string
): GameStateSyncMessage {
  return {
    type: MessageType.GameStateSync,
    userId: 'server',
    roomId,
    id: `${roomId}:${Date.now()}`,
    timestamp: Date.now(),
    phase: gameState.phase,
    roundNumber: gameState.roundNumber,
    roundCount: gameState.roundCount,
    handSize: gameState.handSize,
    roundDirection: gameState.roundDirection,
    maxHandSize: gameState.maxHandSize,
    trumpCard: gameState.trumpCard,
    activePlayerId: gameState.phase === GameState.Betting
      ? remainingBettingOrder(gameState)[0] ?? null
      : gameState.activePlayerId,
    roundStartingPlayerId: gameState.roundStartingPlayerId ?? gameState.turnOrder[0] ?? null,
    roundTricksWon: gameState.roundTricksWon ?? Object.fromEntries(gameState.turnOrder.map((id) => [id, 0])),
    roundHistory: gameState.roundHistory ?? [],
    turnOrder: gameState.turnOrder,
    joiningNextRound: gameState.nextRoundSeats?.includes(recipientUserId) || undefined,
    trick: gameState.currentTrick,
    playedCards: gameState.playedCards,
    playerHandSizes: Object.fromEntries(
      Object.entries(gameState.playerHands).map(([playerId, hand]) => [playerId, hand.length])
    ),
    scores: gameState.scores,
    playerBets: gameState.playerBets,
    queuedBet: gameState.phase === GameState.Betting ? gameState.queuedBets?.[recipientUserId] : undefined,
    playerHand: gameState.playerHands[recipientUserId] ?? [],
  };
}

export function buildCardPlayedMessage(
  roomId: string,
  gameState: RoomGameState,
  playedCard: PlayedCard,
  trick = gameState.currentTrick
): CardPlayedMessage {
  return {
    type: MessageType.CardPlayed,
    userId: playedCard.userId,
    roomId,
    id: `${roomId}:${Date.now()}`,
    timestamp: playedCard.timestamp,
    card: playedCard.card,
    activePlayerId: gameState.activePlayerId,
    trick,
    remainingHandCount: gameState.playerHands[playedCard.userId]?.length ?? 0,
  };
}

export function buildTrickResolvedMessage(
  roomId: string,
  completedTrick: PlayedCard[],
  winnerId: string,
  roundTricksWon: Record<string, number>
): TrickResolvedMessage {
  return {
    type: MessageType.TrickResolved,
    userId: 'server',
    roomId,
    id: `${roomId}:${Date.now()}`,
    timestamp: Date.now(),
    completedTrick,
    winnerId,
    activePlayerId: winnerId,
    roundTricksWon,
  };
}

export function buildBetPlacedMessage(
  roomId: string,
  userId: string,
  bet: number,
  playerBets: Record<string, number | null>,
  allBetsPlaced: boolean,
  activePlayerId: string | null
): BetPlacedMessage {
  return {
    type: MessageType.BetPlaced,
    userId,
    roomId,
    id: `${roomId}:${Date.now()}`,
    timestamp: Date.now(),
    bet,
    playerBets,
    allBetsPlaced,
    activePlayerId,
  };
}
