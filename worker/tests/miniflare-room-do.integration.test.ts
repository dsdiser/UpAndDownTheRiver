import { guestIdFromSecret } from '../../types/guest-identity';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import WebSocket from 'ws';

const secret1 = '1'.repeat(64);
const secret2 = '2'.repeat(64);
const user1 = await guestIdFromSecret(secret1);
const user2 = await guestIdFromSecret(secret2);

it('starts a game through the Worker and restores a private hand after reconnecting', async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./room-runtime-fixture.ts', import.meta.url))],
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
    durableObjects: { ROOM_DO: 'TestRoomDO' },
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
    const send = (socket: WebSocket, type: string, userId: string, fields = {}) => {
      socket.send(JSON.stringify({ type, userId, roomId: 'ROOM', id: type + userId,
        credential: { kind: 'guest', secret: userId === user1 ? secret1 : secret2 }, ...fields }));
    };

    const first = await connect();
    const firstPresence = receive(first, 'presence');
    send(first, 'join', user1);
    expect(await firstPresence).toMatchObject({ members: [{ id: user1 }], roundCount: 5 });

    const second = await connect();
    const secondPresence = receive(second, 'presence');
    send(second, 'join', user2);
    expect((await secondPresence).members).toEqual([{ id: user1 }, { id: user2 }]);

    const firstRoundCount = receive(first, 'lobby:round-count');
    const secondRoundCount = receive(second, 'lobby:round-count');
    send(second, 'lobby:round-count', user2, { roundCount: 7 });
    expect(await Promise.all([firstRoundCount, secondRoundCount])).toMatchObject([
      { roundCount: 7 }, { roundCount: 7 },
    ]);

    const firstSync = receive(first, 'game:state:sync');
    const secondSync = receive(second, 'game:state:sync');
    send(first, 'game:start', user1);
    const [firstGame, secondGame] = await Promise.all([firstSync, secondSync]);
    expect(firstGame.playerHandSizes).toEqual({ [user1]: 1, [user2]: 1 });
    expect(firstGame.playerHand).toHaveLength(1);
    expect(secondGame.playerHand).toHaveLength(1);
    expect(firstGame.playerHand).not.toEqual(secondGame.playerHand);
    expect(firstGame).not.toHaveProperty('playerHands');

    const returning = await connect();
    const restored = receive(returning, 'game:state:sync');
    const replacementPresence = receive(second, 'presence');
    send(returning, 'join', user1);
    expect(await restored).toMatchObject({
      playerHand: firstGame.playerHand,
      turnOrder: [user1, user2],
      roundNumber: 1,
    });
    expect(await replacementPresence).toMatchObject({
      members: [{ id: user2 }, { id: user1 }],
      roundCount: 7,
    });

    const namespace = await runtime.getDurableObjectNamespace('ROOM_DO');
    const room = namespace.get(namespace.idFromName('default'));
    const instance = async () => (await room.fetch('http://room/test/instance')).json();
    const beforeIdle = await instance();
    // Give workerd time to hibernate the sockets. The instance marker proves
    // the constructor actually ran again, independently of socket behavior.
    await new Promise((resolve) => setTimeout(resolve, 12000));
    expect(await instance()).not.toEqual(beforeIdle);

    const departure = receive(second, 'presence');
    returning.close(1000);
    expect((await departure).members).toEqual([{ id: user2 }]);

    const reconnected = await connect();
    const reconnectedSync = receive(reconnected, 'game:state:sync');
    send(reconnected, 'join', user1);
    expect(await reconnectedSync).toMatchObject({
      playerHand: firstGame.playerHand,
      turnOrder: [user1, user2],
      roundNumber: 1,
    });

    const stalled = receive(reconnected, 'presence');
    second.terminate();
    expect((await stalled).members).toEqual([{ id: user1 }]);
    const ended = receive(reconnected, 'game:state:sync');
    send(reconnected, 'game:end-stalled', user1);
    expect(await ended).toMatchObject({ phase: 'GameEnded', activePlayerId: null, roundHistory: [] });

    const expiryStatus = async () => await (await room.fetch('http://room/test/expiry')).json();
    reconnected.close(1000);
    await expect.poll(expiryStatus).toEqual({ scheduled: true, hasGame: true });

    const withinGrace = await connect();
    const graceSync = receive(withinGrace, 'game:state:sync');
    send(withinGrace, 'join', user1);
    expect(await graceSync).toMatchObject({ phase: 'GameEnded', playerHand: firstGame.playerHand });
    expect(await expiryStatus()).toEqual({ scheduled: false, hasGame: true });
    withinGrace.close(1000);
    await expect.poll(expiryStatus).toEqual({ scheduled: true, hasGame: true });

    expect((await room.fetch('http://room/test/advance-expiry')).status).toBe(204);
    await expect.poll(expiryStatus).toEqual({ scheduled: false, hasGame: false });

    const fresh = await connect();
    const joined = receive(fresh, 'room:joined');
    const freshPresence = receive(fresh, 'presence');
    send(fresh, 'join', user1);
    expect(await joined).toMatchObject({ hasGame: false });
    expect(await freshPresence).toMatchObject({ roundCount: 5 });
  } finally {
    for (const socket of sockets) socket.terminate();
    await runtime.dispose();
  }
}, 20000);
