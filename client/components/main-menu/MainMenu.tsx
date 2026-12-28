import { motion } from 'motion/react';
import React, { useState, useContext } from 'react';
import styles from './MainMenu.module.css';
import { roomMembersAtom } from '../../state/userAtoms';
import { MessageType } from '../../../types/messages';
import { useAtomValue } from 'jotai';
import { WebsocketContext } from '../../context/WebsocketContext';
import { MAX_PLAYERS } from '../../../types/game-limits';
import RoundCount from '../round-count/RoundCount';

interface MainMenuProps {
  isConnected: boolean;
}

const MainMenu: React.FC<MainMenuProps> = ({ isConnected }) => {
  const send = useContext(WebsocketContext);
  const roomMembers = useAtomValue(roomMembersAtom);
  const [requestSent, setRequestSent] = useState(false);

  const handleStartGame = () => {
    if (!isConnected || requestSent) return;
    setRequestSent(true);
    send({ type: MessageType.GameStart });
  };

  return (
    <motion.div className={styles.menu} exit={{ opacity: 0, scale: .78 }} transition={{ duration: .18 }}>
      <div className={styles.header}>
        <h2>Up and Down the River</h2>
      </div>

      <div className={styles.playerList}>
        <div className={styles.statusMessage}>
          {roomMembers.length}/{MAX_PLAYERS} players joined
          {roomMembers.length >= MAX_PLAYERS && ' (room full)'}
        </div>
      </div>

      <div className={styles.rounds}>
        <RoundCount id="lobby-round-count" disabled={!isConnected || requestSent} />
      </div>

      <button
        className={styles.startButton}
        onClick={handleStartGame}
        disabled={!isConnected || requestSent || roomMembers.length < 1}
      >
        {requestSent ? 'Starting Game...' : 'Start Game'}
      </button>
    </motion.div>
  );
};

export default MainMenu;
