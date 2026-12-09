import {
  assignContact,
  cleanContact,
  CONTACT_KINDS,
  CONTACT_ROLES,
  houseContacts,
  newContactId,
  phoneHref,
  putContact,
  refreshContacts,
  removeContact,
  unassignContact,
  type Contact,
  type ContactKind,
  type ContactRole,
  type House,
} from "@domusvox/core";
import { useEffect, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";
import { contactsDoc, loadContacts, saveContacts } from "./store.ts";

/**
 * Who to call: the contacts of this home by role, each number one tap to
 * dial. Shown first when the box sticker is scanned. While editing, a contact
 * comes from the directory shared by all homes, or is added to it.
 */
export function WhoToCall({
  house,
  editable,
  t,
  onHouse,
}: {
  readonly house: House;
  readonly editable: boolean;
  readonly t: Translate;
  readonly onHouse: (next: House) => void;
}) {
  const contacts = houseContacts(house);
  const [directory, setDirectory] = useState<Contact[]>(loadContacts);
  const [role, setRole] = useState<ContactRole>("grid_operator");
  const [chosen, setChosen] = useState<string>(() => (directory.length > 0 ? "" : "new"));
  const [kind, setKind] = useState<ContactKind>("company");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [changing, setChanging] = useState<Contact | undefined>();
  const [said, setSaid] = useState("");
  // The directory on the DomusVox server, as another device may have changed it (#685).
  useEffect(() => {
    const stop = contactsDoc.onChange(setDirectory);
    void contactsDoc.sync();
    return stop;
  }, []);

  if (!editable && contacts.length === 0) return null;

  const keep = (next: Contact[]) => {
    setDirectory(next);
    saveContacts(next);
  };

  const add = (event: Event) => {
    event.preventDefault();
    let contact = directory.find((c) => c.id === chosen);
    if (chosen === "new" || !contact) {
      contact = cleanContact({ id: newContactId(directory), kind, name, phone });
      if (!contact) {
        setSaid(t("contacts.nameMissing"));
        return;
      }
      keep(putContact(directory, contact));
      setName("");
      setPhone("");
    }
    onHouse(assignContact(house, contact, role));
    setChosen("");
    setSaid(t("contacts.added", { name: contact.name, role: t(`contacts.role.${role}`) }));
  };

  const change = (event: Event) => {
    event.preventDefault();
    if (!changing) return;
    const contact = cleanContact(changing);
    if (!contact) {
      setSaid(t("contacts.nameMissing"));
      return;
    }
    const next = putContact(directory, contact);
    keep(next);
    onHouse(refreshContacts(house, next));
    setChanging(undefined);
    setSaid(t("contacts.changed", { name: contact.name }));
  };

  return (
    <section class="contacts" aria-labelledby="contacts-title">
      <h2 id="contacts-title">{t("contacts.title")}</h2>
      {contacts.length === 0 ? (
        <p class="contacts__hint">{t("contacts.none")}</p>
      ) : (
        <ul class="contacts__list">
          {contacts.map((c) => {
            const href = phoneHref(c.phone);
            return (
              <li key={`${c.role}-${c.contactId}`} class="contacts__item">
                <span class="contacts__role">{t(`contacts.role.${c.role}`)}</span>
                <strong class="contacts__name">{c.name}</strong>
                {href ? (
                  <a
                    class="contacts__call"
                    href={href}
                    aria-label={t("contacts.call", { name: c.name, phone: c.phone ?? "" })}
                  >
                    <span aria-hidden="true">☎</span> {c.phone}
                  </a>
                ) : (
                  <span class="contacts__hint">{t("contacts.noPhone")}</span>
                )}
                {editable && (
                  <button
                    type="button"
                    class="contacts__remove"
                    onClick={() => {
                      onHouse(unassignContact(house, c.contactId, c.role));
                      setSaid(t("contacts.removed", { name: c.name }));
                    }}
                  >
                    {t("contacts.remove")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editable && (
        <>
          <form class="contacts__add" onSubmit={add}>
            <h3>{t("contacts.addTitle")}</h3>
            <div class="form-grid">
              <label class="form-field">
                {t("contacts.roleLabel")}
                <select
                  value={role}
                  onChange={(e) => {
                    setRole(e.currentTarget.value as ContactRole);
                  }}
                >
                  {CONTACT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`contacts.role.${r}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label class="form-field">
                {t("contacts.who")}
                <select
                  value={chosen}
                  onChange={(e) => {
                    setChosen(e.currentTarget.value);
                  }}
                >
                  {directory.length > 0 && <option value="">{t("contacts.pick")}</option>}
                  {directory.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.phone ? `${c.name} · ${c.phone}` : c.name}
                    </option>
                  ))}
                  <option value="new">{t("contacts.new")}</option>
                </select>
              </label>
            </div>
            {chosen === "new" && (
              <>
                <fieldset class="contacts__kind">
                  <legend>{t("contacts.kind")}</legend>
                  {CONTACT_KINDS.map((k) => (
                    <label key={k} class="form-choice">
                      <input
                        type="radio"
                        name="contacts-kind"
                        checked={kind === k}
                        onChange={() => {
                          setKind(k);
                        }}
                      />
                      {t(`contacts.kind.${k}`)}
                    </label>
                  ))}
                </fieldset>
                <div class="form-grid">
                  <label class="form-field">
                    {t("contacts.name")}
                    <input
                      value={name}
                      maxLength={80}
                      onInput={(e) => {
                        setName(e.currentTarget.value);
                      }}
                    />
                  </label>
                  <label class="form-field">
                    {t("contacts.phone")}
                    <input
                      type="tel"
                      value={phone}
                      maxLength={40}
                      autoComplete="off"
                      onInput={(e) => {
                        setPhone(e.currentTarget.value);
                      }}
                    />
                  </label>
                </div>
              </>
            )}
            <button type="submit" disabled={chosen === ""}>
              {t("contacts.add")}
            </button>
          </form>

          {directory.length > 0 && (
            <details class="contacts__directory">
              <summary>{t("contacts.directory", { count: directory.length })}</summary>
              <p class="contacts__hint">{t("contacts.directoryHint")}</p>
              <ul class="contacts__list">
                {directory.map((c) =>
                  changing?.id === c.id ? (
                    <li key={c.id} class="contacts__item">
                      <form class="form-grid" onSubmit={change}>
                        <label class="form-field">
                          {t("contacts.name")}
                          <input
                            value={changing.name}
                            maxLength={80}
                            onInput={(e) => {
                              setChanging({ ...changing, name: e.currentTarget.value });
                            }}
                          />
                        </label>
                        <label class="form-field">
                          {t("contacts.phone")}
                          <input
                            type="tel"
                            value={changing.phone ?? ""}
                            maxLength={40}
                            autoComplete="off"
                            onInput={(e) => {
                              setChanging({ ...changing, phone: e.currentTarget.value });
                            }}
                          />
                        </label>
                        <div class="contacts__buttons">
                          <button type="submit">{t("contacts.save")}</button>
                          <button
                            type="button"
                            onClick={() => {
                              setChanging(undefined);
                            }}
                          >
                            {t("contacts.cancel")}
                          </button>
                        </div>
                      </form>
                    </li>
                  ) : (
                    <li key={c.id} class="contacts__item">
                      <span class="contacts__role">{t(`contacts.kind.${c.kind}`)}</span>
                      <strong class="contacts__name">{c.name}</strong>
                      <span>{c.phone ?? t("contacts.noPhone")}</span>
                      <span class="contacts__buttons">
                        <button
                          type="button"
                          onClick={() => {
                            setChanging(c);
                          }}
                        >
                          {t("contacts.change")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = removeContact(directory, c.id);
                            keep(next);
                            if (next.length === 0) setChosen("new");
                            else if (chosen === c.id) setChosen("");
                            setSaid(t("contacts.deleted", { name: c.name }));
                          }}
                        >
                          {t("contacts.delete")}
                        </button>
                      </span>
                    </li>
                  ),
                )}
              </ul>
            </details>
          )}
        </>
      )}
      <p class="contacts__said" role="status">
        {said}
      </p>
    </section>
  );
}
