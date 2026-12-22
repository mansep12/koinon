import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ChainError } from '../chain/types';
import { ContractRejection } from '../lib/invoke';
import { SponsorRefusal } from '../sponsor/api';
import { en } from './en';
import { type MessageKey, es } from './es';

export type Lang = 'es' | 'en';
export type { MessageKey };

const DICTS: Record<Lang, Record<MessageKey, string>> = { es, en };
const STORAGE_KEY = 'lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'es' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  return navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'es';
}

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Translate;
  /** Turn any error into a sentence a member can act on. */
  explain: (err: unknown) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const value = useMemo<I18n>(() => {
    const dict = DICTS[lang];
    const t: Translate = (key, vars) => {
      let text: string = dict[key] ?? es[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
      return text;
    };
    const explain = (err: unknown): string => {
      if (err instanceof ChainError) {
        if (err.code === 'UNKNOWN' && err.contractError !== undefined) return t('err.contract', { code: err.contractError });
        return t(`err.${err.code}` as MessageKey);
      }
      if (err instanceof SponsorRefusal) {
        const key = `err.sponsor.${err.code}` as MessageKey;
        const known = key in dict;
        const base = known ? t(key) : t('err.sponsor.other', { code: err.code });
        return err.refusal.contractError !== undefined
          ? `${base} ${t('err.contract', { code: err.refusal.contractError })}`
          : base;
      }
      if (err instanceof ContractRejection) {
        return err.contractError !== undefined ? t('err.contract', { code: err.contractError }) : t('err.sponsor.SIMULATION_FAILED');
      }
      if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return t('err.passkey');
      return t('err.UNKNOWN');
    };
    return { lang, setLang, t, explain };
  }, [lang, setLang]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
