import { Address, Asset, nativeToScVal } from '@stellar/stellar-sdk';
import { useState } from 'react';
import { config, explorer } from '../config';
import { invokeSponsored, rpcServer } from '../lib/invoke';
import { SponsorRefusal, sponsorApi } from '../sponsor/api';
import { createDemoKey, restoreDemoKey } from '../wallet/demoKey';
import { createPasskeyAccount, passkeysAvailable, restorePasskey } from '../wallet/passkey';
import type { Signer } from '../wallet/types';

/**
 * Development page. It proves the plumbing against a stand-in contract (the native asset
 * contract's `approve`, which needs the caller's authorisation and no balance):
 * passkey account -> signed authorisation -> sponsor pays and submits.
 * The sponsor must run with SPONSOR_LAB_ALLOW=<native asset contract>:approve.
 */
type Line = { step: string; ok: boolean; data: Record<string, unknown> };

export default function Lab() {
  const [signer, setSigner] = useState<Signer | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const sac = Asset.native().contractId(config.networkPassphrase);

  const log = (step: string, ok: boolean, data: Record<string, unknown>) =>
    setLines((prev) => [...prev, { step, ok, data }]);

  const run = (step: string, fn: () => Promise<Record<string, unknown>>) => async () => {
    setBusy(true);
    try {
      log(step, true, await fn());
    } catch (err) {
      const data: Record<string, unknown> =
        err instanceof SponsorRefusal ? { ...err.refusal } : { message: err instanceof Error ? err.message : String(err) };
      log(step, false, data);
    } finally {
      setBusy(false);
    }
  };

  const approve = async (who: Signer) => {
    const info = await sponsorApi.info();
    const latest = await rpcServer().getLatestLedger();
    const result = await invokeSponsored(
      {
        contract: sac,
        fn: 'approve',
        args: [
          new Address(who.address).toScVal(),
          new Address(info.sponsorAddress).toScVal(),
          nativeToScVal(1n, { type: 'i128' }),
          nativeToScVal(latest.sequence + 1000, { type: 'u32' }),
        ],
      },
      who,
    );
    return { ...result, signer: who.address, kind: who.kind };
  };

  return (
    <main style={{ padding: 16, fontFamily: 'ui-monospace, monospace', fontSize: 13 }}>
      <h1 style={{ fontSize: 18 }}>Plumbing lab (development only)</h1>
      <p>
        Stand-in contract: <a href={explorer.contract(sac)}>{sac}</a>. Sponsor: {config.sponsorUrl}
      </p>
      <p data-testid="signer">{signer ? `${signer.kind} ${signer.address}` : 'no signer'}</p>
      <div style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
        <button
          data-testid="passkey-available"
          disabled={busy}
          onClick={run('passkey-available', async () => ({ available: await passkeysAvailable() }))}
        >
          Is a passkey authenticator available?
        </button>
        <button
          data-testid="create-passkey"
          disabled={busy}
          onClick={run('create-passkey', async () => {
            const { signer: s, hash } = await createPasskeyAccount('lab');
            setSigner(s);
            return { address: s.address, hash };
          })}
        >
          Create passkey account (sponsored deploy)
        </button>
        <button
          data-testid="restore-passkey"
          disabled={busy}
          onClick={run('restore-passkey', async () => {
            const s = await restorePasskey();
            setSigner(s);
            return { address: s?.address ?? null };
          })}
        >
          Restore passkey account
        </button>
        <button
          data-testid="create-demo"
          disabled={busy}
          onClick={run('create-demo', async () => {
            const s = restoreDemoKey() ?? (await createDemoKey());
            setSigner(s);
            return { address: s.address };
          })}
        >
          Use demo key (friendbot)
        </button>
        <button data-testid="approve" disabled={busy || !signer} onClick={run('approve', () => approve(signer!))}>
          Sponsored call signed by the current signer
        </button>
      </div>
      <ol data-testid="log">
        {lines.map((l, i) => (
          <li key={i} data-step={l.step} data-ok={l.ok}>
            <strong>
              {l.step}: {l.ok ? 'ok' : 'FAILED'}
            </strong>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{JSON.stringify(l.data, null, 1)}</pre>
          </li>
        ))}
      </ol>
    </main>
  );
}
