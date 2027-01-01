import { allPlayingCards } from '../../client/types/cards';
import { GameState } from '../../client/types/gameState';
import type { CardFace, PlayedCard, RoundScoreRecord } from '../../types/messages';
import { maxHandSizeForPlayers, maxRoundsForPlayers } from '../../types/game-limits';
import { dealCardsFromPile, shuffleDeck } from './cards';

const cardDeck = allPlayingCards.map(card => card.face);

export type RoomGameState = {
  phase: GameState;
  roundNumber: number;
  roundCount?: number;
  handSize: number;
  roundDirection: 'up' | 'down';
  maxHandSize: number;
  trumpCard: CardFace | null;
  // Deal diagnostics are available in memory only. Every new round uses a fresh deck.
  shuffledDeck?: CardFace[];
  drawPile?: CardFace[];
  playerHands: Record<string, CardFace[]>;
  playedCards: PlayedCard[];
  currentTrick: PlayedCard[];
  turnOrder: string[];
  nextRoundSeats?: string[];
  activePlayerId: string | null;
  roundStartingPlayerId: string | null;
  roundTricksWon: Record<string, number>;
  roundHistory: RoundScoreRecord[];
  scores: Record<string, number>;
  playerBets: Record<string, number | null>;
  queuedBets?: Record<string, number>;
  lastUpdated: number;
};

export function remainingBettingOrder(game: RoomGameState): string[] {
  const { turnOrder, roundStartingPlayerId, playerBets } = game;
  const start = Math.max(0, turnOrder.indexOf(roundStartingPlayerId ?? ''));
  return [...turnOrder.slice(start), ...turnOrder.slice(0, start)]
    .filter(id => playerBets[id] == null);
}

export function buildInitialGameState(
  members: Array<{ id: string; avatar?: string }>,
  requestedRoundCount?: number
): RoomGameState {
  const shuffledDeck = shuffleDeck(cardDeck);
  const turnOrder = members.map((member) => member.id);
  const roundCount = requestedRoundCount === undefined
    ? undefined
    : Math.min(requestedRoundCount, maxRoundsForPlayers(turnOrder.length, cardDeck.length));
  const maxHandSize = roundCount === undefined
    ? maxHandSizeForPlayers(turnOrder.length, cardDeck.length)
    : Math.ceil(roundCount / 2);
  const handSize = 1;

  // Deal initial cards
  const { playerHands, drawPile, trumpCard } = dealCardsFromPile(shuffledDeck, turnOrder, handSize);

  // Initialize playerBets with all players having null (not yet placed)
  const playerBets: Record<string, number | null> = {};
  for (const playerId of turnOrder) {
    playerBets[playerId] = null;
  }

  return {
    phase: GameState.Betting,
    roundNumber: 1,
    roundCount,
    handSize,
    roundDirection: 'up',
    maxHandSize,
    trumpCard,
    shuffledDeck,
    drawPile,
    playerHands,
    playedCards: [],
    currentTrick: [],
    turnOrder,
    activePlayerId: turnOrder.length > 0 ? turnOrder[0] : null,
    roundStartingPlayerId: turnOrder.length > 0 ? turnOrder[0] : null,
    roundTricksWon: Object.fromEntries(turnOrder.map((id) => [id, 0])),
    roundHistory: [],
    scores: turnOrder.reduce<Record<string, number>>((acc, id) => {
      acc[id] = 0;
      return acc;
    }, {}),
    playerBets,
    lastUpdated: Date.now(),
  };
}

/**
 * Check if a round is complete (all players have played all their cards)
 */
export function isRoundComplete(gameState: RoomGameState): boolean {
  return Object.values(gameState.playerHands).every((hand) => hand.length === 0);
}

/**
 * Deal cards for the next round, automatically handling direction changes.
 * - If going UP and hand size < max: increase hand size
 * - If going UP and hand size == max: switch to DOWN, decrease hand size
 * - If going DOWN and hand size > 1: decrease hand size
 * - If going DOWN and hand size == 1: game ends (returns null)
 *
 * Also updates turnOrder to include any new players who joined mid-game.
 */
export function dealCardsForRound(
  gameState: RoomGameState,
  currentMembers?: Array<{ id: string; avatar?: string }>
): RoomGameState | null {
  const nextRoundNumber = gameState.roundNumber + 1;
  if (gameState.roundCount !== undefined && nextRoundNumber > gameState.roundCount) return null;

  let newHandSize = gameState.handSize;
  let newDirection = gameState.roundDirection;

  // Update turnOrder to include any new players who joined mid-game
  let updatedTurnOrder = gameState.turnOrder;
  if (currentMembers) {
    const currentMemberIds = new Set(currentMembers.map((m) => m.id));
    const newPlayers = currentMembers.filter((m) => !gameState.turnOrder.includes(m.id));

    updatedTurnOrder = [
      ...gameState.turnOrder.filter((id) => currentMemberIds.has(id)),
      ...newPlayers.map((p) => p.id),
    ];
    if (!updatedTurnOrder.length) return null;
  }

  const maxHandSize = Math.min(
    gameState.maxHandSize,
    maxHandSizeForPlayers(updatedTurnOrder.length, cardDeck.length)
  );
  if (gameState.roundCount !== undefined) {
    // Even-length games play the peak hand size twice.
    const roundsRemaining = gameState.roundCount - gameState.roundNumber;
    newHandSize = Math.min(nextRoundNumber, roundsRemaining, maxHandSize);
    newDirection = nextRoundNumber > roundsRemaining ? 'down' : 'up';
  } else if (gameState.roundDirection === 'up') {
    if (gameState.handSize < maxHandSize) {
      newHandSize = gameState.handSize + 1;
    } else {
      // Reached max, switch to going down
      newDirection = 'down';
      newHandSize = maxHandSize - 1;
    }
  } else {
    // roundDirection === 'down'
    if (gameState.handSize > 1) {
      newHandSize = gameState.handSize - 1;
    } else {
      // Hand size is 1 and going down - game is complete
      return null;
    }
  }
  if (newHandSize < 1) return null;
  newHandSize = Math.min(newHandSize, maxHandSize);

  const shuffledDeck = shuffleDeck(cardDeck);

  const {
    playerHands: newPlayerHands,
    drawPile: newDrawPile,
    trumpCard: newTrumpCard,
  } = dealCardsFromPile(shuffledDeck, updatedTurnOrder, newHandSize);

  // Reset bets for new round and initialize new players
  const newPlayerBets: Record<string, number | null> = {};
  const newRoundTricksWon: Record<string, number> = {};
  for (const playerId of updatedTurnOrder) {
    newPlayerBets[playerId] = null;
    newRoundTricksWon[playerId] = 0;
  }

  // Rotate in the old order, skipping seats that left between rounds.
  const previous = gameState.turnOrder.indexOf(gameState.roundStartingPlayerId ?? '');
  const rotation = [...gameState.turnOrder, ...updatedTurnOrder.filter(id => !gameState.turnOrder.includes(id))];
  const nextRoundStartingPlayerId = [...rotation.slice(previous + 1), ...rotation.slice(0, previous + 1)]
    .find(id => updatedTurnOrder.includes(id)) ?? updatedTurnOrder[0];

  // Initialize scores for new players
  const newScores = { ...gameState.scores };
  for (const playerId of updatedTurnOrder) {
    if (!(playerId in newScores)) {
      newScores[playerId] = 0;
    }
  }

  return {
    ...gameState,
    nextRoundSeats: undefined,
    phase: GameState.Betting,
    roundNumber: nextRoundNumber,
    maxHandSize,
    handSize: newHandSize,
    roundDirection: newDirection,
    trumpCard: newTrumpCard,
    shuffledDeck,
    drawPile: newDrawPile,
    playerHands: newPlayerHands,
    playedCards: [], // Clear played cards for new round
    currentTrick: [], // Clear current trick
    turnOrder: updatedTurnOrder, // Update turnOrder to include new players
    activePlayerId: nextRoundStartingPlayerId,
    roundStartingPlayerId: nextRoundStartingPlayerId,
    roundTricksWon: newRoundTricksWon,
    scores: newScores,
    playerBets: newPlayerBets,
    queuedBets: undefined,
    lastUpdated: Date.now(),
  };
}
