import type { CardPlayedMessage, CardFace, GameStateSyncMessage } from '../../types/messages';

/** Apply authoritative hand updates from game messages for the current user. */
export function applyHandMessage(
  hand: CardFace[],
  userId: string | undefined,
  message: CardPlayedMessage | GameStateSyncMessage
): CardFace[] {
  if (message.type === 'game:state:sync') {
    return userId && message.playerHands ? [...(message.playerHands[userId] ?? [])] : hand;
  }

  if (message.userId !== userId) return hand;
  const index = hand.indexOf(message.card);
  return index === -1 ? hand : [...hand.slice(0, index), ...hand.slice(index + 1)];
}
