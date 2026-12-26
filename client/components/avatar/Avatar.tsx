import React, { useCallback, useEffect } from 'react';
import { motion, useAnimation } from 'motion/react';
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
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(null);
  const controls = useAnimation();

  const setDefaultAvatar = useCallback(() => {
    let avatarSrc = '';
    if (avatar) {
      avatarSrc = `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=256`;
    } else {
      const avatarSeed = userId.startsWith('guest:') ? `0x${userId.slice(6)}` : userId;
      const defaultAvatarIndex = BigInt(avatarSeed) % 6n;
      avatarSrc = `https://cdn.discordapp.com/embed/avatars/${defaultAvatarIndex}.png?size=256`;
    }
    setAvatarUrl(avatarSrc);
  }, [userId, avatar]);

  useEffect(() => {
    if (!accessToken || !guildId) {
      setDefaultAvatar();
      return;
    }

    let active = true;
    void guildAvatar(userId, guildId, accessToken).then(hash => {
      if (!active) return;
      if (hash) setAvatarUrl(`https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/avatars/${hash}.png?size=256`);
      else setDefaultAvatar();
    });
    return () => { active = false; };
  }, [guildId, accessToken, setDefaultAvatar, userId]);

  if (!avatarUrl) {
    return null;
  }

  return (
    <motion.div
      className={`${styles.avatar} ${isSpeaking ? styles.speaking : ''}`}
      animate={controls}
    >
      <img
        src={avatarUrl}
        width="64"
        height="64"
        alt="User Avatar"
        draggable={false}
        className={styles.img}
      />
    </motion.div>
  );
};
