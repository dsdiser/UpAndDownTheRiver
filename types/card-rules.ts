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

// Follow the lead first, then trump if possible. Otherwise any held card is legal.
export function requiredSuit(hand: CardFace[], trick: PlayedCard[], trump: CardFace | null) {
  if (!trick.length) return null;
  const holds = (suit: string) => hand.some(card => cardSuit(card) === suit);
  const lead = cardSuit(trick[0].card);
  if (holds(lead)) return { suit: lead, reason: 'Must follow suit' };
  if (trump && holds(cardSuit(trump))) return { suit: cardSuit(trump), reason: 'Must play trump' };
  return null;
}
