/** A minimal localStorage for tests of code that keeps state in the browser. */
const store = new Map<string, string>();
const memoryStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};
Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true });

export {};
