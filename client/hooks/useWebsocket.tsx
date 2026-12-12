import { useEffect, useRef, useCallback, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { pushIncomingAtom } from '../state/websocketAtoms';
import {
  IncomingMessage,
  OutgoingMessage,
  ClientOutgoingMessage,
  MessageType,
  PresenceMessage,
  GameStateSyncMessage,
  CardPlayedMessage,
  TurnUpdateMessage,
  BetPlacedMessage,
} from '../../types/messages';
import { gameStateAtom } from '../state/gameStateAtom';
import { GameState } from '../types/gameState';
import { hc } from 'hono/client';
import { type appType } from '../../worker/main';
import { userAtom } from '../state/userAtoms';
import { type RemoteMember, roomMembersAtom } from '../state/userAtoms';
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
import { applyHandMessage } from './websocket-hand-state';

function createMessageId() {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

const websocketUrl = getProxiedUrl(window.location.origin);
const initialReconnectInterval = 1000;
const maxReconnectInterval = 30000; // Maximum delay in milliseconds

export function useWebsocket(roomId: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<number>(WebSocket.CLOSED);
  const user = useAtomValue(userAtom);
  const setPushIncoming = useSetAtom(pushIncomingAtom);
  const setRoomMembers = useSetAtom(roomMembersAtom);
  const setGameState = useSetAtom(gameStateAtom);
  const setActivePlayerId = useSetAtom(activePlayerIdAtom);
  const setPlayerHand = useSetAtom(playerHandAtom);
  const setPlayerHandSizes = useSetAtom(playerHandSizesAtom);
  const setPlayedCards = useSetAtom(playedCardsAtom);
  const setCurrentTrick = useSetAtom(currentTrickAtom);
  const setLastPlayedCard = useSetAtom(lastPlayedCardAtom);
  const setScores = useSetAtom(scoresAtom);
  const setRoundTricksWon = useSetAtom(roundTricksWonAtom);
  const setRoundHistory = useSetAtom(roundHistoryAtom);
  const setTrumpCard = useSetAtom(trumpCardAtom);
  const setPlayerBets = useSetAtom(playerBetsAtom);
  const setCurrentUserBet = useSetAtom(currentUserBetAtom);
  const setHandSize = useSetAtom(handSizeAtom);

  // High level approach here:
  // Websocket message comes in, a specific handler is invoked and updates relevant atoms.
  // Each component that uses those atoms gets rerendered with that state.
  const handleMessage = useCallback(
    (parsedMessage: IncomingMessage) => {
      // Set specific atoms based on the message type, then push to specific atoms for handling
      // We can then use the atoms directly or use atomWithListeners to use a callback
      switch (parsedMessage.type) {
        case MessageType.Presence:
          const members = (parsedMessage as PresenceMessage).members as Array<RemoteMember>;
          setRoomMembers(members);
          break;
        case MessageType.GameStart:
          // const startMessage = parsedMessage as GameStartMessage;
          setGameState(GameState.Betting);
          break;
        case MessageType.GameStateSync:
          const syncMessage = parsedMessage as GameStateSyncMessage;
          setGameState(syncMessage.phase);
          setActivePlayerId(syncMessage.activePlayerId);
          setPlayerHandSizes(syncMessage.playerHandSizes);
          setPlayedCards(syncMessage.playedCards);
          setCurrentTrick(syncMessage.trick);
          setLastPlayedCard(syncMessage.trick.at(-1) ?? syncMessage.playedCards.at(-1) ?? null);
          setScores(syncMessage.scores);
          setRoundTricksWon(syncMessage.roundTricksWon);
          setRoundHistory(syncMessage.roundHistory);
          setTrumpCard(syncMessage.trumpCard);
          setHandSize(syncMessage.handSize);
          if (syncMessage.playerBets) {
            setPlayerBets(syncMessage.playerBets);
            setCurrentUserBet(syncMessage.playerBets[user?.id ?? ''] ?? 0);
          }
          setPlayerHand((prev) => applyHandMessage(prev, user?.id, syncMessage));
          break;
        case MessageType.CardPlayed:
          const playedMessage = parsedMessage as CardPlayedMessage;
          setPlayedCards((prev) => [
            ...prev,
            {
              userId: playedMessage.userId,
              card: playedMessage.card,
              timestamp: playedMessage.timestamp ?? Date.now(),
            },
          ]);
          setCurrentTrick(playedMessage.trick);
          setLastPlayedCard(playedMessage.trick.at(-1) ?? null);
          setPlayerHandSizes((prev) => ({
            ...prev,
            [playedMessage.userId]: playedMessage.remainingHandCount,
          }));
          if (playedMessage.activePlayerId !== null) {
            setActivePlayerId(playedMessage.activePlayerId);
          }
          setPlayerHand((prev) => applyHandMessage(prev, user?.id, playedMessage));
          break;
        case MessageType.TrickResolved:
          const resolvedMessage = parsedMessage;
          setCurrentTrick([]);
          setLastPlayedCard(resolvedMessage.completedTrick.at(-1) ?? null);
          setRoundTricksWon(resolvedMessage.roundTricksWon);
          setActivePlayerId(resolvedMessage.activePlayerId);
          break;
        case MessageType.BetPlaced:
          const betMessage = parsedMessage as BetPlacedMessage;
          setPlayerBets(betMessage.playerBets);
          // If all bets are placed, transition to playing phase
          if (betMessage.allBetsPlaced) {
            setGameState(GameState.PlayingTricks);
            setCurrentUserBet(null);
          }
          break;
        case MessageType.TurnUpdate:
          const turnMessage = parsedMessage as TurnUpdateMessage;
          setActivePlayerId(turnMessage.userId);
          setCurrentTrick(turnMessage.trick);
          break;
        case MessageType.GameEnd:
          break;
        case MessageType.Join:
          break;
      }
      setPushIncoming(parsedMessage);
    },
    [
      setPushIncoming,
      setRoomMembers,
      setGameState,
      setActivePlayerId,
      setPlayerHand,
      setPlayerHandSizes,
      setPlayedCards,
      setCurrentTrick,
      setLastPlayedCard,
      setScores,
      setRoundTricksWon,
      setRoundHistory,
      setTrumpCard,
      setPlayerBets,
      setCurrentUserBet,
      setHandSize,
      user,
    ]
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
      }
      outgoingMessage.id = createMessageId();
      outgoingMessage.userId = user.id;
      outgoingMessage.roomId = roomId;
      outgoingMessage.timestamp = Date.now();
      const stringifiedMessage = JSON.stringify(outgoingMessage);
      console.debug('Sending websocket message', outgoingMessage);
      wsRef.current?.send(stringifiedMessage);
    },
    [user, roomId]
  );

  useEffect(() => {
    let disposed = false;
    let reconnectAttempts = 0;
    let reconnectTimer: number | undefined;

    const scheduleReconnect = () => {
      if (disposed) return;
      const delay = Math.min(
        initialReconnectInterval * 2 ** reconnectAttempts,
        maxReconnectInterval
      );
      reconnectAttempts += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };

    const connect = () => {
      if (disposed) return;

      try {
        const client = hc<appType>(websocketUrl);
        // Typing is weird here, but it works
        const ws: WebSocket = (client.ws.initiate as any).$ws(0);
        wsRef.current = ws;
        setConnectionStatus(ws.readyState);

        ws.onopen = () => {
          if (disposed || wsRef.current !== ws) return;
          reconnectAttempts = 0;
          setConnectionStatus(WebSocket.OPEN);
          // Joining again restores this tab to the room after a disconnect.
          send({ type: MessageType.Join, roomId });
        };

        ws.onmessage = (evt: MessageEvent<string>) => {
          if (disposed || wsRef.current !== ws) return;
          try {
            const parsed = JSON.parse(evt.data) as IncomingMessage;
            console.debug('Received websocket message', parsed);
            // Basic validation: must have type
            if (!parsed || typeof parsed.type !== 'string') {
              console.warn('Malformed incoming message (missing type)', parsed);
              return;
            }
            handleMessage(parsed);
          } catch (err) {
            console.warn('Failed to parse websocket message', err);
          }
        };

        ws.onerror = (err: Event) => {
          console.warn('Websocket error', err);
        };

        ws.onclose = () => {
          console.debug('Websocket closed.');
          if (wsRef.current === ws) {
            wsRef.current = null;
            setConnectionStatus(WebSocket.CLOSED);
          }
          // Unexpected closes reconnect. Cleanup sets disposed first, so it
          // never starts a replacement socket after unmount or room change.
          scheduleReconnect();
        };
      } catch (err) {
        console.warn('Failed to create websocket connection', err);
        setConnectionStatus(WebSocket.CLOSED);
        scheduleReconnect();
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && ws.readyState < WebSocket.CLOSING) {
        ws.close(1000, 'component unmounted');
      }
    };
  }, [handleMessage, roomId, send]);

  return { send, connectionStatus };
}

export default useWebsocket;
