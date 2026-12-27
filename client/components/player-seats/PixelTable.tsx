import { useEffect, useRef } from 'react';
import styles from './PlayTable.module.css';

// Draw in integer scanlines so the rim steps stay crisp in either orientation.
function drawTable(canvas: HTMLCanvasElement) {
  const pixel = Math.max(2, Math.round(Math.min(canvas.clientWidth, canvas.clientHeight) / 156));
  const w = canvas.width = Math.round(canvas.clientWidth / pixel);
  const h = canvas.height = Math.round(canvas.clientHeight / pixel);
  const ctx = canvas.getContext('2d');
  if (!ctx || Math.min(w, h) < 32) return;

  const cx = w / 2;
  const cy = (h - 6) / 2;
  const oval = (inset: number, drop: number, color: string | CanvasPattern) => {
    ctx.fillStyle = color;
    const ry = cy - inset;
    for (let y = inset; y < h - 6 - inset; y++) {
      const edge = Math.round(cx - (cx - inset) * Math.sqrt(1 - ((y + .5 - cy) / ry) ** 2));
      ctx.fillRect(edge, y + drop, w - 2 * edge, 1);
    }
  };

  const styles = getComputedStyle(canvas);
  const color = (name: string) => styles.getPropertyValue('--koi-' + name).trim();
  const ink = color('ink');
  const gold = color('gold');
  const pearl = color('pearl');
  const wake = color('wake');
  oval(0, 6, ink);
  oval(2, 5, color('shadow'));
  oval(2, 3, color('red'));
  oval(0, 0, ink);
  oval(2, 0, gold);
  oval(4, 0, color('orange'));
  oval(7, 0, color('shade'));
  oval(9, 0, color('trim'));
  oval(11, 0, ink);
  oval(13, 0, color('deep'));
  oval(14, 2, color('edge'));

  // Stamp staggered rows of scales into a repeating tile.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 16;
  const pattern = tile.getContext('2d')!;
  pattern.fillStyle = color('felt');
  pattern.fillRect(0, 0, 16, 16);
  pattern.fillStyle = color('scales');
  pattern.globalAlpha = .22;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const radiusSquared = ((x + (y < 8 ? 0 : 8)) % 16 - 8) ** 2 + (y % 8) ** 2;
      if (radiusSquared >= 48 && radiusSquared < 64) pattern.fillRect(x, y, 1, 1);
    }
  }
  oval(15, 2, ctx.createPattern(tile, 'repeat') ?? color('felt'));

  const fish = [
    '...........kkk..........',
    '..........krrrkkk.......',
    'kk......kkkooooookkk....',
    'kwkk..kkwwwwrrrwwwwwkk..',
    'kwwwkkwwwwwrrrrrwwwwwk..',
    '.krrrwwoowwwrrrwwwwkwok.',
    '..krrowooowwwwwwwwwkwwk.',
    '.krwwwwooowwwwrrrwwwwok.',
    'kwwwkksssswwwwrrrwwwkk..',
    'kwkk..kkkksssssssskk....',
    'kk........kkkoookk......',
    '............krrrk.......',
    '.............kkk........',
  ];
  const paints: Record<string, string> = {
    k: ink, r: color('spot'), o: color('fin'), w: pearl, s: color('belly'),
  };
  for (let i = 0; i < 8; i++) {
    const angle = (i + .5) * Math.PI / 4;
    const x = Math.round(cx + (cx - 14) * Math.cos(angle));
    const y = Math.round(cy + (cy - 14) * Math.sin(angle));
    ctx.save();
    ctx.translate(x, y);
    if (Math.abs(Math.cos(angle)) > .5) {
      if (y < cy) ctx.scale(-1, 1);
      fish.forEach((row, j) => [...row].forEach((key, k) => {
        if (key === '.') return;
        ctx.fillStyle = paints[key];
        ctx.fillRect(k - 12, j - 6, 1, 1);
      }));
      ctx.fillStyle = wake;
      ctx.fillRect(-23, 2, 7, 1);
      ctx.fillRect(14, -4, 3, 1);
      ctx.fillRect(15, -5, 1, 3);
      ctx.fillStyle = pearl;
      ctx.fillRect(-17, -2, 5, 1);
      ctx.fillRect(17, -7, 3, 1);
      ctx.fillRect(18, -8, 1, 3);
    } else {
      ctx.fillStyle = gold;
      ctx.fillRect(-3, 0, 7, 1);
      ctx.fillRect(0, -3, 1, 7);
      ctx.fillRect(-1, -1, 3, 3);
      ctx.fillStyle = pearl;
      ctx.fillRect(0, 0, 1, 1);
    }
    ctx.restore();
  }
}

export default function PixelTable() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const observer = new ResizeObserver(() => drawTable(canvas));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return <canvas ref={ref} className={styles.felt} aria-hidden="true" />;
}
