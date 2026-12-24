import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { chain } from '../chain';
import type { Support, TxRef } from '../chain/types';
import { Icon } from '../components/Icon';
import { signContent, timeLine } from '../components/ProposalCard';
import { BackLink, Busy, Page } from '../components/Shell';
import { CopyButton, LoadError, Notice, Route, Sign, Skeleton, StageLabel, Tally, TxLink, Who } from '../components/bits';
import { type MessageKey, useI18n } from '../i18n';
import { formatAmount } from '../lib/format';
import { aliases, sentTxs } from '../lib/local';
import { afterWrite, queries } from '../lib/queries';
import { TONE, stageOf } from '../lib/stage';
import { recordTx, useAssembly } from '../lib/useAssembly';
import { useNow } from '../lib/useNow';
import { useSession } from '../wallet/session';

export default function ProposalDetail() {
  const { governor = '', id = '' } = useParams();
  const { t, lang, explain } = useI18n();
  const { signer } = useSession();
  const queryClient = useQueryClient();
  const now = useNow();
  const base = useAssembly(governor, 5000);
  const proposal = useQuery({ ...queries.proposal(governor, id), refetchInterval: 5000 });
  const voted = useQuery(queries.hasVoted(governor, id, signer?.address));
  const member = useQuery(queries.isMember(governor, signer?.address));
  const [busy, setBusy] = useState<Support | 'queue' | 'execute' | null>(null);
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [justVoted, setJustVoted] = useState(false);
  /**
   * The tally as it must read once this browser's vote is counted. A read made right after
   * the transaction confirms can still return the ledger before it, and the page must not
   * say "your vote was recorded" next to a tally without that vote.
   */
  const [counted, setCounted] = useState<{ for: number; against: number; abstain: number } | null>(null);
  useEffect(() => {
    setJustVoted(false);
    setCounted(null);
    setFlash(null);
  }, [governor, id]);

  const data = base.data;
  const read = proposal.data;
  // Votes only ever go up, so the larger of "what the node says" and "what we know was
  // confirmed" is right, whichever arrives first.
  const p =
    read && counted
      ? {
          ...read,
          votes: {
            for: Math.max(read.votes.for, counted.for),
            against: Math.max(read.votes.against, counted.against),
            abstain: Math.max(read.votes.abstain, counted.abstain),
          },
        }
      : read;

  const act = async (what: Support | 'queue' | 'execute', run: () => Promise<TxRef>, done?: string) => {
    setBusy(what);
    setFlash(null);
    try {
      const tx = await run();
      recordTx(governor, tx, `${what === 'queue' || what === 'execute' ? what : 'vote'}:${id}`);
      if (what !== 'queue' && what !== 'execute') {
        // `p` is the tally this person saw when pressing the button, so it lacks their
        // vote. A fresh read may already include it, and other people's too. It is read
        // before anything on screen says "voted", so the message and the tally change together.
        const seen = p?.votes;
        const fresh = (await chain.getProposal(governor, id).catch(() => undefined))?.votes ?? seen;
        if (seen && fresh) {
          setCounted({
            for: Math.max(fresh.for, seen.for),
            against: Math.max(fresh.against, seen.against),
            abstain: Math.max(fresh.abstain, seen.abstain),
            [what]: Math.max(fresh[what], seen[what] + 1),
          });
        }
        setJustVoted(true);
      }
      if (done) setFlash({ kind: 'ok', text: done });
      afterWrite[what === 'queue' || what === 'execute' ? what : 'vote'](queryClient, governor, id);
    } catch (err) {
      setFlash({ kind: 'error', text: explain(err) });
      afterWrite.refused(queryClient, governor, id);
    } finally {
      setBusy(null);
    }
  };

  if ((proposal.error && !p) || (base.error && !data)) {
    return (
      <Page>
        <BackLink to={`/a/${governor}`}>{t('common.back')}</BackLink>
        <LoadError error={proposal.error ?? base.error} retry={() => (void proposal.refetch(), base.refetch())} />
      </Page>
    );
  }
  if (!p || !data) {
    return (
      <Page>
        <Skeleton lines={5} />
      </Page>
    );
  }

  const { token, clock } = data;
  const stage = stageOf(p, clock, now);
  const sign = signContent(p, token, lang, t);
  const time = timeLine(p, clock, now, lang, t);
  const payment = p.kind === 'payment';
  const subject = p.kind === 'payment' ? p.recipient : p.member;
  const amountText = payment ? formatAmount(p.amount ?? 0n, token.decimals, lang) : '';
  const turnout = p.votes.for + p.votes.against + p.votes.abstain;
  const hasVoted = voted.data || justVoted;
  const mine = sentTxs.list(governor).filter((x) => x.what.endsWith(`:${id}`));
  const subjectName = subject ? (aliases.get(subject) ?? `${subject.slice(0, 4)}…${subject.slice(-4)}`) : '';

  const voteButton = (support: Support, label: MessageKey, icon: 'check' | 'x' | 'minus') => (
    <button
      type="button"
      className="btn btn-line"
      disabled={busy !== null}
      onClick={() => act(support, () => chain.castVote(governor, signer!, id, support), t('vote.done'))}
      data-testid={`vote-${support}`}
    >
      {busy === support ? <span className="spinner" aria-hidden="true" /> : <Icon name={icon} />}
      {t(label)}
    </button>
  );

  return (
    <Page>
      <BackLink to={`/a/${governor}`}>{data.assembly.name}</BackLink>

      <header className="stack">
        <div>
          <Sign tone={TONE[stage]} value={sign.value} unit={sign.unit} size="lg" tilt={-1} />
        </div>
        <h1 style={{ fontSize: 'var(--step-2)' }}>{p.reason}</h1>
        <p className="stage-row">
          <span data-testid="stage">
            <StageLabel stage={stage} kind={p.kind} />
          </span>
          <span className="muted">
            {t('proposal.number', { n: p.number ?? '' })} · {t(`kind.${p.kind}` as MessageKey)}
          </span>
        </p>
        <Route stage={stage} kind={p.kind} />
      </header>

      <section className="panel" aria-live="polite">
        {flash ? <Notice kind={flash.kind}>{flash.text}</Notice> : null}

        {stage === 'pending' ? <p>{time}</p> : null}

        {stage === 'voting' ? (
          <>
            <p data-testid="countdown">
              <Icon name="clock" size={18} /> <strong>{time}</strong>
            </p>
            {!signer ? (
              <p>
                {t('vote.signin')} <Link to="/cuenta">{t('session.signin')}</Link>
              </p>
            ) : hasVoted ? (
              <Notice kind="ok">{t('vote.already')}</Notice>
            ) : member.data === false ? (
              <p className="muted">{t('vote.notMember')}</p>
            ) : (
              <div className="stack-s">
                <h2 style={{ fontSize: 'var(--step-1)' }}>{t('vote.title')}</h2>
                <div className="votes">
                  {voteButton('for', 'vote.for', 'check')}
                  {voteButton('against', 'vote.against', 'x')}
                  {voteButton('abstain', 'vote.abstain', 'minus')}
                </div>
                {busy && busy !== 'queue' && busy !== 'execute' ? <p className="hint">{t('vote.sending')}</p> : null}
                {signer.kind === 'passkey' ? <p className="hint">{t('vote.passkey')}</p> : null}
              </div>
            )}
          </>
        ) : null}

        {stage === 'approved' ? (
          <>
            <p>{t('queue.explain')}</p>
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={busy !== null}
              onClick={() => act('queue', () => chain.queue(governor, id))}
              data-testid="queue"
            >
              {busy === 'queue' ? <Busy>{t('queue.working')}</Busy> : t('queue.button')}
            </button>
          </>
        ) : null}

        {stage === 'waiting' ? (
          <>
            <p data-testid="countdown">
              <Icon name="clock" size={18} /> <strong>{time}</strong>
            </p>
            <p className="muted">{t('wait.why')}</p>
          </>
        ) : null}

        {stage === 'ready' ? (
          <>
            <p>{t(payment ? 'execute.ready.payment' : 'execute.ready.member')}</p>
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={busy !== null}
              onClick={() => act('execute', () => chain.execute(governor, id))}
              data-testid="execute"
            >
              {busy === 'execute' ? (
                <Busy>{t('execute.working')}</Busy>
              ) : payment ? (
                t('execute.button.payment', { amount: amountText, symbol: token.symbol })
              ) : (
                t('execute.button.member')
              )}
            </button>
          </>
        ) : null}

        {stage === 'done' ? (
          <p data-testid="done">
            <strong>
              {payment
                ? t('executed.payment', { amount: amountText, symbol: token.symbol, who: subjectName })
                : t(p.kind === 'add_member' ? 'executed.add' : 'executed.remove', { who: subjectName })}
            </strong>
          </p>
        ) : null}

        {stage === 'rejected' ? (
          <p>
            {p.quorumVotes !== undefined && turnout < p.quorumVotes
              ? t('defeated.quorum', { n: turnout, q: p.quorumVotes })
              : t('defeated.votes')}
          </p>
        ) : null}
        {stage === 'expired' ? <p>{t('expired')}</p> : null}
        {stage === 'canceled' ? <p>{t('state.Canceled')}</p> : null}

        <Tally proposal={p} />
      </section>

      <section className="stack" aria-labelledby="facts-title">
        <h2 id="facts-title" className="sr-only">
          {t(`kind.${p.kind}` as MessageKey)}
        </h2>
        <dl className="facts">
          {subject ? (
            <div>
              <dt>{t(payment ? 'proposal.payTo' : p.kind === 'add_member' ? 'proposal.member.add' : 'proposal.member.remove')}</dt>
              <dd>
                <Who address={subject} me={signer?.address} full />
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t('proposal.by', { who: '' }).trim()}</dt>
            <dd>
              <Who address={p.proposer} me={signer?.address} />
            </dd>
          </div>
        </dl>
      </section>

      <section className="stack" aria-labelledby="evidence-title">
        <h2 id="evidence-title">{t('evidence.title')}</h2>
        <dl className="kv">
          {p.createdTx ? (
            <div>
              <dt>{t('evidence.created')}</dt>
              <dd>
                <TxLink hash={p.createdTx} />
              </dd>
            </div>
          ) : null}
          {mine
            .filter((x) => !(p.createdTx && x.hash === p.createdTx) && !(p.executedTx && x.hash === p.executedTx))
            .reverse()
            .map((x) => (
              <div key={x.hash}>
                <dt>
                  {t(
                    x.what.startsWith('vote')
                      ? 'evidence.vote'
                      : x.what.startsWith('queue')
                        ? 'evidence.queue'
                        : x.what.startsWith('execute')
                          ? 'evidence.executed'
                          : 'evidence.created',
                  )}
                </dt>
                <dd>
                  <TxLink tx={x} />
                </dd>
              </div>
            ))}
          {p.executedTx ? (
            <div>
              <dt>{t('evidence.executed')}</dt>
              <dd>
                <TxLink hash={p.executedTx} />
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t('evidence.id')}</dt>
            <dd className="mono break">{p.id}</dd>
            <dd>
              <CopyButton value={p.id} />
            </dd>
          </div>
        </dl>
        <p>
          <Link to={`/a/${governor}/comprobar`}>{t('home.verify')}</Link>
        </p>
      </section>
    </Page>
  );
}
