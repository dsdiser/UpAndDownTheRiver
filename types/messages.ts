import type { GameState } from '../client/types/gameState';

export enum MessageType {
  Join = 'join',
  GameStart = 'game:start',
  ReturnToLobby = 'lobby:return',
  GameStateSync = 'game:state:sync',
  BetPlaced = 'bet:placed',
  BetQueued = 'bet:queued',
  BettingComplete = 'betting:complete',
  CardPlayRequest = 'card:play:request',
  CardPlayed = 'card:played',
  TrickResolved = 'trick:resolved',
  TurnUpdate = 'game:turn:update',
  GameEnd = 'game:end',
  EndStalledGame = 'game:end-stalled',
  NextRoundSeat = 'game:next-round-seat',
  Joined = 'room:joined',
  Presence = 'presence',
  LobbyRoundCount = 'lobby:round-count',
  GameRoundCount = 'game:round-count',
}

export type CardFace = string;

export type RemoteMember = {
  id: string;
  avatar?: string;
};

export interface BaseMessage {
  type: MessageType;
  userId: string;
  roomId: string;
  timestamp?: number;
  id: string;
}

export type JoinCredential = { kind: 'guest'; secret: string } | { kind: 'discord'; token: string };

export interface JoinMessage extends BaseMessage {
  type: MessageType.Join;
  avatar?: string | null;
  credential?: JoinCredential;
  deltas?: boolean;
  roomMembers?: string[];
}

export interface GameStartMessage extends BaseMessage {
  type: MessageType.GameStart;
}

export interface PresenceMessage extends BaseMessage {
  type: MessageType.Presence;
  members: Array<RemoteMember>;
  reconnectUntil?: Record<string, number>;
  roundCount: number;
}

export interface LobbyRoundCountMessage extends BaseMessage {
  type: MessageType.LobbyRoundCount;
  roundCount: number;
}

export interface GameEndMessage extends BaseMessage {
  type: MessageType.GameEnd;
  payload: {
    result: string;
  };
}

export type PlayedCard = {
  userId: string;
  card: CardFace;
  timestamp: number;
};

export type PlayerRoundScore = {
  bet: number;
  tricksWon: number;
  trickPoints: number;
  exactBetBonus: number;
  roundPoints: number;
  cumulativeScore: number;
};

export type RoundScoreRecord = {
  roundNumber: number;
  playerScores: Record<string, PlayerRoundScore>;
};

export interface GameStateSyncMessage extends BaseMessage {
  type: MessageType.GameStateSync;
  phase: GameState;
  roundNumber: number;
  roundCount?: number;
  handSize: number;
  roundDirection: 'up' | 'down';
  maxHandSize: number;
  trumpCard: CardFace | null;
  activePlayerId: string | null;
  joiningNextRound?: boolean;
  turnOrder: string[];
  trick: PlayedCard[];
  playedCards: PlayedCard[];
  playerHandSizes: Record<string, number>;
  scores: Record<string, number>;
  roundStartingPlayerId: string | null;
  roundTricksWon: Record<string, number>;
  roundHistory: RoundScoreRecord[];
  playerBets?: Record<string, number | null>;
  /** Only the recipient's unrevealed bet. */
  queuedBet?: number;
  /** Only the recipient's hand; never include other players' cards in room broadcasts. */
  playerHand: CardFace[];
}

export interface BetPlacedMessage extends BaseMessage {
  type: MessageType.BetPlaced;
  bet: number;
  playerBets?: Record<string, number | null>;
  allBetsPlaced?: boolean;
  activePlayerId?: string | null;
}

export interface BetQueuedMessage extends BaseMessage {
  type: MessageType.BetQueued;
  bet: number;
}

export interface BettingCompleteMessage extends BaseMessage {
  type: MessageType.BettingComplete;
  playerBets: Record<string, number>;
  activePlayerId: string | null;
}

export interface CardPlayRequestMessage extends BaseMessage {
  type: MessageType.CardPlayRequest;
  card: CardFace;
}

export interface CardPlayedMessage extends BaseMessage {
  type: MessageType.CardPlayed;
  card: CardFace;
  activePlayerId: string | null;
  trick?: PlayedCard[];
  remainingHandCount: number;
}

export interface TrickResolvedMessage extends BaseMessage {
  type: MessageType.TrickResolved;
  completedTrick: PlayedCard[];
  winnerId: string;
  activePlayerId: string;
  roundTricksWon: Record<string, number>;
}

export interface TurnUpdateMessage extends BaseMessage {
  type: MessageType.TurnUpdate;
  turnOrder: string[];
  trick: PlayedCard[];
}

type NextRoundSeat = {
  type: MessageType.NextRoundSeat;
  roundNumber: number;
  join: boolean;
};

export type IncomingMessage =
  | (BaseMessage & NextRoundSeat)
  | JoinMessage
  | (BaseMessage & { type: MessageType.Joined; hasGame: boolean })
  | (BaseMessage & { type: MessageType.ReturnToLobby })
  | GameStartMessage
  | GameStateSyncMessage
  | BetPlacedMessage
  | BetQueuedMessage
  | BettingCompleteMessage
  | CardPlayRequestMessage
  | CardPlayedMessage
  | TrickResolvedMessage
  | TurnUpdateMessage
  | GameEndMessage
  | LobbyRoundCountMessage
  | (BaseMessage & { type: MessageType.GameRoundCount; roundCount: number })
  | PresenceMessage;

export type OutgoingMessage = IncomingMessage | ({ type: string } & Record<string, unknown>);

/**
 * Client-side message types - userId, roomId, timestamp, and id are automatically added by send function
 */
export interface ClientJoinMessage {
  type: MessageType.Join;
  avatar?: string;
  roomMembers?: string[];
}

export interface ClientBetPlacedMessage {
  type: MessageType.BetPlaced;
  bet: number;
}

export interface ClientGameStartMessage {
  type: MessageType.GameStart;
}

export type ClientLobbyRoundCountMessage = Pick<LobbyRoundCountMessage, 'type' | 'roundCount'>;

export interface ClientCardPlayRequestMessage {
  type: MessageType.CardPlayRequest;
  card: CardFace;
}

export type ClientOutgoingMessage =
  | NextRoundSeat
  | ClientJoinMessage
  | { type: MessageType.ReturnToLobby }
  | ClientGameStartMessage
  | ClientLobbyRoundCountMessage
  | ClientBetPlacedMessage
  | ClientCardPlayRequestMessage
  | ({ type: string } & Record<string, unknown>);
