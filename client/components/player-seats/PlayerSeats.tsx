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
  const heading = result ? (result.winner === userId ? 'You won the trick!' : `${name(result.winner)} won the trick`)
    : betting ? (!seated || submitted ? 'Waiting for bets' : '')
    : active === userId ? 'Your turn' : active ? `${name(active)}’s turn` : '';

  return (
    <section className={styles.seatsContainer}>
      <div className={styles.seatsGrid}>
        {seats.map(id => {
          const member = members.find(m => m.id === id);
          return (
            <div key={id} className={styles.seat} data-active={id === highlighted} data-winner={id === result?.winner}>
              <div className={styles.avatar}><Avatar userId={id} avatar={member?.avatar} /></div>
              <b>{name(id)}</b>
              {!member && deadlines[id] != null ? <Offline until={deadlines[id]} /> :
                result ? <span>{result.winner === id ? 'Winner' : 'Played'}</span> :
                <><span>Bet {bets[id] ?? '–'} · Won {won[id] ?? 0}</span>
                  <span>{handSizes[id]} {handSizes[id] === 1 ? 'card' : 'cards'}</span></>}
            </div>
          );
        })}
      </div>
      {!result && waiting.length > 0 && <div className={styles.notice}>
        {seated ? `${waiting.length} waiting for the next deal` : 'You’ll join on the next deal'}
      </div>}
      {!result && pending.length > 0 && <div className={styles.notice}>
        After the countdown, missing bets default to zero and the game plays legal cards for offline seats.
        {seated && blocked && <button className="toolbar-button" onClick={() => send({ type: MessageType.EndStalledGame })}>End Game</button>}
      </div>}
      <div className={styles.center}>
        <div className={styles.status}>
          <div aria-live="polite">
            <span>Round {number}{round?.count && ` of ${round.count}`}</span>
            {heading && <h2>{heading}</h2>}
          </div>
          {trump && <div className={styles.trump}>
            <div><span>Trump</span><b>{trump.split('_')[0]}</b></div>
            <CardFace face={trump} />
          </div>}
        </div>
        <div className={styles.raft} data-large={trick.length > 4}>
          <div className={styles.raftPlanks} aria-hidden="true">
            {Array.from({ length: 5 }, (_, index) => <span className={styles.raftPlank} key={index} />)}
            <div className={styles.raftCrossbar} />
            <div className={styles.raftCrossbarBottom} />
          </div>
          {betting && seated ? (
            <NumberStepper id="raft-bet-input" label="predicted tricks" disabled={submitted}
              min={0} max={handSize} value={bet} onChange={setBet}
              confirm={{
                label: submitted ? 'Bet submitted' : 'Submit bet',
                onClick: () => send({ type: MessageType.BetPlaced, bet }),
                submitted,
              }} />
          ) : trick.length ? (
            <div className={styles.trick} aria-label="Cards in play" aria-live="polite">
              {trick.map(({ card, userId: owner }) => (
                <figure key={owner} data-winner={result?.winner === owner}>
                  <CardFace face={card} />
                  <figcaption>{name(owner)}</figcaption>
                </figure>
              ))}
            </div>
          ) : <span className={styles.empty}>{betting ? 'Bidding' : 'First card'}</span>}
        </div>
        {!betting && (
          <div className={styles.hint}>
            {result ? 'Trick complete' : trick.length ? `Lead suit · ${trick[0].card.split('_')[0]}` : 'Lead any suit'}
          </div>
        )}
      </div>
    </section>
  );
}
