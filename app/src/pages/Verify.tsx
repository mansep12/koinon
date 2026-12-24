import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { chain } from '../chain';
import { config } from '../config';
import { Icon } from '../components/Icon';
import { BackLink, Page } from '../components/Shell';
import { ContractLink, LoadError, Skeleton, TxLink } from '../components/bits';
import { type MessageKey, useI18n } from '../i18n';
import { formatDate, stroopsToXlm } from '../lib/format';
import { sentTxs } from '../lib/local';
import { queries } from '../lib/queries';
import { useAssembly } from '../lib/useAssembly';

/** The sponsor logs contract function names; people read what they mean. */
function sponsorActionLabel(action: string): MessageKey {
  if (action.startsWith('propose')) return 'tx.propose';
  if (action === 'cast_vote') return 'tx.vote';
  if (action === 'create_account') return 'tx.account';
  if (action === 'create_assembly') return 'tx.create_assembly';
  if (action === 'queue') return 'tx.queue';
  return 'tx.execute';
}

export default function Verify() {
  const { governor = '' } = useParams();
  const { t, lang } = useI18n();
  const base = useAssembly(governor, 0);
  const contracts = useQuery(queries.contracts(governor));
  // The list has no transaction hashes; each proposal is read again to look them up.
  const proposals = useQuery(queries.proposals(governor));
  const listed = (proposals.data ?? []).slice(0, 12);
  const details = useQueries({ queries: listed.map((p) => queries.proposal(governor, p.id)) });
  const spend = useQuery(queries.spend(governor));
  const mock = chain.mode === 'mock';
  const mine = sentTxs.list(governor);
  // Shown once every lookup has answered; one that failed falls back to what the list said.
  const looking = proposals.isLoading || details.some((d) => d.isLoading);
  const withTx = looking ? [] : listed.map((p, i) => details[i]?.data ?? p).filter((p) => p.createdTx || p.executedTx);

  const claims = [1, 2, 3, 4, 5].map((n) => ({ claim: t(`verify.c${n}` as MessageKey), how: t(`verify.h${n}` as MessageKey) }));
  const limits: MessageKey[] = [
    ...(mock ? (['verify.limits.mock'] as const) : []),
    'verify.limits.money',
    'verify.limits.names',
    'verify.limits.kit',
    'verify.limits.device',
    'verify.limits.demo',
    'verify.limits.sponsor',
    'verify.limits.bank',
    'verify.limits.exclusion',
  ];

  return (
    <Page>
      <BackLink to={`/a/${governor}`}>{base.data?.assembly.name ?? t('common.back')}</BackLink>
      <div className="stack-s">
        <h1>{t('verify.title')}</h1>
        <p>{t('verify.intro')}</p>
      </div>

      <table className="claims">
        <thead>
          <tr>
            <th scope="col">{t('verify.col.claim')}</th>
            <th scope="col">{t('verify.col.how')}</th>
          </tr>
        </thead>
        <tbody>
          {claims.map((c) => (
            <tr key={c.claim}>
              <th scope="row">{c.claim}</th>
              <td>{c.how}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="stack" aria-labelledby="contracts-title">
        <h2 id="contracts-title">{t('verify.contracts')}</h2>
        {mock ? <p className="hint">{t('verify.limits.mock')}</p> : null}
        {contracts.error && !contracts.data ? (
          <LoadError error={contracts.error} retry={() => void contracts.refetch()} />
        ) : !contracts.data ? (
          <Skeleton />
        ) : (
          <dl className="kv" data-testid="contracts">
            {contracts.data.map((c) => (
              <div key={`${c.role}-${c.id}`}>
                <dt>{t(`role.${c.role}` as MessageKey)}</dt>
                <dd>{c.role === 'account_code' ? <span className="mono break">{c.id}</span> : <ContractLink id={c.id} />}</dd>
                {c.wasmHash ? <dd className="hint mono break">wasm {c.wasmHash}</dd> : null}
                {c.deployTx ? (
                  <dd>
                    <TxLink hash={c.deployTx} />
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="stack" aria-labelledby="txs-title">
        <h2 id="txs-title">{t('verify.txs')}</h2>

        <h3>{t('verify.txs.proposals')}</h3>
        {withTx.length === 0 ? (
          <p className="muted">{looking ? t('common.loading') : t('verify.txs.none')}</p>
        ) : (
          <ul className="txlist">
            {withTx.map((p) => (
              <li key={p.id}>
                <Link to={`/a/${governor}/p/${p.id}`}>
                  {t('proposal.number', { n: p.number ?? '' })}: {p.reason}
                </Link>
                {p.createdTx ? (
                  <span>
                    {t('evidence.created')}: <TxLink hash={p.createdTx} />
                  </span>
                ) : null}
                {p.executedTx ? (
                  <span>
                    {t('evidence.executed')}: <TxLink hash={p.executedTx} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {!mock ? (
          <>
            <h3>{t('verify.txs.sponsor')}</h3>
            {spend.data && spend.data.recent.length > 0 ? (
              <ul className="txlist">
                {spend.data.recent.map((r, i) => (
                  <li key={r.hash ?? i}>
                    <span>
                      <strong>{t(sponsorActionLabel(r.action))}</strong> · {formatDate(r.at, lang)} · {stroopsToXlm(r.feeStroops, lang)} XLM
                    </span>
                    {r.hash ? <TxLink hash={r.hash} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{spend.isLoading ? t('common.loading') : t('verify.txs.none')}</p>
            )}
            <p className="row">
              <a href={`${config.sponsorUrl}/v1/policy`} target="_blank" rel="noreferrer">
                {t('verify.sponsor.policy')} <Icon name="external" size={15} />
              </a>
              <a href={`${config.sponsorUrl}/v1/spend/${governor}`} target="_blank" rel="noreferrer">
                {t('verify.sponsor.spend')} <Icon name="external" size={15} />
              </a>
            </p>
          </>
        ) : null}

        <h3>{t('verify.txs.mine')}</h3>
        {mine.length === 0 ? (
          <p className="muted">{t('verify.txs.none')}</p>
        ) : (
          <ul className="txlist">
            {mine.map((x) => (
              <li key={x.hash}>
                <span>
                  <strong>{t(`tx.${x.what.split(':')[0]}` as MessageKey)}</strong> · {formatDate(x.at, lang)}
                </span>
                <TxLink tx={x} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack" aria-labelledby="limits-title">
        <h2 id="limits-title">{t('verify.limits.title')}</h2>
        <ul className="bullets">
          {limits.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
