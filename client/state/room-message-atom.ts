import { atom } from 'jotai';
import { MessageType, type IncomingMessage } from '../../types/messages';
import { GameState } from '../types/gameState';
import { applyHandMessage, applyHandSizeMessage } from '../hooks/websocket-hand-state';
import { gameStateAtom } from './gameStateAtom';
import { lobbyRoundCountAtom, roomMembersAtom, userAtom } from './userAtoms';
import { pushIncomingAtom } from './websocketAtoms';
import {
  activePlayerIdAtom,
  playerHandAtom,
  playerHandSizesAtom,
  playedCardsAtom,
  currentTrickAtom,
  lastPlayedCardAtom,
  scoresAtom,
  roundTricksWonAtom,
  roundHistoryAtom,
  gameRoundAtom,
  trumpCardAtom,
  playerBetsAtom,
  currentUserBetAtom,
  handSizeAtom,
  reconnectUntilAtom, seatOrderAtom, trickResultAtom, roundAnnouncementAtom,
} from './gameAtoms';

export const applyRoomMessageAtom = atom(null, (get, set, parsedMessage: IncomingMessage) => {
  const userId = get(userAtom)?.id;
  switch (parsedMessage.type) {
    case MessageType.Joined:
      if (!parsedMessage.hasGame) {
        set(gameStateAtom, GameState.WaitingForPlayers);
        set(seatOrderAtom, []);
        set(trickResultAtom, null);
        set(roundAnnouncementAtom, null);
        set(activePlayerIdAtom, null);
        set(playerHandAtom, []);
        set(playerHandSizesAtom, {});
        set(playedCardsAtom, []);
        set(currentTrickAtom, []);
        set(lastPlayedCardAtom, null);
        set(scoresAtom, {});
        set(roundTricksWonAtom, {});
        set(roundHistoryAtom, []);
        set(gameRoundAtom, null);
        set(trumpCardAtom, null);
        set(playerBetsAtom, {});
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
    case MessageType.GameRoundCount:
      set(gameRoundAtom, (round) => round && { ...round, count: parsedMessage.roundCount });
      break;
    case MessageType.GameStart:
      set(gameStateAtom, GameState.Betting);
      break;
    case MessageType.GameStateSync:
      const syncMessage = parsedMessage;
      const lastRound = syncMessage.roundHistory.at(-1);
      if (!lastRound) {
        set(trickResultAtom, null);
        set(roundAnnouncementAtom, null);
      } else if (lastRound.roundNumber > (get(roundHistoryAtom).at(-1)?.roundNumber ?? 0)
          && syncMessage.phase === GameState.Betting && get(gameRoundAtom)?.number === lastRound.roundNumber) {
        set(roundAnnouncementAtom, syncMessage.roundNumber);
      }
      set(seatOrderAtom, syncMessage.turnOrder);
      set(gameStateAtom, syncMessage.phase);
      set(gameRoundAtom, { number: syncMessage.roundNumber, count: syncMessage.roundCount });
      set(activePlayerIdAtom, syncMessage.activePlayerId);
      set(playerHandSizesAtom, syncMessage.playerHandSizes);
      set(playedCardsAtom, syncMessage.playedCards);
      set(currentTrickAtom, syncMessage.trick);
      set(lastPlayedCardAtom, syncMessage.trick.at(-1) ?? syncMessage.playedCards.at(-1) ?? null);
      set(scoresAtom, syncMessage.scores);
      set(roundTricksWonAtom, syncMessage.roundTricksWon);
      set(roundHistoryAtom, syncMessage.roundHistory);
      set(trumpCardAtom, syncMessage.trumpCard);
      set(handSizeAtom, syncMessage.handSize);
      if (syncMessage.playerBets) {
        set(playerBetsAtom, syncMessage.playerBets);
        set(currentUserBetAtom, syncMessage.playerBets[userId ?? ''] ?? 0);
      }
      set(playerHandAtom, (prev) => applyHandMessage(prev, userId, syncMessage));
      break;
    case MessageType.CardPlayed:
      const playedMessage = parsedMessage;
      set(trickResultAtom, null);
      set(playedCardsAtom, (prev) => [
        ...prev,
        {
          userId: playedMessage.userId,
          card: playedMessage.card,
          timestamp: playedMessage.timestamp ?? Date.now(),
        },
      ]);
      set(currentTrickAtom, playedMessage.trick);
      set(lastPlayedCardAtom, playedMessage.trick.at(-1) ?? null);
      set(playerHandSizesAtom, (prev) => applyHandSizeMessage(prev, playedMessage));
      if (playedMessage.activePlayerId !== null) {
        set(activePlayerIdAtom, playedMessage.activePlayerId);
      }
      set(playerHandAtom, (prev) => applyHandMessage(prev, userId, playedMessage));
      break;
    case MessageType.TrickResolved:
      const resolvedMessage = parsedMessage;
      set(currentTrickAtom, []);
      set(trickResultAtom, {
        cards: resolvedMessage.completedTrick,
        winner: resolvedMessage.winnerId,
        trump: get(trumpCardAtom),
        round: get(gameRoundAtom)?.number ?? 1,
        order: get(seatOrderAtom),
      });
      set(lastPlayedCardAtom, resolvedMessage.completedTrick.at(-1) ?? null);
      set(roundTricksWonAtom, resolvedMessage.roundTricksWon);
      set(activePlayerIdAtom, resolvedMessage.activePlayerId);
      break;
    case MessageType.BetPlaced:
      const betMessage = parsedMessage;
      set(playerBetsAtom, betMessage.playerBets);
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
  set(pushIncomingAtom, parsedMessage);
});
