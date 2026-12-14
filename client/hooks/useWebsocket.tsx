import { useEffect, useRef, useCallback, useState } from 'react';
import { useAtomValue, useStore } from 'jotai';
import { pushIncomingAtom } from '../state/websocketAtoms';
import {
  IncomingMessage,
  OutgoingMessage,
  ClientOutgoingMessage,
  MessageType,
} from '../../types/messages';
import { gameStateAtom } from '../state/gameStateAtom';
import { GameState } from '../types/gameState';
import { hc } from 'hono/client';
import { type appType } from '../../worker/main';
import { joinCredentialAtom, roomMembersAtom, userAtom } from '../state/userAtoms';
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
  trumpCardAtom,
  playerBetsAtom,
  currentUserBetAtom,
  handSizeAtom,
} from '../state/gameAtoms';
import { getProxiedUrl } from '../utils/url-proxy';
import { applyHandMessage, applyHandSizeMessage } from './websocket-hand-state';
import { reconnectSocket } from './reconnect-socket';

function createMessageId() {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

const websocketUrl = getProxiedUrl(window.location.origin);

export function useWebsocket(roomId: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<number>(WebSocket.CLOSED);
  const [connectionError, setConnectionError] = useState<string>();
  const user = useAtomValue(userAtom);
  const credential = useAtomValue(joinCredentialAtom);
  const userId = user?.id;
  const store = useStore();

  const handleMessage = useCallback(
    (parsedMessage: IncomingMessage) => {
      switch (parsedMessage.type) {
        case MessageType.Joined:
          if (!parsedMessage.hasGame) {
            store.set(gameStateAtom, GameState.WaitingForPlayers);
            store.set(activePlayerIdAtom, null);
            store.set(playerHandAtom, []);
            store.set(playerHandSizesAtom, {});
            store.set(playedCardsAtom, []);
            store.set(currentTrickAtom, []);
            store.set(lastPlayedCardAtom, null);
            store.set(scoresAtom, {});
            store.set(roundTricksWonAtom, {});
            store.set(roundHistoryAtom, []);
            store.set(trumpCardAtom, null);
            store.set(playerBetsAtom, {});
            store.set(currentUserBetAtom, 0);
            store.set(handSizeAtom, 0);
          }
          setConnectionStatus(WebSocket.OPEN);
          break;
        case MessageType.Presence:
          store.set(roomMembersAtom, parsedMessage.members);
          break;
        case MessageType.GameStart:
          store.set(gameStateAtom, GameState.Betting);
          break;
        case MessageType.GameStateSync:
          const syncMessage = parsedMessage;
          store.set(gameStateAtom, syncMessage.phase);
          store.set(activePlayerIdAtom, syncMessage.activePlayerId);
          store.set(playerHandSizesAtom, syncMessage.playerHandSizes);
          store.set(playedCardsAtom, syncMessage.playedCards);
          store.set(currentTrickAtom, syncMessage.trick);
          store.set(lastPlayedCardAtom, syncMessage.trick.at(-1) ?? syncMessage.playedCards.at(-1) ?? null);
          store.set(scoresAtom, syncMessage.scores);
          store.set(roundTricksWonAtom, syncMessage.roundTricksWon);
          store.set(roundHistoryAtom, syncMessage.roundHistory);
          store.set(trumpCardAtom, syncMessage.trumpCard);
          store.set(handSizeAtom, syncMessage.handSize);
          if (syncMessage.playerBets) {
            store.set(playerBetsAtom, syncMessage.playerBets);
            store.set(currentUserBetAtom, syncMessage.playerBets[userId ?? ''] ?? 0);
          }
          store.set(playerHandAtom, (prev) => applyHandMessage(prev, userId, syncMessage));
          break;
        case MessageType.CardPlayed:
          const playedMessage = parsedMessage;
          store.set(playedCardsAtom, (prev) => [
            ...prev,
            {
              userId: playedMessage.userId,
              card: playedMessage.card,
              timestamp: playedMessage.timestamp ?? Date.now(),
            },
          ]);
          store.set(currentTrickAtom, playedMessage.trick);
          store.set(lastPlayedCardAtom, playedMessage.trick.at(-1) ?? null);
          store.set(playerHandSizesAtom, (prev) => applyHandSizeMessage(prev, playedMessage));
          if (playedMessage.activePlayerId !== null) {
            store.set(activePlayerIdAtom, playedMessage.activePlayerId);
          }
          store.set(playerHandAtom, (prev) => applyHandMessage(prev, userId, playedMessage));
          break;
        case MessageType.TrickResolved:
          const resolvedMessage = parsedMessage;
          store.set(currentTrickAtom, []);
          store.set(lastPlayedCardAtom, resolvedMessage.completedTrick.at(-1) ?? null);
          store.set(roundTricksWonAtom, resolvedMessage.roundTricksWon);
          store.set(activePlayerIdAtom, resolvedMessage.activePlayerId);
          break;
        case MessageType.BetPlaced:
          const betMessage = parsedMessage;
          store.set(playerBetsAtom, betMessage.playerBets);
          // If all bets are placed, transition to playing phase
          if (betMessage.allBetsPlaced) {
            store.set(gameStateAtom, GameState.PlayingTricks);
            store.set(currentUserBetAtom, null);
          }
          break;
        case MessageType.TurnUpdate:
          const turnMessage = parsedMessage;
          store.set(activePlayerIdAtom, turnMessage.userId);
          store.set(currentTrickAtom, turnMessage.trick);
          break;
      }
      store.set(pushIncomingAtom, parsedMessage);
    },
    [store, userId]
  );

  const send = useCallback(
    (message: ClientOutgoingMessage) => {
      if (wsRef.current?.readyState !== WebSocket.OPEN) {
        console.warn('Websocket not open, cannot send');
        return;
      }
      if (!user) {
        console.warn('No user, cannot send message');
        return;
      }

      const outgoingMessage = { ...message } as OutgoingMessage;
      if (outgoingMessage.type === MessageType.Join) {
        outgoingMessage.avatar = user.avatar;
        outgoingMessage.credential = credential;
      }
      outgoingMessage.id = createMessageId();
      outgoingMessage.userId = user.id;
      outgoingMessage.roomId = roomId;
      outgoingMessage.timestamp = Date.now();
      const stringifiedMessage = JSON.stringify(outgoingMessage);
      wsRef.current?.send(stringifiedMessage);
    },
    [user, roomId, credential]
  );

  useEffect(() => {
    if (!user || !credential) return;
    setConnectionError(undefined);
    const stop = reconnectSocket(
      () => {
        const client = hc<appType>(websocketUrl);
        const socket: WebSocket = (client.ws.initiate as any).$ws(0);
        setConnectionStatus(socket.readyState);
        return socket;
      },
      (socket) => {
        wsRef.current = socket;
        send({ type: MessageType.Join });
      },
      (event) => {
        try {
          const message = JSON.parse(event.data) as IncomingMessage;
          if (message && typeof message.type === 'string') handleMessage(message);
        } catch (error) {
          console.warn('Failed to handle websocket message', error);
        }
      },
      (event) => {
        wsRef.current = null;
        setConnectionStatus(WebSocket.CLOSED);
        if (event?.code === 4001 || event?.code === 4003) {
          setConnectionError(event.code === 4001 ? 'This seat is open in another connection.' : 'Your identity could not be verified. Reload to sign in again.');
        }
      }
    );
    return () => {
      wsRef.current = null;
      stop();
    };
  }, [credential, handleMessage, send, user]);

  return { send, connectionStatus, connectionError };
}

export default useWebsocket;
