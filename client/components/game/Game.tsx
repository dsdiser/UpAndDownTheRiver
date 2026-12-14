import React, { useContext, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import styles from './Game.module.css';
import { roomMembersAtom, userAtom } from '../../state/userAtoms';
import { activePlayerIdAtom, playerBetsAtom, playerHandSizesAtom } from '../../state/gameAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import WaitingPlayers from '../waiting-players/WaitingPlayers';
import Hand from '../hand/Hand';
import PlayerSeats from '../player-seats/PlayerSeats';

const Game: React.FC = () => {
  const roomMembers = useAtomValue(roomMembersAtom);
  const playerHandSizes = useAtomValue(playerHandSizesAtom);
  const phase = useAtomValue(gameStateAtom);
  const user = useAtomValue(userAtom);
  const activePlayer = useAtomValue(activePlayerIdAtom);
  const bets = useAtomValue(playerBetsAtom);
  const send = useContext(WebsocketContext);
  const connectedIds = new Set(roomMembers.map(({ id }) => id));
  const blocked = phase === GameState.Betting
    ? Object.keys(playerHandSizes).some((id) => bets[id] == null && !connectedIds.has(id))
    : phase === GameState.PlayingTricks && activePlayer !== null && !connectedIds.has(activePlayer);
  const canEnd = blocked && user && Object.hasOwn(playerHandSizes, user.id);

  const waitingPlayers = useMemo(
    () => roomMembers.filter((member) => !(member.id in playerHandSizes)),
    [roomMembers, playerHandSizes]
  );

  return (
    <div className={styles.gameScreen}>
      <PlayerSeats />
      {waitingPlayers.length > 0 && <WaitingPlayers players={waitingPlayers} />}
      {canEnd && (
        <div className={styles.gameActions}>
          <p>Waiting for a player to reconnect.</p>
          <button type="button" className="toolbar-button" onClick={() => send({ type: MessageType.EndStalledGame })}>
            End Game
          </button>
        </div>
      )}
      {phase === GameState.GameEnded ? (
        <div className={styles.gameActions}>
          <p>Game ended. See the scoreboard for completed rounds.</p>
          <button type="button" className="toolbar-button" onClick={() => send({ type: MessageType.GameStart })}>
            Start New Game
          </button>
        </div>
      ) : <Hand />}
    </div>
  );
};

export default Game;
