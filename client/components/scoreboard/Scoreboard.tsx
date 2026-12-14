import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAtomValue } from 'jotai';
import { X } from 'lucide-react';
import { gameRoundAtom, playerBetsAtom, roundHistoryAtom, scoresAtom } from '../../state/gameAtoms';
import { lobbyRoundCountAtom, roomMembersAtom, userAtom } from '../../state/userAtoms';
import styles from './Scoreboard.module.css';

interface ScoreboardProps {
  buttonClassName?: string;
}

const Scoreboard: React.FC<ScoreboardProps> = ({ buttonClassName }) => {
  const [isOpen, setIsOpen] = useState(false);
  const history = useAtomValue(roundHistoryAtom);
  const scores = useAtomValue(scoresAtom);
  const playerBets = useAtomValue(playerBetsAtom);
  const gameRound = useAtomValue(gameRoundAtom);
  const lobbyRoundCount = useAtomValue(lobbyRoundCountAtom);
  const members = useAtomValue(roomMembersAtom);
  const user = useAtomValue(userAtom);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const playerIds = useMemo(() => {
    if (!gameRound) return members.map(({ id }) => id);
    return [...new Set([...Object.keys(scores), ...history.flatMap((round) => Object.keys(round.playerScores))])];
  }, [gameRound, members, scores, history]);

  const playerName = (id: string, index: number) => {
    if (id === user?.id) return 'You';
    const memberIndex = members.findIndex((member) => member.id === id);
    return `Player ${memberIndex >= 0 ? memberIndex + 1 : index + 1}`;
  };
  const historyByRound = new Map(history.map((round) => [round.roundNumber, round.playerScores]));
  const roundCount = gameRound
    ? Math.max(gameRound.count ?? gameRound.number, history.at(-1)?.roundNumber ?? 0)
    : lobbyRoundCount;
  const roundNumbers = Array.from({ length: roundCount }, (_, index) => index + 1);

  useEffect(() => {
    if (!isOpen) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const closeButton = (
    <button ref={closeRef} type="button" className={styles.closeButton} onClick={() => {
      setIsOpen(false);
      triggerRef.current?.focus();
    }} aria-label="Close scoreboard"><X aria-hidden="true" /></button>
  );

  const modal = isOpen ? createPortal(
    <div className={styles.backdrop} onMouseDown={(event) => {
      if (event.target === event.currentTarget) {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }}>
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Scoreboard">
        <div className={styles.tableScroller}>
          {closeButton}
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" aria-label="Player names" />
                {roundNumbers.map((roundNumber) => (
                  <th scope="col" key={roundNumber}>
                    <span className={styles.roundHeader}>Round {roundNumber}</span>
                  </th>
                ))}
                <th scope="col" className={styles.totalHeader}>Total</th>
              </tr>
            </thead>
            <tbody>
              {playerIds.map((id, index) => {
                const lastResult = history.findLast((round) => round.playerScores[id])?.playerScores[id];
                return (
                  <tr key={id}>
                    <th scope="row">{playerName(id, index)}</th>
                    {roundNumbers.map((roundNumber) => {
                      const result = historyByRound.get(roundNumber)?.[id];
                      const bet = result?.bet ?? (roundNumber === gameRound?.number ? playerBets[id] : null);
                      return (
                        <td key={roundNumber}>
                          <div className={styles.roundCell}>
                            <strong>{result?.roundPoints ?? '—'}</strong>
                            {bet != null && <span>{bet}</span>}
                          </div>
                        </td>
                      );
                    })}
                    <td className={styles.totalCell}>
                      <strong>{lastResult ? scores[id] ?? lastResult.cumulativeScore : '—'}</strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>,
    document.body
  ) : null;

  return <>
    <button ref={triggerRef} type="button" className={`${styles.button} ${buttonClassName ?? ''}`} onClick={() => setIsOpen(true)}>
      Scoreboard
    </button>
    {modal}
  </>;
};

export default Scoreboard;
