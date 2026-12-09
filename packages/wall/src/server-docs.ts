import type { DocName } from "@domusvox/hub";

/**
 * A document the pages keep on the DomusVox server, so every device shows the
 * same (#685), with a copy in this browser.
 *
 * The copy answers at once and is all there is without a server (the demo on
 * GitHub Pages, a server from before #685): then nothing changes from how it
 * was. With a server, the server's document wins whenever it is newer, and
 * what this browser saves goes there, naming the revision it started from.
 *
 * Nothing is lost on the way:
 * - What a browser kept before there was a server document is sent once, as the
 *   first revision.
 * - A save that was not sent (offline) is sent with the next sync.
 * - If another device saved in between, both are merged where the document
 *   knows how (the contacts: by id); otherwise the server's stays and this
 *   browser's is kept aside under `<key>.unsent`, and `onConflict` hears of it.
 */
export interface DocOptions<T> {
  readonly name: DocName;
  /** The home, for documents of one home. */
  readonly home?: string | undefined;
  /** Where it is on the server, if not under its name (the own settings: ./api/me/prefs). */
  readonly url?: string | undefined;
  /** Where the copy lives in this browser; the key it always had there. */
  readonly key: string;
  /** Checks what was read; throws or returns `empty` if it is not one. */
  readonly parse: (raw: unknown) => T;
  readonly empty: T;
  /** Both sides of a conflict in one, if the document can do that. */
  readonly merge?: ((server: T, mine: T) => T) | undefined;
}

/** What the browser side needs of localStorage; injected in tests. */
export interface DocStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

interface Meta {
  /** The server revision the copy is based on; 0 before it came from the server. */
  readonly rev: number;
  /** The copy has changes the server has not seen yet. */
  readonly dirty: boolean;
}

export type SyncResult = "none" | "same" | "took" | "sent" | "merged" | "conflict" | "offline";

const urlOf = (o: { name: DocName; home?: string | undefined }) =>
  o.home === undefined
    ? `./api/docs/${o.name}`
    : `./api/homes/${encodeURIComponent(o.home)}/docs/${o.name}`;

export class SyncedDoc<T> {
  readonly #o: DocOptions<T>;
  readonly #storage: () => DocStorage | undefined;
  readonly #fetch: () => Fetch | undefined;
  readonly #listeners = new Set<(value: T) => void>();
  #running: Promise<SyncResult> | undefined;

  constructor(
    options: DocOptions<T>,
    storage: () => DocStorage | undefined = () =>
      typeof localStorage === "undefined" ? undefined : localStorage,
    fetcher: () => Fetch | undefined = () =>
      typeof fetch === "undefined" ? undefined : (url, init) => fetch(url, init),
  ) {
    this.#o = options;
    this.#storage = storage;
    this.#fetch = fetcher;
  }

  get #metaKey(): string {
    return `${this.#o.key}.sync`;
  }

  #meta(): Meta {
    try {
      const raw = JSON.parse(
        this.#storage()?.getItem(this.#metaKey) ?? "null",
      ) as Partial<Meta> | null;
      const rev = raw?.rev;
      return {
        rev: typeof rev === "number" && Number.isInteger(rev) ? rev : 0,
        dirty: raw?.dirty === true,
      };
    } catch {
      return { rev: 0, dirty: false };
    }
  }

  #write(value: T, meta: Meta): void {
    try {
      const storage = this.#storage();
      storage?.setItem(this.#o.key, JSON.stringify(value));
      storage?.setItem(this.#metaKey, JSON.stringify(meta));
    } catch {
      // Storage blocked: it lasts for this visit, the server still has it.
    }
  }

  #parse(raw: unknown): T {
    try {
      return this.#o.parse(raw);
    } catch {
      return this.#o.empty;
    }
  }

  #serverSeen = false;

  /** True once a server that keeps documents answered on this page. */
  get serverSeen(): boolean {
    return this.#serverSeen;
  }

  /** True once this browser has had the document from the server. */
  get fromServer(): boolean {
    return this.#meta().rev > 0;
  }

  /** The copy in this browser, at once. */
  load(): T {
    try {
      const text = this.#storage()?.getItem(this.#o.key);
      return text === null || text === undefined ? this.#o.empty : this.#parse(JSON.parse(text));
    } catch {
      return this.#o.empty;
    }
  }

  /** Keeps it here at once and sends it to the server. */
  save(value: T): Promise<SyncResult> {
    this.#write(value, { rev: this.#meta().rev, dirty: true });
    return this.sync();
  }

  #timer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Keeps it here at once and sends it once it has been quiet for a moment,
   * for documents saved in bursts (every stroke in openPlan3D). A change not
   * sent before the page closes goes with the next page's sync.
   */
  saveQuietly(value: T, quietMs = 3000): void {
    this.#write(value, { rev: this.#meta().rev, dirty: true });
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.sync();
    }, quietMs);
  }

  /** Hears when the server brings another value than the copy had. */
  onChange(listener: (value: T) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Brings the copy and the server together; one sync at a time. */
  sync(): Promise<SyncResult> {
    const before: Promise<SyncResult> = this.#running ?? Promise.resolve("none");
    const run = before.catch(() => "none").then(() => this.#sync());
    this.#running = run;
    return run;
  }

  /** A change the server did not take, so it is not lost. */
  #keepAside(value: T): void {
    try {
      this.#storage()?.setItem(`${this.#o.key}.unsent`, JSON.stringify(value));
    } catch {
      // Nowhere to keep it aside.
    }
  }

  #took(value: T, rev: number): void {
    this.#write(value, { rev, dirty: false });
    for (const listener of this.#listeners) listener(value);
  }

  async #sync(again = true): Promise<SyncResult> {
    const call = this.#fetch();
    if (!call) return "none";
    const url = this.#o.url ?? urlOf(this.#o);
    let server: { value: unknown; rev: number } | undefined;
    try {
      const res = await call(url, { cache: "no-store" });
      const body = (await res.json().catch(() => undefined)) as
        { value?: unknown; rev?: unknown } | undefined;
      // Without rev, this is not a server that keeps documents: the copy is all there is.
      if (!body || !Number.isInteger(body.rev)) return "none";
      this.#serverSeen = true;
      server = res.ok ? { value: body.value, rev: body.rev as number } : undefined;
    } catch {
      return "offline";
    }
    const hadCopy = this.#storage()?.getItem(this.#o.key) != null;
    // A copy from before there was a server document counts as a change: it was never sent.
    const neverSent = hadCopy && this.#storage()?.getItem(this.#metaKey) == null;
    const kept = this.#meta();
    const meta: Meta = neverSent ? { rev: 0, dirty: true } : kept;
    const mine = this.load();

    if (server?.rev === meta.rev && !meta.dirty) return "same";
    if (server && !meta.dirty) {
      this.#took(this.#parse(server.value), server.rev);
      return "took";
    }
    if (!server && (!hadCopy || (meta.rev < 0 && !meta.dirty))) return "same";
    // Here this browser has something the server does not: a change, or what it kept before.
    const serverRev = server?.rev ?? 0;
    let toSend = mine;
    let result: SyncResult = "sent";
    if (serverRev !== meta.rev && server) {
      const theirs = this.#parse(server.value);
      if (this.#o.merge) {
        toSend = this.#o.merge(theirs, mine);
        result = "merged";
      } else {
        this.#keepAside(mine);
        this.#took(theirs, server.rev);
        return "conflict";
      }
    }
    return this.#send(call, url, toSend, serverRev, result, again);
  }

  async #send(
    call: Fetch,
    url: string,
    value: T,
    base: number,
    result: SyncResult,
    again: boolean,
  ): Promise<SyncResult> {
    try {
      const res = await call(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value, base }),
      });
      const body = (await res.json().catch(() => undefined)) as { rev?: unknown } | undefined;
      if (res.ok && Number.isInteger(body?.rev)) {
        const merged = result === "merged";
        this.#write(value, { rev: body?.rev as number, dirty: false });
        if (merged) for (const listener of this.#listeners) listener(value);
        return result;
      }
      // Saved by another device just now: once more, which merges or keeps it aside.
      if (res.status === 409 && again) return await this.#sync(false);
      // Not allowed here (a tablet that may only look): kept aside, the server's stays.
      this.#keepAside(value);
      // rev -1: the next sync takes what the server has and sends nothing.
      this.#write(this.load(), { rev: -1, dirty: false });
      return "conflict";
    } catch {
      return "offline";
    }
  }
}
