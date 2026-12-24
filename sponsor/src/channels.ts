import { createHmac } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';

/**
 * Channel accounts let the sponsor send several transactions at once. A Stellar account
 * sends one transaction at a time, in the order of its sequence number; with one account,
 * every member waits for whoever came first. Each channel account lends its own sequence
 * number to one transaction, and the sponsor account pays the fee for it (a fee bump).
 * The channels hold only the minimum balance an account needs to exist; they never pay.
 */

/**
 * The key of channel `index`, derived from the sponsor's own secret. Nothing new has to be
 * stored or backed up: the same secret always gives the same channels.
 */
export function channelKeypair(sponsor: Keypair, index: number): Keypair {
  const seed = createHmac('sha256', sponsor.rawSecretKey()).update(`sponsor-channel:v1:${index}`).digest();
  return Keypair.fromRawEd25519Seed(seed);
}

export class PoolBusyError extends Error {
  constructor() {
    super('The sponsor is sending as many transactions as it can right now. Try again in a moment.');
    this.name = 'PoolBusyError';
  }
}

interface Waiter<T> {
  give: (item: T) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Hands out each item to one holder at a time, first come first served. */
export class Pool<T> {
  private readonly free: T[];
  private readonly waiting: Waiter<T>[] = [];

  constructor(
    items: readonly T[],
    private readonly waitMs = 30_000,
  ) {
    if (items.length === 0) throw new Error('A pool needs at least one item.');
    this.free = [...items];
  }

  get size() {
    return { free: this.free.length, waiting: this.waiting.length };
  }

  acquire(): Promise<T> {
    const item = this.free.shift();
    if (item !== undefined) return Promise.resolve(item);
    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter<T> = {
        give: resolve,
        timer: setTimeout(() => {
          this.waiting.splice(this.waiting.indexOf(waiter), 1);
          reject(new PoolBusyError());
        }, this.waitMs),
      };
      this.waiting.push(waiter);
    });
  }

  /**
   * Give an item back. With `restMs` it stays out of use for that long first: a channel
   * whose last transaction may still be pending cannot carry another one yet.
   */
  release(item: T, restMs = 0) {
    if (restMs > 0) {
      setTimeout(() => this.release(item), restMs).unref();
      return;
    }
    const next = this.waiting.shift();
    if (next) {
      clearTimeout(next.timer);
      next.give(item);
    } else {
      this.free.push(item);
    }
  }
}
