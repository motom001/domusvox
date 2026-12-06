import {
  kioskCommand,
  kioskView,
  removeKiosk,
  saveKiosk,
  TabletError,
  type KioskAction,
  type KioskProblem,
  type KioskView,
  type TabletInfo,
} from "@domusvox/hub";
import { useEffect, useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";

const GUIDE = "https://www.fully-kiosk.com/docs/en/api/rest";

const PROBLEM_KEY: Record<KioskProblem, MessageKey> = {
  unreachable: "kiosk.problem.unreachable",
  unauthorized: "kiosk.problem.unauthorized",
  refused: "kiosk.problem.refused",
  error: "kiosk.problem.error",
};

const BUTTONS: readonly { action: KioskAction; key: MessageKey }[] = [
  { action: "restartApp", key: "kiosk.restartApp" },
  { action: "screenOn", key: "kiosk.screenOn" },
  { action: "screenOff", key: "kiosk.screenOff" },
];

/**
 * Fully Kiosk Browser on one tablet (#417): address and Remote Admin password
 * (kept on the server only), what the tablet says, and what it can do.
 */
export function KioskPanel({ tablet, t }: { readonly tablet: TabletInfo; readonly t: Translate }) {
  const [view, setView] = useState<KioskView | undefined>();
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(128);
  const [askReboot, setAskReboot] = useState(false);

  const load = () => {
    kioskView(tablet.id, { base: "." })
      .then((found) => {
        setView(found);
        setAddress(found.address ?? "");
        if (found.info?.brightness !== undefined) setBrightness(found.info.brightness);
        setEditing(!found.set);
      })
      .catch(() => {
        setMessage(t("tablets.failed"));
      });
  };
  // Asked again only for another tablet.
  useEffect(load, [tablet.id]);

  const run = (action: KioskAction, value?: number) => {
    setMessage(null);
    kioskCommand(tablet.id, action, value, { base: "." })
      .then(() => {
        setMessage(t("kiosk.done", { name: tablet.name }));
        if (action !== "restartApp" && action !== "rebootDevice") load();
      })
      .catch((error: unknown) => {
        const reason = error instanceof TabletError ? error.reason : undefined;
        setMessage(
          action === "rebootDevice" && reason === "refused"
            ? t("kiosk.rebootRefused")
            : t(
                reason !== undefined && Object.hasOwn(PROBLEM_KEY, reason)
                  ? PROBLEM_KEY[reason as KioskProblem]
                  : "kiosk.problem.error",
              ),
        );
      });
  };

  if (!view) return <p>{t("kiosk.asking")}</p>;

  const info = view.info;
  return (
    <section class="kiosk" aria-label={t("kiosk.title", { name: tablet.name })}>
      <h3>{t("kiosk.title", { name: tablet.name })}</h3>
      {view.problem && <p class="result result--warn">{t(PROBLEM_KEY[view.problem])}</p>}
      {info && (
        <p>
          {[
            info.screenOn === undefined
              ? undefined
              : t(info.screenOn ? "kiosk.isOn" : "kiosk.isOff"),
            info.battery === undefined
              ? undefined
              : t(info.plugged ? "tablets.batteryCharging" : "tablets.battery", {
                  percent: Math.round(info.battery),
                }),
            info.model,
            info.version ? t("kiosk.version", { version: info.version }) : undefined,
          ]
            .filter((x) => x !== undefined)
            .join(" · ")}
        </p>
      )}
      {view.set && !view.problem && (
        <div class="kiosk__actions">
          {BUTTONS.map(({ action, key }) => (
            <button
              key={action}
              type="button"
              onClick={() => {
                run(action);
              }}
            >
              {t(key)}
            </button>
          ))}
          <label class="kiosk__brightness">
            {t("kiosk.brightness")}
            <input
              type="range"
              min={0}
              max={255}
              value={brightness}
              onInput={(e) => {
                setBrightness(Number(e.currentTarget.value));
              }}
              onChange={(e) => {
                run("brightness", Number(e.currentTarget.value));
              }}
            />
          </label>
          {askReboot ? (
            <>
              <span>{t("kiosk.rebootAsk", { name: tablet.name })}</span>
              <button
                type="button"
                class="primary"
                onClick={() => {
                  setAskReboot(false);
                  run("rebootDevice");
                }}
              >
                {t("kiosk.rebootYes")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAskReboot(false);
                }}
              >
                {t("tablets.cancel")}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAskReboot(true);
              }}
            >
              {t("kiosk.reboot")}
            </button>
          )}
        </div>
      )}
      {editing ? (
        <form
          class="tablets__form"
          onSubmit={(event) => {
            event.preventDefault();
            setMessage(null);
            saveKiosk(tablet.id, address, password, { base: "." })
              .then((saved) => {
                setPassword("");
                setView(saved);
                if (saved.info?.brightness !== undefined) setBrightness(saved.info.brightness);
                setEditing(saved.problem !== undefined);
              })
              .catch(() => {
                setMessage(t("kiosk.checkInput"));
              });
          }}
        >
          <p class="note">
            {t("kiosk.intro")} <a href={GUIDE}>{t("kiosk.guide")}</a>
          </p>
          <label>
            {t("kiosk.address")}
            <input
              value={address}
              required
              placeholder="192.168.1.20:2323"
              onInput={(e) => {
                setAddress(e.currentTarget.value);
              }}
            />
          </label>
          <label>
            {t("kiosk.password")}
            <input
              type="password"
              value={password}
              required={!view.set}
              autoComplete="off"
              placeholder={view.set ? t("kiosk.passwordKept") : ""}
              onInput={(e) => {
                setPassword(e.currentTarget.value);
              }}
            />
          </label>
          <button type="submit" class="primary">
            {t("kiosk.save")}
          </button>
        </form>
      ) : (
        <p class="kiosk__setup">
          {view.address}{" "}
          <button
            type="button"
            onClick={() => {
              setEditing(true);
            }}
          >
            {t("kiosk.change")}
          </button>{" "}
          <button
            type="button"
            onClick={() => {
              void removeKiosk(tablet.id, { base: "." }).then(load);
            }}
          >
            {t("kiosk.remove")}
          </button>
        </p>
      )}
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>
    </section>
  );
}
