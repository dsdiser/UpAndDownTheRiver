import { afterEach, expect, it, vi } from 'vitest';
import { reconnectSocket } from '../../client/hooks/reconnect-socket';

afterEach(() => vi.useRealTimers());

it('backs off during an outage and cancels the retry when the connection is disposed', () => {
  vi.useFakeTimers();
  const sockets: Array<Partial<WebSocket>> = [];
  const connect = vi.fn(() => {
    const socket = { readyState: 0, close: vi.fn() } as Partial<WebSocket>;
    sockets.push(socket);
    return socket as WebSocket;
  });
  const stop = reconnectSocket(connect, vi.fn(), vi.fn(), vi.fn());
  const loseConnection = (index: number) => {
    const socket = sockets[index];
    socket.onclose?.call(socket as WebSocket, { code: 1006 } as CloseEvent);
  };
  loseConnection(0);
  vi.advanceTimersByTime(999);
  expect(connect).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(connect).toHaveBeenCalledTimes(2);
  loseConnection(1);
  vi.advanceTimersByTime(1999);
  expect(connect).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1);
  expect(connect).toHaveBeenCalledTimes(3);
  loseConnection(2);
  stop();
  vi.runAllTimers();
  expect(connect).toHaveBeenCalledTimes(3);
});
