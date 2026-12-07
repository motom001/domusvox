import type { CameraPicture } from "@domusvox/core";
import { createContext } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";

/**
 * Where a camera's picture is on the DomusVox server (#438), from the
 * integration in use; undefined for a house without a server part.
 */
export const PictureContext = createContext<(deviceId: string) => CameraPicture | undefined>(
  () => undefined,
);

/** The live picture ends by itself after this; the server ends it after five minutes. */
export const LIVE_MS = 2 * 60_000;

type Still =
  | { readonly kind: "loading" }
  | { readonly kind: "shown"; readonly url: string; readonly at: Date }
  | { readonly kind: "forbidden" }
  | { readonly kind: "failed" };

/** What the answer to a picture request means for the person. */
export function stillProblem(status: number): "forbidden" | "failed" | undefined {
  if (status === 401 || status === 403) return "forbidden";
  return status >= 200 && status < 300 ? undefined : "failed";
}

export interface CameraViewProps {
  readonly name: string;
  readonly picture: CameraPicture;
  readonly language: Language;
  readonly t: Translate;
  readonly onClose: () => void;
  /** For tests and the doorbell: where the picture comes from. */
  readonly fetch?: typeof fetch;
}

/**
 * A camera's picture, calm (#438): one still picture with the time it was
 * taken, on request the live picture, which ends by itself after two minutes.
 * The picture comes through the DomusVox server; nothing is kept.
 */
export function CameraView({
  name,
  picture,
  language,
  t,
  onClose,
  fetch: doFetch,
}: CameraViewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const liveImage = useRef<HTMLImageElement>(null);
  const [still, setStill] = useState<Still>({ kind: "loading" });
  const [live, setLive] = useState(false);
  const [liveFailed, setLiveFailed] = useState(false);

  const load = useCallback(async () => {
    setStill((before) => {
      if (before.kind === "shown") URL.revokeObjectURL(before.url);
      return { kind: "loading" };
    });
    try {
      const answer = await (doFetch ?? fetch)(picture.still, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const problem = stillProblem(answer.status);
      if (problem) {
        setStill({ kind: problem });
        return;
      }
      const url = URL.createObjectURL(await answer.blob());
      setStill({ kind: "shown", url, at: new Date() });
    } catch {
      setStill({ kind: "failed" });
    }
  }, [picture.still, doFetch]);

  useEffect(() => {
    const box = dialog.current;
    if (box && typeof box.showModal === "function" && !box.open) box.showModal();
    void load();
  }, [load]);

  // Let go of the picture when the view closes.
  useEffect(
    () => () => {
      setStill((before) => {
        if (before.kind === "shown") URL.revokeObjectURL(before.url);
        return before;
      });
    },
    [],
  );

  const stopLive = useCallback(() => {
    // Emptying the address stops the browser from loading the live picture.
    if (liveImage.current) liveImage.current.src = "";
    setLive(false);
  }, []);

  // The live picture ends by itself; then a fresh still picture shows.
  useEffect(() => {
    if (!live) return undefined;
    const timer = setTimeout(() => {
      stopLive();
      void load();
    }, LIVE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [live, stopLive, load]);

  const close = () => {
    stopLive();
    if (typeof dialog.current?.close === "function") dialog.current.close();
    onClose();
  };

  // Escape closes the picture only, not the room panel behind it.
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const box = dialog.current;
    if (!box) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      closeRef.current();
    };
    box.addEventListener("keydown", onKey);
    return () => {
      box.removeEventListener("keydown", onKey);
    };
  }, []);

  const time = (at: Date) =>
    at.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });

  return (
    <dialog
      ref={dialog}
      class="camera-view"
      aria-labelledby="camera-view-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div class="camera-view__head">
        <h2 id="camera-view-title">{name}</h2>
        <button type="button" onClick={close}>
          {t("camera.close")}
        </button>
      </div>
      <div class="camera-view__picture">
        {live ? (
          <img
            ref={liveImage}
            src={picture.live}
            alt={t("camera.liveAlt", { camera: name })}
            onError={() => {
              stopLive();
              setLiveFailed(true);
            }}
          />
        ) : still.kind === "shown" ? (
          <img src={still.url} alt={t("camera.alt", { camera: name, time: time(still.at) })} />
        ) : (
          <p class="camera-view__message" role="status">
            {t(
              still.kind === "loading"
                ? "camera.loading"
                : still.kind === "forbidden"
                  ? "camera.forbidden"
                  : "camera.failed",
            )}
          </p>
        )}
      </div>
      <p class="camera-view__note" role="status">
        {live
          ? t("camera.liveNote")
          : liveFailed
            ? t("camera.liveFailed")
            : still.kind === "shown"
              ? t("camera.takenAt", { time: time(still.at) })
              : ""}
      </p>
      <div class="camera-view__actions">
        {live ? (
          <button
            type="button"
            onClick={() => {
              stopLive();
              void load();
            }}
          >
            {t("camera.stopLive")}
          </button>
        ) : (
          <>
            {picture.live && still.kind !== "forbidden" && (
              <button
                type="button"
                class="primary"
                onClick={() => {
                  setLiveFailed(false);
                  setLive(true);
                }}
              >
                {t("camera.startLive")}
              </button>
            )}
            {still.kind !== "forbidden" && (
              <button type="button" onClick={() => void load()}>
                {t("camera.reload")}
              </button>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
