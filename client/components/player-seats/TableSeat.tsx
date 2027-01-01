import { AnimatePresence, motion } from 'motion/react';
import { memo, useEffect, useState, type CSSProperties } from 'react';
import { Avatar } from '../avatar/Avatar';
import styles from './PlayTable.module.css';

export type SeatBadge = {
  avatar?: string;
  offlineUntil?: number;
  showScore: boolean;
  wins: number;
  bet: number | '–';
  scored: boolean;
  scoreDelay: number;
};

type TableSeatProps = SeatBadge & {
  id: string;
  label: string;
  local: boolean;
  x: number;
  y: number;
  round: number;
  cardCount: number;
  champion: boolean;
  active: boolean;
  winner: boolean;
};

const SeatAvatar = memo(Avatar);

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

const Backs = memo(function Backs({ count, x, y }: { count: number; x: number; y: number }) {
  const spread = Math.min(12, 48 / Math.max(count - 1, 1));
  return (
    <div className={styles.backs} role="img" aria-label={`${count} cards remaining`}>
      {Array.from({ length: count }, (_, i) => (
        <img key={i}
          src="/images/cards/card_back.png" alt="" draggable={false}
          style={{
            '--dx': `${-x}cqw`, '--dy': `${-y}cqh`,
            '--delay': `${.3 + i * .045}s`,
            transform: `rotate(${(i - (count - 1) / 2) * spread}deg)`,
          } as CSSProperties} />
      ))}
    </div>
  );
});

export default memo(function TableSeat({
  id, label, local, x, y, round, cardCount, champion, active, winner,
  avatar, offlineUntil, showScore, wins, bet, scored, scoreDelay,
}: TableSeatProps) {
  return (
    <div className={styles.seat} style={{ left: `${50 + x}%`, top: `${50 + y}%` }}
      role="group" aria-label={label} data-champion={champion} data-active={active} data-winner={winner}>
      {!local && <Backs key={round} x={x} y={y} count={cardCount} />}
      <div className={styles.badge}>
        <motion.div layoutId={`seat-${id}`} transition={{ layout: { duration: .5, ease: [.22, 1, .36, 1] } }}>
          <SeatAvatar userId={id} avatar={avatar} />
        </motion.div>
        <AnimatePresence>
          {offlineUntil != null ? <Offline key="offline" until={offlineUntil} /> :
            showScore && <motion.span key="score" exit={{ opacity: 0, scale: .5 }}
              layoutId={local ? 'prediction' : undefined}
              data-scored={scored}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              transition={{ duration: .18, delay: scoreDelay, layout: { duration: .36 } }}
              title={`${wins} won / ${bet} bet`} aria-label={`${wins} tricks won, bet ${bet}`}>{wins} / {bet}</motion.span>}
        </AnimatePresence>
      </div>
    </div>
  );
});
