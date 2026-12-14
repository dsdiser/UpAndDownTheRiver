import { useContext } from 'react';
import { useAtomValue } from 'jotai';
import { MessageType } from '../../../types/messages';
import { roundCountBounds } from '../../../types/game-limits';
import { WebsocketContext } from '../../context/WebsocketContext';
import { gameRoundAtom, playerHandSizesAtom } from '../../state/gameAtoms';
import { gameStateAtom } from '../../state/gameStateAtom';
import { lobbyRoundCountAtom, roomMembersAtom } from '../../state/userAtoms';
import { GameState } from '../../types/gameState';
import NumberStepper from '../number-stepper/NumberStepper';

export default function RoundCount({ id, disabled }: { id: string; disabled?: boolean }) {
  const phase = useAtomValue(gameStateAtom);
  const gameRound = useAtomValue(gameRoundAtom);
  const lobbyRoundCount = useAtomValue(lobbyRoundCountAtom);
  const members = useAtomValue(roomMembersAtom);
  const handSizes = useAtomValue(playerHandSizesAtom);
  const send = useContext(WebsocketContext);
  const activeRound = phase === GameState.Betting || phase === GameState.PlayingTricks ? gameRound : null;
  const { min, max } = roundCountBounds(
    members.map(({ id }) => id),
    activeRound?.number,
    activeRound ? Object.keys(handSizes) : [],
  );

  return (
    <>
      <label htmlFor={id}>{phase === GameState.GameEnded ? 'Rounds next game:' : 'Rounds:'}</label>
      <NumberStepper
        id={id}
        label="rounds"
        value={activeRound ? activeRound.count ?? Math.max(min, lobbyRoundCount) : lobbyRoundCount}
        min={min}
        max={max}
        onChange={(roundCount) => send({ type: MessageType.LobbyRoundCount, roundCount })}
        disabled={disabled}
        commitOnBlur
      />
    </>
  );
}
