import { atom } from 'jotai';
import type { CardFace, PlayedCard, RoundScoreRecord } from '../../types/messages';

export const activePlayerIdAtom = atom<string | null>(null);
export const playerHandAtom = atom<CardFace[]>([]);
export const playerHandSizesAtom = atom<Record<string, number>>({});
export const playedCardsAtom = atom<PlayedCard[]>([]);
export const currentTrickAtom = atom<PlayedCard[]>([]);
export const lastPlayedCardAtom = atom<PlayedCard | null>(null);
export const scoresAtom = atom<Record<string, number>>({});
export const roundTricksWonAtom = atom<Record<string, number>>({});
export const roundHistoryAtom = atom<RoundScoreRecord[]>([]);
export const gameRoundAtom = atom<{ number: number; count?: number } | null>(null);
export const trumpCardAtom = atom<CardFace | null>(null);
export const playerBetsAtom = atom<Record<string, number | null>>({});
export const currentUserBetAtom = atom<number | null>(0);
export const handSizeAtom = atom<number>(0);

export const seatOrderAtom = atom<string[]>([]);
export const reconnectUntilAtom = atom<Record<string, number>>({});
export const trickResultAtom = atom<{
  cards: PlayedCard[];
  winner: string;
  trump: string | null;
  round: number;
  order: string[];
} | null>(null);
export const roundAnnouncementAtom = atom<number | null>(null);
