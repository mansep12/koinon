import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { chain } from '../chain';
import { SessionForm } from '../components/SessionForm';
import { BackLink, Busy, Page } from '../components/Shell';
import { Notice, Skeleton, Who } from '../components/bits';
import { useI18n } from '../i18n';
import { ledgersFor } from '../lib/time';
import { recordTx, rememberAssembly } from '../lib/useAssembly';
import { useSession } from '../wallet/session';

const PRESETS = {
  demo: { votingSeconds: 60, delaySeconds: 30 },
  real: { votingSeconds: 3 * 86_400, delaySeconds: 2 * 86_400 },
} as const;

export default function Create() {
  const { t, explain } = useI18n();
  const { signer, ready } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<keyof typeof PRESETS>('demo');
  const [quorum, setQuorum] = useState(5000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!signer) return;
    if (!name.trim()) {
      setNameError(true);
      document.getElementById('assembly-name')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const clock = await chain.clock();
      const { votingSeconds, delaySeconds } = PRESETS[preset];
      const { governor, tx } = await chain.createAssembly(
        {
          name: name.trim(),
          founders: [signer.address],
          votingPeriodLedgers: ledgersFor(votingSeconds, clock.secondsPerLedger),
          quorumBps: quorum,
          executionDelayLedgers: ledgersFor(delaySeconds, clock.secondsPerLedger),
        },
        signer,
      );
      rememberAssembly(governor, name.trim());
      recordTx(governor, tx, 'create_assembly');
      navigate(`/a/${governor}`);
    } catch (err) {
      setError(explain(err));
      setBusy(false);
    }
  };

  return (
    <Page>
      <BackLink to="/">{t('common.home')}</BackLink>
      <div className="stack-s">
        <h1>{t('create.title')}</h1>
        <p>{t('create.intro')}</p>
      </div>

      {!ready ? (
        <Skeleton />
      ) : !signer ? (
        <section className="panel" aria-labelledby="account-title">
          <h2 id="account-title">{t('create.account.title')}</h2>
          <SessionForm />
        </section>
      ) : (
        <form className="panel" onSubmit={submit} noValidate>
          <h2>{t('create.assembly.title')}</h2>
          <div className="field">
            <label htmlFor="assembly-name">{t('create.name.label')}</label>
            <input
              id="assembly-name"
              type="text"
              value={name}
              maxLength={60}
              placeholder={t('create.name.placeholder')}
              aria-invalid={nameError || undefined}
              aria-describedby={nameError ? 'assembly-name-error' : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(false);
              }}
            />
            {nameError ? (
              <p className="field-error" id="assembly-name-error">
                {t('create.err.name')}
              </p>
            ) : null}
          </div>

          <fieldset>
            <legend>{t('create.rules.label')}</legend>
            <div className="choices">
              {(['demo', 'real'] as const).map((p) => (
                <label key={p} className="choice">
                  <input type="radio" name="preset" checked={preset === p} onChange={() => setPreset(p)} />
                  <span>
                    <strong>{t(`create.rules.${p}.t`)}</strong>
                    {t(`create.rules.${p}.d`)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="quorum">{t('create.quorum.label')}</label>
            <select id="quorum" value={quorum} onChange={(e) => setQuorum(Number(e.target.value))}>
              <option value={3334}>{t('create.quorum.third')}</option>
              <option value={5000}>{t('create.quorum.half')}</option>
              <option value={6667}>{t('create.quorum.twoThirds')}</option>
            </select>
            <p className="hint">{t('create.fixed.note')}</p>
          </div>

          <p className="hint">
            {t('create.founder.note')} <Who address={signer.address} />
          </p>

          {error ? <Notice kind="error">{error}</Notice> : null}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy} data-testid="create-submit">
            {busy ? <Busy>{t('create.working')}</Busy> : t('create.submit')}
          </button>
        </form>
      )}
    </Page>
  );
}
