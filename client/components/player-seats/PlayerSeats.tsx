import { useAtom, useAtomValue } from 'jotai';
import { useContext, useEffect, useState } from 'react';
import { Avatar } from '../avatar/Avatar';
import NumberStepper from '../number-stepper/NumberStepper';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import { roomMembersAtom, userAtom } from '../../state/userAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import {
  activePlayerIdAtom, currentTrickAtom, currentUserBetAtom, gameRoundAtom, handSizeAtom,
  playerBetsAtom, playerHandSizesAtom, reconnectUntilAtom, roundTricksWonAtom,
  seatOrderAtom, trickResultAtom, trumpCardAtom,
} from '../../state/gameAtoms';
import PlayTable from './PlayTable';
import styles from './PlayerSeats.module.css';

function CardFace({ face }: { face: string }) {
  const [suit, rank] = face.split('_');
  return <img src={`/images/cards/card_${face}.png`} alt={`${rank.replace(/^0/, '')} of ${suit}`} />;
}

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

export default function PlayerSeats({ name }: { name: (id: string) => string }) {
  const members = useAtomValue(roomMembersAtom);
  const userId = useAtomValue(userAtom)!.id;
  const handSizes = useAtomValue(playerHandSizesAtom);
  const bets = useAtomValue(playerBetsAtom);
  const won = useAtomValue(roundTricksWonAtom);
  const phase = useAtomValue(gameStateAtom);
  const [bet, setBet] = useAtom(currentUserBetAtom);
  const handSize = useAtomValue(handSizeAtom);
  const send = useContext(WebsocketContext);
  const round = useAtomValue(gameRoundAtom);
  const result = useAtomValue(trickResultAtom);
  const [collected, setCollected] = useState<typeof result>(null);
  const active = useAtomValue(activePlayerIdAtom);
  const current = useAtomValue(currentTrickAtom);
  const trumpCard = useAtomValue(trumpCardAtom);
  const turnOrder = useAtomValue(seatOrderAtom);
  const deadlines = useAtomValue(reconnectUntilAtom);
  const seats = result?.order ?? turnOrder;
  const trick = result?.cards ?? current;
  const trump = result ? result.trump : trumpCard;
  const betting = !result && phase === GameState.Betting;
  const submitted = bets[userId] != null;
  const waiting = members.filter(m => !seats.includes(m.id));
  const seated = seats.includes(userId);
  const pending = Object.keys(deadlines).filter(id => seats.includes(id) && deadlines[id] > 0);
  const blocked = pending.some(id => betting ? bets[id] == null : active === id);
  const highlighted = result?.winner ?? (!betting ? active : null);
  const number = result?.round ?? round?.number ?? 1;
  const roundLabel = `Round ${number}${round?.count ? ` of ${round.count}` : ''}`;
  const renderPlayer = (id: string) => {
    const member = members.find(m => m.id === id);
    const bet = (result?.bets ?? bets)[id] ?? '–';
    // The server already counted the trick. Reveal it when the pile lands.
    const total = (result?.won ?? won)[id] ?? 0;
    const wins = result?.winner === id && result !== collected ? Math.max(0, total - 1) : total;
    return <>
      <div className={styles.avatar}><Avatar userId={id} avatar={member?.avatar} /></div>
      {betting && <b>{name(id)}</b>}
      {!member && deadlines[id] != null ? <Offline until={deadlines[id]} /> :
        betting ? <span>Bet {bet} · Won {wins}</span> :
        <span title={`${wins} won / ${bet} bet`} aria-label={`${wins} tricks won, bet ${bet}`}>{wins} / {bet}</span>}
      {betting && <span>{handSizes[id]} {handSizes[id] === 1 ? 'card' : 'cards'}</span>}
    </>;
  };

  return (
    <section className={styles.seatsContainer}>
      {betting && <div className={styles.seatsGrid}>
        {seats.map(id => <div key={id} className={styles.seat}>{renderPlayer(id)}</div>)}
      </div>}
      {!result && waiting.length > 0 && <div className={styles.notice}>
        {seated ? `${waiting.length} waiting for the next deal` : 'You’ll join on the next deal'}
      </div>}
      {!result && pending.length > 0 && <div className={styles.notice}>
        After the countdown, missing bets default to zero and the game plays legal cards for offline seats.
        {seated && blocked && <button className="toolbar-button" onClick={() => send({ type: MessageType.EndStalledGame })}>End Game</button>}
      </div>}
      {!betting ? (
        <PlayTable seats={seats} sizes={result?.sizes ?? handSizes} userId={userId} trick={trick}
          trump={trump} active={highlighted} winner={result?.winner}
          onCollected={() => setCollected(result)} round={roundLabel} renderPlayer={renderPlayer} name={name} />
      ) : (
        <div className={styles.center}>
          <div className={styles.status}>
            <div aria-live="polite">
              <span>{roundLabel}</span>
              {(!seated || submitted) && <h2>Waiting for bets</h2>}
            </div>
            {trump && <div className={styles.trump}>
              <div><span>Trump</span><b>{trump.split('_')[0]}</b></div>
              <CardFace face={trump} />
            </div>}
          </div>
          <div className={styles.raft}>
            <div className={styles.raftPlanks} aria-hidden="true">
              {Array.from({ length: 5 }, (_, index) => <span className={styles.raftPlank} key={index} />)}
              <div className={styles.raftCrossbar} />
              <div className={styles.raftCrossbarBottom} />
            </div>
            {seated ? (
              <NumberStepper id="raft-bet-input" label="predicted tricks" disabled={submitted}
                min={0} max={handSize} value={bet} onChange={setBet}
                confirm={{
                  label: submitted ? 'Bet submitted' : 'Submit bet',
                  onClick: () => send({ type: MessageType.BetPlaced, bet }),
                  submitted,
                }} />
            ) : <span className={styles.empty}>Bidding</span>}
          </div>
        </div>
      )}
    </section>
  );
}
