import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { chain } from '../chain';
import type { ProposalKind } from '../chain/types';
import { BackLink, Busy, Page } from '../components/Shell';
import { LoadError, Notice, Skeleton } from '../components/bits';
import { useI18n } from '../i18n';
import { formatAmount, formatDuration, isAddress, parseAmount, shortAddress } from '../lib/format';
import { aliases } from '../lib/local';
import { afterWrite, queries } from '../lib/queries';
import { REASON_MAX, recordTx, useAssembly } from '../lib/useAssembly';
import { useSession } from '../wallet/session';

type Errors = Partial<Record<'reason' | 'recipient' | 'amount' | 'member', string>>;

export default function NewProposal() {
  const { governor = '' } = useParams();
  const [params] = useSearchParams();
  const { t, lang, explain } = useI18n();
  const { signer, ready } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const base = useAssembly(governor);
  const members = useQuery(queries.members(governor));

  const prefilled = params.get('miembro') ?? '';
  const prefilledName = params.get('nombre') ?? '';
  const [kind, setKind] = useState<ProposalKind>(params.get('tipo') === 'add' ? 'add_member' : 'payment');
  const [reason, setReason] = useState(
    prefilledName ? (lang === 'es' ? `Que entre ${prefilledName}` : `Admit ${prefilledName}`) : '',
  );
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [member, setMember] = useState(prefilled);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const data = base.data;
  const isMember = !!signer && !!members.data?.includes(signer.address);
  const parsed = data ? parseAmount(amount, data.token.decimals) : null;
  const over = !!data && parsed !== null && parsed > data.assembly.treasuryBalance;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!signer || !data) return;
    const next: Errors = {};
    if (!reason.trim()) next.reason = t('new.err.reason');
    if (kind === 'payment') {
      if (!isAddress(recipient)) next.recipient = t('new.err.address');
      if (parsed === null || parsed <= 0n) next.amount = t('new.err.amount');
    } else if (kind === 'add_member') {
      if (!isAddress(member)) next.member = t('new.err.address');
    } else if (!member) {
      next.member = t('new.err.member');
    }
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(`f-${first}`)?.focus();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const text = reason.trim();
      const result =
        kind === 'payment'
          ? await chain.proposePayment(governor, signer, { recipient: recipient.trim(), amount: parsed!, reason: text })
          : kind === 'add_member'
            ? await chain.proposeAddMember(governor, signer, { member: member.trim(), reason: text })
            : await chain.proposeRemoveMember(governor, signer, { member, reason: text });
      recordTx(governor, result.tx, `propose:${result.proposalId}`);
      afterWrite.propose(queryClient, governor);
      navigate(`/a/${governor}/p/${result.proposalId}`);
    } catch (err) {
      setFailure(explain(err));
      setBusy(false);
    }
  };

  const err = (key: keyof Errors) =>
    errors[key] ? (
      <p className="field-error" id={`f-${key}-error`}>
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: keyof Errors) => ({
    'aria-invalid': errors[key] ? (true as const) : undefined,
    'aria-describedby': errors[key] ? `f-${key}-error` : `f-${key}-hint`,
  });
  const clear = (key: keyof Errors) => setErrors((e) => ({ ...e, [key]: undefined }));

  return (
    <Page>
      <BackLink to={`/a/${governor}`}>{data?.assembly.name ?? t('common.back')}</BackLink>
      <h1>{t('new.title')}</h1>

      {base.error && !data ? (
        <LoadError error={base.error} retry={base.refetch} />
      ) : !ready || !data || members.isLoading ? (
        <Skeleton lines={4} />
      ) : !isMember ? (
        <Notice kind="info">{t('new.needMember')}</Notice>
      ) : (
        <form className="stack" style={{ gap: '1.5rem' }} onSubmit={submit} noValidate>
          <fieldset>
            <legend>{t('new.kind.label')}</legend>
            <div className="choices choices-inline">
              {(
                [
                  ['payment', 'new.kind.payment'],
                  ['add_member', 'new.kind.add'],
                  ['remove_member', 'new.kind.remove'],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="choice">
                  <input
                    type="radio"
                    name="kind"
                    checked={kind === value}
                    onChange={() => {
                      setKind(value);
                      setErrors({});
                      if (value === 'remove_member') setMember('');
                    }}
                  />
                  <strong>{t(label)}</strong>
                </label>
              ))}
            </div>
          </fieldset>

          {kind === 'payment' ? (
            <>
              <div className="field">
                <label htmlFor="f-amount">{t('new.amount.label')}</label>
                <div className="amount-input">
                  <input
                    id="f-amount"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                      clear('amount');
                    }}
                    {...invalid('amount')}
                  />
                  <span>{data.token.symbol}</span>
                </div>
                {err('amount')}
                <p className="hint" id="f-amount-hint">
                  {over
                    ? t('new.amount.over')
                    : t('new.amount.hint', {
                        balance: formatAmount(data.assembly.treasuryBalance, data.token.decimals, lang),
                        symbol: data.token.symbol,
                      })}
                </p>
              </div>
              <div className="field">
                <label htmlFor="f-recipient">{t('new.recipient.label')}</label>
                {(members.data ?? []).length > 0 ? (
                  <select
                    aria-label={t('new.recipient.pick')}
                    value={(members.data ?? []).includes(recipient) ? recipient : ''}
                    onChange={(e) => {
                      setRecipient(e.target.value);
                      clear('recipient');
                    }}
                  >
                    <option value="">{t('new.recipient.pick')}</option>
                    {(members.data ?? []).map((m) => (
                      <option key={m} value={m}>
                        {aliases.get(m) ? `${aliases.get(m)} · ${shortAddress(m)}` : shortAddress(m)}
                        {m === signer.address ? ` (${t('common.you')})` : ''}
                      </option>
                    ))}
                  </select>
                ) : null}
                <textarea
                  id="f-recipient"
                  rows={2}
                  className="mono address"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={recipient}
                  onChange={(e) => {
                    setRecipient(e.target.value.trim());
                    clear('recipient');
                  }}
                  {...invalid('recipient')}
                />
                {err('recipient')}
                <p className="hint" id="f-recipient-hint">
                  {t('new.recipient.hint')}
                </p>
              </div>
            </>
          ) : kind === 'add_member' ? (
            <div className="field">
              <label htmlFor="f-member">{t('new.member.add.label')}</label>
              <textarea
                id="f-member"
                rows={2}
                className="mono address"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={member}
                onChange={(e) => {
                  setMember(e.target.value.trim());
                  clear('member');
                }}
                {...invalid('member')}
              />
              {err('member')}
              <p className="hint" id="f-member-hint">
                {t('new.member.add.hint')}
              </p>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="f-member">{t('new.member.remove.label')}</label>
              <select
                id="f-member"
                value={member}
                onChange={(e) => {
                  setMember(e.target.value);
                  clear('member');
                }}
                aria-invalid={errors.member ? true : undefined}
              >
                <option value="">{t('new.member.choose')}</option>
                {(members.data ?? []).map((m) => (
                  <option key={m} value={m}>
                    {aliases.get(m) ? `${aliases.get(m)} · ${shortAddress(m)}` : shortAddress(m)}
                  </option>
                ))}
              </select>
              {err('member')}
            </div>
          )}

          <div className="field">
            <label htmlFor="f-reason">{t('new.reason.label')}</label>
            <textarea
              id="f-reason"
              value={reason}
              maxLength={REASON_MAX}
              placeholder={kind === 'payment' ? t('new.reason.placeholder') : undefined}
              onChange={(e) => {
                setReason(e.target.value);
                clear('reason');
              }}
              {...invalid('reason')}
            />
            {err('reason')}
            <p className="hint" id="f-reason-hint">
              {t('new.reason.hint', { n: REASON_MAX })}
            </p>
          </div>

          {failure ? <Notice kind="error">{failure}</Notice> : null}
          <div className="stack-s">
            <button type="submit" className="btn btn-primary btn-block" disabled={busy} data-testid="submit-proposal">
              {busy ? <Busy>{t('new.sending')}</Busy> : t('new.submit')}
            </button>
            <p className="hint">
              {t('new.after', {
                d: formatDuration(data.assembly.votingPeriodLedgers * data.clock.secondsPerLedger, lang),
              })}{' '}
              {signer.kind === 'passkey' ? t('vote.passkey') : null}
            </p>
          </div>
        </form>
      )}
    </Page>
  );
}
