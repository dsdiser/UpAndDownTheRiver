import { motion, AnimatePresence } from 'motion/react';
import { Waves } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { PlayedCard } from '../../../types/messages';
import PixelTable from './PixelTable';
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
  onCollected: () => void;
  betting: boolean;
  canBet: boolean;
  betControls?: ReactNode;
  renderPlayer: (id: string) => ReactNode;
  name: (id: string) => string;
};

// Clockwise from six o'clock. Spectators see the first seat at the bottom.
function seatPosition(index: number, count: number) {
  const angle = 2 * Math.PI * index / count;
  return { x: -49 * Math.sin(angle), y: 49 * Math.cos(angle) };
}

function CardFace({ face, fromHand }: { face: string; fromHand?: boolean }) {
  const [suit, rank] = face.split('_');
  return <motion.img layoutId={fromHand ? `card-${face}` : undefined} transition={{ layout: { duration: .32, ease: "easeOut" } }} src={`/images/cards/card_${face}.png`} alt={`${rank.replace(/^0/, '')} of ${suit}`} />;
}

function Backs({ count, x, y }: { count: number; x: number; y: number }) {
  const spread = Math.min(15, 58 / Math.max(count - 1, 1));
  return (
    <div className={styles.backs} role="img" aria-label={`${count} cards remaining`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}
          style={{
            '--dx': `${-x}cqw`, '--dy': `${-y}cqh`,
            '--delay': `${.3 + i * .045}s`,
            transform: `rotate(${(i - (count - 1) / 2) * spread}deg)`,
          } as CSSProperties}>
          <Waves aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

export default function PlayTable({ round, champions, seats, userId, sizes, trick, trump, active, winner,
  onCollected, betting, canBet, betControls, renderPlayer, name }: Props) {
  const start = Math.max(0, seats.indexOf(userId));
  const position = (id: string) => seatPosition(seats.indexOf(id) - start, seats.length);
  const target = winner && position(winner);
  return (
    <div className={styles.stage}>
      <div className={styles.oval}>
        <PixelTable />
        {seats.map(id => {
          const { x, y } = position(id);
          return (
            <div className={styles.seat} key={id} style={{ left: `${50 + x}%`, top: `${50 + y}%` }}
              role="group" aria-label={name(id)} data-champion={champions.includes(id)} data-active={id === active} data-winner={id === winner}>
              {id !== userId && <Backs key={round} x={x} y={y} count={sizes[id] ?? 0} />}
              <div className={styles.badge}>{renderPlayer(id)}</div>
            </div>
          );
        })}
        <div className={styles.middle} data-betting={betting}>
          <h2 key={canBet ? "bet" : active ?? "idle"} aria-live="polite">
            {(canBet || (!betting && !winner && active === userId)) &&
              <>{canBet ? 'Place your bet' : 'Your turn'}<span className={styles.bounce}>!</span></>}
          </h2>
          <div className={styles.reference}>
            <motion.div layout className={styles.spot} transition={{ layout: { duration: .38, ease: "easeInOut" } }}>
              <span>Trump</span>
              <AnimatePresence mode="wait">
                {trump && <motion.div key={round} className={styles.face}
                  initial={{ rotateY: 90, scale: .65 }} animate={{ rotateY: 0, scale: 1 }}
                  transition={{ delay: .44, duration: .28 }}
                  exit={{ rotateY: -90, scale: .6, transition: { delay: 0, duration: .18 } }}>
                  <CardFace face={trump} />
                </motion.div>}
              </AnimatePresence>
            </motion.div>
            {!betting && (
              <div className={styles.lead}>
                Lead
                <strong>{trick.length ? trick[0].card.split('_')[0] : 'Any suit'}</strong>
              </div>
            )}
          </div>
          {betControls && <motion.div layoutId="prediction" className={styles.bet}>{betControls}</motion.div>}
          <div className={styles.play} aria-label="Cards in play" data-complete={!!winner}>
            <div className={styles.cards} key={trick[0]?.card ?? "empty"} style={target ? {
              '--winner-x': `${target.x}cqw`, '--winner-y': `${target.y}cqh`,
            } as CSSProperties : undefined}
              onAnimationEnd={event => {
                if (event.target === event.currentTarget && winner) onCollected();
              }}>
              {trick.map(({ card, userId: owner }) => {
                const { x, y } = position(owner);
                return (
                  <div key={owner + card} className={styles.toss} data-local={owner === userId} data-winning={owner === winner}
                    aria-label={name(owner)} style={{
                      '--seat-x': `${x}cqw`, '--seat-y': `${y}cqh`,
                    } as CSSProperties}>
                    <CardFace face={card} fromHand={owner === userId} />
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
