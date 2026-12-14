import { ROOM_FULL_CLOSE_CODE } from '../../types/game-limits';

export function reconnectSocket(
  connect: () => WebSocket,
  onOpen: (socket: WebSocket) => void,
  onMessage: (event: MessageEvent<string>) => void,
  onClose: (event?: CloseEvent) => void,
) {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  let stopped = false;

  function retry() {
    if (stopped) return;
    timer = setTimeout(open, Math.min(1000 * 2 ** attempts, 30000));
    attempts += 1;
  }

  function open() {
    if (stopped) return;
    try {
      const current = connect();
      socket = current;
      current.onopen = () => {
        if (stopped || socket !== current) return;
        onOpen(current);
      };
      current.onmessage = (event) => {
        if (stopped || socket !== current) return;
        attempts = 0;
        onMessage(event);
      };
      current.onclose = (event) => {
        if (stopped || socket !== current) return;
        socket = undefined;
        onClose(event);
        if (event.code !== 4001 && event.code !== 4003 && event.code !== ROOM_FULL_CLOSE_CODE) retry();
      };
    } catch {
      onClose();
      retry();
    }
  }

  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (socket && socket.readyState < 2) socket.close(1000, 'Connection disposed');
  };
}
