import { useEffect, useRef, useCallback, useState } from 'react';
import { useAtomValue, useStore } from 'jotai';
import { applyRoomMessageAtom } from '../state/room-message-atom';
import {
  IncomingMessage,
  OutgoingMessage,
  ClientOutgoingMessage,
  MessageType,
} from '../../types/messages';
import { hc } from 'hono/client';
import { type appType } from '../../worker/main';
import { joinCredentialAtom, userAtom } from '../state/userAtoms';
import { getProxiedUrl } from '../utils/url-proxy';
import { reconnectSocket } from './reconnect-socket';
import { MAX_PLAYERS, ROOM_FULL_CLOSE_CODE } from '../../types/game-limits';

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
  const store = useStore();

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
        outgoingMessage.deltas = true;
        outgoingMessage.avatar = user.avatar ?? undefined;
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
    let timeout: number | undefined;
    const stop = reconnectSocket(
      () => {
        const client = hc<appType>(websocketUrl);
        const socket: WebSocket = (client.ws.initiate as any).$ws(0);
        setConnectionStatus(WebSocket.CONNECTING);
        timeout = window.setTimeout(() => {
          setConnectionError('Joining took too long. Retrying…');
          socket.close(4000, 'Join timed out');
        }, 15000);
        return socket;
      },
      (socket) => {
        wsRef.current = socket;
        send({ type: MessageType.Join });
      },
      (event) => {
        try {
          const message = JSON.parse(event.data) as IncomingMessage;
          if (!message || typeof message.type !== 'string') return;
          store.set(applyRoomMessageAtom, message);
          if (message.type === MessageType.Joined) {
            window.clearTimeout(timeout);
            setConnectionError(undefined);
            setConnectionStatus(WebSocket.OPEN);
          }
        } catch (error) {
          console.warn('Failed to handle websocket message', error);
        }
      },
      (event) => {
        window.clearTimeout(timeout);
        wsRef.current = null;
        setConnectionStatus(WebSocket.CLOSED);
        if (event?.code === ROOM_FULL_CLOSE_CODE) {
          setConnectionError(`All ${MAX_PLAYERS} seats are taken.`);
        } else if (event?.code === 4001 || event?.code === 4003) {
          setConnectionError(event.code === 4001 ? 'This seat is open in another connection.' : 'Your identity could not be verified.');
        }
      }
    );
    return () => {
      wsRef.current = null;
      window.clearTimeout(timeout);
      stop();
    };
  }, [credential, send, store, user]);

  return { send, connectionStatus, connectionError };
}

export default useWebsocket;
