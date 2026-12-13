import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAtomValue } from 'jotai';
import { X } from 'lucide-react';
import { playerBetsAtom, roundHistoryAtom, scoresAtom } from '../../state/gameAtoms';
import { roomMembersAtom, userAtom } from '../../state/userAtoms';
import styles from './Scoreboard.module.css';

interface ScoreboardProps {
  buttonClassName?: string;
}

const Scoreboard: React.FC<ScoreboardProps> = ({ buttonClassName }) => {
  const [isOpen, setIsOpen] = useState(false);
  const history = useAtomValue(roundHistoryAtom);
  const scores = useAtomValue(scoresAtom);
  const playerBets = useAtomValue(playerBetsAtom);
  const members = useAtomValue(roomMembersAtom);
  const user = useAtomValue(userAtom);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const playerIds = useMemo(() => {
    const ids = [...new Set([...Object.keys(scores), ...history.flatMap((round) => Object.keys(round.playerScores))])];
    return ids;
  }, [scores, history]);

  const playerName = (id: string, index: number) => {
    if (id === user?.id) return 'You';
    const memberIndex = members.findIndex((member) => member.id === id);
    return `Player ${memberIndex >= 0 ? memberIndex + 1 : index + 1}`;
  };
  const roundNumbers = history.length > 0
    ? history.map((round) => round.roundNumber)
    : [1];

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
              {playerIds.map((id, index) => (
                <tr key={id}>
                  <th scope="row">{playerName(id, index)}</th>
                  {roundNumbers.map((roundNumber) => {
                    const result = history.find((round) => round.roundNumber === roundNumber)?.playerScores[id];
                    const pendingBet = history.length === 0 ? playerBets[id] : null;
                    return <td key={roundNumber}>
                      {result ? (
                        <div className={styles.roundCell}>
                          <strong>{result.roundPoints}</strong>
                          <span>{result.bet}</span>
                        </div>
                      ) : pendingBet !== null && pendingBet !== undefined ? (
                        <div className={styles.roundCell}><span>{pendingBet}</span></div>
                      ) : history.length === 0 ? null : '—'}
                    </td>;
                  })}
                  <td className={styles.totalCell}><strong>{scores[id] ?? history.at(-1)?.playerScores[id]?.cumulativeScore ?? 0}</strong></td>
                </tr>
              ))}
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
