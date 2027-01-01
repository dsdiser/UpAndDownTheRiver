import { motion, AnimatePresence } from 'motion/react';
import { memo, useCallback, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { cardSuit, trickCardStrength } from '../../../types/card-rules';
import type { PlayedCard } from '../../../types/messages';
import PixelTable, { type FeltBounds } from './PixelTable';
import TableSeat, { type SeatBadge } from './TableSeat';
import { trickAnimationTiming, trickCardArrivalMs, trickCollectionDelayMs } from './trick-animation';
import styles from './PlayTable.module.css';

type Props = {
  round: number;
  champions: string[];
  seats: string[];
  userId: string;
  sizes: Record<string, number>;
  trick: PlayedCard[];
  trump: string | null;
  active: string | null;
  winner?: string;
  reducedMotion: boolean;
  onCollected: () => void;
  betting: boolean;
  canSubmitBet: boolean;
  betControls?: ReactNode;
  seatBadge: (id: string, index: number) => SeatBadge;
  name: (id: string) => string;
};

// Clockwise from six o'clock. Spectators see the first seat at the bottom.
function seatPosition(index: number, count: number) {
  const angle = 2 * Math.PI * index / count;
  return { x: -49 * Math.sin(angle), y: 49 * Math.cos(angle) };
}

type PlayArea = FeltBounds & { cardWidth: number; cardHeight: number };
const playDistance = .61;

function playedPosition(seat: ReturnType<typeof seatPosition>, area: PlayArea | null) {
  if (!area) return { x: `${seat.x * playDistance}cqw`, y: `${seat.y * playDistance}cqh` };

  const dx = seat.x * playDistance * area.width / 100;
  const dy = seat.y * playDistance * area.height / 100 - area.centerOffsetY;
  const x = Math.abs(dx) / area.radiusX;
  const y = Math.abs(dy) / area.radiusY;
  const halfWidth = area.cardWidth / (2 * area.radiusX);
  const halfHeight = area.cardHeight / (2 * area.radiusY);
  if (Math.hypot(x + halfWidth, y + halfHeight) <= 1) {
    return { x: `${dx}px`, y: `${dy + area.centerOffsetY}px` };
  }

  // Pull the card toward the felt center until its farthest corner fits.
  const squaredDistance = x * x + y * y;
  const dot = x * halfWidth + y * halfHeight;
  const clearance = 1 - halfWidth * halfWidth - halfHeight * halfHeight;
  const scale = clearance > 0 ? clearance / (dot + Math.sqrt(dot * dot + squaredDistance * clearance)) : 0;
  return { x: `${dx * scale}px`, y: `${dy * scale + area.centerOffsetY}px` };
}

function CardFace({ face, fromHand }: { face: string; fromHand?: boolean }) {
  const [suit, rank] = face.split('_');
  return <motion.img layoutId={fromHand ? `card-${face}` : undefined} transition={{ layout: { duration: trickCardArrivalMs / 1000, ease: "easeOut" } }} src={`/images/cards/card_${face}.png`} alt={`${rank.replace(/^0/, '')} of ${suit}`} />;
}

const StaticCardFace = memo(CardFace);

export default function PlayTable({ round, champions, seats, userId, sizes, trick, trump, active, winner,
  reducedMotion, onCollected, betting, canSubmitBet, betControls, seatBadge, name }: Props) {
  const playRef = useRef<HTMLDivElement>(null);
  const [playArea, setPlayArea] = useState<PlayArea | null>(null);
  const handleFeltResize = useCallback((felt: FeltBounds | null) => {
    const play = playRef.current;
    setPlayArea(felt && play ? { ...felt, cardWidth: play.offsetWidth + 1, cardHeight: play.offsetHeight + 1 } : null);
  }, []);
  const start = Math.max(0, seats.indexOf(userId));
  const position = (id: string) => seatPosition(seats.indexOf(id) - start, seats.length);
  const target = winner && position(winner);
  const leadSuit = trick[0] ? cardSuit(trick[0].card) : '';
  const trumpSuit = trump ? cardSuit(trump) : null;
  const strength = ({ card }: PlayedCard) => trickCardStrength(card, leadSuit, trumpSuit);
  const displayedTrick = winner ? [...trick].sort((a, b) => strength(a) - strength(b)) : trick;
  const showTurn = active === userId && (betting ? canSubmitBet : !winner);
  return (
    <div className={styles.stage}>
      <div className={styles.oval}>
        <PixelTable onFeltResize={handleFeltResize} />
        {seats.map((id, index) => {
          const { x, y } = seatPosition(index - start, seats.length);
          return (
            <TableSeat key={id} id={id} label={name(id)} local={id === userId} x={x} y={y}
              round={round} cardCount={id === userId ? 0 : sizes[id] ?? 0} champion={champions.includes(id)}
              active={id === active} betting={betting} winner={id === winner && id === active} {...seatBadge(id, index)} />
          );
        })}
        <div className={styles.middle} data-betting={betting} data-complete={!!winner} data-reduced-motion={reducedMotion} style={{
          ...trickAnimationTiming, '--collect-delay': `${trickCollectionDelayMs(trick.length)}ms`,
        } as CSSProperties}>
          <h2 key={betting ? 'bet' : active ?? 'idle'} aria-live="polite">
            {showTurn && <>{betting ? 'Your turn to bet' : 'Your turn'}<span className={styles.bounce}>!</span></>}
          </h2>
          <div className={styles.reference}>
            <motion.div layout className={styles.spot} transition={{ layout: { duration: .38, ease: "easeInOut" } }}>
              <span>Trump</span>
              <AnimatePresence mode="wait">
                {trump && <motion.div key={round} className={styles.face}
                  initial={{ rotateY: 90, scale: .65 }} animate={{ rotateY: 0, scale: 1 }}
                  transition={{ delay: .44, duration: .28 }}
                  exit={{ rotateY: -90, scale: .6, transition: { delay: 0, duration: .18 } }}>
                  <StaticCardFace face={trump} />
                </motion.div>}
              </AnimatePresence>
            </motion.div>
            {!betting && (
              <div className={styles.lead}>
                Lead:
                <strong>{leadSuit || 'Any suit'}</strong>
              </div>
            )}
          </div>
          {betControls && <motion.div layoutId="prediction" className={styles.bet}>{betControls}</motion.div>}
          <div ref={playRef} className={styles.play} aria-label="Cards in play">
            <div className={styles.cards} key={trick[0]?.card ?? "empty"} style={target ? {
              '--winner-x': `${target.x}cqw`, '--winner-y': `${target.y}cqh`,
            } as CSSProperties : undefined}
              onAnimationEnd={event => {
                if (event.target === event.currentTarget && winner) onCollected();
              }}>
              {displayedTrick.map(({ card, userId: owner }, index) => {
                const seat = position(owner);
                const played = playedPosition(seat, playArea);
                return (
                  <div key={owner + card} className={styles.toss} data-local={owner === userId}
                    role="group" aria-label={winner ? `${index + 1} of ${trick.length}, weakest to strongest, ${name(owner)}` : name(owner)} style={{
                      '--seat-x': `${seat.x}cqw`, '--seat-y': `${seat.y}cqh`,
                      '--card-x': played.x, '--card-y': played.y,
                      '--stack-index': index, '--stack-offset': (trick.length - 1) / 2 - index,
                    } as CSSProperties}>
                    <div className={styles.landing}>
                      {owner === userId ? <CardFace face={card} fromHand /> : <StaticCardFace face={card} />}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
