import { useEffect, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

/** How often to look for a new version while the page stays open. */
const CHECK_EVERY = 5 * 60 * 1000;
/** On the wall: reload by itself once nobody has touched it for this long. */
const IDLE = 60 * 1000;

/** What the server says about the current build (version.json). */
export interface ServerBuild {
  readonly build: string;
  /** The files of that build, e.g. "assets/main-Ab12.js"; names change with their content. */
  readonly files?: readonly string[];
}

/** Asks the server which build is current, past every cache. Undefined if unknown. */
export async function currentBuild(): Promise<ServerBuild | undefined> {
  try {
    const response = await fetch(`version.json?t=${String(Date.now())}`, { cache: "no-store" });
    if (!response.ok) return undefined;
    const data = (await response.json()) as { build?: unknown; files?: unknown };
    if (typeof data.build !== "string") return undefined;
    const files = Array.isArray(data.files)
      ? data.files.filter((f): f is string => typeof f === "string")
      : undefined;
    return files ? { build: data.build, files } : { build: data.build };
  } catch {
    return undefined;
  }
}

/** The app files this page runs on: its scripts and style sheets below assets/. */
export function ownFiles(doc: Document = document): string[] {
  const urls = [
    ...[...doc.querySelectorAll<HTMLScriptElement>("script[src]")].map((s) => s.src),
    ...[...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]')].map(
      (l) => l.href,
    ),
  ];
  return urls
    .map((url) => /assets\/[^/?#]+$/.exec(new URL(url, doc.baseURI).pathname)?.[0])
    .filter((f): f is string => f !== undefined);
}

/**
 * A new version is there only when a file this page runs on is no longer part
 * of the current build. A build of the website alone changes nothing here.
 */
export function isNewer(server: ServerBuild, own: readonly string[]): boolean {
  if (!server.files || own.length === 0) return false;
  const current = new Set(server.files);
  return own.some((file) => !current.has(file));
}

/**
 * Loads the page again under an address it never had, so neither the browser
 * nor the server can hand back the old page from a cache.
 */
export function reloadFresh(build: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set("v", build);
  window.location.replace(url.href);
}

/**
 * Notices a new version of DomusVox, so nobody needs a forced reload: it looks
 * when the page opens, every few minutes and when it comes back into view,
 * and then offers "Reload". On the wall tablet it reloads by itself once
 * nobody has touched it for a minute.
 */
export function UpdateNotice({ t, autoReload = false }: { t: Translate; autoReload?: boolean }) {
  const [available, setAvailable] = useState<string | undefined>();

  useEffect(() => {
    const own = ownFiles();
    // Only built pages have hashed files to compare; the dev server has none.
    if (own.length === 0) return undefined;
    let stopped = false;
    const check = async () => {
      const server = await currentBuild();
      if (!stopped && server && isNewer(server, own)) setAvailable(server.build);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (available === undefined || !autoReload) return undefined;
    let last = Date.now();
    const touched = () => {
      last = Date.now();
    };
    const events = ["pointerdown", "keydown", "wheel"] as const;
    events.forEach((e) => {
      document.addEventListener(e, touched, { passive: true });
    });
    const timer = window.setInterval(() => {
      if (Date.now() - last >= IDLE) reloadFresh(available);
    }, 5000);
    return () => {
      window.clearInterval(timer);
      events.forEach((e) => {
        document.removeEventListener(e, touched);
      });
    };
  }, [available, autoReload]);

  return (
    // A polite live region, not role=status: the page keeps its own status line.
    <div aria-live="polite" class="update-notice">
      {available !== undefined && (
        <p class="update-notice__box">
          {t(autoReload ? "update.availableWall" : "update.available")}{" "}
          <button
            type="button"
            class="toggle"
            onClick={() => {
              reloadFresh(available);
            }}
          >
            {t("update.reload")}
          </button>
        </p>
      )}
    </div>
  );
}
