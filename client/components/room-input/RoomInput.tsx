import React, { useState } from 'react';
import styles from './RoomInput.module.css';
import { setInstanceIdInUrl } from '../../hooks/useDiscordSdk';
import { Eye, EyeOff } from 'lucide-react';
import Scoreboard from '../scoreboard/Scoreboard';

interface RoomInputProps {
  initialRoomId?: string;
}

const isInIframe = window.self !== window.top;

const RoomInput: React.FC<RoomInputProps> = ({ initialRoomId = '' }) => {
  const [roomId, setRoomId] = useState(initialRoomId);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isRoomIdVisible, setIsRoomIdVisible] = useState(true);

  const isValidRoomId = /^[a-zA-Z0-9]{4}$/.test(roomId);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4);
    setRoomId(value);
  };

  const handleSubmit = () => {
    if (!isValidRoomId) return;
    setInstanceIdInUrl(roomId.toUpperCase());
    // refresh page
    window.location.reload();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleSubmit();
    }
  };

  return (
    <div className={styles.toolbar}>
      {!isInIframe && <div className={`${styles.overlay} ${isExpanded ? styles.expanded : styles.collapsed}`}>
      <button
        type="button"
        className={`toolbar-button ${styles.toggle} ${isExpanded ? styles.expandedToggle : styles.roomPill}`}
        onClick={(event) => {
          if (!isExpanded && (event.target as HTMLElement).closest(`.${styles.eyeIcon}`)) {
            setIsRoomIdVisible((visible) => !visible);
            return;
          }
          setIsExpanded((expanded) => !expanded);
        }}
        aria-expanded={isExpanded}
        aria-label={isExpanded
          ? 'Collapse room ID control'
          : `${isRoomIdVisible ? 'Room ID ' + roomId + '. Hide ID or expand controls' : 'Room ID hidden. Show ID or expand controls'}`}
        title={isExpanded ? 'Collapse room ID' : `Room ${roomId}`}
      >
        <span className={styles.roomCode}>{isExpanded ? 'Room ID' : isRoomIdVisible ? roomId : '••••'}</span>
        {!isExpanded && (
          <span className={styles.eyeIcon} aria-hidden="true">
            {isRoomIdVisible ? <Eye size={14} /> : <EyeOff size={14} />}
          </span>
        )}
      </button>
      {isExpanded && <>
      <input
        type="text"
        className={styles.input}
        value={roomId}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        placeholder="ABCD"
        maxLength={4}
        autoComplete="off"
        spellCheck={false}
      />
      <button
        className={styles.submitButton}
        onClick={handleSubmit}
        disabled={!isValidRoomId}
        title="Join Room"
      >
        <svg
          className={styles.checkIcon}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </button>
      </>}
      </div>}
      <Scoreboard buttonClassName="toolbar-button" />
    </div>
  );
};

export default RoomInput;
