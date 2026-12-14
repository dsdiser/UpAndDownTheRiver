import { describe, expect, it, vi } from 'vitest';
import { WebSocketApp } from '../routes/websocket';

describe('websocket upgrade route', () => {
  it('requires an upgrade header', async () => {
    const response = await WebSocketApp.request('/initiate');
    expect(response.status).toBe(426);
  });

  it('forwards upgrade requests to the room durable object', async () => {
    const fetch = vi.fn(async (_request: Request) => new Response('forwarded'));
    const get = vi.fn(() => ({ fetch }));
    const idFromName = vi.fn(() => 'id');
    const env = { ROOM_DO: { idFromName, get } };
    const response = await WebSocketApp.request('/initiate', {
      headers: { Upgrade: 'websocket' },
    }, env);
    expect(response.status).toBe(200);
    expect(idFromName).toHaveBeenCalledWith('default');
    expect(get).toHaveBeenCalledWith('id');
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0].headers.get('upgrade')).toBe('websocket');
  });
});
