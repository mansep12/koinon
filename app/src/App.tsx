import { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { Page } from './components/Shell';
import { config } from './config';
import { I18nProvider, useI18n } from './i18n';
import Account from './pages/Account';
import Create from './pages/Create';
import Home from './pages/Home';
import Invite from './pages/Invite';
import Join from './pages/Join';
import Landing from './pages/Landing';
import NewProposal from './pages/NewProposal';
import ProposalDetail from './pages/ProposalDetail';
import Verify from './pages/Verify';
import { SessionProvider } from './wallet/session';

/** Development only: plumbing checks against a stand-in contract. */
const Lab = lazy(() => import('./pages/Lab'));

function NotFound() {
  const { t } = useI18n();
  return (
    <Page>
      <h1>{t('err.NOT_FOUND')}</h1>
      <p>
        <Link to="/">{t('common.home')}</Link>
      </p>
    </Page>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <SessionProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/cuenta" element={<Account />} />
            <Route path="/crear" element={<Create />} />
            <Route path="/a/:governor" element={<Home />} />
            <Route path="/a/:governor/nueva" element={<NewProposal />} />
            <Route path="/a/:governor/p/:id" element={<ProposalDetail />} />
            <Route path="/a/:governor/invitar" element={<Invite />} />
            <Route path="/a/:governor/comprobar" element={<Verify />} />
            <Route path="/unirse/:token" element={<Join />} />
            {config.labEnabled ? (
              <Route
                path="/lab"
                element={
                  <Suspense fallback={null}>
                    <Lab />
                  </Suspense>
                }
              />
            ) : null}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </SessionProvider>
    </I18nProvider>
  );
}
