import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { chain } from '../chain';
import { SessionForm } from '../components/SessionForm';
import { Busy, Page } from '../components/Shell';
import { ContractLink, CopyButton, Notice, Skeleton } from '../components/bits';
import { useI18n } from '../i18n';
import { shortAddress } from '../lib/format';
import { invites } from '../lib/invites';
import { aliases } from '../lib/local';
import { rememberAssembly } from '../lib/useAssembly';
import { useAsync } from '../lib/useAsync';
import { useSession } from '../wallet/session';

export default function Join() {
  const { token = '' } = useParams();
  const { t, explain } = useI18n();
  const { signer, ready } = useSession();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const info = useAsync(async () => {
    const status = await invites.status(token);
    if (!status.valid) return { status, assembly: null };
    return { status, assembly: await chain.getAssembly(status.assembly) };
  }, [token]);
  const governor = info.data?.status.assembly ?? '';
  const member = useAsync(
    () => (signer && governor ? chain.isMember(governor, signer.address) : Promise.resolve(false)),
    [governor, signer?.address],
  );

  const ask = async (address: string) => {
    setBusy(true);
    setError(null);
    try {
      await invites.join(token, address, aliases.get(address) ?? shortAddress(address));
      if (info.data?.assembly) rememberAssembly(governor, info.data.assembly.name);
      setSent(true);
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  if (info.loading || !ready) {
    return (
      <Page>
        <Skeleton lines={4} />
      </Page>
    );
  }
  if (info.error || !info.data?.assembly) {
    return (
      <Page>
        <div className="stack-s">
          <h1>{t('join.invalid.title')}</h1>
          <p>{t('join.invalid.body')}</p>
        </div>
        <p>
          <Link to="/">{t('common.home')}</Link>
        </p>
      </Page>
    );
  }

  const assembly = info.data.assembly;
  return (
    <Page>
      <div className="stack-s">
        <h1 data-testid="join-title">{t('join.title', { name: assembly.name })}</h1>
        {!sent ? <p>{t('join.intro')}</p> : null}
      </div>

      {sent && signer ? (
        <section className="panel" data-testid="join-sent">
          <h2>{t('join.sent.title')}</h2>
          <p>{t('join.sent.body')}</p>
          <p data-testid="my-address">
            <ContractLink id={signer.address} />
          </p>
          <div>
            <CopyButton value={signer.address} />
          </div>
          <Link to={`/a/${governor}`} className="btn btn-line">
            {t('join.goto')}
          </Link>
        </section>
      ) : member.data ? (
        <section className="panel">
          <Notice kind="ok">{t('join.already')}</Notice>
          <Link to={`/a/${governor}`} className="btn btn-primary">
            {t('join.goto')}
          </Link>
        </section>
      ) : !signer ? (
        <section className="panel" aria-labelledby="account-title">
          <h2 id="account-title">{t('create.account.title')}</h2>
          <SessionForm invitation={chain.mode === 'testnet' ? token : undefined} onDone={(s) => void ask(s.address)} />
          {error ? <Notice kind="error">{error}</Notice> : null}
        </section>
      ) : (
        <section className="panel">
          {error ? <Notice kind="error">{error}</Notice> : null}
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => ask(signer.address)} data-testid="join-submit">
            {busy ? <Busy>{t('join.sending')}</Busy> : t('join.submit')}
          </button>
        </section>
      )}
    </Page>
  );
}
