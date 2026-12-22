import { type ReactNode, useState } from 'react';
import type { Proposal, TxRef } from '../chain/types';
import { explorer } from '../config';
import { useI18n } from '../i18n';
import { shortAddress, shortHash } from '../lib/format';
import { aliases } from '../lib/local';
import { type Stage, TONE, type Tone, routePosition, stageLabel } from '../lib/stage';
import { Icon } from './Icon';

/** An address is real when it could exist on the network; the simulation's are not. */
const isSimulated = (id: string) => id.slice(1, 4) === 'SIM';

export function CopyButton({ value, label }: { value: string; label?: string }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet btn-small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          // clipboard blocked: the value is on screen to copy by hand
        }
      }}
    >
      <Icon name={done ? 'check' : 'copy'} size={16} />
      <span aria-live="polite">{done ? t('common.copied') : (label ?? t('common.copy'))}</span>
    </button>
  );
}

/** A person or contract: the name they gave (if any), the short address, and a link to check it. */
export function Who({ address, me, full }: { address: string; me?: string | null; full?: boolean }) {
  const { t } = useI18n();
  const alias = aliases.get(address);
  const text = full ? address : shortAddress(address);
  const body = (
    <>
      {alias ? <span className="who-name">{alias}</span> : null}
      <span className="who-addr mono">{text}</span>
    </>
  );
  return (
    <span className="who">
      {isSimulated(address) ? (
        body
      ) : (
        <a href={explorer.address(address)} target="_blank" rel="noreferrer" title={t('common.explorer')}>
          {body}
        </a>
      )}
      {me && me === address ? <span className="who-you">({t('common.you')})</span> : null}
    </span>
  );
}

export function TxLink({ tx, hash, label }: { tx?: TxRef; hash?: string; label?: ReactNode }) {
  const { t } = useI18n();
  const h = tx?.hash ?? hash;
  if (!h) return <span className="muted">{t('evidence.none')}</span>;
  const simulated = tx?.simulated ?? h.startsWith('sim');
  if (simulated) {
    return (
      <span className="tx">
        <span className={label ? undefined : 'mono'}>{label ?? shortHash(h)}</span> <span className="tag-sim">{t('common.simulatedTx')}</span>
      </span>
    );
  }
  return (
    <a className="tx" href={explorer.tx(h)} target="_blank" rel="noreferrer">
      <span className={label ? undefined : 'mono'}>{label ?? shortHash(h)}</span>
      <Icon name="external" size={15} title={t('common.explorer')} />
    </a>
  );
}

export function ContractLink({ id }: { id: string }) {
  const { t } = useI18n();
  if (isSimulated(id)) return <span className="mono break">{id}</span>;
  return (
    <a className="tx break" href={explorer.address(id)} target="_blank" rel="noreferrer">
      <span className="mono">{id}</span>
      <Icon name="external" size={15} title={t('common.explorer')} />
    </a>
  );
}

/**
 * The sign: a piece of fluorescent card with the amount in marker numerals. Its colour is the
 * state of the money, always paired with the state in words next to it.
 */
export function Sign({
  tone,
  value,
  unit,
  size = 'md',
  tilt = 0,
}: {
  tone: Tone;
  value: string;
  unit?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tilt?: -1 | 0 | 1;
}) {
  return (
    <span className={`sign sign-${tone} sign-${size} tilt-${tilt === -1 ? 'l' : tilt === 1 ? 'r' : '0'}`}>
      <span className="sign-value">{value}</span>
      {unit ? <span className="sign-unit">{unit}</span> : null}
    </span>
  );
}

/** Deterministic lean for a sign, so a list does not look ruled. */
export function tiltFor(id: string): -1 | 0 | 1 {
  const n = id.charCodeAt(id.length - 1) + id.charCodeAt(0);
  return ([-1, 1, 0, -1, 1] as const)[n % 5]!;
}

export function StageLabel({ stage, kind }: { stage: Stage; kind: Proposal['kind'] }) {
  const { t } = useI18n();
  return (
    <span className="stage">
      <span className={`swatch sign-${TONE[stage]}`} aria-hidden="true" />
      {t(stageLabel(stage, kind))}
    </span>
  );
}

/** The route every proposal follows: voting, waiting period, payment. */
export function Route({ stage, kind }: { stage: Stage; kind: Proposal['kind'] }) {
  const { t } = useI18n();
  const { at, stopped } = routePosition(stage);
  const stops = [t('route.vote'), t('route.wait'), kind === 'payment' ? t('route.pay') : t('route.apply')];
  return (
    <ol className={`route${stopped ? ' route-stopped' : ''}`}>
      {stops.map((label, i) => {
        const status = i < at ? 'past' : i === at ? (stopped ? 'stopped' : 'now') : 'ahead';
        return (
          <li key={label} className={`stop stop-${status}`} aria-current={status === 'now' ? 'step' : undefined}>
            <span className="stop-dot" aria-hidden="true">
              {status === 'past' ? <Icon name="check" size={14} /> : status === 'stopped' ? <Icon name="x" size={14} /> : null}
            </span>
            <span className="stop-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Tally({ proposal }: { proposal: Proposal }) {
  const { t } = useI18n();
  const { votes, quorumVotes, membersAtSnapshot } = proposal;
  const turnout = votes.for + votes.against + votes.abstain;
  const total = Math.max(membersAtSnapshot ?? 0, turnout, 1);
  const rows = [
    { key: 'for', label: t('tally.for'), n: votes.for, icon: 'check' as const },
    { key: 'against', label: t('tally.against'), n: votes.against, icon: 'x' as const },
    { key: 'abstain', label: t('tally.abstain'), n: votes.abstain, icon: 'minus' as const },
  ];
  const missing = quorumVotes !== undefined ? Math.max(0, quorumVotes - turnout) : undefined;
  return (
    <div className="tally">
      <dl>
        {rows.map((r) => (
          <div key={r.key} className={`tally-row tally-${r.key}`}>
            <dt>
              <Icon name={r.icon} size={16} />
              {r.label}
            </dt>
            <dd>
              <span className="tally-bar" aria-hidden="true">
                <span style={{ inlineSize: `${(r.n / total) * 100}%` }} />
              </span>
              <span className="tally-n">{r.n}</span>
            </dd>
          </div>
        ))}
      </dl>
      {membersAtSnapshot ? (
        <p className="tally-note">
          {t('tally.turnout', { n: turnout, total: membersAtSnapshot })}{' '}
          {missing === undefined ? null : missing > 0 ? (missing === 1 ? t('tally.quorum.need.one') : t('tally.quorum.need', { n: missing })) : t('tally.quorum.met')}
        </p>
      ) : null}
    </div>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'ok' | 'info'; children: ReactNode }) {
  return (
    <p className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={kind === 'error' ? 'x' : kind === 'ok' ? 'check' : 'info'} size={18} />
      <span>{children}</span>
    </p>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  const { t } = useI18n();
  return (
    <div className="skeleton" role="status" aria-label={t('common.loading')}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} style={{ inlineSize: `${[92, 70, 84, 58][i % 4]}%` }} />
      ))}
    </div>
  );
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { t, explain } = useI18n();
  return (
    <div className="panel">
      <Notice kind="error">{explain(error)}</Notice>
      <button type="button" className="btn btn-line" onClick={retry}>
        {t('common.retry')}
      </button>
    </div>
  );
}
