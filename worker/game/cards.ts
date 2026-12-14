import { MersenneTwister19937, shuffle } from 'random-js';
import type { CardFace } from '../../types/messages';

export function seededShuffle<T>(items: T[], seed: number): T[] {
  const engine = MersenneTwister19937.seed(seed);
  return shuffle(engine, [...items]);
}

/**
 * Deal cards from a pile to players and determine trump card.
 * Returns player hands, remaining draw pile (excluding trump), and trump card.
 */
export function dealCardsFromPile(
  cardPile: CardFace[],
  playerIds: string[],
  handSize: number
): {
  playerHands: Record<string, CardFace[]>;
  drawPile: CardFace[];
  trumpCard: CardFace | null;
} {
  const playerHands: Record<string, CardFace[]> = {};
  let cardIndex = 0;

  // Deal cards to each player
  for (const playerId of playerIds) {
    const cardsForPlayer: CardFace[] = [];
    for (let i = 0; i < handSize; i++) {
      if (cardIndex < cardPile.length) {
        cardsForPlayer.push(cardPile[cardIndex]);
        cardIndex++;
      }
    }
    playerHands[playerId] = cardsForPlayer;
  }

  // Remaining cards become the draw pile
  const remainingPile = cardPile.slice(cardIndex);
  const trumpCard = remainingPile.length > 0 ? remainingPile[0] : null;
  const drawPile = trumpCard ? remainingPile.slice(1) : remainingPile;

  return { playerHands, drawPile, trumpCard };
}
