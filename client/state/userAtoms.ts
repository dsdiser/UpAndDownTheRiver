import { atom } from 'jotai';
import type { User } from '../types/user';
import type { JoinCredential } from '../../types/messages';
import { DEFAULT_ROUND_COUNT } from '../../types/game-limits';

export const userAtom = atom<User | undefined>(undefined);
export const joinCredentialAtom = atom<JoinCredential | undefined>(undefined);

// RemoteMember represents another user in the same room
export type RemoteMember = {
  id: string;
  avatar?: string;
};

// Current members in the connected room (presence)
export const roomMembersAtom = atom<RemoteMember[]>([]);
export const lobbyRoundCountAtom = atom(DEFAULT_ROUND_COUNT);
