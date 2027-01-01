import type { CardFace, PlayedCard } from '../../types/messages';
import type { RoomGameState } from './state';
import { cardSuit, requiredSuit, trickCardStrength } from '../../types/card-rules';

export function isLegalCardPlay(
  hand: CardFace[],
  currentTrick: PlayedCard[],
  card: CardFace
): boolean {
  if (!hand.includes(card)) return false;
  const required = requiredSuit(hand, currentTrick);
  return !required || cardSuit(card) === required;
}

export function resolveTrickWinner(
  trick: PlayedCard[],
  trumpCard: CardFace | null
): PlayedCard | null {
  if (trick.length === 0) return null;
  const ledSuit = cardSuit(trick[0].card);
  const trumpSuit = trumpCard ? cardSuit(trumpCard) : null;
  const strength = ({ card }: PlayedCard) => trickCardStrength(card, ledSuit, trumpSuit);
  return trick.reduce((winner, candidate) => strength(candidate) > strength(winner) ? candidate : winner);
}

export function playCard(gameState: RoomGameState, userId: string, card: CardFace, timestamp: number) {
  if (gameState.activePlayerId !== userId) return null;
  const hand = gameState.playerHands[userId] || [];
  if (!isLegalCardPlay(hand, gameState.currentTrick, card)) {
    console.warn(`Rejected illegal card play from ${userId}`);
    return null;
  }

  const cardIndex = hand.indexOf(card);
  const playedCard = { userId, card, timestamp };
  gameState.playerHands[userId] = [...hand.slice(0, cardIndex), ...hand.slice(cardIndex + 1)];
  const trick = [...gameState.currentTrick, playedCard];
  gameState.playedCards = [...gameState.playedCards, playedCard];

  let trickWinnerId: string | null = null;
  if (trick.length === gameState.turnOrder.length) {
    const winner = resolveTrickWinner(trick, gameState.trumpCard);
    if (!winner) return null;
    trickWinnerId = winner.userId;
    gameState.roundTricksWon[trickWinnerId] = (gameState.roundTricksWon[trickWinnerId] ?? 0) + 1;
    gameState.currentTrick = [];
    gameState.activePlayerId = trickWinnerId;
  } else {
    gameState.currentTrick = trick;
    const currentIndex = gameState.turnOrder.indexOf(userId);
    const nextIndex = (currentIndex + 1) % gameState.turnOrder.length;
    gameState.activePlayerId = gameState.turnOrder[nextIndex];
  }

  return { playedCard, trick, trickWinnerId };
}
