import { useEffect, useRef, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { reducedMotionAtom } from '../../state/motion';
import { spectatingAtom } from '../../state/gameAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import { GameState } from '../../types/gameState';
import RoundCount from '../round-count/RoundCount';
import styles from './SettingsMenu.module.css';

export default function SettingsMenu({ showAbout, onHelp }: { showAbout: boolean; onHelp: () => void }) {
  const [reduce, setReduce] = useAtom(reducedMotionAtom);
  const spectating = useAtomValue(spectatingAtom);
  const phase = useAtomValue(gameStateAtom);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      setOpen(false);
      if (container.current?.contains(document.activeElement)) button.current?.focus();
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [open]);

  return (
    <div className={styles.menu} data-open={open} ref={container}>
      <button
        type="button"
        className={`toolbar-button ${styles.toggle}`}
        aria-label={open ? 'Close game settings' : 'Game settings'}
        aria-expanded={open}
        aria-controls="game-settings"
        onClick={() => setOpen((previous) => !previous)}
        ref={button}
      >
        <span className={styles.icon} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </button>
      <div id="game-settings" className={styles.panel} inert={!open} aria-hidden={!open}>
        {(!spectating || phase === GameState.GameEnded) && <div className={styles.roundsRow}>
          <RoundCount id="settings-round-count" />
        </div>}
        <label className={styles.motion}>
          <input type="checkbox" checked={reduce} onChange={event => setReduce(event.target.checked)} />
          Reduce motion
        </label>
        <button type="button" className={styles.help} aria-haspopup="dialog" onClick={() => {
          setOpen(false);
          button.current?.focus();
          onHelp();
        }}>How to Play</button>
        {showAbout && <a className={styles.aboutLink} href="/about.html">About</a>}
      </div>
    </div>
  );
}
