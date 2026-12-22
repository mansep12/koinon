import { StrKey } from '@stellar/stellar-sdk';
import { config } from '../config';
import type { Lang } from '../i18n';

const LOCALE: Record<Lang, string> = { es: 'es-CL', en: 'en-US' };

/** Token amount (integer units) as a readable number: "1.250,5" in Spanish, "1,250.5" in English. */
export function formatAmount(amount: bigint, decimals: number, lang: Lang, maxFraction = 2): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, '0').slice(0, maxFraction).replace(/0+$/, '');
  const group = lang === 'es' ? '.' : ',';
  const point = lang === 'es' ? ',' : '.';
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return `${negative ? '-' : ''}${grouped}${frac ? point + frac : ''}`;
}

/** Parse what a person typed ("1.250,50", "1250.5", "85") into integer units, or null. */
export function parseAmount(input: string, decimals: number): bigint | null {
  let s = input.trim().replace(/\s/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // Both present: the later one is the decimal mark, the other groups thousands.
    const decimalMark = lastComma > lastDot ? ',' : '.';
    const groupMark = decimalMark === ',' ? '.' : ',';
    s = s.split(groupMark).join('').replace(decimalMark, '.');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  } else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    // "1.250" typed the Chilean way means one thousand two hundred fifty.
    s = s.split('.').join('');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  if (frac.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}

export const stroopsToXlm = (stroops: string | bigint, lang: Lang) => formatAmount(BigInt(stroops), 7, lang, 4);

export const shortAddress = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
export const shortHash = (h: string) => (h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h);

/** The simulation's made-up addresses: address-shaped, but they exist nowhere. */
const SIMULATED_ADDRESS = /^[GC]SIM[A-Z2-7]{52}$/;

export function isAddress(a: string): boolean {
  const s = a.trim();
  if (config.chainMode === 'mock' && SIMULATED_ADDRESS.test(s)) return true;
  return StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s);
}

/** "2 d 4 h", "3 min 20 s", "45 s": two units at most, never negative. */
export function formatDuration(seconds: number, lang: Lang): string {
  const s = Math.max(0, Math.round(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const day = lang === 'es' ? (d === 1 ? 'día' : 'días') : d === 1 ? 'day' : 'days';
  if (d > 0) return h > 0 ? `${d} ${day} ${h} h` : `${d} ${day}`;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return sec > 0 && m < 10 ? `${m} min ${sec} s` : `${m} min`;
  return `${sec} s`;
}

export function formatDate(iso: string, lang: Lang): string {
  // "22 de diciembre, 19:25": a date someone would write, on a 24-hour clock.
  return new Intl.DateTimeFormat(LOCALE[lang], {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}
