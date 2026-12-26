import { afterEach, expect, it, vi } from 'vitest';
import { guestIdFromSecret } from '../../types/guest-identity';
import { MessageType } from '../../types/messages';
import { verifyPlayerIdentity } from '../room/identity';

const join = { type: MessageType.Join as const, roomId: 'ROOM', id: 'join' };
afterEach(() => vi.unstubAllGlobals());

it('requires a guest credential that matches the claimed seat', async () => {
  const secret = 'a'.repeat(64);
  const userId = await guestIdFromSecret(secret);
  expect(await verifyPlayerIdentity({ ...join, userId })).toBe(false);
  expect(await verifyPlayerIdentity({ ...join, userId, credential: { kind: 'guest', secret } })).toBe(true);
});

it('requires the Discord account returned for the credential to match the seat', async () => {
  const userId = '123456789012345678';
  const discord = vi.fn(async () => Response.json({ id: userId }));
  vi.stubGlobal('fetch', discord);
  const credential = { kind: 'discord' as const, token: 'test-token' };
  expect(await Promise.all([
    verifyPlayerIdentity({ ...join, userId, credential }),
    verifyPlayerIdentity({ ...join, userId: '123456789012345679', credential }),
  ])).toEqual([true, false]);
  expect(discord).toHaveBeenCalledTimes(1);
  expect(discord).toHaveBeenCalledWith('https://discord.com/api/v10/users/@me', expect.objectContaining({
    headers: { Authorization: 'Bearer test-token' },
  }));
  discord.mockImplementationOnce(async () => new Response(null, { status: 401 }));
  expect(await verifyPlayerIdentity({ ...join, userId, credential })).toBe(false);
});
