import React, { useState, useCallback, useEffect } from 'react';
import { motion } from 'motion/react';
import { useGameReducedMotion } from '../../state/motion';
import styles from './Card.module.css';
import type { CardFace } from '../../types/cards';

interface CardProps {
  dealIndex: number;
  /** The card face to display (e.g., 'hearts_K') */
  cardFace: CardFace;
  /** Path to the card image (e.g., '/images/cards/card_hearts_K.png') */
  imagePath: string;
  /** Whether this card can be played */
  canPlay: boolean;
  /** Reason why the card can't be played (displayed in tooltip) */
  disabledReason?: string;
  /** Callback when card is played */
  onPlay: (cardFace: CardFace) => void;
  /** Fan effect (x, y offset and rotation in degrees) */
  fanEffect?: { x: number; y: number; rotate: number };
  /** Mouse enter handler for fan effect coordination */
  onMouseEnter?: () => void;
  /** Mouse leave handler for fan effect coordination */
  onMouseLeave?: () => void;
  /** Whether this card is currently selected (mobile) - controlled by parent */
  isSelected?: boolean;
  /** Callback when selection state changes on mobile */
  onSelectionChange?: (isSelected: boolean) => void;
  /** Additional inline styles */
  style?: React.CSSProperties;
}

/**
 * Card component - displays individual playing card with responsive sizing.
 *
 * Interaction model:
 * - Web (desktop): Single click to play
 * - Mobile: First click to select, second click to play
 *
 * Disabled cards are greyed out and show tooltip explaining why.
 * Cards animate out when played successfully.
 * Cards cannot be played during betting phase.
 */
export const Card: React.FC<CardProps> = ({
  cardFace, dealIndex,
  imagePath,
  canPlay,
  disabledReason,
  onPlay,
  fanEffect = { x: 0, y: 0, rotate: 0 },
  onMouseEnter,
  onMouseLeave,
  isSelected = false,
  onSelectionChange,
  style,
}) => {
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const reduce = useGameReducedMotion();

  // Detect if device supports touch on mount
  useEffect(() => {
    const isTouchDevice = () =>
      (typeof window !== 'undefined' &&
        ('ontouchstart' in window ||
          (navigator as any).maxTouchPoints > 0 ||
          (navigator as any).msMaxTouchPoints > 0)) ||
      false;

    setIsTouchDevice(isTouchDevice());
  }, []);

  const handleClick = useCallback(() => {
    // During betting phase, cards cannot be played
    // If card can't be played, don't do anything
    if (!canPlay) {
      return;
    }

    // Mobile: first click selects, second click plays
    if (isTouchDevice) {
      if (!isSelected) {
        onSelectionChange?.(true);
      } else {
        // Second click - play the card
        onPlay(cardFace);
        onSelectionChange?.(false);
      }
    } else {
      // Web: single click plays immediately
      onPlay(cardFace);
    }
  }, [cardFace, canPlay, isTouchDevice, isSelected, onPlay, onSelectionChange]);

  return (
    <motion.div
      className={`${styles.cardContainer} ${!canPlay ? styles.disabled : ''} ${isSelected ? styles.selected : ''}`}
      onClick={handleClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{ ...style, '--deal-delay': `${.28 + dealIndex * .045}s` } as React.CSSProperties}
      layoutId={`card-${cardFace}`}
      initial={false}
      animate={{
        x: reduce ? 0 : fanEffect.x,
        y: reduce ? 0 : fanEffect.y - (canPlay ? 5 : 0),
        rotate: reduce ? 0 : fanEffect.rotate,
      }}
      transition={{ duration: .15, layout: { duration: .23 } }}
      title={disabledReason}
      role="button"
      tabIndex={canPlay ? 0 : -1}
      onKeyDown={(e) => {
        if (canPlay && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          handleClick();
        }
      }}
    >
      <img src={imagePath} alt={cardFace} className={styles.cardImage} draggable={false} />
    </motion.div>
  );
};

export default Card;
