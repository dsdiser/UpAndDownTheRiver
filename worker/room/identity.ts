import { guestIdFromSecret } from '../../types/guest-identity';
import type { JoinMessage } from '../../types/messages';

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

  try {
    const response = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bearer ${credential.token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const user = await response.json() as { id?: string } | null;
    return message.userId === user?.id;
  } catch {
    return false;
  }
}
