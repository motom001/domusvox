import { localize, type SiteSource } from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { DEFAULT_SOURCES, checkOverpass, isServerUrl, type SourceSettings } from "./sources.ts";

/**
 * "Advanced" (#91): which data sources are asked, and an own Overpass server.
 * Closed by default; nobody needs it to set up a house.
 */
export function AdvancedSources({
  t,
  language,
  sources,
  settings,
  onChange,
}: {
  t: Translate;
  language: Language;
  sources: readonly SiteSource[];
  settings: SourceSettings;
  onChange: (settings: SourceSettings) => void;
}) {
  const [url, setUrl] = useState(settings.overpassUrl ?? "");
  const [check, setCheck] = useState<"" | "checking" | "ok" | "fail" | "invalid">("");
  const allOff = sources.every((s) => settings.off.includes(s.id));
  const message = {
    "": "",
    checking: t("setup.advancedChecking"),
    ok: t("setup.advancedOk"),
    fail: t("setup.advancedFail"),
    invalid: t("setup.advancedInvalid"),
  }[check];

  return (
    <details class="setup__advanced">
      <summary>{t("setup.advancedHeading")}</summary>
      <fieldset class="setup__choices">
        <legend>{t("setup.advancedSources")}</legend>
        {sources.map((source) => (
          <label key={source.id} class="setup__check">
            <input
              type="checkbox"
              checked={!settings.off.includes(source.id)}
              onChange={(event) => {
                const off = settings.off.filter((id) => id !== source.id);
                onChange({
                  ...settings,
                  off: event.currentTarget.checked ? off : [...off, source.id],
                });
              }}
            />
            <span>
              {localize(source.name, language)}
              <small class="setup__hint"> · {localize(source.sends, language)}</small>
            </span>
          </label>
        ))}
        {allOff && <p class="setup__error">{t("setup.advancedNone")}</p>}
      </fieldset>

      <form
        class="setup__form"
        onSubmit={(event) => {
          event.preventDefault();
          const own = url.trim();
          if (own === "") {
            setCheck("");
            onChange({ off: settings.off });
            return;
          }
          if (!isServerUrl(own)) {
            setCheck("invalid");
            return;
          }
          setCheck("checking");
          void checkOverpass(own).then((answers) => {
            setCheck(answers ? "ok" : "fail");
            if (answers) onChange({ ...settings, overpassUrl: own });
          });
        }}
      >
        <label for="setup-overpass">{t("setup.advancedOverpass")}</label>
        <input
          id="setup-overpass"
          type="text"
          spellcheck={false}
          autocomplete="off"
          inputMode="url"
          aria-describedby="setup-overpass-hint"
          value={url}
          onInput={(event) => {
            setUrl(event.currentTarget.value);
          }}
        />
        <button type="submit" class="toggle" disabled={check === "checking"}>
          {t("setup.advancedSave")}
        </button>
        <p id="setup-overpass-hint" class="setup__hint">
          {t("setup.advancedOverpassHint")}
        </p>
        <div role="status" class="setup__status setup__status--here">
          {message && <p class={check === "ok" ? "setup__busy" : "setup__error"}>{message}</p>}
        </div>
      </form>
      <button
        type="button"
        class="toggle"
        onClick={() => {
          setUrl("");
          setCheck("");
          onChange(DEFAULT_SOURCES);
        }}
      >
        {t("setup.advancedReset")}
      </button>
    </details>
  );
}
