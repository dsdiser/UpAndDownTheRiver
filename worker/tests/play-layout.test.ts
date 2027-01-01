import { expect, it } from 'vitest';
import { layoutPlayedCards, seatPosition } from '../../client/components/player-seats/play-layout';

it('leaves room above and below the reference cards on a short table', () => {
  const felt = { width: 890, height: 420, radiusX: 390, radiusY: 150, centerOffsetY: -8 };
  const card = { width: 75, height: 105 };
  const reference = { left: -80, right: 78, top: -74, bottom: 56 };
  const seats = [seatPosition(0, 2), seatPosition(1, 2)];
  const layout = layoutPlayedCards(felt, card, seats, reference);
  expect(layout).not.toBeNull();
  expect(layout!.scale).toBeLessThan(1);

  const [bottom, top] = layout!.positions;
  const halfHeight = card.height * layout!.scale / 2;
  expect(bottom.y - halfHeight).toBeGreaterThanOrEqual(reference.bottom);
  expect(top.y + halfHeight).toBeLessThanOrEqual(reference.top);
  expect(bottom.y + halfHeight).toBeLessThan(felt.centerOffsetY + felt.radiusY);
  expect(top.y - halfHeight).toBeGreaterThan(felt.centerOffsetY - felt.radiusY);
});
