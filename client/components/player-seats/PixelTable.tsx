import { useEffect, useRef } from 'react';
import styles from './PlayTable.module.css';

// Draw in integer scanlines so the rim steps stay crisp in either orientation.
function drawTable(canvas: HTMLCanvasElement) {
  const pixel = Math.max(2, Math.round(Math.min(canvas.clientWidth, canvas.clientHeight) / 106));
  const w = canvas.width = Math.round(canvas.clientWidth / pixel);
  const h = canvas.height = Math.round(canvas.clientHeight / pixel);
  const ctx = canvas.getContext('2d');
  if (!ctx || Math.min(w, h) < 32) return;

  const cx = w / 2;
  const cy = (h - 4) / 2;
  const oval = (inset: number, drop: number, color: string) => {
    ctx.fillStyle = color;
    const ry = cy - inset;
    for (let y = inset; y < h - 4 - inset; y++) {
      const edge = Math.round(cx - (cx - inset) * Math.sqrt(1 - ((y + .5 - cy) / ry) ** 2));
      ctx.fillRect(edge, y + drop, w - 2 * edge, 1);
    }
  };

  const ink = '#071729';
  oval(0, 4, ink);
  oval(1, 3, '#572b32');
  oval(1, 2, '#a55137');
  oval(0, 0, ink);
  oval(1, 0, '#ffe29b');
  oval(1, 1, '#e7994e');
  oval(3, 1, '#ae5736');
  oval(5, 0, ink);
  oval(6, 0, '#06404b');
  oval(7, 1, '#096163');
  oval(9, 1, '#0c726c');
  oval(11, 1, '#3d9c84');
  oval(12, 1, '#106d69');

  // Small flecks of felt and square brass studs around the wooden rail.
  for (let y = 14; y < h - 16; y += 4) {
    for (let x = 14 + y % 8; x < w - 14; x += 8) {
      if (((x - cx) / (cx - 14)) ** 2 + ((y - cy) / (cy - 14)) ** 2 < 1) {
        ctx.fillStyle = y % 8 < 4 ? '#147772' : '#0d6565';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  for (let i = 0; i < 16; i++) {
    const angle = (i + .5) * Math.PI / 8;
    const x = Math.round(cx + (cx - 3) * Math.cos(angle)) - 1;
    const y = Math.round(cy + (cy - 3) * Math.sin(angle)) - 1;
    ctx.fillStyle = '#733737';
    ctx.fillRect(x, y, 2, 2);
    ctx.fillStyle = '#fff1ae';
    ctx.fillRect(x, y, 2, 1);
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
