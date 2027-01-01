import { memo, useEffect, useRef } from 'react';
import styles from './PlayTable.module.css';

export type FeltBounds = {
  width: number;
  height: number;
  centerOffsetY: number;
  radiusX: number;
  radiusY: number;
};

// Draw in integer scanlines so the rim steps stay crisp in either orientation.
function drawTable(canvas: HTMLCanvasElement): FeltBounds | null {
  const palette = getComputedStyle(canvas);
  const shadowSpace = parseFloat(palette.getPropertyValue('--table-shadow-space'));
  const tableHeight = canvas.clientHeight - shadowSpace;
  const pixel = Math.max(2, Math.round(Math.min(canvas.clientWidth, tableHeight) / 156));
  const w = canvas.width = Math.round(canvas.clientWidth / pixel);
  const h = Math.round(tableHeight / pixel);
  canvas.height = Math.round(canvas.clientHeight / pixel);
  const ctx = canvas.getContext('2d');
  if (!ctx || Math.min(w, h) < 32) return null;

  const depth = Math.min(12, Math.max(6, Math.round(Math.min(w, h) / 12)));
  const topHeight = h - depth;
  const cx = w / 2;
  const cy = topHeight / 2;
  const rimScale = Math.min(1, Math.min(w, topHeight) / 40);
  const oval = (rimInset: number, drop: number, color: string | CanvasPattern) => {
    const inset = Math.round(rimInset * rimScale);
    ctx.fillStyle = color;
    const ry = cy - inset;
    for (let y = inset; y < topHeight - inset; y++) {
      const edge = Math.round(cx - (cx - inset) * Math.sqrt(1 - ((y + .5 - cy) / ry) ** 2));
      ctx.fillRect(edge, y + drop, w - 2 * edge, 1);
    }
  };

  const color = (name: string) => palette.getPropertyValue('--koi-' + name).trim();
  const ink = color('ink');

  // Project the silhouette down and right onto the water below the table.
  const shadowRows = canvas.height - h;
  const shadowInset = Math.max(1, Math.round(shadowRows / 4));
  const shadowDrop = depth + shadowRows;
  const castShadow = palette.getPropertyValue('--river-shadow').trim();
  ctx.save();
  ctx.translate(Math.round(shadowInset * rimScale), 0);
  ctx.globalAlpha = .2;
  oval(shadowInset, shadowDrop, castShadow);
  ctx.globalAlpha = .24;
  oval(shadowInset + 2, shadowDrop - 1, castShadow);
  ctx.restore();

  // Offset the lower layers so the front edge reads as a shaded side wall.
  oval(0, depth, ink);
  oval(1, depth - 2, color('shadow'));
  oval(1, Math.round(depth / 2), color('red'));

  // Shift the bevel inward and down to give its upper edge a wider highlight.
  oval(0, 0, ink);
  oval(2, 0, color('gold'));
  oval(4, 1, color('orange'));
  oval(7, 0, color('shade'));
  oval(9, 0, color('trim'));
  oval(11, 1, ink);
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
  const feltInset = 15;
  const feltDrop = 2;
  oval(feltInset, feltDrop, ctx.createPattern(tile, 'repeat') ?? color('felt'));

  // Allow one bitmap pixel for the rounding of the stepped edge.
  const inset = Math.round(feltInset * rimScale) + 1;
  const scaleX = canvas.clientWidth / w;
  const scaleY = canvas.clientHeight / canvas.height;
  return {
    width: canvas.clientWidth,
    height: tableHeight,
    centerOffsetY: (cy + feltDrop) * scaleY - tableHeight / 2,
    radiusX: (cx - inset) * scaleX,
    radiusY: (cy - inset) * scaleY,
  };
}

export default memo(function PixelTable({ onFeltResize }: { onFeltResize: (felt: FeltBounds | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const observer = new ResizeObserver(() => onFeltResize(drawTable(canvas)));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [onFeltResize]);
  return <canvas ref={ref} className={styles.felt} aria-hidden="true" />;
});
