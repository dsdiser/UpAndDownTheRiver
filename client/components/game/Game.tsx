import { AnimatePresence, motion, useReducedMotion, animate } from 'motion/react';
import { useContext, useEffect, useRef } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { gameStateAtom } from '../../state/gameStateAtom';
import { gameRoundAtom, roundHistoryAtom, roundAnnouncementAtom, scoresAtom, trickResultAtom } from '../../state/gameAtoms';
import { userAtom } from '../../state/userAtoms';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import Hand from '../hand/Hand';
import PlayerSeats from '../player-seats/PlayerSeats';
import styles from './Game.module.css';

function Total({ points }: { points: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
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

export default function Game() {
  const phase = useAtomValue(gameStateAtom);
  const user = useAtomValue(userAtom);
  const scores = useAtomValue(scoresAtom);
  const currentRound = useAtomValue(gameRoundAtom);
  const history = useAtomValue(roundHistoryAtom);
  const trick = useAtomValue(trickResultAtom);
  const reduce = useReducedMotion();
  const [announcement, setAnnouncement] = useAtom(roundAnnouncementAtom);
  const send = useContext(WebsocketContext);
  const ids = Object.keys(scores);
  const name = (id: string) => id === user?.id ? 'You' : `Player ${ids.indexOf(id) + 1}`;

  useEffect(() => {
    if (!announcement || trick) return;
    const timer = window.setTimeout(() => setAnnouncement(null), reduce ? 550 : 1350);
    return () => window.clearTimeout(timer);
  }, [announcement, trick, setAnnouncement, reduce]);

  const ended = !trick && phase === GameState.GameEnded;
  let standings = null;
  let winners: string[] = [];
  if (ended) {
    const round = history.at(-1);
    const ranked = ids.filter(id => history.some(r => r.playerScores[id]))
      .sort((a, b) => scores[b] - scores[a]);
    winners = ranked.filter(id => scores[id] === scores[ranked[0]]);
    const title = !round || round.roundNumber !== currentRound?.number ? 'Game ended early' :
      winners.length > 1 ? 'Tie for first place' :
      winners[0] === user?.id ? 'You win!' : `${name(winners[0])} wins!`;
    standings = (
      <motion.section className={styles.results} aria-live="polite"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: .18 }}>
        <motion.div className={styles.panel} initial={{ scale: .72 }} animate={{ scale: 1 }}
          exit={{ scale: .85, transition: { duration: .18 } }}
          transition={{ type: 'spring', stiffness: 320, damping: 23 }}>
          <div className={styles.eyebrow}>Final standings</div>
          <h2>{title}</h2>
          {round && <>
            <table>
              <caption>Round {round.roundNumber} · 10 bonus points for an exact bet</caption>
              <thead><tr>
                <th>Player</th><th>Bet</th><th>Won</th><th>Bonus</th><th>Points</th><th>Total</th>
              </tr></thead>
              <tbody>{ranked.map((id, index) => {
                const result = round.playerScores[id];
                const rank = ranked.findIndex(other => scores[other] === scores[id]) + 1;
                return (
                  <motion.tr key={id} data-first={rank === 1} initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }} transition={{ duration: .18, delay: reduce ? 0 : .13 + index * .05 }}>
                    <th scope="row">{rank}. {name(id)}</th>
                    <td>{result?.bet ?? '–'}</td>
                    <td>{result?.tricksWon ?? '–'}</td>
                    <td>{result?.exactBetBonus ? '+10' : '–'}</td>
                    <td>{result?.roundPoints ?? '–'}</td>
                    <td aria-label={String(scores[id])}><Total points={scores[id]} /></td>
                  </motion.tr>
                );
              })}</tbody>
            </table>
          </>}
          <button onClick={() => send({ type: MessageType.ReturnToLobby })}>Start New Game</button>
        </motion.div>
      </motion.section>
    );
  }

  return (
    <>
      <div className={styles.gameScreen} aria-hidden={ended}>
        <PlayerSeats name={name} winners={winners} />
        {!ended && <Hand key={trick?.round ?? currentRound?.number} />}
        {!trick && announcement && phase === GameState.Betting && (
          <div className={styles.announcement} role="status"
            onAnimationEnd={e => { if (e.target === e.currentTarget) setAnnouncement(null); }}>
            <strong>Round {announcement}</strong>
          </div>
        )}
      </div>
      <AnimatePresence>{standings}</AnimatePresence>
    </>
  );
}
