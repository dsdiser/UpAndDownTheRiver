import { allPlayingCards } from '../../client/types/cards';
import { GameState } from '../../client/types/gameState';
import type { CardFace, PlayedCard, RoundScoreRecord } from '../../types/messages';
import { maxHandSizeForPlayers, maxRoundsForPlayers } from '../../types/game-limits';
import { dealCardsFromPile, seededShuffle } from './cards';

export type RoomGameState = {
  phase: GameState;
  seed: number;
  roundNumber: number;
  roundCount?: number;
  handSize: number;
  roundDirection: 'up' | 'down';
  maxHandSize: number;
  trumpCard: CardFace | null;
  sortedDeck: CardFace[];
  shuffledDeck: CardFace[];
  drawPile: CardFace[];
  playerHands: Record<string, CardFace[]>;
  playedCards: PlayedCard[];
  currentTrick: PlayedCard[];
  turnOrder: string[];
  activePlayerId: string | null;
  roundStartingPlayerId: string | null;
  roundTricksWon: Record<string, number>;
  roundHistory: RoundScoreRecord[];
  scores: Record<string, number>;
  playerBets: Record<string, number | null>;
  lastUpdated: number;
};

export function buildInitialGameState(
  _roomId: string,
  seed: number,
  members: Array<{ id: string; avatar?: string }>,
  requestedRoundCount?: number
): RoomGameState {
  const cardDeck = allPlayingCards.map((card) => card.face);
  const shuffledDeck = seededShuffle(cardDeck, seed);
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
    seed,
    roundNumber: 1,
    roundCount,
    handSize,
    roundDirection: 'up',
    maxHandSize,
    trumpCard,
    sortedDeck: cardDeck,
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

    if (newPlayers.length > 0) {
      // Keep existing players in their current order, append new players
      updatedTurnOrder = [
        ...gameState.turnOrder.filter((id) => currentMemberIds.has(id)),
        ...newPlayers.map((p) => p.id),
      ];
    }
  }

  const maxHandSize = Math.min(
    gameState.maxHandSize,
    maxHandSizeForPlayers(updatedTurnOrder.length, gameState.sortedDeck.length)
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

  // Each round gets a fresh shuffled deck. Mix the round number into the game
  // seed so each round has a reproducible, different shuffle.
  const roundSeed = (gameState.seed ^ Math.imul(nextRoundNumber, 0x9e3779b9)) >>> 0;
  const shuffledDeck = seededShuffle(gameState.sortedDeck, roundSeed);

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

  const previousStarterIndex = Math.max(
    0,
    updatedTurnOrder.indexOf(gameState.roundStartingPlayerId ?? gameState.turnOrder[0])
  );
  const nextRoundStartingPlayerId = updatedTurnOrder.length > 0
    ? updatedTurnOrder[(previousStarterIndex + 1) % updatedTurnOrder.length]
    : null;

  // Initialize scores for new players
  const newScores = { ...gameState.scores };
  for (const playerId of updatedTurnOrder) {
    if (!(playerId in newScores)) {
      newScores[playerId] = 0;
    }
  }

  return {
    ...gameState,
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
    lastUpdated: Date.now(),
  };
}
