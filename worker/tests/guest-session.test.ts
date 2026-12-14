import { expect, it } from 'vitest';
import { createGuestSession } from '../../client/hooks/guest-session';

function sessionStorageWith(secret: string) {
  return {
    getItem: () => secret,
    setItem: (_key: string, value: string) => { secret = value; },
  } as Storage;
}

it('assigns separate identities to two tabs starting simultaneously with cloned storage', async () => {
  const owners = new Set<string>();
  const locks = {
    request: async (name: string, _options: unknown, callback: LockGrantedCallback) => {
      if (owners.has(name)) return callback(null);
      owners.add(name);
      try {
        return await callback({ name, mode: 'exclusive' });
      } finally {
        owners.delete(name);
      }
    },
  } as LockManager;
  const cloned = 'a'.repeat(64);
  const [first, second] = await Promise.all([
    createGuestSession(sessionStorageWith(cloned), locks),
    createGuestSession(sessionStorageWith(cloned), locks),
  ]);
  expect(first.id).not.toBe(second.id);
  expect([first.secret, second.secret].filter((secret) => secret === cloned)).toHaveLength(1);

  owners.clear(); // Closing the old documents releases their locks.
  const refreshed = await createGuestSession(sessionStorageWith(first.secret), locks);
  expect(refreshed).toEqual(first);
});

it('uses separate fresh identities without Web Locks', async () => {
  const cloned = 'a'.repeat(64);
  const [first, second] = await Promise.all([
    createGuestSession(sessionStorageWith(cloned)),
    createGuestSession(sessionStorageWith(cloned)),
  ]);
  expect(first.id).not.toBe(second.id);
});
