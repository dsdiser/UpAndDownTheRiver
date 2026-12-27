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

const arrowPath = 'M0 0h3v1h1v1h1v1h1v1h1v1H6v1H5v1H4v1H3v1H0V8h1V7h1V6h1V5h1V4H3V3H2V2H1V1H0Z';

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
  onCollected, betting, canBet, betControls, renderPlayer, name }: Props) {
  const start = Math.max(0, seats.indexOf(userId));
  const position = (id: string) => seatPosition(seats.indexOf(id) - start, seats.length);
  const target = winner && position(winner);
  return (
    <div className={styles.stage}>
      <div className={styles.oval}>
        <PixelTable />
        {!betting && seats.length > 1 && (
          <div role="img" aria-label="Play proceeds clockwise" data-crowded={seats.length >= 7}>
            {seats.map((id, i) => (
              <div key={id} className={styles.chevron}
                style={{ '--angle': `${(i - start + .5) / seats.length}turn` } as CSSProperties}
                data-next={!winner && id === active}
                data-pulse={!winner && id === trick.at(-1)?.userId}>
                <svg viewBox="0 0 13 9" fill="currentColor" aria-hidden="true">
                  <path d={arrowPath} />
                  <path transform="translate(6)" d={arrowPath} />
                </svg>
              </div>
            ))}
          </div>
        )}
        {seats.map(id => {
          const { x, y } = position(id);
          return (
            <div className={styles.seat} key={id} style={{ left: `${50 + x}%`, top: `${50 + y}%` }}
              role="group" aria-label={name(id)} data-active={id === active} data-winner={id === winner}>
              {id !== userId && <Backs count={sizes[id] ?? 0} />}
              <div className={styles.badge}>{renderPlayer(id)}</div>
            </div>
          );
        })}
        <div className={styles.middle} data-betting={betting}>
          <h2 aria-live="polite">
            {(canBet || (!betting && !winner && active === userId)) &&
              <>{canBet ? 'Place your bet' : 'Your turn'}<span className={styles.bounce}>!</span></>}
          </h2>
          <div className={styles.reference}>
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
          {betControls && <div className={styles.bet}>{betControls}</div>}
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
