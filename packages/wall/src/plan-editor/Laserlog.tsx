import { floorToLaserlog, laserlogLink } from "@domusvox/openplan3d";
import { localize, type House } from "@domusvox/core";
import { useEffect, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { currentHome } from "../homes/store.ts";

/**
 * "Measure with laserlog" (#296, docs/concept/14-laserlog.md): a link that opens the
 * shown floor in laserlog, which measures it room by room and brings it back here.
 * The floor travels after the `#`, so nothing is uploaded.
 */
export function Laserlog({
  house,
  floorId,
  language,
  t,
}: {
  house: House;
  floorId: string;
  language: Language;
  t: Translate;
}) {
  const [link, setLink] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const floor = house.building.floors.find((f) => f.id === floorId);
  useEffect(() => {
    let current = true;
    setLink(undefined);
    setFailed(false);
    if (!floor) return;
    const entry = currentHome();
    const here = new URL(window.location.href);
    here.hash = "";
    here.search = "";
    try {
      const trip = floorToLaserlog(house, floor.id, {
        home: {
          id: entry?.id ?? "home",
          name: entry ? localize(entry.name, language) : localize(house.building.name, language),
        },
        returnTo: here.toString(),
        language,
      });
      laserlogLink(trip).then(
        (made) => {
          if (current) setLink(made);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    } catch {
      setFailed(true);
    }
    return () => {
      current = false;
    };
  }, [house, floor, language]);
  if (!floor) return null;
  const name = localize(floor.name, language);
  return (
    <section class="editor__file" aria-labelledby="editor-laserlog">
      <h2 id="editor-laserlog">{t("edit.laserlogTitle")}</h2>
      <p class="editor__keys">{t("edit.laserlogNote")}</p>
      {link ? (
        <p>
          <a href={link} target="_blank" rel="noopener noreferrer">
            {t("edit.laserlogOpen", { floor: name })}
          </a>
        </p>
      ) : (
        failed && <p class="editor__keys">{t("edit.laserlogNoLink")}</p>
      )}
    </section>
  );
}
