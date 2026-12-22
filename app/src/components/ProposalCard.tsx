import { Link } from 'react-router';
import type { Clock, Proposal, TokenInfo } from '../chain/types';
import { type Translate, useI18n } from '../i18n';
import { type Lang } from '../i18n';
import { formatAmount, formatDuration } from '../lib/format';
import { TONE, stageOf } from '../lib/stage';
import { secondsUntilLedger } from '../lib/time';
import { Sign, StageLabel, tiltFor } from './bits';

/** What goes on a proposal's sign: the amount, or who comes and goes. */
export function signContent(p: Proposal, token: TokenInfo | undefined, lang: Lang, t: Translate) {
  if (p.kind === 'payment') {
    return { value: formatAmount(p.amount ?? 0n, token?.decimals ?? 7, lang), unit: token?.symbol };
  }
  return p.kind === 'add_member' ? { value: '+1', unit: t('sign.add') } : { value: '−1', unit: t('sign.remove') };
}

/** One line about time, when there is something to wait for. */
export function timeLine(p: Proposal, clock: Clock | undefined, now: number, lang: Lang, t: Translate): string | null {
  if (!clock) return null;
  if (p.state === 'Pending') {
    return t('proposal.opensIn', { t: formatDuration(secondsUntilLedger(clock, p.voteStartLedger, now), lang) });
  }
  if (p.state === 'Active') {
    return t('proposal.endsIn', { t: formatDuration(secondsUntilLedger(clock, p.voteEndLedger + 1, now), lang) });
  }
  if (p.state === 'Queued' && p.etaLedger !== undefined) {
    const left = secondsUntilLedger(clock, p.etaLedger, now);
    if (left > 0) return t(p.kind === 'payment' ? 'wait.countdown' : 'wait.countdown.member', { t: formatDuration(left, lang) });
  }
  return null;
}

export function ProposalCard({
  governor,
  proposal,
  token,
  clock,
  now,
}: {
  governor: string;
  proposal: Proposal;
  token: TokenInfo | undefined;
  clock: Clock | undefined;
  now: number;
}) {
  const { t, lang } = useI18n();
  const stage = stageOf(proposal, clock, now);
  const sign = signContent(proposal, token, lang, t);
  const time = timeLine(proposal, clock, now, lang, t);
  return (
    <Link to={`/a/${governor}/p/${proposal.id}`} className="pcard" data-testid="proposal-card">
      <Sign tone={TONE[stage]} value={sign.value} unit={sign.unit} size="sm" tilt={tiltFor(proposal.id)} />
      <span className="pcard-body">
        <span className="pcard-title">{proposal.reason}</span>
        <span className="pcard-meta">
          <StageLabel stage={stage} kind={proposal.kind} />
          {time ? <> · {time}</> : null}
        </span>
      </span>
    </Link>
  );
}
