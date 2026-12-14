import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import WebSocket from 'ws';

it('starts a game through the Worker and restores a private hand after reconnecting', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../main.ts', import.meta.url))],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'esm',
    external: ['crypto'],
    target: 'es2022',
  });
  const runtime = new Miniflare({
    modules: [{ type: 'ESModule', path: 'worker.js', contents: outputFiles[0].text }],
    compatibilityDate: '2025-03-01',
    durableObjects: { ROOM_DO: 'RoomDO' },
  });
  const sockets: WebSocket[] = [];

  try {
    const url = new URL('/ws/initiate', await runtime.ready);
    url.protocol = 'ws:';
    const connect = async () => {
      const socket = new WebSocket(url);
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve);
        socket.once('error', reject);
      });
      return socket;
    };
    const receive = (socket: WebSocket, type: string) => new Promise<Record<string, unknown>>((resolve, reject) => {
      const timeout = setTimeout(() => {
        socket.off('message', onMessage);
        reject(new Error('Timed out waiting for ' + type));
      }, 2000);
      function onMessage(data: WebSocket.RawData) {
        const message = JSON.parse(data.toString());
        if (message.type !== type) return;
        clearTimeout(timeout);
        socket.off('message', onMessage);
        resolve(message);
      }
      socket.on('message', onMessage);
    });
    const send = (socket: WebSocket, type: string, userId: string) => {
      socket.send(JSON.stringify({ type, userId, roomId: 'ROOM', id: type + userId }));
    };

    const first = await connect();
    const firstPresence = receive(first, 'presence');
    send(first, 'join', 'u1');
    expect((await firstPresence).members).toEqual([{ id: 'u1' }]);

    const second = await connect();
    const secondPresence = receive(second, 'presence');
    send(second, 'join', 'u2');
    expect((await secondPresence).members).toEqual([{ id: 'u1' }, { id: 'u2' }]);

    const firstSync = receive(first, 'game:state:sync');
    const secondSync = receive(second, 'game:state:sync');
    send(first, 'game:start', 'u1');
    const [firstGame, secondGame] = await Promise.all([firstSync, secondSync]);
    expect(firstGame.playerHandSizes).toEqual({ u1: 1, u2: 1 });
    expect(firstGame.playerHand).toHaveLength(1);
    expect(secondGame.playerHand).toHaveLength(1);
    expect(firstGame.playerHand).not.toEqual(secondGame.playerHand);
    expect(firstGame).not.toHaveProperty('playerHands');

    const returning = await connect();
    const restored = receive(returning, 'game:state:sync');
    const replacementPresence = receive(second, 'presence');
    send(returning, 'join', 'u1');
    expect(await restored).toMatchObject({
      playerHand: firstGame.playerHand,
      turnOrder: ['u1', 'u2'],
      roundNumber: 1,
    });
    expect((await replacementPresence).members).toEqual([{ id: 'u2' }, { id: 'u1' }]);

    const departure = receive(second, 'presence');
    returning.close(1000);
    expect((await departure).members).toEqual([{ id: 'u2' }]);

    const reconnected = await connect();
    const reconnectedSync = receive(reconnected, 'game:state:sync');
    send(reconnected, 'join', 'u1');
    expect(await reconnectedSync).toMatchObject({
      playerHand: firstGame.playerHand,
      turnOrder: ['u1', 'u2'],
      roundNumber: 1,
    });
  } finally {
    for (const socket of sockets) socket.terminate();
    await runtime.dispose();
  }
}, 15000);
