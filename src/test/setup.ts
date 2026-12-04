import "@testing-library/jest-dom/vitest";

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// Node 22+ tem Web Storage próprio que, sem --localstorage-file, deixa window.localStorage indefinido
// por cima do jsdom. Nesse caso usa um Storage em memória (mesma API) só nos testes.
if (typeof window !== "undefined" && !window.localStorage) {
  class MemoryStorage {
    #m = new Map<string, string>();
    get length() { return this.#m.size; }
    key(i: number) { return [...this.#m.keys()][i] ?? null; }
    getItem(k: string) { return this.#m.has(k) ? this.#m.get(k)! : null; }
    setItem(k: string, v: string) { this.#m.set(String(k), String(v)); }
    removeItem(k: string) { this.#m.delete(k); }
    clear() { this.#m.clear(); }
  }
  Object.defineProperty(globalThis, "Storage", { configurable: true, writable: true, value: MemoryStorage });
  // O StorageEvent do jsdom só aceita o Storage dele em storageArea; repassa o nosso.
  const Native = window.StorageEvent;
  class PatchedStorageEvent extends Native {
    #area: unknown;
    constructor(type: string, init: StorageEventInit & { storageArea?: unknown } = {}) {
      const { storageArea, ...rest } = init;
      super(type, rest);
      this.#area = storageArea ?? null;
    }
    // @ts-expect-error devolve o Storage em memória
    get storageArea() { return this.#area; }
  }
  Object.defineProperty(window, "StorageEvent", { configurable: true, writable: true, value: PatchedStorageEvent });
  Object.defineProperty(globalThis, "StorageEvent", { configurable: true, writable: true, value: PatchedStorageEvent });
  for (const name of ["localStorage", "sessionStorage"] as const) {
    const store = new MemoryStorage();
    Object.defineProperty(window, name, { configurable: true, get: () => store });
    Object.defineProperty(globalThis, name, { configurable: true, get: () => store });
  }
}
