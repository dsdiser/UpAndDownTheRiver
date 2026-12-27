import { Waves } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import type { PlayedCard } from '../../../types/messages';
import PixelTable from './PixelTable';
import styles from './PlayTable.module.css';

type Props = {
  seats: string[];
  userId: string;
  sizes: Record<string, number>;
  trick: PlayedCard[];
  trump: string | null;
  active: string | null;
  winner?: string;
  onCollected: () => void;
  round: string;
  betting: boolean;
  betControls?: ReactNode;
  renderPlayer: (id: string) => ReactNode;
  name: (id: string) => string;
};

// Clockwise from six o'clock. Spectators see the first seat at the bottom.
function seatPosition(index: number, count: number) {
  const angle = 2 * Math.PI * index / count;
  return { x: -49 * Math.sin(angle), y: 49 * Math.cos(angle) };
}

function CardFace({ face }: { face: string }) {
  const [suit, rank] = face.split('_');
  return <img src={`/images/cards/card_${face}.png`} alt={`${rank.replace(/^0/, '')} of ${suit}`} />;
}

function Backs({ count }: { count: number }) {
  const spread = Math.min(15, 58 / Math.max(count - 1, 1));
  return (
    <div className={styles.backs} role="img" aria-label={`${count} cards remaining`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}
          style={{ transform: `rotate(${(i - (count - 1) / 2) * spread}deg)` }}>
          <Waves aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

export default function PlayTable({ seats, userId, sizes, trick, trump, active, winner,
  onCollected, round, betting, betControls, renderPlayer, name }: Props) {
  const start = Math.max(0, seats.indexOf(userId));
  const position = (id: string) => seatPosition(seats.indexOf(id) - start, seats.length);
  const target = winner && position(winner);
  return (
    <div className={styles.stage}>
      <div className={styles.direction}>
        {round}
        <svg viewBox="0 0 68 22" width="68" height="22" fill="none" stroke="currentColor"
          strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Clockwise play">
          <path d="M3 17Q33 -6 64 17M61 6L64 17L52 18" />
        </svg>
        Clockwise
      </div>
      <div className={styles.oval}>
        <PixelTable />
        {seats.map(id => {
          const { x, y } = position(id);
          return (
            <div className={styles.seat} key={id} style={{ left: `${50 + x}%`, top: `${50 + y}%` }}
              role="group" aria-label={name(id)} data-active={id === active} data-winner={id === winner}>
              {id === userId
                ? betControls && <div className={styles.bet}>{betControls}</div>
                : <Backs count={sizes[id] ?? 0} />}
              <div className={styles.badge}>{renderPlayer(id)}</div>
            </div>
          );
        })}
        <div className={styles.middle}>
          <h2 aria-live="polite">
            {!winner && active === userId && <>Your turn<span className={styles.bounce}>!</span></>}
          </h2>
          <div className={styles.reference} data-betting={!!betControls}>
            <div className={styles.spot}>
              <span>Trump</span>
              {trump && <CardFace face={trump} />}
            </div>
            {!betting && (
              <div className={styles.lead}>
                Lead
                <strong>{trick.length ? trick[0].card.split('_')[0] : 'Any suit'}</strong>
              </div>
            )}
          </div>
          <div className={styles.play} aria-label="Cards in play" data-complete={!!winner}>
            <div className={styles.cards} style={target ? {
              '--winner-x': `${target.x}cqw`, '--winner-y': `${target.y}cqh`,
            } as CSSProperties : undefined}
              onAnimationEnd={event => {
                if (event.target === event.currentTarget && winner) onCollected();
              }}>
              {trick.map(({ card, userId: owner }) => {
                const { x, y } = position(owner);
                return (
                  <div key={owner + card} className={styles.toss} data-winning={owner === winner}
                    aria-label={name(owner)} style={{
                      '--seat-x': `${x}cqw`, '--seat-y': `${y}cqh`,
                    } as CSSProperties}>
                    <CardFace face={card} />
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
