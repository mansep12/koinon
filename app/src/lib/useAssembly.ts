import { chain } from '../chain';
import type { Assembly, Clock, TokenInfo } from '../chain/types';
import { myAssemblies, sentTxs } from './local';
import type { TxRef } from '../chain/types';
import { useAsync } from './useAsync';

export interface AssemblyData {
  assembly: Assembly;
  token: TokenInfo;
  clock: Clock;
}

/** The assembly, its currency and the chain's clock, refreshed while the page is open. */
export function useAssembly(governor: string, refreshMs = 8000) {
  return useAsync<AssemblyData>(
    async () => {
      const assembly = await chain.getAssembly(governor);
      const [token, clock] = await Promise.all([chain.tokenInfo(assembly.token), chain.clock()]);
      return { assembly, token, clock };
    },
    [governor],
    refreshMs,
  );
}

/** Remember a transaction this browser sent, for the "how to verify" page. */
export function recordTx(governor: string, tx: TxRef, what: string) {
  sentTxs.add(governor, { hash: tx.hash, simulated: tx.simulated, what, at: new Date().toISOString() });
}

export function rememberAssembly(governor: string, name: string) {
  myAssemblies.add(chain.mode, { governor, name });
}

export const REASON_MAX = 240;
