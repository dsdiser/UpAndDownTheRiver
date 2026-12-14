import type { DurableObjectState } from '@cloudflare/workers-types';
import app, { RoomDO } from '../main';
import { gameStateKey } from '../room/storage';

// Give the integration test access to alarm state through its private DO stub.
export class TestRoomDO extends RoomDO {
  private readonly instanceId = crypto.randomUUID();

  constructor(private readonly testState: DurableObjectState, env: Record<string, unknown>) {
    super(testState, env);
  }

  override async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    const storage = this.testState.storage;
    if (path === '/test/instance') return Response.json({ id: this.instanceId });
    if (path === '/test/expiry') {
      return Response.json({
        scheduled: (await storage.getAlarm()) !== null,
        hasGame: (await storage.get(gameStateKey('ROOM'))) !== undefined,
      });
    }
    if (path === '/test/advance-expiry') {
      if (await storage.getAlarm() === null) return new Response(null, { status: 409 });
      await storage.put('roomExpiry:ROOM', Date.now() - 1);
      await storage.setAlarm(Date.now() + 10);
      return new Response(null, { status: 204 });
    }
    return super.fetch(request);
  }
}

export default app;
