import { useContext, useEffect } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { gameStateAtom } from '../../state/gameStateAtom';
import { gameRoundAtom, roundHistoryAtom, roundAnnouncementAtom, scoresAtom, trickResultAtom } from '../../state/gameAtoms';
import { userAtom } from '../../state/userAtoms';
import { GameState } from '../../types/gameState';
import { MessageType } from '../../../types/messages';
import { WebsocketContext } from '../../context/WebsocketContext';
import Hand from '../hand/Hand';
import PlayerSeats from '../player-seats/PlayerSeats';
import styles from './Game.module.css';

export default function Game() {
  const phase = useAtomValue(gameStateAtom);
  const user = useAtomValue(userAtom);
  const scores = useAtomValue(scoresAtom);
  const currentRound = useAtomValue(gameRoundAtom);
  const history = useAtomValue(roundHistoryAtom);
  const [trick, setTrick] = useAtom(trickResultAtom);
  const [announcement, setAnnouncement] = useAtom(roundAnnouncementAtom);
  const send = useContext(WebsocketContext);
  const ids = Object.keys(scores);
  const name = (id: string) => id === user?.id ? 'You' : `Player ${ids.indexOf(id) + 1}`;

  useEffect(() => {
    if (!trick) return;
    const timer = window.setTimeout(() => setTrick(null), 2400);
    return () => window.clearTimeout(timer);
  }, [trick, setTrick]);

  useEffect(() => {
    if (!announcement || trick) return;
    const timer = window.setTimeout(() => setAnnouncement(null), 1200);
    return () => window.clearTimeout(timer);
  }, [announcement, trick, setAnnouncement]);

  if (!trick && phase === GameState.GameEnded) {
    const round = history.at(-1);
    const ranked = ids.filter(id => history.some(r => r.playerScores[id]))
      .sort((a, b) => scores[b] - scores[a]);
    const winners = ranked.filter(id => scores[id] === scores[ranked[0]]);
    const title = !round || round.roundNumber !== currentRound?.number ? 'Game ended early' :
      winners.length > 1 ? 'Tie for first place' :
      winners[0] === user?.id ? 'You win!' : `${name(winners[0])} wins!`;
    return (
      <section className={styles.results} aria-live="polite">
        <div className={styles.panel}>
          <div className={styles.eyebrow}>Final standings</div>
          <h2>{title}</h2>
          {round && <>
            <table>
              <caption>Round {round.roundNumber} · 10 bonus points for an exact bet</caption>
              <thead><tr>
                <th>Player</th><th>Bet</th><th>Won</th><th>Bonus</th><th>Points</th><th>Total</th>
              </tr></thead>
              <tbody>{ranked.map((id) => {
                const result = round.playerScores[id];
                const rank = ranked.findIndex(other => scores[other] === scores[id]) + 1;
                return (
                  <tr key={id} data-first={rank === 1}>
                    <th scope="row">{rank}. {name(id)}</th>
                    <td>{result?.bet ?? '–'}</td>
                    <td>{result?.tricksWon ?? '–'}</td>
                    <td>{result?.exactBetBonus ? '+10' : '–'}</td>
                    <td>{result?.roundPoints ?? '–'}</td>
                    <td>{scores[id]}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </>}
          <button onClick={() => send({ type: MessageType.GameStart })}>Start New Game</button>
        </div>
      </section>
    );
  }

  return (
    <div className={styles.gameScreen} data-playing={!!trick || phase === GameState.PlayingTricks}>
      <PlayerSeats name={name} />
      {!trick && <Hand />}
      {!trick && announcement && phase === GameState.Betting && (
        <div className={styles.announcement} role="status">
          <strong>Round {announcement}</strong>
        </div>
      )}
    </div>
  );
}
