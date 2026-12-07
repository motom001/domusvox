import { flatOfRoom, summaryProblems, weeklySummary, type House } from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { loadShare, summaryText, switchShare } from "./landlord-share.ts";

/**
 * For the landlord (#486): a weekly summary of mould risk that the tenant
 * sends herself, only if she switches it on. The section says beforehand
 * what goes and what never goes, shows every word before it is copied, and
 * switching off deletes what was noted.
 */
export function LandlordShare({
  house,
  homeId,
  roomId,
  today,
  language,
  t,
}: {
  readonly house: House;
  readonly homeId: string;
  readonly roomId: string;
  readonly today: string;
  readonly language: Language;
  readonly t: Translate;
}) {
  const flat = flatOfRoom(house, roomId);
  const [state, setState] = useState(() => loadShare(homeId));
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  if (!flat) return null;
  const on = state.flats.includes(flat.id);
  const id = `share-${roomId}`;

  const explain = (
    <ul class="share__points">
      <li>{t("landlord.what")}</li>
      <li>{t("landlord.never")}</li>
      <li>{t("landlord.yourself")}</li>
      <li>{t("landlord.help")}</li>
      <li>{t("landlord.voluntary")}</li>
    </ul>
  );

  if (!on) {
    return (
      <section class="mould-section share" aria-labelledby={id}>
        <h3 id={id}>{t("landlord.heading")}</h3>
        <p>{t("landlord.off")}</p>
        {asking ? (
          <>
            {explain}
            <div class="share__actions">
              <button
                type="button"
                class="primary"
                onClick={() => {
                  setState(switchShare(homeId, flat, true));
                  setAsking(false);
                }}
              >
                {t("landlord.switchOn")}
              </button>
              <button
                type="button"
                class="secondary"
                onClick={() => {
                  setAsking(false);
                }}
              >
                {t("landlord.notNow")}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            class="secondary"
            onClick={() => {
              setAsking(true);
            }}
          >
            {t("landlord.more")}
          </button>
        )}
      </section>
    );
  }

  const lines = weeklySummary(loadShare(homeId).days, flat.roomIds, today);
  const problems = summaryProblems(lines, flat.roomIds);
  const text =
    problems.length === 0 && lines.length > 0
      ? summaryText(house, lines, flat.roomIds, today, language, t)
      : "";
  return (
    <section class="mould-section share" aria-labelledby={id}>
      <h3 id={id}>{t("landlord.heading")}</h3>
      <p>{t("landlord.on")}</p>
      {problems.length > 0 ? (
        <p role="alert">{t("landlord.blocked")}</p>
      ) : lines.length === 0 ? (
        <p>{t("landlord.quiet")}</p>
      ) : (
        <>
          <p>{t("landlord.preview")}</p>
          <pre class="share__text">{text}</pre>
          <div class="share__actions">
            <button
              type="button"
              class="primary"
              onClick={() => {
                navigator.clipboard.writeText(text).then(
                  () => {
                    setNote(t("landlord.copied"));
                  },
                  () => {
                    setNote(t("landlord.copyFailed"));
                  },
                );
              }}
            >
              {t("landlord.copy")}
            </button>
          </div>
        </>
      )}
      <p role="status" class={note ? "" : "visually-hidden"}>
        {note}
      </p>
      <details>
        <summary>{t("landlord.whatGoes")}</summary>
        {explain}
      </details>
      <div class="share__actions">
        <button
          type="button"
          class="secondary"
          onClick={() => {
            setState(switchShare(homeId, flat, false));
            setNote("");
          }}
        >
          {t("landlord.switchOff")}
        </button>
      </div>
    </section>
  );
}
