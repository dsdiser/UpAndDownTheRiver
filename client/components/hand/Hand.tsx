import React, { useState, useMemo, useCallback, useContext, useEffect } from 'react';
import { useAtomValue } from 'jotai';
import styles from './Hand.module.css';
import { Card } from '../card/Card';
import {
  playerHandAtom, trickResultAtom,
  activePlayerIdAtom,
  currentTrickAtom,
  trumpCardAtom,
} from '../../state/gameAtoms';
import { userAtom } from '../../state/userAtoms';
import { cardRank, cardSuit, requiredSuit } from '../../../types/card-rules';
import { allPlayingCards, cardSuits, type CardFace, type CardSuit } from '../../types/cards';
import { WebsocketContext } from '../../context/WebsocketContext';
import { MessageType } from '../../../types/messages';
import { gameStateAtom } from '../../state/gameStateAtom';
import { GameState } from '../../types/gameState';
import useComponentVisible from '../../hooks/useComponentInteractive';

function compareCards(a: CardFace, b: CardFace) {
  const suitOrder = (card: CardFace) => cardSuits.indexOf(cardSuit(card) as CardSuit);
  return suitOrder(a) - suitOrder(b) || cardRank(b) - cardRank(a);
}

export const Hand: React.FC = () => {
  const { ref, isComponentVisible } = useComponentVisible(true);
  const user = useAtomValue(userAtom);
  const hand = useAtomValue(playerHandAtom);
  const result = useAtomValue(trickResultAtom);
  const playerHand = result?.hand ?? hand;
  const activePlayerId = useAtomValue(activePlayerIdAtom);
  const currentTrick = useAtomValue(currentTrickAtom);
  const trumpCard = useAtomValue(trumpCardAtom);
  const send = useContext(WebsocketContext);
  const gameState = useAtomValue(gameStateAtom);

  const [hoveredCardIndex, setHoveredCardIndex] = useState<number | null>(null);
  const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);

  const isMyTurn = !result && gameState === GameState.PlayingTricks && user?.id === activePlayerId;

  // Clear selection when clicking outside the hand
  useEffect(() => {
    if (!isMyTurn || !isComponentVisible) {
      setHoveredCardIndex(null);
      setSelectedCardIndex(null);
    }
  }, [isComponentVisible, isMyTurn, playerHand]);

  const playCard = useCallback(
    (cardFace: CardFace) => {
      send({
        type: MessageType.CardPlayRequest,
        card: cardFace,
      });
    },
    [send]
  );

  const handleCardSelectionChange = useCallback((index: number, isSelected: boolean) => {
    if (isSelected) setSelectedCardIndex(index);
    else setSelectedCardIndex(prev => prev === index ? null : prev);
  }, []);

  const cardStatuses = useMemo(() => {
    const required = requiredSuit(playerHand, currentTrick, trumpCard);
    const disabled = gameState === GameState.Betting ? 'Cannot play cards during betting phase'
      : !isMyTurn ? "It's not your turn" : undefined;
    return (playerHand as CardFace[]).slice().sort(compareCards).map(card => {
      const reason = disabled ?? (required && cardSuit(card) !== required.suit ? required.reason : undefined);
      return { card, reason, canPlay: !reason };
    });
  }, [playerHand, currentTrick, trumpCard, gameState, isMyTurn]);

  const getCardImagePath = (cardFace: CardFace): string => {
    const card = allPlayingCards.find((c) => c.face === cardFace);
    return card?.imagePath ?? '/images/cards/card_empty.png';
  };

  /**
   * Calculate fan effect for a card based on hovered card index
   * Cards rotate and shift to create an arc/fan pattern around the hovered card
   */
  const getFanEffect = useCallback(
    (cardIndex: number): { x: number; y: number; rotate: number } => {
      if (hoveredCardIndex === cardIndex) {
        return { x: 0, y: -20, rotate: 0 };
      } else if (hoveredCardIndex === null) {
        return { x: 0, y: 0, rotate: 0 };
      }
      const distance = cardIndex - hoveredCardIndex;
      const maxRotation = 10; // Maximum rotation in degrees
      const maxOffset = 10; // Maximum horizontal shift
      // Calculate effect strength based on distance
      const effectStrength = Math.min(Math.abs(distance) * 0.2, 0.6); // increase effect for farther cards
      // Direction: left cards rotate/shift left, right cards rotate/shift right
      const direction = distance < 0 ? -1 : 1;
      // Rotation increases with distance from hovered card
      const rotation = direction * maxRotation * effectStrength;
      // Horizontal offset creates the fan spread
      const offset = maxOffset;

      return {
        x: direction * offset,
        y: 8 * effectStrength, // Slight vertical lift for nearby cards
        rotate: rotation,
      };
    },
    [hoveredCardIndex]
  );

  return (
    <div
      ref={ref}
      className={styles.handContainer}
      style={{ '--gaps': Math.max(1, cardStatuses.length - 1) } as React.CSSProperties}
    >
      {cardStatuses.map(({ card, canPlay, reason }, index) => (
        <Card
          key={card}
          dealIndex={index}
          cardFace={card}
          imagePath={getCardImagePath(card)}
          canPlay={canPlay}
          disabledReason={reason}
          onPlay={playCard}
          fanEffect={getFanEffect(index)}
          onMouseEnter={() => setHoveredCardIndex(index)}
          onMouseLeave={() => setHoveredCardIndex(null)}
          isSelected={selectedCardIndex === index}
          onSelectionChange={(isSelected) => handleCardSelectionChange(index, isSelected)}
          style={{
            zIndex: selectedCardIndex === index ? 20 : index === hoveredCardIndex ? 10 : index,
          }}
        />
      ))}
    </div>
  );
};

export default Hand;
