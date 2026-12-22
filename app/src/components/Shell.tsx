import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { brand } from '../brand';
import { chain } from '../chain';
import { useI18n } from '../i18n';
import { shortAddress } from '../lib/format';
import { aliases } from '../lib/local';
import { useSession } from '../wallet/session';
import { Icon } from './Icon';

export function TopBar({ showAccount = true }: { showAccount?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const { signer } = useSession();
  return (
    <div className="wrap wrap-wide topbar">
      <Link to="/" className="brand">
        <img src="/mark.svg" alt="" width="28" height="28" />
        {brand.name}
      </Link>
      <div className="topbar-tools">
        {showAccount || signer ? (
          <Link to="/cuenta" className="account-link">
            <Icon name="person" size={18} />
            <span>{signer ? (aliases.get(signer.address) ?? shortAddress(signer.address)) : t('session.signin')}</span>
          </Link>
        ) : null}
        <div className="lang" role="group" aria-label={t('lang.label')}>
          <button type="button" aria-pressed={lang === 'es'} onClick={() => setLang('es')} lang="es" title="Español">
            ES
          </button>
          <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')} lang="en" title="English">
            EN
          </button>
        </div>
      </div>
    </div>
  );
}

/** Says, on every screen, whether what you see is a simulation or the test network. */
export function ModeBar() {
  const { t, lang } = useI18n();
  const mock = chain.mode === 'mock';
  return (
    <div className="modebar">
      <div className="wrap wrap-wide">
        <span className="tag-sim">{mock ? (lang === 'es' ? 'SIMULADO' : 'SIMULATED') : lang === 'es' ? 'DE PRUEBA' : 'TEST'}</span>
        <span>{t(mock ? 'banner.mock' : 'banner.testnet')}</span>
      </div>
    </div>
  );
}

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="footer">
      <div className="wrap wrap-wide">{t('landing.footer')}</div>
    </footer>
  );
}

/** Standard page: tarp bar on top, content on the ground. */
export function Page({ children, tarp, wide }: { children: ReactNode; tarp?: ReactNode; wide?: boolean }) {
  return (
    <div className="app">
      <header className="tarp">
        <TopBar />
        {tarp}
      </header>
      <ModeBar />
      <main>
        <div className={`wrap${wide ? ' wrap-wide' : ''} page`}>{children}</div>
      </main>
      <Footer />
    </div>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="backlink">
      <Icon name="back" size={18} />
      {children}
    </Link>
  );
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="spinner" aria-hidden="true" />
      {children}
    </>
  );
}
