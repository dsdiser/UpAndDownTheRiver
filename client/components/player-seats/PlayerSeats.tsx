import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useContext, useEffect, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import NumberStepper from '../number-stepper/NumberStepper';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import { roomMembersAtom, userAtom } from '../../state/userAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import {
  activePlayerIdAtom, currentTrickAtom, currentUserBetAtom, handSizeAtom,
  playerBetsAtom, playerHandSizesAtom, reconnectUntilAtom, roundTricksWonAtom,
  seatOrderAtom, trickResultAtom, trumpCardAtom, finishResultAtom, gameRoundAtom,
} from '../../state/gameAtoms';
import PlayTable from './PlayTable';
import styles from './PlayerSeats.module.css';

function Offline({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  const seconds = Math.ceil((until - now) / 1000);
  return <strong>{seconds > 0 ? `Offline · ${seconds}s` : 'Auto play'}</strong>;
}

export default function PlayerSeats({ name, winners }: { winners: string[]; name: (id: string) => string }) {
  const members = useAtomValue(roomMembersAtom);
  const userId = useAtomValue(userAtom)!.id;
  const handSizes = useAtomValue(playerHandSizesAtom);
  const bets = useAtomValue(playerBetsAtom);
  const won = useAtomValue(roundTricksWonAtom);
  const phase = useAtomValue(gameStateAtom);
  const [bet, setBet] = useAtom(currentUserBetAtom);
  const handSize = useAtomValue(handSizeAtom);
  const send = useContext(WebsocketContext);
  const result = useAtomValue(trickResultAtom);
  const round = useAtomValue(gameRoundAtom);
  const finish = useSetAtom(finishResultAtom);
  const reduce = useReducedMotion();
  const [collected, setCollected] = useState<typeof result>(null);
  useEffect(() => {
    if (!result) return;
    // The score stays up briefly after animationend. Recover if the browser skips it.
    const landed = result === collected;
    const timer = window.setTimeout(() => {
      if (landed || reduce) finish(result);
      else setCollected(result);
    }, reduce ? 140 : landed ? 270 : 1750);
    return () => window.clearTimeout(timer);
  }, [result, collected, reduce, finish]);
  const active = useAtomValue(activePlayerIdAtom);
  const current = useAtomValue(currentTrickAtom);
  const trumpCard = useAtomValue(trumpCardAtom);
  const turnOrder = useAtomValue(seatOrderAtom);
  const deadlines = useAtomValue(reconnectUntilAtom);
  const seats = result?.order ?? turnOrder;
  const trick = result?.cards ?? current;
  const trump = result ? result.trump : trumpCard;
  const betting = !result && phase === GameState.Betting;
  const ended = !result && phase === GameState.GameEnded;
  const submitted = bets[userId] != null;
  const waiting = members.filter(m => !seats.includes(m.id));
  const seated = seats.includes(userId);
  const pending = Object.keys(deadlines).filter(id => seats.includes(id) && deadlines[id] > 0);
  const blocked = pending.some(id => betting ? bets[id] == null : active === id);
  const highlighted = result?.winner ?? (!betting && !ended ? active : null);
  const renderPlayer = (id: string) => {
    const member = members.find(m => m.id === id);
    const bet = (result?.bets ?? bets)[id] ?? '–';
    // The server already counted the trick. Reveal it when the pile lands.
    const total = (result?.won ?? won)[id] ?? 0;
    const wins = result?.winner === id && result !== collected ? Math.max(0, total - 1) : total;
    return <>
      <motion.div layoutId={`seat-${id}`} transition={{ layout: { duration: .5, ease: [.22, 1, .36, 1] } }}>
        <Avatar userId={id} avatar={member?.avatar} />
      </motion.div>
      <AnimatePresence>
        {!member && deadlines[id] != null ? <Offline key="offline" until={deadlines[id]} /> :
          !betting && <motion.span key="score" exit={{ opacity: 0, scale: .5 }}
            layoutId={id === userId ? 'prediction' : undefined}
            data-scored={!!result && collected === result && id === result.winner}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            transition={{ duration: .18, delay: reduce ? 0 : seats.indexOf(id) * .035, layout: { duration: .36 } }}
            title={`${wins} won / ${bet} bet`} aria-label={`${wins} tricks won, bet ${bet}`}>{wins} / {bet}</motion.span>}
      </AnimatePresence>
    </>;
  };

  return (
    <section className={styles.seatsContainer}>
      {!ended && !result && waiting.length > 0 && <div className={styles.notice}>
        {seated ? `${waiting.length} waiting for the next deal` : 'You’ll join on the next deal'}
      </div>}
      {!ended && !result && pending.length > 0 && <div className={styles.notice}>
        After the countdown, missing bets default to zero and the game plays legal cards for offline seats.
        {seated && blocked && <button className="toolbar-button" onClick={() => send({ type: MessageType.EndStalledGame })}>End Game</button>}
      </div>}
      <PlayTable round={result?.round ?? round?.number ?? 0} champions={winners}
        seats={seats} sizes={result?.sizes ?? handSizes} userId={userId} trick={trick}
        trump={trump} active={highlighted} winner={result?.winner}
        onCollected={() => setCollected(result)} renderPlayer={renderPlayer} name={name}
        betting={betting} canBet={betting && seated && !submitted}
        betControls={betting && seated && (
          <NumberStepper id="bet-input" label="predicted tricks" disabled={submitted}
            min={0} max={handSize} value={bet} onChange={setBet}
            confirm={{
              label: submitted ? 'Bet submitted' : 'Submit bet',
              onClick: () => send({ type: MessageType.BetPlaced, bet }),
              submitted,
            }} />
        )} />
    </section>
  );
}
