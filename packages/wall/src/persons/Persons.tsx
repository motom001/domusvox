import {
  AuthError,
  changePerson,
  createPerson,
  listPersons,
  removePerson,
  resetPerson,
  setupAddress,
  type PersonInfo,
  type Role,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { QrCode } from "../tablets/qr.tsx";

const ROLES: readonly Role[] = ["view", "switch", "setup"];
const ROLE_KEY: Record<Role, MessageKey> = {
  view: "tablets.role.view",
  switch: "tablets.role.switch",
  setup: "tablets.role.setup",
};
const ROLE_HINT: Record<Role, MessageKey> = {
  view: "persons.role.viewHint",
  switch: "persons.role.switchHint",
  setup: "persons.role.setupHint",
};
const REASON_KEY: Record<string, MessageKey> = {
  lastSetup: "persons.lastSetup",
  homeNeeded: "persons.homeNeeded",
  taken: "persons.taken",
  otherHome: "persons.otherHome",
};

function explain(error: unknown, t: Translate): string {
  const reason = error instanceof AuthError ? error.reason : undefined;
  return t((reason ? REASON_KEY[reason] : undefined) ?? "tablets.failed");
}

/** The home a person belongs to: the one of their flats, or their own; undefined: every home. */
export function homeOfPerson(person: PersonInfo): string | undefined {
  return person.scope?.home ?? person.home;
}

/** How a person signs in, in words: passkeys, app, password, or an open setup link. */
export function waysIn(person: PersonInfo, t: Translate): string {
  const ways: string[] = [];
  if (person.passkeys.length > 0)
    ways.push(t("persons.wayPasskey", { count: person.passkeys.length }));
  if (person.password) ways.push(t("persons.wayPassword"));
  if (person.totp) ways.push(t("persons.wayApp"));
  if (ways.length === 0) return t(person.linkUntil ? "persons.wayLink" : "persons.wayNone");
  return ways.join(" · ");
}

function when(iso: string | undefined, language: Language, t: Translate): string {
  if (!iso) return t("tablets.never");
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

/**
 * The persons of this DomusVox in the Workbench (#683): who may sign in on
 * their own device, with which role and in which home; a setup link for a new
 * person, and for one who lost their way in.
 */
export function Persons({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const me = useMe();
  const [persons, setPersons] = useState<readonly PersonInfo[] | undefined>();
  const [round, setRound] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [link, setLink] = useState<{ name: string; link: string } | undefined>();

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.persons"), currentHome()?.name ?? null);
  }, [language, t]);

  useEffect(() => {
    if (!me?.server) return;
    let gone = false;
    listPersons({ base: "." })
      .then(({ persons: found }) => {
        if (!gone) setPersons(found);
      })
      .catch(() => {
        if (!gone) setPersons([]);
      });
    return () => {
      gone = true;
    };
  }, [me, round]);
  const reload = (text?: string | null) => {
    setMessage(text ?? null);
    setRound((n) => n + 1);
  };
  const homeId = currentHome()?.id;
  const shown = (persons ?? []).filter((p) => {
    const home = homeOfPerson(p);
    return homeId === undefined || home === undefined || home === homeId;
  });

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="persons" t={t}>
        <div class="tablets persons">
          <h1>{t("persons.title")}</h1>
          <p>{t("persons.intro")}</p>
          {me && !me.server && <p class="note">{t("tablets.noServer")}</p>}
          {me?.server && me.open && <p class="note">{t("persons.open")}</p>}
          {me?.server && persons && persons.length > 0 && (
            <PersonList
              persons={shown}
              me={me.person}
              t={t}
              language={language}
              onChanged={reload}
              onLink={setLink}
            />
          )}
          {persons && shown.length < persons.length && (
            <p class="note">{t("persons.elsewhere", { count: persons.length - shown.length })}</p>
          )}
          <p role="status" class={message ? "result result--info" : "visually-hidden"}>
            {message}
          </p>
          {link && (
            <SetupLink
              t={t}
              name={link.name}
              link={link.link}
              onDone={() => {
                setLink(undefined);
              }}
            />
          )}
          {me?.server && persons && !link && (
            <AddPerson
              t={t}
              first={persons.length === 0}
              onCreated={(name, given) => {
                setLink({ name, link: given });
                reload();
              }}
            />
          )}
        </div>
      </Workspace>
    </>
  );
}

function PersonList({
  persons,
  me,
  t,
  language,
  onChanged,
  onLink,
}: {
  readonly persons: readonly PersonInfo[];
  readonly me: PersonInfo | undefined;
  readonly t: Translate;
  readonly language: Language;
  readonly onChanged: (message?: string | null) => void;
  readonly onLink: (link: { name: string; link: string }) => void;
}) {
  const homes = useMemo(() => loadHomes().homes, []);
  const homeId = currentHome()?.id;
  const homeName = (id: string | undefined) =>
    id === undefined
      ? t("tablets.allHomes")
      : (homes.find((h) => h.id === id)?.name ?? t("tablets.unknownHome"));
  const sort = useTableSort<PersonInfo>({
    name: (p) => p.name,
    role: (p) => t(ROLE_KEY[p.role]),
    home: (p) => homeName(homeOfPerson(p)),
    ways: (p) => waysIn(p, t),
    lastSignIn: (p) => p.lastSignIn,
  });
  const [removing, setRemoving] = useState<string | undefined>();
  return (
    <div class="homes__table-wrap">
      <table class="homes__table tablets__table">
        <caption class="visually-hidden">{t("persons.title")}</caption>
        <thead>
          <tr>
            <SortHeader sort={sort} column="name" t={t}>
              {t("persons.name")}
            </SortHeader>
            <SortHeader sort={sort} column="role" t={t}>
              {t("tablets.role")}
            </SortHeader>
            <SortHeader sort={sort} column="home" t={t}>
              {t("tablets.home")}
            </SortHeader>
            <SortHeader sort={sort} column="ways" t={t}>
              {t("persons.ways")}
            </SortHeader>
            <SortHeader sort={sort} column="lastSignIn" t={t}>
              {t("persons.lastSignIn")}
            </SortHeader>
            <th scope="col">
              <span class="visually-hidden">{t("tablets.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sort.apply(persons).map((person) => {
            const self = person.id === me?.id;
            return (
              <tr key={person.id}>
                <th scope="row">
                  {person.name}
                  {self && <span class="tablets__self"> · {t("persons.you")}</span>}
                </th>
                <td>
                  <select
                    aria-label={t("tablets.roleOf", { name: person.name })}
                    value={person.role}
                    onChange={(e) => {
                      const role = e.currentTarget.value as Role;
                      // Only a person who sets up belongs to every home; the others to the open one.
                      const home =
                        role !== "setup" && homeOfPerson(person) === undefined && homeId
                          ? { home: homeId }
                          : {};
                      changePerson(person.id, { role, ...home }, { base: "." })
                        .then(() => {
                          onChanged(
                            t("tablets.roleChanged", {
                              name: person.name,
                              role: t(ROLE_KEY[role]),
                            }),
                          );
                        })
                        .catch((error: unknown) => {
                          onChanged(explain(error, t));
                        });
                    }}
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {t(ROLE_KEY[role])}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    aria-label={t("tablets.homeOf", { name: person.name })}
                    value={homeOfPerson(person) ?? ""}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      changePerson(person.id, { home: value === "" ? null : value }, { base: "." })
                        .then(() => {
                          onChanged(
                            t("tablets.homeChanged", {
                              name: person.name,
                              home: homeName(value === "" ? undefined : value),
                            }),
                          );
                        })
                        .catch((error: unknown) => {
                          onChanged(explain(error, t));
                        });
                    }}
                  >
                    {homes.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                    {homeOfPerson(person) !== undefined &&
                      !homes.some((h) => h.id === homeOfPerson(person)) && (
                        <option value={homeOfPerson(person)}>{t("tablets.unknownHome")}</option>
                      )}
                    {(person.role === "setup" || homeOfPerson(person) === undefined) && (
                      <option value="">{t("tablets.allHomes")}</option>
                    )}
                  </select>
                </td>
                <td>{waysIn(person, t)}</td>
                <td>{when(person.lastSignIn, language, t)}</td>
                <td class="persons__actions">
                  {!self && (
                    <button
                      type="button"
                      aria-label={t("persons.resetOf", { name: person.name })}
                      onClick={() => {
                        resetPerson(person.id, { base: "." })
                          .then(({ link }) => {
                            onLink({ name: person.name, link });
                            onChanged(t("persons.resetDone", { name: person.name }));
                          })
                          .catch((error: unknown) => {
                            onChanged(explain(error, t));
                          });
                      }}
                    >
                      {t("persons.reset")}
                    </button>
                  )}
                  {!self &&
                    (removing === person.id ? (
                      <>
                        <button
                          type="button"

                          onClick={() => {
                            setRemoving(undefined);
                            removePerson(person.id, { base: "." })
                              .then(() => {
                                onChanged(t("persons.removed", { name: person.name }));
                              })
                              .catch((error: unknown) => {
                                onChanged(explain(error, t));
                              });
                          }}
                        >
                          {t("persons.removeSure", { name: person.name })}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRemoving(undefined);
                          }}
                        >
                          {t("tablets.cancel")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={t("persons.removeOf", { name: person.name })}
                        onClick={() => {
                          setRemoving(person.id);
                        }}
                      >
                        {t("persons.remove")}
                      </button>
                    ))}
                  {self && <a href="./account.html">{t("account.title")}</a>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AddPerson({
  t,
  first,
  onCreated,
}: {
  readonly t: Translate;
  readonly first: boolean;
  readonly onCreated: (name: string, link: string) => void;
}) {
  const home = currentHome();
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>(first ? "setup" : "switch");
  const [everyHome, setEveryHome] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const forEveryHome = role === "setup" && (everyHome || !home);
  return (
    <section class="tablets__add" aria-labelledby="persons-add">
      <h2 id="persons-add">{t(first ? "persons.addFirst" : "persons.add")}</h2>
      {first && <p>{t("persons.firstIntro")}</p>}
      <form
        class="tablets__form"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(null);
          createPerson(
            { name, role, ...(!forEveryHome && home && { home: home.id }) },
            { base: "." },
          )
            .then(({ person, link }) => {
              setName("");
              onCreated(person.name, link);
            })
            .catch((error: unknown) => {
              setProblem(explain(error, t));
            });
        }}
      >
        <label>
          {t("persons.name")}
          <input
            value={name}
            maxLength={60}
            required
            autoComplete="off"
            placeholder={t("persons.namePlaceholder")}
            onInput={(e) => {
              setName(e.currentTarget.value);
            }}
          />
        </label>
        <fieldset class="tablets__roles">
          <legend>{t("tablets.role")}</legend>
          {ROLES.map((r) => (
            <label key={r} class="tablets__role">
              <input
                type="radio"
                name="person-role"
                value={r}
                checked={role === r}
                onChange={() => {
                  setRole(r);
                }}
              />
              <span>
                <strong>{t(ROLE_KEY[r])}</strong> {t(ROLE_HINT[r])}
              </span>
            </label>
          ))}
          {home && (
            <p class="form-hint" id="persons-add-home">
              {forEveryHome
                ? t("persons.addEveryHome")
                : t("persons.addToHome", { home: home.name })}
            </p>
          )}
          {!home && role !== "setup" && <p class="form-hint">{t("persons.homeNeeded")}</p>}
          {home && role === "setup" && (
            <label class="form-choice">
              <input
                type="checkbox"
                checked={everyHome}
                aria-describedby="persons-add-home"
                onChange={(e) => {
                  setEveryHome(e.currentTarget.checked);
                }}
              />
              <span>{t("tablets.everyHome")}</span>
            </label>
          )}
        </fieldset>
        <button type="submit" class="primary" disabled={!home && role !== "setup"}>
          {t("persons.showLink")}
        </button>
      </form>
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem}
      </p>
    </section>
  );
}

/** The setup link of a new person, or of one whose access was reset: shown once. */
function SetupLink({
  t,
  name,
  link,
  onDone,
}: {
  readonly t: Translate;
  readonly name: string;
  readonly link: string;
  readonly onDone: () => void;
}) {
  const address = setupAddress(link, new URL(window.location.href));
  const [copied, setCopied] = useState(false);
  return (
    <section class="tablets__add" aria-labelledby="persons-link">
      <h2 id="persons-link">{t("persons.linkTitle", { name })}</h2>
      <div class="tablets__pairing">
        <QrCode text={address} label={t("persons.linkQr", { name })} />
        <div>
          <p>{t("persons.linkIntro", { name })}</p>
          <p>
            <input
              class="persons__address"
              readOnly
              value={address}
              aria-label={t("persons.linkAddress")}
            />
          </p>
          <p class="note">{t("persons.linkValid")}</p>
          <p class="login__links">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(address).then(() => {
                  setCopied(true);
                });
              }}
            >
              {t(copied ? "persons.copied" : "persons.copy")}
            </button>
            <button type="button" class="primary" onClick={onDone}>
              {t("persons.linkDone")}
            </button>
          </p>
        </div>
      </div>
    </section>
  );
}
