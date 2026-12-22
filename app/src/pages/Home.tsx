import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { chain } from '../chain';
import type { Proposal } from '../chain/types';
import { config, explorer } from '../config';
import { Icon } from '../components/Icon';
import { ProposalCard } from '../components/ProposalCard';
import { Busy, Footer, ModeBar, TopBar } from '../components/Shell';
import { LoadError, Notice, Sign, Skeleton, Who } from '../components/bits';
import { useI18n } from '../i18n';
import { formatAmount, formatDuration, stroopsToXlm } from '../lib/format';
import { invites } from '../lib/invites';
import { aliases } from '../lib/local';
import { recordTx, rememberAssembly, useAssembly } from '../lib/useAssembly';
import { useAsync, useNow } from '../lib/useAsync';
import { sponsorApi } from '../sponsor/api';
import { useSession } from '../wallet/session';

const VOTING: Proposal['state'][] = ['Active', 'Pending'];
const APPROVED: Proposal['state'][] = ['Succeeded', 'Queued'];

export default function Home() {
  const { governor = '' } = useParams();
  const { t, lang, explain } = useI18n();
  const { signer } = useSession();
  const now = useNow();
  const base = useAssembly(governor);
  const proposals = useAsync(() => chain.listProposals(governor), [governor], 8000);
  const members = useAsync(() => chain.listMembers(governor), [governor], 15000);
  const requests = useAsync(
    async () => {
      const notes = await invites.requests(governor).catch(() => []);
      // The name someone gave when asking to join is the only name the others have for them.
      for (const note of notes) if (!aliases.get(note.address)) aliases.set(note.address, note.alias);
      return notes;
    },
    [governor],
    20000,
  );
  const spend = useAsync(
    () => (chain.mode === 'testnet' ? sponsorApi.spend(governor).catch(() => null) : Promise.resolve(null)),
    [governor],
    30000,
  );
  const [funding, setFunding] = useState(false);
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (base.error && !base.data) {
    return (
      <div className="app">
        <header className="tarp">
          <TopBar />
        </header>
        <main>
          <div className="wrap page">
            <LoadError error={base.error} retry={base.reload} />
          </div>
        </main>
      </div>
    );
  }

  const data = base.data;
  const isMember = !!signer && !!members.data?.includes(signer.address);
  if (data && isMember) rememberAssembly(governor, data.assembly.name);

  const fund = async () => {
    setFunding(true);
    setFlash(null);
    try {
      const { amount, tx } = await chain.fundTreasury(governor);
      recordTx(governor, tx, 'fund_treasury');
      setFlash({
        kind: 'ok',
        text: t('home.funded', { amount: formatAmount(amount, data?.token.decimals ?? 7, lang), symbol: data?.token.symbol ?? '' }),
      });
      base.reload();
    } catch (err) {
      setFlash({ kind: 'error', text: explain(err) });
    } finally {
      setFunding(false);
    }
  };

  const list = proposals.data ?? [];
  const voting = list.filter((p) => VOTING.includes(p.state));
  const approved = list.filter((p) => APPROVED.includes(p.state));
  const history = list.filter((p) => !VOTING.includes(p.state) && !APPROVED.includes(p.state));
  const pending = (requests.data ?? []).filter((r) => !members.data?.includes(r.address));
  const card = (p: Proposal) => (
    <li key={p.id}>
      <ProposalCard governor={governor} proposal={p} token={data?.token} clock={data?.clock} now={now} />
    </li>
  );
  const spl = data?.clock.secondsPerLedger ?? 5;

  return (
    <div className="app">
      <header className="tarp">
        <TopBar />
        <div className="wrap wrap-wide ahead">
          {data ? (
            <>
              <h1 data-testid="assembly-name">{data.assembly.name}</h1>
              <div className="treasury">
                <p className="treasury-label">
                  {t('home.treasury')} <span className="tag-sim">{t('home.treasury.test')}</span>
                </p>
                <Sign
                  tone="white"
                  size="xl"
                  tilt={-1}
                  value={formatAmount(data.assembly.treasuryBalance, data.token.decimals, lang)}
                  unit={data.token.symbol}
                />
                {chain.mode === 'testnet' ? (
                  <a href={explorer.contract(data.assembly.treasury)} target="_blank" rel="noreferrer">
                    {t('home.treasury.link')} <Icon name="external" size={15} />
                  </a>
                ) : null}
              </div>
              <div className="ahead-actions">
                {isMember ? (
                  <Link to={`/a/${governor}/nueva`} className="btn btn-primary" data-testid="new-proposal">
                    <Icon name="plus" />
                    {t('home.propose')}
                  </Link>
                ) : null}
                {chain.canFund(data.assembly.token) ? (
                  <button type="button" className="btn btn-line" onClick={fund} disabled={funding} data-testid="fund">
                    {funding ? <Busy>{t('home.funding')}</Busy> : t('home.fund')}
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <Skeleton lines={3} />
          )}
        </div>
      </header>
      <ModeBar />
      <main>
        <div className="wrap wrap-wide page">
          {flash ? <Notice kind={flash.kind}>{flash.text}</Notice> : null}
          {data && !isMember ? (
            <Notice kind="info">
              {t(signer ? 'home.visitor' : 'home.signedOut')}{' '}
              {!signer ? <Link to="/cuenta">{t('session.signin')}</Link> : null}
            </Notice>
          ) : null}

          <div className="home-cols">
            <div className="stack" style={{ gap: '2rem' }}>
              {proposals.loading ? (
                <Skeleton lines={4} />
              ) : proposals.error && !proposals.data ? (
                <LoadError error={proposals.error} retry={proposals.reload} />
              ) : list.length === 0 ? (
                <div className="empty">
                  <h2>{t('home.empty.title')}</h2>
                  <p>{t(isMember ? 'home.empty.body' : 'home.empty.visitor')}</p>
                  {isMember ? (
                    <Link to={`/a/${governor}/nueva`} className="btn btn-primary">
                      {t('home.propose')}
                    </Link>
                  ) : null}
                </div>
              ) : (
                <>
                  {voting.length > 0 ? (
                    <section className="stack" aria-labelledby="voting-title">
                      <h2 id="voting-title">
                        {t('home.voting')} <span className="count">{voting.length}</span>
                      </h2>
                      <ul className="plist">{voting.map(card)}</ul>
                    </section>
                  ) : null}
                  {approved.length > 0 ? (
                    <section className="stack" aria-labelledby="approved-title">
                      <h2 id="approved-title">
                        {t('home.approved')} <span className="count">{approved.length}</span>
                      </h2>
                      <ul className="plist">{approved.map(card)}</ul>
                    </section>
                  ) : null}
                  {history.length > 0 ? (
                    <section className="stack" aria-labelledby="history-title">
                      <h2 id="history-title">
                        {t('home.history')} <span className="count">{history.length}</span>
                      </h2>
                      <ul className="plist">{history.map(card)}</ul>
                    </section>
                  ) : null}
                  <div className="stack-s">
                    <p className="sr-only" id="legend-title">
                      {t('home.legend')}
                    </p>
                    <ul className="legend" aria-labelledby="legend-title">
                      <li>
                        <span className="swatch sign-yellow" aria-hidden="true" />
                        {t('state.Active')}
                      </li>
                      <li>
                        <span className="swatch sign-orange" aria-hidden="true" />
                        {t('state.Succeeded')}
                      </li>
                      <li>
                        <span className="swatch sign-green" aria-hidden="true" />
                        {t('state.Executed')}
                      </li>
                      <li>
                        <span className="swatch sign-kraft" aria-hidden="true" />
                        {t('state.Defeated')}
                      </li>
                    </ul>
                  </div>
                </>
              )}
            </div>

            <aside className="stack" style={{ gap: '2rem' }}>
              <section className="stack" aria-labelledby="members-title">
                <div className="section-head">
                  <h2 id="members-title">
                    {t('home.members')} <span className="count">{members.data?.length ?? ''}</span>
                  </h2>
                  {isMember ? (
                    <Link to={`/a/${governor}/invitar`} className="btn btn-line btn-small" data-testid="invite">
                      {t('home.invite')}
                    </Link>
                  ) : null}
                </div>
                {members.data ? (
                  <ul className="members">
                    {members.data.map((m) => (
                      <li key={m}>
                        <Who address={m} me={signer?.address} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Skeleton lines={2} />
                )}
              </section>

              {pending.length > 0 ? (
                <section className="stack" aria-labelledby="requests-title">
                  <h2 id="requests-title">
                    {t('home.requests')} <span className="count">{pending.length}</span>
                  </h2>
                  <ul className="members">
                    {pending.map((r) => (
                      <li key={r.address} data-testid="join-request">
                        <span className="who">
                          <span className="who-name">{r.alias}</span>
                          <span className="who-addr mono">{`${r.address.slice(0, 4)}…${r.address.slice(-4)}`}</span>
                        </span>
                        {isMember ? (
                          <Link
                            to={`/a/${governor}/nueva?tipo=add&miembro=${r.address}&nombre=${encodeURIComponent(r.alias)}`}
                            className="btn btn-line btn-small"
                            onClick={() => aliases.set(r.address, r.alias)}
                          >
                            {t('home.request.open')}
                          </Link>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <p className="hint">{t('home.request.note')}</p>
                </section>
              ) : null}

              {data ? (
                <section className="stack-s" aria-labelledby="rules-title">
                  <h2 id="rules-title">{t('home.rules')}</h2>
                  <ul className="bullets">
                    <li>{t('rules.voting', { d: formatDuration(data.assembly.votingPeriodLedgers * spl, lang) })}</li>
                    <li>{t('rules.quorum', { pct: Math.round(data.assembly.quorumBps / 100) })}</li>
                    <li>{t('rules.delay', { d: formatDuration(data.assembly.executionDelayLedgers * spl, lang) })}</li>
                  </ul>
                  <p className="hint">{t('rules.fixed')}</p>
                </section>
              ) : null}

              <section className="stack-s" aria-labelledby="fees-title">
                <h2 id="fees-title">{t('home.fees.title')}</h2>
                {chain.mode === 'mock' ? (
                  <p>{t('home.fees.mock')}</p>
                ) : spend.data ? (
                  <>
                    <p>
                      {t('home.fees.body', {
                        spent: stroopsToXlm(spend.data.spentStroops, lang),
                        budget: stroopsToXlm(spend.data.budgetStroops, lang),
                        cap: spend.data.dailyOperationsPerMember,
                      })}
                    </p>
                    <p>
                      <a href={`${config.sponsorUrl}/v1/spend/${governor}`} target="_blank" rel="noreferrer">
                        {t('home.fees.link')} <Icon name="external" size={15} />
                      </a>
                    </p>
                  </>
                ) : (
                  <p className="muted">{spend.loading ? t('common.loading') : t('err.sponsor.SPONSOR_UNAVAILABLE')}</p>
                )}
              </section>

              <p>
                <Link to={`/a/${governor}/comprobar`} className="btn btn-line btn-block" data-testid="verify-link">
                  <Icon name="shield" />
                  {t('home.verify')}
                </Link>
              </p>
            </aside>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
