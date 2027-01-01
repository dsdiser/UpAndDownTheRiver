import { useAtomValue } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import { useReducedMotion } from 'motion/react';

export const reducedMotionAtom = atomWithStorage('river.reduceMotion', false, undefined, { getOnInit: true });

export function useGameReducedMotion(): boolean {
  const system = useReducedMotion();
  const local = useAtomValue(reducedMotionAtom);
  return local || (system ?? false);
}
