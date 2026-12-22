import { useNavigate } from 'react-router';
import { SessionForm } from '../components/SessionForm';
import { BackLink, Page } from '../components/Shell';
import { ContractLink, CopyButton, Skeleton } from '../components/bits';
import { type MessageKey, useI18n } from '../i18n';
import { aliases } from '../lib/local';
import { useSession } from '../wallet/session';

export default function Account() {
  const { t } = useI18n();
  const { signer, ready, signOut } = useSession();
  const navigate = useNavigate();
  return (
    <Page>
      <BackLink to="/">{t('common.home')}</BackLink>
      <h1>{t('session.title')}</h1>
      {!ready ? (
        <Skeleton />
      ) : signer ? (
        <section className="panel">
          <dl className="kv">
            {aliases.get(signer.address) ? (
              <div>
                <dt>{t('session.name.label')}</dt>
                <dd>{aliases.get(signer.address)}</dd>
              </div>
            ) : null}
            <div>
              <dt>{t(`session.kind.${signer.kind}` as MessageKey)}</dt>
              <dd className="hint">
                {t(
                  signer.kind === 'passkey'
                    ? 'verify.limits.device'
                    : signer.kind === 'demo'
                      ? 'session.demo.hint'
                      : 'session.sim.hint',
                )}
              </dd>
            </div>
            <div>
              <dt>{signer.address.startsWith('C') ? 'Stellar (C…)' : 'Stellar (G…)'}</dt>
              <dd data-testid="my-address">
                <ContractLink id={signer.address} />
              </dd>
              <dd>
                <CopyButton value={signer.address} />
              </dd>
            </div>
          </dl>
          <button type="button" className="btn btn-line" onClick={() => void signOut()}>
            {t('session.signout')}
          </button>
        </section>
      ) : (
        <section className="panel">
          <SessionForm onDone={() => navigate(-1)} />
        </section>
      )}
    </Page>
  );
}
