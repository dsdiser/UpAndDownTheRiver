import React, { useEffect } from 'react';
import styles from './Avatar.module.css';

interface AvatarProps {
  guildId?: string; // Discord Guild ID to fetch guild-specific avatarS
  accessToken?: string | null; // Discord OAuth2 access token
  avatar?: string | null; // User's avatar hash from Discord
  userId: string; // User's Discord or randomized ID
  isSpeaking?: boolean; // Whether the user is currently speaking
}

// StrictMode and quick lobby remounts can request the same profile twice.
let profile: { userId: string; guildId: string; until: number; avatar: Promise<string | null> } | undefined;

function guildAvatar(userId: string, guildId: string, token: string) {
  if (profile?.userId === userId && profile.guildId === guildId && profile.until > Date.now()) {
    return profile.avatar;
  }
  const avatar = fetch(`https://discord.com/api/users/@me/guilds/${guildId}/member`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then(async response => {
    if (!response.ok) throw new Error('Guild profile unavailable');
    return (await response.json()).avatar ?? null;
  }).catch(() => {
    if (profile?.avatar === avatar) profile = undefined;
    return null;
  });
  profile = { userId, guildId, until: Date.now() + 60_000, avatar };
  return avatar;
}

/**
 * Avatar component to display user's avatar image.
 */
export const Avatar: React.FC<AvatarProps> = ({
  guildId,
  accessToken,
  avatar,
  userId,
  isSpeaking = false,
}) => {
  const [guildUrl, setGuildUrl] = React.useState<string>();
  // Always render the cached lobby image on the first frame of the seat transition.
  const seed = userId.startsWith('guest:') ? `0x${userId.slice(6)}` : userId;
  const avatarUrl = avatar
    ? `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=256`
    : `https://cdn.discordapp.com/embed/avatars/${BigInt(seed) % 6n}.png?size=256`;

  useEffect(() => {
    setGuildUrl(undefined);
    if (!accessToken || !guildId) return;
    let active = true;
    void guildAvatar(userId, guildId, accessToken).then(hash => {
      if (active && hash) setGuildUrl(`https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/avatars/${hash}.png?size=256`);
    });
    return () => { active = false; };
  }, [guildId, accessToken, userId]);

  return (
    <div
      className={`${styles.avatar} ${isSpeaking ? styles.speaking : ''}`}
    >
      <img
        src={guildUrl ?? avatarUrl}
        width="64"
        height="64"
        alt="User Avatar"
        draggable={false}
        className={styles.img}
      />
    </div>
  );
};
