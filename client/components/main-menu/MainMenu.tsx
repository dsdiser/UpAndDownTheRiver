import React, { useState, useContext } from 'react';
import styles from './MainMenu.module.css';
import { lobbyRoundCountAtom, roomMembersAtom } from '../../state/userAtoms';
import { MessageType } from '../../../types/messages';
import { useAtomValue } from 'jotai';
import { WebsocketContext } from '../../context/WebsocketContext';
import { MAX_PLAYERS, maxRoundsForPlayers } from '../../../types/game-limits';
import NumberStepper from '../number-stepper/NumberStepper';

interface MainMenuProps {
  isConnected: boolean;
}

const MainMenu: React.FC<MainMenuProps> = ({ isConnected }) => {
  const send = useContext(WebsocketContext);
  const roomMembers = useAtomValue(roomMembersAtom);
  const [requestSent, setRequestSent] = useState(false);
  const roundCount = useAtomValue(lobbyRoundCountAtom);
  const maxRounds = maxRoundsForPlayers(roomMembers.length);

  const handleStartGame = () => {
    if (!isConnected || requestSent) return;
    setRequestSent(true);
    send({ type: MessageType.GameStart });
  };

  return (
    <div className={styles.menu}>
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
        <label htmlFor="lobby-round-count">Rounds</label>
        <NumberStepper
          id="lobby-round-count"
          label="rounds"
          value={roundCount}
          min={1}
          max={maxRounds}
          onChange={(roundCount) => send({ type: MessageType.LobbyRoundCount, roundCount })}
          disabled={!isConnected || requestSent}
        />
      </div>

      <button
        className={styles.startButton}
        onClick={handleStartGame}
        disabled={!isConnected || requestSent || roomMembers.length < 1}
      >
        {requestSent ? 'Starting Game...' : 'Start Game'}
      </button>
    </div>
  );
};

export default MainMenu;
