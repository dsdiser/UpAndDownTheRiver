import { guestIdFromSecret } from '../../types/guest-identity';

const STORAGE_KEY = 'up-and-down-the-river:guest-secret';
const LOCK_PREFIX = 'up-and-down-the-river:guest:';

function newSecret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

// Hold the claim for this document's lifetime. Browsers release Web Locks when
// the document goes away, so a refresh can reclaim the session credential.
function claim(locks: LockManager, id: string) {
  return new Promise<boolean>((resolve, reject) => {
    void locks.request(LOCK_PREFIX + id, { ifAvailable: true }, (lock) => {
      resolve(Boolean(lock));
      if (lock) return new Promise<void>(() => {});
    }).catch(reject);
  });
}

export async function createGuestSession(storage?: Storage, locks?: LockManager) {
  let saved: string | null | undefined;
  try {
    saved = storage?.getItem(STORAGE_KEY);
  } catch {
    // Restricted storage still permits a fresh identity in memory.
  }

  let secret = saved && /^[0-9a-f]{64}$/.test(saved) && locks ? saved : newSecret();
  let id = await guestIdFromSecret(secret);
  if (locks) {
    try {
      while (!await claim(locks, id)) {
        secret = newSecret();
        id = await guestIdFromSecret(secret);
      }
    } catch {
      secret = newSecret();
      id = await guestIdFromSecret(secret);
    }
  }

  try {
    storage?.setItem(STORAGE_KEY, secret);
  } catch {
    // The current document can still reconnect with its in-memory credential.
  }
  return { id, secret };
}
