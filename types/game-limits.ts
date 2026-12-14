export const MAX_PLAYERS = 8;
export const DEFAULT_ROUND_COUNT = 5;
export const ROOM_FULL_CLOSE_CODE = 4004;

export function maxHandSizeForPlayers(playerCount: number, deckSize = 52): number {
  // Reserve one card for trump and retain the existing ten-card peak.
  return Math.min(10, Math.floor((deckSize - 1) / Math.max(1, playerCount)));
}

export function maxRoundsForPlayers(playerCount: number, deckSize = 52): number {
  return 2 * maxHandSizeForPlayers(playerCount, deckSize) - 1;
}

export function roundCountBounds(connectedIds: string[], currentRound = 1, seatedIds: string[] = []) {
  const playerCount = new Set([...connectedIds, ...seatedIds]).size;
  return { min: currentRound, max: Math.max(currentRound, maxRoundsForPlayers(playerCount)) };
}
