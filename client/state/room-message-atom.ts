import { atom } from 'jotai';
import { MessageType, type IncomingMessage } from '../../types/messages';
import { GameState } from '../types/gameState';
import { applyHandMessage, applyHandSizeMessage } from '../hooks/websocket-hand-state';
import { gameStateAtom } from './gameStateAtom';
import { lobbyRoundCountAtom, roomMembersAtom, userAtom } from './userAtoms';
import {
  activePlayerIdAtom,
  playerHandAtom,
  playerHandSizesAtom,
  currentTrickAtom,
  scoresAtom,
  roundTricksWonAtom,
  roundHistoryAtom,
  gameRoundAtom,
  trumpCardAtom,
  playerBetsAtom,
  queuedBetAtom,
  currentUserBetAtom,
  handSizeAtom,
  joiningNextRoundAtom, reconnectUntilAtom, seatOrderAtom, resultsQueueAtom, roundAnnouncementAtom,
} from './gameAtoms';

export const applyRoomMessageAtom = atom(null, (get, set, parsedMessage: IncomingMessage) => {
  const userId = get(userAtom)?.id;
  switch (parsedMessage.type) {
    case MessageType.ReturnToLobby:
    case MessageType.Joined:
      set(resultsQueueAtom, []);
      set(roundAnnouncementAtom, null);
      if (parsedMessage.type === MessageType.ReturnToLobby || !parsedMessage.hasGame) {
        set(reconnectUntilAtom, {});
        set(gameStateAtom, GameState.WaitingForPlayers);
        set(seatOrderAtom, []);
        set(joiningNextRoundAtom, false);
        set(activePlayerIdAtom, null);
        set(playerHandAtom, []);
        set(playerHandSizesAtom, {});
        set(currentTrickAtom, []);
        set(scoresAtom, {});
        set(roundTricksWonAtom, {});
        set(roundHistoryAtom, []);
        set(gameRoundAtom, null);
        set(trumpCardAtom, null);
        set(playerBetsAtom, {});
        set(queuedBetAtom, null);
        set(currentUserBetAtom, 0);
        set(handSizeAtom, 0);
      }
      break;
    case MessageType.Presence:
      set(reconnectUntilAtom, parsedMessage.reconnectUntil ?? {});
      set(roomMembersAtom, parsedMessage.members);
      set(lobbyRoundCountAtom, parsedMessage.roundCount);
      break;
    case MessageType.LobbyRoundCount:
      set(lobbyRoundCountAtom, parsedMessage.roundCount);
      break;
    case MessageType.NextRoundSeat:
      if (get(gameRoundAtom)?.number === parsedMessage.roundNumber) {
        set(joiningNextRoundAtom, parsedMessage.join);
      }
      break;
    case MessageType.GameRoundCount:
      set(gameRoundAtom, (round) => round && { ...round, count: parsedMessage.roundCount });
      break;
    case MessageType.GameStart:
      set(gameStateAtom, GameState.Betting);
      break;
    case MessageType.GameStateSync:
      const syncMessage = parsedMessage;
      const lastRound = syncMessage.roundHistory.at(-1);
      if (!lastRound && syncMessage.phase === GameState.Betting) {
        set(resultsQueueAtom, []);
        set(roundAnnouncementAtom, null);
      } else if (lastRound && lastRound.roundNumber > (get(roundHistoryAtom).at(-1)?.roundNumber ?? 0)
          && syncMessage.phase === GameState.Betting && get(gameRoundAtom)?.number === lastRound.roundNumber) {
        set(roundAnnouncementAtom, syncMessage.roundNumber);
      }
      set(seatOrderAtom, syncMessage.turnOrder);
      set(joiningNextRoundAtom, !!syncMessage.joiningNextRound);
      set(gameStateAtom, syncMessage.phase);
      set(gameRoundAtom, { number: syncMessage.roundNumber, count: syncMessage.roundCount });
      set(activePlayerIdAtom, syncMessage.activePlayerId);
      set(playerHandSizesAtom, syncMessage.playerHandSizes);
      set(currentTrickAtom, syncMessage.trick);
      set(scoresAtom, syncMessage.scores);
      set(roundTricksWonAtom, syncMessage.roundTricksWon);
      set(roundHistoryAtom, syncMessage.roundHistory);
      set(trumpCardAtom, syncMessage.trumpCard);
      set(handSizeAtom, syncMessage.handSize);
      set(queuedBetAtom, syncMessage.queuedBet ?? null);
      if (syncMessage.playerBets) {
        set(playerBetsAtom, syncMessage.playerBets);
        set(currentUserBetAtom, syncMessage.queuedBet ?? syncMessage.playerBets[userId ?? ''] ?? 0);
      }
      set(playerHandAtom, (prev) => applyHandMessage(prev, userId, syncMessage));
      break;
    case MessageType.CardPlayed:
      const playedMessage = parsedMessage;
      set(currentTrickAtom, previous => playedMessage.trick ?? [...previous, {
        userId: playedMessage.userId, card: playedMessage.card, timestamp: playedMessage.timestamp ?? Date.now(),
      }]);
      set(playerHandSizesAtom, (prev) => applyHandSizeMessage(prev, playedMessage));
      if (playedMessage.activePlayerId !== null) {
        set(activePlayerIdAtom, playedMessage.activePlayerId);
      }
      set(playerHandAtom, (prev) => applyHandMessage(prev, userId, playedMessage));
      break;
    case MessageType.TrickResolved:
      const resolvedMessage = parsedMessage;
      set(currentTrickAtom, []);
      set(resultsQueueAtom, [...get(resultsQueueAtom), {
        hand: get(playerHandAtom),
        round: get(gameRoundAtom)?.number ?? 0,
        cards: resolvedMessage.completedTrick,
        winner: resolvedMessage.winnerId,
        trump: get(trumpCardAtom),
        order: get(seatOrderAtom),
        sizes: get(playerHandSizesAtom),
        bets: get(playerBetsAtom),
        won: resolvedMessage.roundTricksWon,
      }]);
      set(roundTricksWonAtom, resolvedMessage.roundTricksWon);
      set(activePlayerIdAtom, resolvedMessage.activePlayerId);
      break;
    case MessageType.BetQueued:
      if (parsedMessage.userId === userId && get(gameStateAtom) === GameState.Betting) {
        set(queuedBetAtom, parsedMessage.bet);
        set(currentUserBetAtom, parsedMessage.bet);
      }
      break;
    case MessageType.BetPlaced:
      const betMessage = parsedMessage;
      set(playerBetsAtom, previous => betMessage.playerBets ?? {
        ...previous, [betMessage.userId]: betMessage.bet,
      });
      if (betMessage.activePlayerId !== undefined) {
        set(activePlayerIdAtom, betMessage.activePlayerId);
      }
      if (betMessage.userId === userId) {
        set(queuedBetAtom, null);
        set(currentUserBetAtom, betMessage.bet);
      }
      // If all bets are placed, transition to playing phase
      if (betMessage.allBetsPlaced) {
        set(gameStateAtom, GameState.PlayingTricks);
        set(currentUserBetAtom, null);
      }
      break;
    case MessageType.TurnUpdate:
      const turnMessage = parsedMessage;
      set(activePlayerIdAtom, turnMessage.userId);
      set(currentTrickAtom, turnMessage.trick);
      break;
  }
});
