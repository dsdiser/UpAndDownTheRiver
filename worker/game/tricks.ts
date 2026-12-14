import type { CardFace, PlayedCard } from '../../types/messages';
import type { RoomGameState } from './state';

const rankOrder = ['02', '03', '04', '05', '06', '07', '08', '09', '10', 'J', 'Q', 'K', 'A'];

function cardSuit(card: string): string {
  return card.split('_')[0];
}

function cardRank(card: string): number {
  return rankOrder.indexOf(card.split('_')[1]);
}

export function isLegalCardPlay(
  hand: CardFace[],
  currentTrick: PlayedCard[],
  card: CardFace,
  trumpCard: CardFace | null
): boolean {
  if (!hand.includes(card)) return false;
  if (currentTrick.length === 0) return true;

  const ledSuit = cardSuit(currentTrick[0].card);
  const playedSuit = cardSuit(card);
  const hasLedSuit = hand.some((heldCard) => cardSuit(heldCard) === ledSuit);
  if (hasLedSuit) return playedSuit === ledSuit;

  if (!trumpCard) return true;
  const trumpSuit = cardSuit(trumpCard);
  const hasTrump = hand.some((heldCard) => cardSuit(heldCard) === trumpSuit);
  return !hasTrump || playedSuit === trumpSuit;
}

export function resolveTrickWinner(
  trick: PlayedCard[],
  trumpCard: CardFace | null
): PlayedCard | null {
  if (trick.length === 0) return null;
  const ledSuit = cardSuit(trick[0].card);
  const trumpSuit = trumpCard ? cardSuit(trumpCard) : null;
  const trumpPlays = trumpSuit ? trick.filter(({ card }) => cardSuit(card) === trumpSuit) : [];
  const winningSuit = trumpPlays.length > 0 ? trumpSuit : ledSuit;
  return trick
    .filter(({ card }) => cardSuit(card) === winningSuit)
    .reduce((winner, candidate) => (cardRank(candidate.card) > cardRank(winner.card) ? candidate : winner));
}

export function playCard(gameState: RoomGameState, userId: string, card: CardFace, timestamp: number) {
  if (gameState.activePlayerId !== userId) return null;
  const hand = gameState.playerHands[userId] || [];
  const cardIndex = hand.indexOf(card);
  if (cardIndex === -1 || !isLegalCardPlay(hand, gameState.currentTrick, card, gameState.trumpCard)) {
    console.warn(`Rejected illegal card play from ${userId}`);
    return null;
  }

  const playedCard: PlayedCard = {
    userId,
    card,
    timestamp,
  };
  gameState.playerHands[userId] = [...hand.slice(0, cardIndex), ...hand.slice(cardIndex + 1)];
  gameState.currentTrick = [...gameState.currentTrick, playedCard];
  gameState.playedCards = [...gameState.playedCards, playedCard];

  const completedTrick = gameState.currentTrick.length === gameState.turnOrder.length;
  let trickWinnerId: string | null = null;
  if (completedTrick) {
    const winner = resolveTrickWinner(gameState.currentTrick, gameState.trumpCard);
    if (!winner) return null;
    trickWinnerId = winner.userId;
    gameState.roundTricksWon[trickWinnerId] = (gameState.roundTricksWon[trickWinnerId] ?? 0) + 1;
    gameState.currentTrick = [];
    gameState.activePlayerId = trickWinnerId;
  } else {
    const currentIndex = gameState.turnOrder.indexOf(userId);
    const nextIndex = (currentIndex + 1) % gameState.turnOrder.length;
    gameState.activePlayerId = gameState.turnOrder[nextIndex];
  }

  const trick = completedTrick
    ? gameState.playedCards.slice(-gameState.turnOrder.length)
    : gameState.currentTrick;
  return { playedCard, trick, trickWinnerId };
}
