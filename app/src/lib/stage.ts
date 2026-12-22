import type { Clock, Proposal } from '../chain/types';
import type { MessageKey } from '../i18n';
import { secondsUntilLedger } from './time';

/**
 * Where a proposal stands, in the words the app uses. The contract's `Queued` covers both
 * "waiting" and "ready to pay"; the difference is only whether the waiting period is over.
 */
export type Stage = 'pending' | 'voting' | 'approved' | 'waiting' | 'ready' | 'done' | 'rejected' | 'expired' | 'canceled';

/** Card stock colour of the sign. One fixed language across the app. */
export type Tone = 'yellow' | 'orange' | 'green' | 'pink' | 'kraft' | 'white';

export function stageOf(p: Proposal, clock: Clock | undefined, now: number): Stage {
  switch (p.state) {
    case 'Pending':
      return 'pending';
    case 'Active':
      return 'voting';
    case 'Succeeded':
      return 'approved';
    case 'Queued':
      if (clock && p.etaLedger !== undefined && secondsUntilLedger(clock, p.etaLedger, now) <= 0) return 'ready';
      return 'waiting';
    case 'Executed':
      return 'done';
    case 'Defeated':
      return 'rejected';
    case 'Expired':
      return 'expired';
    case 'Canceled':
      return 'canceled';
  }
}

export const TONE: Record<Stage, Tone> = {
  pending: 'kraft',
  voting: 'yellow',
  approved: 'orange',
  waiting: 'orange',
  ready: 'orange',
  done: 'green',
  rejected: 'kraft',
  expired: 'kraft',
  canceled: 'kraft',
};

export function stageLabel(stage: Stage, kind: Proposal['kind']): MessageKey {
  const member = kind !== 'payment';
  switch (stage) {
    case 'pending':
      return 'state.Pending';
    case 'voting':
      return 'state.Active';
    case 'approved':
      return 'state.Succeeded';
    case 'waiting':
      return 'state.Queued';
    case 'ready':
      return member ? 'state.Ready.member' : 'state.Ready';
    case 'done':
      return member ? 'state.Executed.member' : 'state.Executed';
    case 'rejected':
      return 'state.Defeated';
    case 'expired':
      return 'state.Expired';
    case 'canceled':
      return 'state.Canceled';
  }
}

/** Which of the three stops (voting, waiting, payment) the proposal is at; 3 means finished. */
export function routePosition(stage: Stage): { at: 0 | 1 | 2 | 3; stopped: boolean } {
  switch (stage) {
    case 'pending':
    case 'voting':
      return { at: 0, stopped: false };
    case 'approved':
    case 'waiting':
      return { at: 1, stopped: false };
    case 'ready':
      return { at: 2, stopped: false };
    case 'done':
      return { at: 3, stopped: false };
    case 'rejected':
    case 'canceled':
      return { at: 0, stopped: true };
    case 'expired':
      return { at: 2, stopped: true };
  }
}
