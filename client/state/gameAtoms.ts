import { atom } from 'jotai';
import { userAtom } from './userAtoms';
import type { CardFace, PlayedCard, RoundScoreRecord } from '../../types/messages';

export const activePlayerIdAtom = atom<string | null>(null);
export const playerHandAtom = atom<CardFace[]>([]);
export const playerHandSizesAtom = atom<Record<string, number>>({});
export const currentTrickAtom = atom<PlayedCard[]>([]);
export const scoresAtom = atom<Record<string, number>>({});
export const roundTricksWonAtom = atom<Record<string, number>>({});
export const roundHistoryAtom = atom<RoundScoreRecord[]>([]);
export const gameRoundAtom = atom<{ number: number; count?: number } | null>(null);
export const trumpCardAtom = atom<CardFace | null>(null);
export const playerBetsAtom = atom<Record<string, number | null>>({});
export const queuedBetAtom = atom<number | null>(null);
export const currentUserBetAtom = atom<number | null>(0);
export const handSizeAtom = atom<number>(0);

export const seatOrderAtom = atom<string[]>([]);
export const joiningNextRoundAtom = atom(false);
export const spectatingAtom = atom(get => {
  const seats = get(seatOrderAtom);
  return seats.length > 0 && !seats.includes(get(userAtom)?.id ?? '');
});
export const reconnectUntilAtom = atom<Record<string, number>>({});
// Server state advances immediately. Only completed tricks wait for presentation.
type TrickResult = {
  hand: CardFace[];
  round: number;
  cards: PlayedCard[];
  winner: string;
  trump: string | null;
  order: string[];
  sizes: Record<string, number>;
  bets: Record<string, number | null>;
  won: Record<string, number>;
};
export const resultsQueueAtom = atom<TrickResult[]>([]);
export const trickResultAtom = atom(get => get(resultsQueueAtom).at(0) ?? null);
export const finishResultAtom = atom(null, (get, set, result: TrickResult) => {
  if (get(trickResultAtom) === result) set(resultsQueueAtom, get(resultsQueueAtom).slice(1));
});
export const roundAnnouncementAtom = atom<number | null>(null);
