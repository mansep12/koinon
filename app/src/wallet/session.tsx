import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { simulatedSigner } from '../chain/mock';
import { config } from '../config';
import { aliases } from '../lib/local';
import { createDemoKey, forgetDemoKey, restoreDemoKey } from './demoKey';
import { createPasskeyAccount, forgetPasskey, passkeysAvailable, restorePasskey } from './passkey';
import type { Signer, SignerKind } from './types';

interface Session {
  signer: Signer | null;
  /** False until we know whether this browser already has an account. */
  ready: boolean;
  passkeys: boolean;
  /** Create an account of the given kind. `invitation` charges a passkey account to the inviting assembly. */
  signIn: (kind: SignerKind, name: string, invitation?: string) => Promise<{ signer: Signer; hash?: string }>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
const SIM_FLAG = 'mock-signed-in/v1';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [signer, setSigner] = useState<Signer | null>(null);
  const [ready, setReady] = useState(false);
  const [passkeys, setPasskeys] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (config.chainMode === 'mock') {
        if (localStorage.getItem(SIM_FLAG)) setSigner(simulatedSigner());
        setReady(true);
        return;
      }
      setPasskeys(await passkeysAvailable());
      const existing = (await restorePasskey()) ?? restoreDemoKey();
      if (!alive) return;
      setSigner(existing);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const signIn = useCallback<Session['signIn']>(async (kind, name, invitation) => {
    let next: Signer;
    let hash: string | undefined;
    if (kind === 'simulated') {
      localStorage.setItem(SIM_FLAG, '1');
      next = simulatedSigner();
    } else if (kind === 'passkey') {
      const created = await createPasskeyAccount(name, invitation);
      next = created.signer;
      hash = created.hash;
    } else {
      next = await createDemoKey();
    }
    if (name.trim()) aliases.set(next.address, name);
    setSigner(next);
    return { signer: next, hash };
  }, []);

  const signOut = useCallback(async () => {
    if (signer?.kind === 'passkey') await forgetPasskey();
    if (signer?.kind === 'demo') forgetDemoKey();
    if (signer?.kind === 'simulated') localStorage.removeItem(SIM_FLAG);
    setSigner(null);
  }, [signer]);

  const value = useMemo(() => ({ signer, ready, passkeys, signIn, signOut }), [signer, ready, passkeys, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}
