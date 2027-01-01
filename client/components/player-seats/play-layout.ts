import type { FeltBounds } from './PixelTable';

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Bounds = { left: number; right: number; top: number; bottom: number };

// Clockwise from six o'clock. Spectators see the first seat at the bottom.
export function seatPosition(index: number, count: number): Point {
  const angle = 2 * Math.PI * index / count;
  return { x: -49 * Math.sin(angle), y: 49 * Math.cos(angle) };
}

export const playDistance = .61;
const cardGap = 6;
const minimumScale = .35;

function outsideReference(point: Point, halfWidth: number, halfHeight: number, reference: Bounds) {
  return point.x + halfWidth <= reference.left || point.x - halfWidth >= reference.right ||
    point.y + halfHeight <= reference.top || point.y - halfHeight >= reference.bottom;
}

export function layoutPlayedCards(felt: FeltBounds, card: Size, seats: Point[], reference: Bounds) {
  for (let scale = 1; scale >= minimumScale - .001; scale -= .05) {
    const halfWidth = card.width * scale / 2 + cardGap / 2;
    const halfHeight = card.height * scale / 2 + cardGap / 2;
    const positions: Point[] = [];
    const fits = seats.every(seat => {
      const dx = seat.x * playDistance * felt.width / 100;
      const dy = seat.y * playDistance * felt.height / 100 - felt.centerOffsetY;
      const x = Math.abs(dx) / felt.radiusX;
      const y = Math.abs(dy) / felt.radiusY;
      const width = halfWidth / felt.radiusX;
      const height = halfHeight / felt.radiusY;
      const clearance = 1 - width * width - height * height;
      if (clearance <= 0) return false;

      // The farthest card corner must fit inside the felt ellipse.
      const distance = x * x + y * y;
      const dot = x * width + y * height;
      const limit = clearance / (dot + Math.sqrt(dot * dot + distance * clearance));
      const pointAt = (distance: number) => ({ x: dx * distance, y: dy * distance + felt.centerOffsetY });
      let position = pointAt(Math.min(1, limit));
      if (!outsideReference(position, halfWidth, halfHeight, reference)) {
        // Keep the seat's direction and move its card out toward the rim.
        position = pointAt(limit);
        if (!outsideReference(position, halfWidth, halfHeight, reference)) return false;
      }
      if (positions.some(other => Math.abs(position.x - other.x) < 2 * halfWidth &&
        Math.abs(position.y - other.y) < 2 * halfHeight)) return false;

      positions.push(position);
      return true;
    });
    if (fits) return { positions, scale };
  }
  return null;
}
