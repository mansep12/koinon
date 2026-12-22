import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { chain } from '../chain';
import { Icon } from '../components/Icon';
import { BackLink, Busy, Page } from '../components/Shell';
import { CopyButton, Notice, Skeleton } from '../components/bits';
import { useI18n } from '../i18n';
import { formatDate } from '../lib/format';
import { type Invitation, invitationUrl, invites } from '../lib/invites';
import { useAssembly } from '../lib/useAssembly';
import { useAsync } from '../lib/useAsync';
import { useSession } from '../wallet/session';

export default function Invite() {
  const { governor = '' } = useParams();
  const { t, lang, explain } = useI18n();
  const { signer, ready } = useSession();
  const base = useAssembly(governor, 0);
  const member = useAsync(
    () => (signer ? chain.isMember(governor, signer.address) : Promise.resolve(false)),
    [governor, signer?.address],
  );
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const url = invitation ? invitationUrl(invitation.token) : '';
  useEffect(() => {
    if (!url) return;
    let alive = true;
    QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, scale: 8, color: { dark: '#15171c', light: '#ffffff' } })
      .then((data) => alive && setQr(data))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [url]);

  const create = async () => {
    if (!signer) return;
    setBusy(true);
    setError(null);
    try {
      setInvitation(await invites.create(governor, signer));
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <Page>
      <BackLink to={`/a/${governor}`}>{base.data?.assembly.name ?? t('common.back')}</BackLink>
      <div className="stack-s">
        <h1>{t('invite.title')}</h1>
        <p>{t('invite.intro')}</p>
      </div>

      {!ready || member.loading ? (
        <Skeleton />
      ) : !member.data ? (
        <Notice kind="info">{t('invite.needMember')}</Notice>
      ) : !invitation ? (
        <section className="stack">
          {error ? <Notice kind="error">{error}</Notice> : null}
          <button type="button" className="btn btn-primary btn-block" onClick={create} disabled={busy} data-testid="create-invitation">
            {busy ? <Busy>{t('invite.creating')}</Busy> : t('invite.create')}
          </button>
          <p className="hint">{t('invite.proof')}</p>
        </section>
      ) : (
        <section className="stack" style={{ gap: '1.5rem' }}>
          {qr ? (
            <div className="qr">
              <img src={qr} alt={t('invite.qr.alt')} width="240" height="240" />
            </div>
          ) : null}
          <div className="field">
            <span style={{ fontWeight: 800 }}>{t('invite.link')}</span>
            <p className="linkbox mono" data-testid="invitation-link">
              {url}
            </p>
            <div className="row">
              <CopyButton value={url} />
              {canShare ? (
                <button
                  type="button"
                  className="btn btn-quiet btn-small"
                  onClick={() => void navigator.share({ url, title: base.data?.assembly.name }).catch(() => undefined)}
                >
                  <Icon name="share" size={16} />
                  {t('invite.share')}
                </button>
              ) : null}
            </div>
          </div>
          <p className="hint">
            {t('invite.expires', { date: formatDate(invitation.expiresAt, lang), n: invitation.maxUses })}{' '}
            {chain.mode === 'mock' ? t('invite.mock') : null}
          </p>
        </section>
      )}
    </Page>
  );
}
