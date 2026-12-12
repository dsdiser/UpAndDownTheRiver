import React, { useCallback, useContext, useMemo } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import styles from './PlayerSeats.module.css';
import { roomMembersAtom, userAtom } from '../../state/userAtoms';
import type { RemoteMember } from '../../state/userAtoms';
import { Avatar } from '../avatar/Avatar';
import { GameState } from '../../types/gameState';
import {
  currentUserBetAtom,
  handSizeAtom,
  playerBetsAtom,
  playerHandSizesAtom,
  lastPlayedCardAtom,
  scoresAtom,
  roundTricksWonAtom,
  roundHistoryAtom,
} from '../../state/gameAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import { WebsocketContext } from '../../context/WebsocketContext';
import { MessageType } from '../../../types/messages';
import { allPlayingCards } from '../../types/cards';
import { Check, ChevronDown, ChevronUp, Play } from 'lucide-react';

interface PlayerSeatsProps {}

const PlayerSeats: React.FC<PlayerSeatsProps> = () => {
  const roomMembers = useAtomValue(roomMembersAtom);
  const playerHandSizes = useAtomValue(playerHandSizesAtom);
  const lastPlayedCard = useAtomValue(lastPlayedCardAtom);
  const playerBets = useAtomValue(playerBetsAtom);
  const scores = useAtomValue(scoresAtom);
  const roundTricksWon = useAtomValue(roundTricksWonAtom);
  const roundHistory = useAtomValue(roundHistoryAtom);
  const currentUser = useAtomValue(userAtom);
  const gameState = useAtomValue(gameStateAtom);
  const currentUserBet = useAtomValue(currentUserBetAtom);
  const handSize = useAtomValue(handSizeAtom);
  const send = useContext(WebsocketContext);
  const setCurrentUserBet = useSetAtom(currentUserBetAtom);
  const currentUserId = currentUser?.id;
  const isBettingPhase = gameState === GameState.Betting;
  const currentUserSubmittedBet =
    currentUserId !== undefined && playerBets[currentUserId] !== null && playerBets[currentUserId] !== undefined;

  const onBetChange = useCallback(
    (newBet: number) => {
      const clampedBet = Math.max(0, Math.min(newBet, handSize));
      setCurrentUserBet(clampedBet);
    },
    [setCurrentUserBet, handSize]
  );

  const onBetSubmit = useCallback(() => {
    send({
      type: MessageType.BetPlaced,
      bet: currentUserBet,
    });
  }, [currentUserBet, send]);

  const activePlayers = useMemo(
    () => roomMembers.filter((member) => member.id in playerHandSizes),
    [roomMembers, playerHandSizes]
  );
  // Create lookup for member details by ID
  const memberMap = useMemo(() => {
    const map = new Map<string, RemoteMember>();
    activePlayers.forEach((m) => map.set(m.id, m));
    return map;
  }, [activePlayers]);

  // Render a single player seat
  const renderSeat = (player: RemoteMember, seatNumber: number) => {
    // Find player assigned to this seat
    const playerId = player.id;
    const isLocalPlayer = playerId === currentUserId;
    const member = memberMap.get(playerId);
    const seatHandSize = playerHandSizes[playerId] ?? 0;
    const bet = playerBets[playerId];
    const score = scores[playerId] ?? 0;

    return (
      <div
        key={`seat-${seatNumber}`}
        className={styles.seat}
        data-seat={seatNumber}
      >
        <div className={styles.avatarContainer}>
          <Avatar userId={playerId} avatar={member?.avatar} isSpeaking={false} />
        </div>

        <div className={styles.playerInfo}>
          <div className={styles.playerName}>{isLocalPlayer ? 'You' : `Player ${seatNumber}`}</div>
          <div className={styles.stats}>
            {seatHandSize > 0 && (
              <span className={styles.stat}>
                {seatHandSize} card{seatHandSize !== 1 ? 's' : ''}
              </span>
            )}
            <span className={styles.stat}>Score: {score}</span>
            <span className={styles.stat}>Tricks won: {roundTricksWon[playerId] ?? 0}</span>
            {bet !== null && bet !== undefined && <span className={styles.stat}>Bet: {bet}</span>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={styles.seatsContainer}>
      <div className={styles.seatsGrid}>
        {activePlayers.map((player, index) => renderSeat(player, index + 1))}
      </div>

      <div className={styles.center} aria-live="polite" aria-label="Raft play area">
        <div className={styles.raft}>
          <div className={styles.raftPlanks} aria-hidden="true">
            {Array.from({ length: 5 }, (_, index) => (
              <span className={styles.raftPlank} key={index} />
            ))}
          </div>
          <div className={styles.raftCrossbar} aria-hidden="true" />
          <div className={styles.raftCrossbarBottom} aria-hidden="true" />
          <span className={`${styles.raftRope} ${styles.raftRopeLeft}`} aria-hidden="true" />
          <span className={`${styles.raftRope} ${styles.raftRopeRight}`} aria-hidden="true" />
          {isBettingPhase && (playerHandSizes[currentUserId ?? ''] ?? 0) > 0 ? (
            <div className={styles.raftBetControls}>
              <input
                id="raft-bet-input"
                type="number"
                className={styles.raftBetInput}
                disabled={currentUserSubmittedBet}
                min="0"
                max={handSize}
                value={currentUserBet ?? ''}
                onChange={(e) => onBetChange(parseInt(e.target.value) || 0)}
                aria-label="Number of tricks you predict winning"
              />
              <div className={styles.betStepper} aria-label="Adjust predicted tricks">
                <button
                  type="button"
                  className={styles.betStepButton}
                  onClick={() => onBetChange((currentUserBet ?? 0) + 1)}
                  disabled={currentUserSubmittedBet || (currentUserBet ?? 0) >= handSize}
                  aria-label="Increase predicted tricks"
                >
                  <ChevronUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.betStepButton}
                  onClick={() => onBetChange((currentUserBet ?? 0) - 1)}
                  disabled={currentUserSubmittedBet || (currentUserBet ?? 0) <= 0}
                  aria-label="Decrease predicted tricks"
                >
                  <ChevronDown aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                className={`${styles.playBetButton} ${currentUserSubmittedBet ? styles.playBetSubmitted : ''}`}
                onClick={onBetSubmit}
                disabled={currentUserSubmittedBet || currentUserBet === null || currentUserBet === undefined}
                aria-label={currentUserSubmittedBet ? 'Bet submitted' : 'Submit bet'}
              >
                {currentUserSubmittedBet ? (
                  <Check className={styles.playBetIcon} aria-hidden="true" />
                ) : (
                  <Play className={styles.playBetIcon} aria-hidden="true" />
                )}
              </button>
            </div>
          ) : lastPlayedCard && (() => {
          const card = allPlayingCards.find(({ face }) => face === lastPlayedCard.card);
          return card ? (
            <img className={styles.lastPlayedCard} src={card.imagePath} alt={`${lastPlayedCard.card} played`} />
          ) : null;
          })()}
        </div>
      </div>

      {roundHistory.length > 0 && (
        <details className={styles.scoreHistory}>
          <summary>Round score history ({roundHistory.length})</summary>
          <div className={styles.scoreHistoryRows}>
            {[...roundHistory].reverse().map((round) => (
              <section className={styles.scoreHistoryRound} key={round.roundNumber}>
                <h3>Round {round.roundNumber}</h3>
                <div className={styles.scoreHistoryPlayers}>
                  {Object.entries(round.playerScores).map(([playerId, result]) => {
                    const playerIndex = activePlayers.findIndex((player) => player.id === playerId);
                    const playerName = playerId === currentUserId
                      ? 'You'
                      : playerIndex >= 0 ? `Player ${playerIndex + 1}` : 'Player';
                    return (
                      <div className={styles.scoreHistoryEntry} key={playerId}>
                        <strong>{playerName}</strong>
                        <span>Bet {result.bet} · Won {result.tricksWon}</span>
                        <span>
                          +{result.roundPoints} ({result.trickPoints} tricks
                          {result.exactBetBonus > 0 ? ` + ${result.exactBetBonus} exact bet` : ''})
                        </span>
                        <span>Total {result.cumulativeScore}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </details>
      )}
    </div>
  );
};

export default PlayerSeats;
