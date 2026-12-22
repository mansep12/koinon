import type { Clock } from '../chain/types';

/** Seconds from `now` until the chain reaches `ledger` (negative when it already has). */
export function secondsUntilLedger(clock: Clock, ledger: number, now: number): number {
  const ledgersLeft = ledger - clock.ledger;
  return ledgersLeft * clock.secondsPerLedger - (now - clock.at) / 1000;
}

export const ledgersFor = (seconds: number, secondsPerLedger: number) =>
  Math.max(1, Math.ceil(seconds / secondsPerLedger));
