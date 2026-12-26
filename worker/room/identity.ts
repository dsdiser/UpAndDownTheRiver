import { guestIdFromSecret } from '../../types/guest-identity';
import type { JoinMessage } from '../../types/messages';

// Share only concurrent lookups. Never reuse an authorization after it settles.
const pendingUsers = new Map<string, Promise<string | undefined>>();

export async function verifyPlayerIdentity(message: JoinMessage): Promise<boolean> {
  const credential = message.credential;
  if (credential?.kind === 'guest' && typeof credential.secret === 'string' &&
      /^[0-9a-f]{64}$/.test(credential.secret)) {
    return message.userId === await guestIdFromSecret(credential.secret);
  }
  if (credential?.kind !== 'discord' || !/^\d{17,20}$/.test(message.userId) ||
      typeof credential.token !== 'string' || !credential.token || credential.token.length > 2048) {
    return false;
  }

  const token = credential.token;
  let pending = pendingUsers.get(token);
  if (!pending) {
    pending = discordUserId(token).finally(() => pendingUsers.delete(token));
    pendingUsers.set(token, pending);
  }
  return await pending === message.userId;
}

async function discordUserId(token: string) {
  try {
    const response = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return undefined;
    const user = await response.json() as { id?: string } | null;
    return user?.id;
  } catch {
    return undefined;
  }
}
