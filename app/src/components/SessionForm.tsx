import { type FormEvent, useId, useState } from 'react';
import { chain } from '../chain';
import { useI18n } from '../i18n';
import { useSession } from '../wallet/session';
import type { Signer, SignerKind } from '../wallet/types';
import { Icon } from './Icon';
import { Busy } from './Shell';
import { Notice } from './bits';

/**
 * Creating an account: a name the person types, then a passkey. Where passkeys are not
 * available, a demo key that is labelled as such. In the simulation, a made-up identity.
 */
export function SessionForm({
  invitation,
  onDone,
}: {
  invitation?: string;
  onDone?: (signer: Signer, hash?: string) => void;
}) {
  const { t, explain } = useI18n();
  const { passkeys, signIn } = useSession();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<SignerKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const mock = chain.mode === 'mock';

  const enter = async (kind: SignerKind) => {
    if (!name.trim()) {
      setError(t('session.need.name'));
      document.getElementById(nameId)?.focus();
      return;
    }
    setError(null);
    setBusy(kind);
    try {
      const { signer, hash } = await signIn(kind, name.trim(), invitation);
      onDone?.(signer, hash);
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void enter(mock ? 'simulated' : passkeys ? 'passkey' : 'demo');
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={nameId}>{t('session.name.label')}</label>
        <input
          id={nameId}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          maxLength={40}
          aria-describedby={`${nameId}-hint`}
        />
        <p className="hint" id={`${nameId}-hint`}>
          {t('session.name.hint')}
        </p>
      </div>

      {error ? <Notice kind="error">{error}</Notice> : null}

      {mock ? (
        <div className="stack-s">
          <button type="submit" className="btn btn-primary btn-block" disabled={busy !== null} data-testid="enter-simulated">
            {busy ? <Busy>{t('common.loading')}</Busy> : t('session.sim.button')}
          </button>
          <p className="hint">{t('session.sim.hint')}</p>
        </div>
      ) : (
        <>
          <div className="stack-s">
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={busy !== null || !passkeys}
              onClick={() => enter('passkey')}
              data-testid="enter-passkey"
            >
              {busy === 'passkey' ? (
                <Busy>{t('session.working.passkey')}</Busy>
              ) : (
                <>
                  <Icon name="finger" />
                  {t('session.passkey.button')}
                </>
              )}
            </button>
            <p className="hint">{t(passkeys ? 'session.passkey.hint' : 'session.passkey.unavailable')}</p>
          </div>
          <div className="stack-s">
            <button
              type="button"
              className="btn btn-line btn-block"
              disabled={busy !== null}
              onClick={() => enter('demo')}
              data-testid="enter-demo"
            >
              {busy === 'demo' ? (
                <Busy>{t('session.working.demo')}</Busy>
              ) : (
                <>
                  <Icon name="key" />
                  {t('session.demo.button')}
                </>
              )}
            </button>
            <p className="hint">{t('session.demo.hint')}</p>
          </div>
        </>
      )}
    </form>
  );
}
