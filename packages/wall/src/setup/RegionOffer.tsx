import { localize, type RegionPackage } from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";

/**
 * Offers the regional data package for the place of the house (#299): what it
 * adds, what it sends and under which licence. Nothing is loaded or sent
 * before the person says yes; a no is remembered.
 */
export function RegionOffer({
  t,
  language,
  pack,
  loading,
  onAccept,
  onDecline,
}: {
  t: Translate;
  language: Language;
  pack: RegionPackage;
  loading: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const name = localize(pack.name, language);
  return (
    <section class="setup__facts setup__offer" aria-labelledby="setup-offer">
      <h3 id="setup-offer">{t("setup.offerHeading", { name })}</h3>
      <p>{t("setup.offerAdds", { adds: localize(pack.adds, language) })}</p>
      <p class="setup__hint">{localize(pack.sends, language)}</p>
      <p class="setup__hint">
        {t("setup.offerLicence", { licence: localize(pack.licence, language) })}
      </p>
      <p class="setup__actions">
        <button type="button" class="toggle" disabled={loading} onClick={onAccept}>
          {t("setup.offerAccept")}
        </button>{" "}
        <button type="button" class="toggle" disabled={loading} onClick={onDecline}>
          {t("setup.offerDecline")}
        </button>
      </p>
      <p class="setup__hint" aria-live="polite">
        {loading ? t("setup.offerLoading") : ""}
      </p>
    </section>
  );
}
