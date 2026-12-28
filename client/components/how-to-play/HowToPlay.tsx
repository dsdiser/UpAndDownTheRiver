import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import NumberStepper from '../number-stepper/NumberStepper';
import modalStyles from '../ModalClose.module.css';
import styles from './HowToPlay.module.css';

export default function HowToPlay({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [bet, setBet] = useState(1);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="how-to-play-title"
      onClose={onClose} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.content}>
        <header>
          <h2 id="how-to-play-title">How to Play</h2>
          <button type="button" className={modalStyles.closeButton} aria-label="Close tutorial" onClick={close}><X aria-hidden="true" /></button>
        </header>
        <p>In each round, the goal is to guess the correct number of tricks you’ll win.</p>
        <section>
          <h3>Betting</h3>
          <p>A <strong>trick</strong> is one card from each player. Bet how many tricks you’ll win this round, even if it’s zero.</p>
        </section>
        <section className={styles.example}>
          <h3>Try a one-card round</h3>
          <div className={styles.demo}>
            <div>Trump<img src="/images/cards/card_hearts_05.png" alt="Five of hearts" /></div>
            <div>Your hand<img src="/images/cards/card_hearts_A.png" alt="Ace of hearts" /></div>
            <div>
              <label htmlFor="practice-bet">Your bet</label>
              <NumberStepper id="practice-bet" label="practice bet" min={0} max={1} value={bet} onChange={setBet} />
            </div>
          </div>
          <p>The face-up five makes hearts trump. Your ace is the highest trump, so it wins the only trick.</p>
          <p className={styles.feedback} role="status">
            {bet === 1 ? 'Bet 1 to earn 11 points (1 + 10 bonus).' : 'Bet 0 for just 1 point. Try betting 1.'}
          </p>
        </section>
        <section>
          <h3>Playing</h3>
          <p>Lead with any card. Other players must follow suit. If they can’t, they must play trump if possible. Otherwise, any card is allowed.</p>
          <p>The highest trump wins. If no one plays trump, the highest card of the suit led wins. The winner leads next.</p>
        </section>
        <section>
          <h3>Scoring</h3>
          <p>Earn <strong>1 point per trick</strong> and <strong>10 extra points</strong> for matching your bet exactly. The highest total after all rounds wins.</p>
        </section>
        <button className={styles.done} type="button" onClick={close}>Got it!</button>
      </div>
    </dialog>
  );
}
