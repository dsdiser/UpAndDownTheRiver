import { AnimatePresence, motion } from 'motion/react';
import { useGameReducedMotion } from '../../state/motion';
import { useContext, useEffect } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { gameStateAtom } from '../../state/gameStateAtom';
import { joiningNextRoundAtom, spectatingAtom, gameRoundAtom, roundHistoryAtom, roundAnnouncementAtom, scoresAtom, trickResultAtom } from '../../state/gameAtoms';
import { userAtom } from '../../state/userAtoms';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import { ScoreTable } from '../scoreboard/Scoreboard';
import Hand from '../hand/Hand';
import PlayerSeats from '../player-seats/PlayerSeats';
import styles from './Game.module.css';

function SpectatorControls() {
  const round = useAtomValue(gameRoundAtom);
  const joining = useAtomValue(joiningNextRoundAtom);
  const send = useContext(WebsocketContext);
  if (!round) return null;
  const final = round.number === round.count;
  const choose = (join: boolean) => send({
    type: MessageType.NextRoundSeat, roundNumber: round.number, join,
  });

  return (
    <section className={styles.spectator} aria-label="Spectator options">
      <span role="status">{final ? 'Spectating the final round' :
        joining ? `Joining round ${round.number + 1}` : `Watching round ${round.number}`}</span>
      {!final && <div>
        <button aria-pressed={!joining} onClick={() => choose(false)}>Spectate</button>
        <button aria-pressed={joining} onClick={() => choose(true)}>Join next round</button>
      </div>}
    </section>
  );
}

export default function Game() {
  const spectating = useAtomValue(spectatingAtom);
  const phase = useAtomValue(gameStateAtom);
  const user = useAtomValue(userAtom);
  const scores = useAtomValue(scoresAtom);
  const currentRound = useAtomValue(gameRoundAtom);
  const history = useAtomValue(roundHistoryAtom);
  const trick = useAtomValue(trickResultAtom);
  const reduce = useGameReducedMotion();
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
    const scored = ids.filter(id => history.some(r => r.playerScores[id]));
    const high = Math.max(...scored.map(id => scores[id]));
    winners = scored.filter(id => scores[id] === high);
    standings = (
      <motion.section className={styles.results} aria-live="polite"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: .18 }}>
        <motion.div className={styles.panel} initial={{ scale: .72 }} animate={{ scale: 1 }}
          exit={{ scale: .85, transition: { duration: .18 } }}
          transition={{ type: 'spring', stiffness: 320, damping: 23 }}>
          <div className={styles.rounds}><ScoreTable final /></div>
          <button onClick={() => send({ type: MessageType.ReturnToLobby })}>Start New Game</button>
        </motion.div>
      </motion.section>
    );
  }

  return (
    <>
      <div className={styles.gameScreen} aria-hidden={ended}>
        <PlayerSeats name={name} winners={winners} />
        {!ended && (spectating ? <SpectatorControls /> : <Hand key={trick?.round ?? currentRound?.number} />)}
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
