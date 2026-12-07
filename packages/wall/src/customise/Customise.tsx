import { localize } from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { Result } from "../components/Result.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language } from "../i18n/index.ts";
import {
  hasOwnHouse,
  knownTopics,
  myTopics,
  saveTopicsForEveryone,
  setMyTopics,
  topicsForEveryone,
  topicsUsed,
} from "../topics.ts";

const same = (a: ReadonlySet<string>, b: readonly string[]) =>
  a.size === b.length && b.every((id) => a.has(id));

/**
 * Customise the Workbench (#502, D65), built like Ablago's page (#281): one
 * row per topic with "for everyone" and "only for me", the save bar at the
 * end. Hiding switches nothing off.
 */
export function Customise({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const topics = useMemo(knownTopics, []);
  const [stored, setStored] = useState(() => ({
    everyone: [...topicsForEveryone()],
    mine: myTopics(),
  }));
  const [everyone, setEveryone] = useState<ReadonlySet<string>>(() => new Set(stored.everyone));
  const [mine, setMine] = useState<ReadonlySet<string>>(() => new Set(stored.mine));
  const [result, setResult] = useState<string | null>(null);
  const used = useMemo(topicsUsed, [stored]);
  // Topics for everyone are kept in the house, so they need a house.
  const canShare = useMemo(hasOwnHouse, []);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.customise"), currentHome()?.name ?? null);
  }, [language, t]);

  const changed = !same(everyone, stored.everyone) || !same(mine, stored.mine);
  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    setResult(null);
    return next;
  };
  const save = () => {
    const order = (set: ReadonlySet<string>) =>
      topics.filter((topic) => set.has(topic.id)).map((topic) => topic.id);
    const forAll = order(everyone);
    // Shown for everyone already: no need to keep it for me too.
    const forMe = order(mine).filter((id) => !everyone.has(id));
    if (canShare) saveTopicsForEveryone(forAll);
    setMyTopics(forMe);
    setStored({ everyone: canShare ? forAll : stored.everyone, mine: forMe });
    setMine(new Set(forMe));
    setResult(t("customise.saved"));
  };
  const discard = () => {
    setEveryone(new Set(stored.everyone));
    setMine(new Set(stored.mine));
    setResult(null);
  };

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="customise" t={t}>
        <div class="customise">
          <h1>{t("view.customise")}</h1>
          <p>
            {t("customise.lead")} <strong>{t("customise.nothingOff")}</strong>
          </p>
          {!canShare && <p class="note">{t("customise.noHome")}</p>}
          <form
            class="customise__sheet"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <fieldset>
              <legend>{t("customise.topics")}</legend>
              <p class="customise__hint">{t("customise.topicsHint")}</p>
              <ul class="customise__rows">
                {topics.map((topic) => {
                  const name = localize(topic.name, language);
                  const forAll = everyone.has(topic.id);
                  const forMe = forAll || mine.has(topic.id);
                  const hidden = !forMe && used.includes(topic.id);
                  return (
                    <li key={topic.id} class="customise__row">
                      <span class="customise__name">
                        <strong>{name}</strong>{" "}
                        <span class="customise__about">{localize(topic.about, language)}</span>
                        {topic.package && (
                          <span class="tag">{t("customise.package", { name: topic.package })}</span>
                        )}
                        {hidden && (
                          <span class="tag customise__hidden">{t("customise.setUpHidden")}</span>
                        )}
                      </span>
                      <label class="customise__check">
                        <input
                          type="checkbox"
                          checked={forAll}
                          disabled={!canShare}
                          aria-label={t("customise.forEveryoneLabel", { name })}
                          onChange={(event) => {
                            setEveryone(toggle(everyone, topic.id, event.currentTarget.checked));
                          }}
                        />
                        <span aria-hidden="true">{t("customise.forEveryone")}</span>
                      </label>
                      <label class="customise__check">
                        <input
                          type="checkbox"
                          checked={forMe}
                          disabled={forAll}
                          aria-label={t("customise.onlyMeLabel", { name })}
                          onChange={(event) => {
                            setMine(toggle(mine, topic.id, event.currentTarget.checked));
                          }}
                        />
                        <span aria-hidden="true">{t("customise.onlyMe")}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
            <div class="customise__save">
              <button type="button" disabled={!changed} onClick={discard}>
                {t("customise.discard")}
              </button>
              <button type="submit" class="primary" disabled={!changed}>
                {t("customise.save")}
              </button>
            </div>
            <Result tone="good">{result}</Result>
          </form>
        </div>
      </Workspace>
    </>
  );
}
