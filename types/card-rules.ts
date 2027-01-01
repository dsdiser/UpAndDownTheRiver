import type { CardFace, PlayedCard } from './messages';

export const cardSuits = ['clubs', 'diamonds', 'hearts', 'spades'] as const;
export const cardRanks = ['02', '03', '04', '05', '06', '07', '08', '09', '10', 'J', 'Q', 'K', 'A'] as const;
export type CardSuit = typeof cardSuits[number];
export type CardRank = typeof cardRanks[number];

export function cardSuit(card: CardFace) {
  return card.split('_')[0];
}

export function cardRank(card: CardFace) {
  return cardRanks.indexOf(card.split('_')[1] as CardRank);
}

export function trickCardStrength(card: CardFace, leadSuit: string, trumpSuit: string | null) {
  const suit = cardSuit(card);
  const priority = suit === trumpSuit ? 2 : suit === leadSuit ? 1 : 0;
  return priority * (cardRanks.length + 1) + cardRank(card);
}

export function requiredSuit(hand: CardFace[], trick: PlayedCard[]) {
  if (!trick.length) return null;
  const lead = cardSuit(trick[0].card);
  return hand.some(card => cardSuit(card) === lead) ? lead : null;
}
