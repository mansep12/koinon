/** Small things this browser remembers. None of it is on chain and none of it is trusted. */

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private mode or full storage: the convenience is lost, nothing else
  }
};

export interface KnownAssembly {
  governor: string;
  name: string;
}

const ASSEMBLIES = 'my-assemblies/v1';
const ALIASES = 'aliases/v1';

export const myAssemblies = {
  list: (mode: string) => read<Record<string, KnownAssembly[]>>(ASSEMBLIES, {})[mode] ?? [],
  add(mode: string, a: KnownAssembly) {
    const all = read<Record<string, KnownAssembly[]>>(ASSEMBLIES, {});
    all[mode] = [a, ...(all[mode] ?? []).filter((x) => x.governor !== a.governor)].slice(0, 12);
    write(ASSEMBLIES, all);
  },
};

/** Names people typed for addresses: your own, and the ones in join requests. */
export const aliases = {
  all: () => read<Record<string, string>>(ALIASES, {}),
  get: (address: string) => read<Record<string, string>>(ALIASES, {})[address],
  set(address: string, alias: string) {
    const all = read<Record<string, string>>(ALIASES, {});
    all[address] = alias.trim().slice(0, 40);
    write(ALIASES, all);
  },
};

/** Transactions this browser sent, so the verify page can list them even after a reload. */
export interface SentTx {
  hash: string;
  simulated: boolean;
  what: string;
  at: string;
}

const SENT = 'sent-tx/v1';
export const sentTxs = {
  list: (governor: string) => read<Record<string, SentTx[]>>(SENT, {})[governor] ?? [],
  add(governor: string, tx: SentTx) {
    const all = read<Record<string, SentTx[]>>(SENT, {});
    all[governor] = [tx, ...(all[governor] ?? [])].slice(0, 40);
    write(SENT, all);
  },
};
