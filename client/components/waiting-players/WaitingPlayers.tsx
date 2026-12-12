import React from 'react';
import styles from './WaitingPlayers.module.css';
import { Avatar } from '../avatar/Avatar';
import type { RemoteMember } from '../../state/userAtoms';

interface WaitingPlayersProps {
  players: RemoteMember[];
}

export const WaitingPlayers: React.FC<WaitingPlayersProps> = ({ players }) => {
  return (
    <section className={styles.waitingSection}>
      <h3 className={styles.waitingHeader}>Late joiners</h3>

      <div className={styles.waitingAvatars}>
        {players.map((member) => (
          <div key={member.id} className={styles.waitingAvatarCard}>
            <Avatar userId={member.id} avatar={member.avatar ?? null} />
          </div>
        ))}
      </div>
    </section>
  );
};

export default WaitingPlayers;
