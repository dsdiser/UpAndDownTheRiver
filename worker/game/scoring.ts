import type { RoundScoreRecord } from '../../types/messages';
import type { RoomGameState } from './state';

export function scoreCompletedRound(gameState: RoomGameState): RoundScoreRecord {
  const playerScores: RoundScoreRecord['playerScores'] = {};
  for (const playerId of gameState.turnOrder) {
    const tricksWon = gameState.roundTricksWon[playerId] ?? 0;
    const bet = gameState.playerBets[playerId];
    if (bet === null || bet === undefined) {
      throw new Error(`Cannot score round ${gameState.roundNumber}: ${playerId} has no bet`);
    }
    const trickPoints = tricksWon;
    const exactBetBonus = tricksWon === bet ? 10 : 0;
    const roundPoints = trickPoints + exactBetBonus;
    const cumulativeScore = (gameState.scores[playerId] ?? 0) + roundPoints;
    playerScores[playerId] = {
      bet,
      tricksWon,
      trickPoints,
      exactBetBonus,
      roundPoints,
      cumulativeScore,
    };
  }
  return { roundNumber: gameState.roundNumber, playerScores };
}

export function applyRoundScore(gameState: RoomGameState): RoundScoreRecord {
  const result = scoreCompletedRound(gameState);
  gameState.scores = { ...gameState.scores };
  for (const [playerId, score] of Object.entries(result.playerScores)) {
    gameState.scores[playerId] = score.cumulativeScore;
  }
  gameState.roundHistory = [...(gameState.roundHistory ?? []), result];
  return result;
}
