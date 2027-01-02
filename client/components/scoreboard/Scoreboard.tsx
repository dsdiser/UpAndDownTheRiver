import React, { useEffect, useRef, useState } from 'react';
import { animate, motion } from 'motion/react';
import { useGameReducedMotion } from '../../state/motion';
import { createPortal } from 'react-dom';
import { useAtomValue } from 'jotai';
import { X } from 'lucide-react';
import { gameRoundAtom, playerBetsAtom, roundHistoryAtom, scoresAtom } from '../../state/gameAtoms';
import { lobbyRoundCountAtom, roomMembersAtom, userAtom } from '../../state/userAtoms';
import modalStyles from '../ModalClose.module.css';
import styles from './Scoreboard.module.css';

function Total({ points }: { points: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useGameReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce) return;
    const count = animate(0, points, {
      duration: .65, delay: .36,
      onUpdate: n => { el.textContent = String(Math.round(n)); },
    });
    return () => count.stop();
  }, [points, reduce]);
  return <span aria-hidden="true" ref={ref}>{reduce ? points : 0}</span>;
}

export function ScoreTable({ final = false }: { final?: boolean }) {
  const reduce = useGameReducedMotion();
  const history = useAtomValue(roundHistoryAtom);
  const scores = useAtomValue(scoresAtom);
  const playerBets = useAtomValue(playerBetsAtom);
  const gameRound = useAtomValue(gameRoundAtom);
  const lobbyRoundCount = useAtomValue(lobbyRoundCountAtom);
  const members = useAtomValue(roomMembersAtom);
  const user = useAtomValue(userAtom);

  const ids = gameRound
    ? [...new Set([...Object.keys(scores), ...history.flatMap(round => Object.keys(round.playerScores))])]
    : members.map(member => member.id);
  // Assign names before sorting so players keep their original numbers.
  const rows = ids.map((id, index) => {
    const last = history.findLast(round => round.playerScores[id])?.playerScores[id];
    return {
      id,
      name: id === user?.id ? 'You' : `Player ${index + 1}`,
      points: last ? scores[id] ?? last.cumulativeScore : null,
    };
  });
  if (final) rows.sort((a, b) => (b.points ?? -1) - (a.points ?? -1));

  const historyByRound = new Map(history.map(round => [round.roundNumber, round.playerScores]));
  const roundCount = gameRound
    ? Math.max(gameRound.count ?? gameRound.number, history.at(-1)?.roundNumber ?? 0)
    : lobbyRoundCount;
  const roundNumbers = Array.from({ length: roundCount }, (_, index) => index + 1);

  return (
    <table className={styles.table} data-final={final} aria-label={final ? "Final standings" : "Scoreboard"}>
      <thead>
        <tr>
          {final && <th scope="col" className={styles.rank}>Rank</th>}
          <th scope="col" className={styles.player} aria-label="Player names">{final && 'Player'}</th>
          {roundNumbers.map((roundNumber) => (
            <th scope="col" key={roundNumber} aria-label={`Round ${roundNumber}`}
              className={roundNumber > 1 ? styles.compactRound : undefined}>
              <span className={styles.roundHeader}>{roundNumber === 1 ? 'Round 1' : roundNumber}</span>
            </th>
          ))}
          <th scope="col" className={styles.totalHeader}>Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, name, points }, index) => {
          const rank = final && points != null ? rows.findIndex(row => row.points === points) + 1 : null;
          return (
            <motion.tr key={id} data-first={rank === 1}
              initial={final && !reduce ? { opacity: 0, y: 8 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: .18, delay: .13 + index * .05 }}>
              {final && <td className={styles.rank}>{rank ?? '—'}</td>}
              <th scope="row" className={styles.player}>{name}</th>
              {roundNumbers.map((roundNumber) => {
                const result = historyByRound.get(roundNumber)?.[id];
                const bet = result?.bet ?? (!final && roundNumber === gameRound?.number ? playerBets[id] : null);
                return (
                  <td key={roundNumber} className={roundNumber > 1 ? styles.compactRound : undefined}>
                    <div className={styles.roundCell}>
                      <strong>{result?.roundPoints ?? '—'}</strong>
                      {bet != null && <span>{bet}</span>}
                    </div>
                  </td>
                );
              })}
              <td className={styles.totalCell}>
                <strong aria-label={points?.toString()}>
                  {final && points != null ? <Total points={points} /> : points ?? '—'}
                </strong>
              </td>
            </motion.tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface ScoreboardProps {
  buttonClassName?: string;
}

const Scoreboard: React.FC<ScoreboardProps> = ({ buttonClassName }) => {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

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
    <button ref={closeRef} type="button" className={modalStyles.closeButton} onClick={() => {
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
          <ScoreTable />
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
