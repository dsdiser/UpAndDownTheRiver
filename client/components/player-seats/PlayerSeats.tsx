import { useGameReducedMotion } from '../../state/motion';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useContext, useEffect, useState } from 'react';
import NumberStepper from '../number-stepper/NumberStepper';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import { roomMembersAtom, userAtom } from '../../state/userAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import {
  activePlayerIdAtom, currentTrickAtom, currentUserBetAtom, handSizeAtom,
  playerBetsAtom, playerHandSizesAtom, queuedBetAtom, reconnectUntilAtom, roundTricksWonAtom,
  seatOrderAtom, trickResultAtom, trumpCardAtom, finishResultAtom, gameRoundAtom,
} from '../../state/gameAtoms';
import PlayTable from './PlayTable';
import type { SeatBadge } from './TableSeat';
import { reducedTrickHoldMs, trickCollectionFallbackMs } from './trick-animation';
import styles from './PlayerSeats.module.css';

export default function PlayerSeats({ name, winners }: { winners: string[]; name: (id: string) => string }) {
  const members = useAtomValue(roomMembersAtom);
  const userId = useAtomValue(userAtom)!.id;
  const handSizes = useAtomValue(playerHandSizesAtom);
  const bets = useAtomValue(playerBetsAtom);
  const queuedBet = useAtomValue(queuedBetAtom);
  const won = useAtomValue(roundTricksWonAtom);
  const phase = useAtomValue(gameStateAtom);
  const [bet, setBet] = useAtom(currentUserBetAtom);
  const handSize = useAtomValue(handSizeAtom);
  const send = useContext(WebsocketContext);
  const result = useAtomValue(trickResultAtom);
  const round = useAtomValue(gameRoundAtom);
  const finish = useSetAtom(finishResultAtom);
  const reduce = useGameReducedMotion();
  const [collected, setCollected] = useState<typeof result>(null);
  useEffect(() => {
    if (!result) return;
    // The score stays up briefly after animationend. Recover if the browser skips it.
    const landed = result === collected;
    const timer = window.setTimeout(() => {
      if (landed) finish(result);
      else setCollected(result);
    }, landed ? 270 : reduce ? reducedTrickHoldMs : trickCollectionFallbackMs(result.cards.length));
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
  const submitted = queuedBet != null || bets[userId] != null;
  const seated = seats.includes(userId);
  const pending = Object.keys(deadlines).filter(id => seats.includes(id) && deadlines[id] > 0);
  const blocked = pending.some(id => betting ? bets[id] == null : active === id);
  const highlighted = result ? (collected === result ? result.winner : null) : ended ? null : active;
  const seatBadge = (id: string, index: number): SeatBadge => {
    const member = members.find(m => m.id === id);
    const bet = (result?.bets ?? bets)[id] ?? '-';
    // The server already counted the trick. Reveal it when the pile lands.
    const total = (result?.won ?? won)[id] ?? 0;
    const wins = result?.winner === id && result !== collected ? Math.max(0, total - 1) : total;
    return {
      avatar: member?.avatar,
      offlineUntil: member ? undefined : deadlines[id],
      wins,
      bet,
      scored: !!result && collected === result && id === result.winner,
      scoreDelay: reduce ? 0 : index * .035,
    };
  };

  return (
    <section className={styles.seatsContainer}>
      {!ended && !result && pending.length > 0 && <div className={styles.notice}>
        After the countdown, missing bets default to zero and the game plays legal cards for offline seats.
        {seated && blocked && <button className="toolbar-button" onClick={() => send({ type: MessageType.EndStalledGame })}>End Game</button>}
      </div>}
      <PlayTable round={result?.round ?? round?.number ?? 0} champions={winners}
        seats={seats} sizes={result?.sizes ?? handSizes} userId={userId} trick={trick}
        trump={trump} active={highlighted} winner={result?.winner} reducedMotion={reduce}
        onCollected={() => setCollected(result)} seatBadge={seatBadge} name={name}
        betting={betting} canSubmitBet={seated && !submitted}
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
