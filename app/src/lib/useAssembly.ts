import { useQuery } from '@tanstack/react-query';
import { chain } from '../chain';
import type { Assembly, Clock, TokenInfo } from '../chain/types';
import { myAssemblies, sentTxs } from './local';
import type { TxRef } from '../chain/types';
import { queries } from './queries';

export interface AssemblyData {
  assembly: Assembly;
  token: TokenInfo;
  clock: Clock;
}

/**
 * The assembly, its currency and the chain's clock, refreshed while the page is open.
 * Three reads, each shared with every other page that makes it; `data` exists once all
 * three have answered. `refreshMs` of 0 reads once.
 */
export function useAssembly(governor: string, refreshMs = 8000) {
  const refetchInterval = refreshMs || false;
  const assembly = useQuery({ ...queries.assembly(governor), refetchInterval });
  const token = useQuery(queries.token(assembly.data?.token));
  const clock = useQuery({ ...queries.clock(), enabled: !!governor, refetchInterval });

  const data: AssemblyData | undefined =
    assembly.data && token.data && clock.data ? { assembly: assembly.data, token: token.data, clock: clock.data } : undefined;
  return {
    data,
    error: assembly.error ?? token.error ?? clock.error,
    /** True only before the first answer; refreshes keep showing the previous data. */
    isLoading: assembly.isLoading || token.isLoading || clock.isLoading,
    refetch: () => {
      void assembly.refetch();
      void clock.refetch();
      // The token is read once; it is asked for again only if that read failed.
      if (token.isError) void token.refetch();
    },
  };
}

/** Remember a transaction this browser sent, for the "how to verify" page. */
export function recordTx(governor: string, tx: TxRef, what: string) {
  sentTxs.add(governor, { hash: tx.hash, simulated: tx.simulated, what, at: new Date().toISOString() });
}

export function rememberAssembly(governor: string, name: string) {
  myAssemblies.add(chain.mode, { governor, name });
}

export const REASON_MAX = 240;
