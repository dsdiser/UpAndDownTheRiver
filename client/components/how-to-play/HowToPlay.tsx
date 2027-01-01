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
        <p>Up and Down the River is a trick based card game that consists of two phases: the betting phase and play phase. A <strong>trick</strong> is a single turn around the table where each player plays one card. The length of the game depends on the max number of tricks players will play in a round. For example, if you play a game with a max of 3 tricks, you’ll play 5 rounds with the following number of tricks - <strong>1, 2, 3, 2, 1.</strong></p>
        <section>
          <h3>Betting Phase</h3>
          <p>In the betting phase, players are dealt cards and the trump suit is revealed. Players bet on the number of tricks they’re going to win with the cards dealt to them.</p>
          <p>Bets are revealed around the table, beginning with the player who leads the first trick. You can lock in a bet early, and it stays private until your turn.</p>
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
          <h3>Play Phase</h3>
          <p>In the play phase, the starting player will place a card. The suit of this first card becomes the lead suit for that trick. Players must “follow suit” of the lead suit if possible, otherwise they can play any card in their hand they want.</p>
          <p>The winner of the trick is:</p>
          <ul>
            <li>The player with the highest card (aces high) that matches the trump suit</li>
            <li>If no cards with the trump suit are played, the highest card with the lead suit wins.</li>
          </ul>
          <p>After a trick ends, the player who won the previous trick will lead the next trick (ie they get to choose the lead suit).</p>
        </section>
        <section>
          <h3>Scoring</h3>
          <p>If a player’s won tricks matches their bet, they get <strong>10 points</strong>. Additionally, players will get <strong>1 point</strong> for every trick they win, regardless of their bet.</p>
        </section>
        <button className={styles.done} type="button" onClick={close}>Got it!</button>
      </div>
    </dialog>
  );
}
