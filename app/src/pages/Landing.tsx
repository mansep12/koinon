import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { brand } from '../brand';
import { chain } from '../chain';
import { Icon } from '../components/Icon';
import { signContent } from '../components/ProposalCard';
import { Footer, ModeBar, TopBar } from '../components/Shell';
import { Route, Sign, Skeleton, StageLabel, Tally, TxLink } from '../components/bits';
import { useI18n } from '../i18n';
import { myAssemblies } from '../lib/local';
import { queries } from '../lib/queries';
import { TONE, stageOf } from '../lib/stage';
import { useAssembly } from '../lib/useAssembly';
import { useNow } from '../lib/useNow';

/** The showcase: one proposal of a real assembly, readable without signing in to anything. */
function Exhibit() {
  const { t, lang } = useI18n();
  const now = useNow();
  const showcase = useQuery(queries.showcase());
  const governor = showcase.data ?? '';
  const base = useAssembly(governor, 0);
  const proposals = useQuery(queries.proposals(governor));
  // Prefer a payment that went all the way; otherwise whatever is newest.
  const picked = proposals.data?.find((p) => p.kind === 'payment' && p.state === 'Executed') ?? proposals.data?.[0];
  // The list carries no transaction hashes; reading the one proposal again looks them up.
  const detail = useQuery(queries.proposal(governor, picked?.id ?? ''));
  const proposal = detail.data ?? (detail.error ? picked : undefined);

  const data = base.data;
  const failed = (showcase.error && !governor) || (base.error && !data) || (proposals.error && !proposals.data);
  // No showcase assembly, or one without proposals.
  const empty = showcase.data === null || (proposals.data && !picked);
  if (failed || empty) {
    return (
      <div className="exhibit-card">
        <p className="muted">{t('landing.showcase.none')}</p>
      </div>
    );
  }
  if (!data || !proposal) {
    return (
      <div className="exhibit-card">
        <Skeleton lines={4} />
      </div>
    );
  }

  const { assembly, token, clock } = data;
  const stage = stageOf(proposal, clock, now);
  const sign = signContent(proposal, token, lang, t);
  return (
    <article className="exhibit-card" data-testid="showcase">
      <p className="exhibit-source">
        <span className="tag-sim">{chain.mode === 'mock' ? (lang === 'es' ? 'SIMULADO' : 'SIMULATED') : lang === 'es' ? 'RED DE PRUEBA' : 'TEST NETWORK'}</span>
        <strong>{assembly.name}</strong>
      </p>
      <div className="exhibit-top">
        <Sign tone={TONE[stage]} value={sign.value} unit={sign.unit} size="md" tilt={-1} />
        <div className="stack-s">
          <h3>
            <Link to={`/a/${governor}/p/${proposal.id}`} className="exhibit-title">
              {proposal.reason}
            </Link>
          </h3>
          <StageLabel stage={stage} kind={proposal.kind} />
        </div>
      </div>
      <Route stage={stage} kind={proposal.kind} />
      <Tally proposal={proposal} />
      <p className="exhibit-note">{t(chain.mode === 'mock' ? 'landing.showcase.mock' : 'landing.showcase.testnet')}</p>
      <div className="row spread">
        {proposal.executedTx ? <TxLink hash={proposal.executedTx} label={t('evidence.executed')} /> : <span />}
        <Link to={`/a/${governor}`} className="btn btn-quiet btn-small" data-testid="cta-showcase">
          {t('landing.cta.showcase')}
          <Icon name="arrow" size={16} />
        </Link>
      </div>
    </article>
  );
}

export default function Landing() {
  const { t, lang } = useI18n();
  const showcase = useQuery(queries.showcase());
  const mine = myAssemblies.list(chain.mode);
  const steps = [
    { tone: 'white', n: '1', title: t('landing.how.1.t'), body: t('landing.how.1.d') },
    { tone: 'yellow', n: '2', title: t('landing.how.2.t'), body: t('landing.how.2.d') },
    { tone: 'orange', n: '3', title: t('landing.how.3.t'), body: t('landing.how.3.d') },
    { tone: 'green', n: '4', title: t('landing.how.4.t'), body: t('landing.how.4.d') },
  ] as const;

  return (
    <div className="app">
      <header className="tarp">
        <TopBar showAccount={false} />
      </header>
      <main>
        <div className="tarp">
          <div className="wrap wrap-wide hero">
            <div className="hero-grid">
              <h1>{brand.tagline[lang]}</h1>
              <p className="hero-lead">{t('landing.lead')}</p>
              <div className="hero-actions">
                <Link to="/crear" className="btn btn-primary" data-testid="cta-create">
                  {t('landing.cta.create')}
                </Link>
              </div>
            </div>
            <section className="exhibit" aria-labelledby="exhibit-title">
              <h2 id="exhibit-title" className="sr-only">
                {t('landing.showcase.title')}
              </h2>
              <Exhibit />
            </section>
          </div>
        </div>
        <div className="wrap wrap-wide page landing-body">
          {mine.length > 0 ? (
            <section className="stack" aria-labelledby="mine-title">
              <h2 id="mine-title">{t('landing.mine.title')}</h2>
              <ul className="plist">
                {mine.map((a) => (
                  <li key={a.governor}>
                    <Link to={`/a/${a.governor}`} className="pcard" style={{ gridTemplateColumns: '1fr auto' }}>
                      <span className="pcard-title">{a.name}</span>
                      <Icon name="arrow" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="landing-cols">
            <section className="stack" aria-labelledby="how-title">
              <h2 id="how-title">{t('landing.how.title')}</h2>
              <ol className="steps">
                {steps.map((s, i) => (
                  <li key={s.n}>
                    <span className={`sign sign-${s.tone} ${i % 2 ? 'tilt-r' : 'tilt-l'}`} aria-hidden="true">
                      <span className="sign-value">{s.n}</span>
                    </span>
                    <div>
                      <h3>{s.title}</h3>
                      <p>{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            <div className="stack" style={{ gap: '2rem' }}>
              <section className="stack-s" aria-labelledby="entry-title">
                <h2 id="entry-title">{t('landing.entry.title')}</h2>
                <p>{t('landing.entry.body')}</p>
              </section>

              <section className="stack" aria-labelledby="honest-title">
                <h2 id="honest-title">{t('landing.honest.title')}</h2>
                <ul className="ledger">
                  <li>
                    <Icon name="check" size={18} />
                    <span>{t('landing.honest.real.1')}</span>
                  </li>
                  <li>
                    <Icon name="check" size={18} />
                    <span>{t('landing.honest.real.2')}</span>
                  </li>
                  <li>
                    <span className="tag-sim">{lang === 'es' ? 'PRUEBA' : 'TEST'}</span>
                    <span>{t('landing.honest.test.1')}</span>
                  </li>
                  <li>
                    <span className="tag-sim">{lang === 'es' ? 'PRUEBA' : 'TEST'}</span>
                    <span>{t('landing.honest.test.2')}</span>
                  </li>
                  {chain.mode === 'mock' ? (
                    <li>
                      <span className="tag-sim">{lang === 'es' ? 'SIMULADO' : 'SIMULATED'}</span>
                      <span>{t('landing.honest.mock')}</span>
                    </li>
                  ) : null}
                </ul>
                {showcase.data ? (
                  <p>
                    <Link to={`/a/${showcase.data}/comprobar`}>{t('home.verify')}</Link>
                  </p>
                ) : null}
              </section>
            </div>
          </div>
        </div>
      </main>
      <ModeBar />
      <Footer />
    </div>
  );
}
