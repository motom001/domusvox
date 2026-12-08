import {
  DOCUMENT_KINDS,
  WHOLE_HOUSE,
  isDay,
  isDocumentUrl,
  lifeStory,
  lastDone,
  localize,
  maintenanceStatus,
  maintenanceSuggestions,
  markMaintenanceDone,
  newMemoryId,
  putMemoryEntry,
  removeMemoryEntry,
  warrantyStatus,
  type DocumentKind,
  type DocumentTarget,
  type House,
  type MemoryEntry,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { AblagoInfo } from "./ablago-client.ts";
import { AblagoDeadlines } from "./AblagoDeadlines.tsx";
import { AblagoPicker, type AblagoChoice } from "./AblagoPicker.tsx";
import { currentHome } from "../homes/store.ts";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { PhotoProblem, keepPhoto, shrinkPhoto } from "./photo-client.ts";
import {
  documentHref,
  factsText,
  formatDay,
  intervalText,
  maintenanceText,
  memoryOrder,
  partName,
} from "./memory-text.ts";

export interface HouseMemoryProps {
  readonly house: House;
  /** The entries to show, e.g. those of one room and everything in it. */
  readonly entries: readonly MemoryEntry[];
  /** The parts a new entry can be about; the first is chosen at the start. */
  readonly parts: readonly string[];
  /** Today as YYYY-MM-DD. */
  readonly today: string;
  readonly language: Language;
  readonly t: Translate;
  /** Saves the changed house; undefined shows the memory without changing it (demo). */
  readonly onChange: ((house: House) => void) | undefined;
  /** Ablago through the DomusVox server (#409); undefined where there is no server. */
  readonly ablago?: AblagoInfo | undefined;
  /** Ablago was connected from the form. */
  readonly onAblago?: ((info: AblagoInfo) => void) | undefined;
  /** Id prefix, so two lists on one page keep their field ids apart. */
  readonly idPrefix: string;
  /** The panel around already says "House memory": the heading is then only read, not shown. */
  readonly ownPanel?: boolean;
}

const DOC_KEY: Record<DocumentKind, MessageKey> = {
  manual: "memory.doc.manual",
  datasheet: "memory.doc.datasheet",
  warranty: "memory.doc.warranty",
  invoice: "memory.doc.invoice",
  contract: "memory.doc.contract",
  photo: "memory.doc.photo",
  other: "memory.doc.other",
};

const ablagoTarget = (choice: AblagoChoice): DocumentTarget => ({
  ablago: {
    folderId: choice.folderId,
    ...(choice.documentId && { documentId: choice.documentId }),
  },
});

const INTERVALS = [1, 3, 6, 12, 24, 36, 60] as const;

const PHOTO_PROBLEM: Record<PhotoProblem["problem"], MessageKey> = {
  read: "memory.photoRead",
  server: "memory.photoServer",
  big: "memory.photoBig",
  type: "memory.photoRead",
};

type Adding = "maintenance" | "document" | "note" | "facts";

/**
 * The house memory of a room or of the whole house (#407): what is due first,
 * in words and colour, then manuals and other documents as links, then notes.
 * "Done" asks for the day (today unless changed) and an optional note; the next
 * date follows. New entries in a short form, with suggestions that fit the part.
 */
export function HouseMemory({
  house,
  entries,
  parts,
  today,
  language,
  t,
  onChange,
  ablago,
  onAblago,
  idPrefix,
  ownPanel = false,
}: HouseMemoryProps) {
  const ablagoAddress = ablago?.address;
  const homeId = currentHome()?.id;
  const [doing, setDoing] = useState<string | undefined>(undefined);
  const [removing, setRemoving] = useState<string | undefined>(undefined);
  const [adding, setAdding] = useState<Adding | undefined>(undefined);
  const ordered = memoryOrder(entries, today);
  const name = (about: string) => partName(house, about, language, t);
  const showPart = (entry: MemoryEntry) => parts.length > 1 && entry.about !== parts[0];

  return (
    <section
      class={`memory${ownPanel ? " memory--own" : ""}`}
      aria-labelledby={`${idPrefix}-memory`}
    >
      <h3 id={`${idPrefix}-memory`} class={ownPanel ? "visually-hidden" : undefined}>
        {t("memory.heading")}
      </h3>
      {ordered.length === 0 && !adding && <p class="memory__empty">{t("memory.empty")}</p>}
      {ordered.length > 0 && (
        <ul class="memory__list">
          {ordered.map((entry) => {
            const status =
              entry.kind === "maintenance"
                ? maintenanceStatus(entry, today)
                : entry.kind === "facts" && warrantyStatus(entry, today) === "ends"
                  ? "soon"
                  : "ok";
            const href =
              entry.kind === "document" ? documentHref(entry.target, ablagoAddress, homeId) : "";
            const photo = entry.kind === "document" && "photo" in entry.target;
            const proof = entry.kind === "maintenance" ? lastDone(entry)?.proof : undefined;
            const proofHref = proof ? documentHref(proof, ablagoAddress) : undefined;
            return (
              <li key={entry.id} class={`memory__item memory__item--${status}`}>
                <div class="memory__main">
                  {entry.kind === "document" && href && photo ? (
                    <a class="memory__photo" href={href} target="_blank" rel="noopener noreferrer">
                      <img src={href} alt="" loading="lazy" width={96} height={72} />
                      <span>{localize(entry.title, language)}</span>
                    </a>
                  ) : entry.kind === "document" && href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {localize(entry.title, language)}
                    </a>
                  ) : (
                    <strong>{localize(entry.title, language)}</strong>
                  )}
                  {showPart(entry) && <span class="memory__part">{name(entry.about)}</span>}
                  {entry.kind === "maintenance" && (
                    <span class="memory__when">
                      {maintenanceText(entry, today, language, t)} ·{" "}
                      {intervalText(entry.everyMonths, t)}
                      {proofHref && (
                        <>
                          {" · "}
                          <a href={proofHref} target="_blank" rel="noopener noreferrer">
                            {t("memory.proof")}
                          </a>
                        </>
                      )}
                    </span>
                  )}
                  {entry.kind === "document" && (
                    <span class="memory__when">
                      {t(DOC_KEY[entry.documentKind])}
                      {"ablago" in entry.target && ` · ${t("memory.inAblago")}`}
                      {photo && ` · ${t("memory.photoAtHome")}`}
                    </span>
                  )}
                  {entry.kind === "facts" && (
                    <span class="memory__when">{factsText(entry, today, language, t)}</span>
                  )}
                  {entry.kind === "note" && (
                    <span class="memory__text">
                      {localize(entry.text, language)}{" "}
                      <span class="memory__when">({formatDay(language, entry.date)})</span>
                    </span>
                  )}
                  {entry.kind === "facts" && (
                    <LifeStory house={house} about={entry.about} language={language} t={t} />
                  )}
                </div>
                {onChange && (
                  <div class="memory__actions">
                    {entry.kind === "maintenance" && doing !== entry.id && (
                      <button
                        type="button"
                        class={status === "due" ? "primary" : "secondary"}
                        onClick={() => {
                          setDoing(entry.id);
                        }}
                      >
                        {t("memory.done")}
                      </button>
                    )}
                    {removing === entry.id ? (
                      <span class="memory__confirm" role="group" aria-label={t("memory.remove")}>
                        {t("memory.removeAsk")}{" "}
                        <button
                          type="button"
                          class="secondary"
                          onClick={() => {
                            setRemoving(undefined);
                            onChange(removeMemoryEntry(house, entry.id));
                          }}
                        >
                          {t("memory.removeYes")}
                        </button>{" "}
                        <button
                          type="button"
                          class="secondary"
                          onClick={() => {
                            setRemoving(undefined);
                          }}
                        >
                          {t("memory.cancel")}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        class="memory__remove secondary"
                        aria-label={t("memory.removeOne", {
                          title: localize(entry.title, language),
                        })}
                        onClick={() => {
                          setRemoving(entry.id);
                        }}
                      >
                        {t("memory.remove")}
                      </button>
                    )}
                  </div>
                )}
                {onChange && entry.kind === "maintenance" && doing === entry.id && (
                  <DoneForm
                    today={today}
                    t={t}
                    ablago={ablago}
                    onAblago={onAblago}
                    idPrefix={`${idPrefix}-${entry.id}`}
                    onCancel={() => {
                      setDoing(undefined);
                    }}
                    onDone={(date, note, proof) => {
                      setDoing(undefined);
                      onChange(
                        markMaintenanceDone(house, entry.id, {
                          date,
                          ...(note && { note }),
                          ...(proof && { proof }),
                        }),
                      );
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AblagoDeadlines
        house={house}
        entries={entries}
        today={today}
        language={language}
        t={t}
        ablago={ablago}
        showPart={(about) => parts.length > 1 && about !== parts[0]}
        idPrefix={idPrefix}
      />
      {onChange &&
        (adding ? (
          <AddForm
            house={house}
            kind={adding}
            parts={parts}
            today={today}
            language={language}
            t={t}
            idPrefix={idPrefix}
            ablago={ablago}
            onAblago={onAblago}
            onKind={setAdding}
            onCancel={() => {
              setAdding(undefined);
            }}
            onAdd={(entry) => {
              setAdding(undefined);
              onChange(putMemoryEntry(house, entry));
            }}
          />
        ) : (
          <button
            type="button"
            class="secondary memory__add"
            onClick={() => {
              setAdding("maintenance");
            }}
          >
            {t("memory.add")}
          </button>
        ))}
    </section>
  );
}

function DoneForm({
  today,
  t,
  idPrefix,
  ablago,
  onAblago,
  onDone,
  onCancel,
}: {
  readonly today: string;
  readonly t: Translate;
  readonly idPrefix: string;
  readonly ablago: AblagoInfo | undefined;
  readonly onAblago: ((info: AblagoInfo) => void) | undefined;
  readonly onDone: (date: string, note: string, proof: DocumentTarget | undefined) => void;
  readonly onCancel: () => void;
}) {
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [withProof, setWithProof] = useState(false);
  const [proof, setProof] = useState<AblagoChoice | undefined>(undefined);
  return (
    <form
      class="memory__form"
      aria-label={t("memory.doneHeading")}
      onSubmit={(event) => {
        event.preventDefault();
        if (isDay(date)) onDone(date, note.trim(), proof && ablagoTarget(proof));
      }}
    >
      <label for={`${idPrefix}-date`}>{t("memory.doneOn")}</label>
      <input
        id={`${idPrefix}-date`}
        type="date"
        required
        value={date}
        max={today}
        onInput={(event) => {
          setDate(event.currentTarget.value);
        }}
      />
      <label for={`${idPrefix}-note`}>{t("memory.noteOptional")}</label>
      <input
        id={`${idPrefix}-note`}
        type="text"
        maxLength={300}
        value={note}
        placeholder={t("memory.notePlaceholder")}
        onInput={(event) => {
          setNote(event.currentTarget.value);
        }}
      />
      {ablago &&
        (withProof ? (
          <AblagoPicker
            info={ablago}
            t={t}
            idPrefix={`${idPrefix}-proof`}
            onInfo={(info) => onAblago?.(info)}
            onChoice={setProof}
          />
        ) : (
          <button
            type="button"
            class="secondary memory__add"
            onClick={() => {
              setWithProof(true);
            }}
          >
            {t("memory.addProof")}
          </button>
        ))}
      <div class="memory__buttons">
        <button type="submit" class="primary" disabled={!isDay(date)}>
          {t("memory.doneSave")}
        </button>
        <button type="button" class="secondary" onClick={onCancel}>
          {t("memory.cancel")}
        </button>
      </div>
    </form>
  );
}

function AddForm({
  house,
  kind,
  parts,
  today,
  language,
  t,
  idPrefix,
  ablago,
  onAblago,
  onKind,
  onAdd,
  onCancel,
}: {
  readonly ablago: AblagoInfo | undefined;
  readonly onAblago: ((info: AblagoInfo) => void) | undefined;
  readonly house: House;
  readonly kind: Adding;
  readonly parts: readonly string[];
  readonly today: string;
  readonly language: Language;
  readonly t: Translate;
  readonly idPrefix: string;
  readonly onKind: (kind: Adding) => void;
  readonly onAdd: (entry: MemoryEntry) => void;
  readonly onCancel: () => void;
}) {
  const [about, setAbout] = useState(parts[0] ?? WHOLE_HOUSE);
  const [title, setTitle] = useState("");
  const [every, setEvery] = useState(12);
  const [last, setLast] = useState("");
  const [docKind, setDocKind] = useState<DocumentKind>("manual");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [maker, setMaker] = useState("");
  const [model, setModel] = useState("");
  const [installed, setInstalled] = useState("");
  const [warranty, setWarranty] = useState("");
  const [source, setSource] = useState<"url" | "ablago" | "photo">("url");
  const fromAblago = source === "ablago";
  const [choice, setChoice] = useState<AblagoChoice | undefined>(undefined);
  const [photo, setPhoto] = useState<string | undefined>(undefined);
  const [photoState, setPhotoState] = useState<"idle" | "busy" | PhotoProblem["problem"]>("idle");
  // Photos are kept on the DomusVox server; where there is none (the demo), only links.
  const homeId = currentHome()?.id;
  const canKeepPhotos = ablago !== undefined && homeId !== undefined;
  const takePhoto = source === "photo" && canKeepPhotos;
  const id = (field: string) => `${idPrefix}-add-${field}`;
  const suggestions = kind === "maintenance" ? maintenanceSuggestions(house, about) : [];
  const ready =
    title.trim() !== "" &&
    (kind === "maintenance"
      ? last === "" || isDay(last)
      : kind === "document"
        ? fromAblago
          ? choice !== undefined
          : takePhoto
            ? photo !== undefined
            : isDocumentUrl(url.trim())
        : kind === "facts"
          ? (installed === "" || isDay(installed)) && (warranty === "" || isDay(warranty))
          : text.trim() !== "");

  return (
    <form
      class="memory__form"
      aria-label={t("memory.add")}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        const base = { id: newMemoryId(house), about, title: title.trim() };
        onAdd(
          kind === "maintenance"
            ? { ...base, kind, everyMonths: every, done: last ? [{ date: last }] : [] }
            : kind === "document"
              ? {
                  ...base,
                  kind,
                  documentKind: docKind,
                  target:
                    fromAblago && choice
                      ? ablagoTarget(choice)
                      : takePhoto && photo
                        ? { photo }
                        : { url: url.trim() },
                }
              : kind === "facts"
                ? {
                    ...base,
                    kind,
                    ...(maker.trim() && { maker: maker.trim() }),
                    ...(model.trim() && { model: model.trim() }),
                    ...(installed && { installed }),
                    ...(warranty && { warrantyUntil: warranty }),
                  }
                : { ...base, kind, text: text.trim(), date: today },
        );
      }}
    >
      <div class="segmented" role="group" aria-label={t("memory.addWhat")}>
        {(["maintenance", "document", "note", "facts"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => {
              onKind(k);
            }}
          >
            {t(`memory.kind.${k}`)}
          </button>
        ))}
      </div>
      {parts.length > 1 && (
        <>
          <label for={id("about")}>{t("memory.about")}</label>
          <select
            id={id("about")}
            value={about}
            onChange={(event) => {
              setAbout(event.currentTarget.value);
            }}
          >
            {parts.map((part) => (
              <option key={part} value={part}>
                {partName(house, part, language, t)}
              </option>
            ))}
          </select>
        </>
      )}
      {suggestions.length > 0 && (
        <div class="memory__suggestions" role="group" aria-label={t("memory.suggestions")}>
          {suggestions.map((s) => (
            <button
              key={s.key}
              type="button"
              class="secondary"
              title={localize(s.why, language)}
              onClick={() => {
                setTitle(localize(s.title, language));
                setEvery(s.everyMonths);
              }}
            >
              {localize(s.title, language)}
              <span class="memory__why">{localize(s.why, language)}</span>
            </button>
          ))}
        </div>
      )}
      <label for={id("title")}>{t("memory.title")}</label>
      <input
        id={id("title")}
        type="text"
        required
        maxLength={120}
        value={title}
        onInput={(event) => {
          setTitle(event.currentTarget.value);
        }}
      />
      {kind === "maintenance" && (
        <>
          <label for={id("every")}>{t("memory.every")}</label>
          <select
            id={id("every")}
            value={String(every)}
            onChange={(event) => {
              setEvery(Number(event.currentTarget.value));
            }}
          >
            {[...new Set([...INTERVALS, every])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={String(m)}>
                  {intervalText(m, t)}
                </option>
              ))}
          </select>
          <label for={id("last")}>{t("memory.lastDone")}</label>
          <input
            id={id("last")}
            type="date"
            value={last}
            max={today}
            aria-describedby={id("last-hint")}
            onInput={(event) => {
              setLast(event.currentTarget.value);
            }}
          />
          <p id={id("last-hint")} class="memory__hint">
            {t("memory.lastDoneHint")}
          </p>
        </>
      )}
      {kind === "document" && (
        <>
          <label for={id("doc")}>{t("memory.docKind")}</label>
          <select
            id={id("doc")}
            value={docKind}
            onChange={(event) => {
              const next = event.currentTarget.value as DocumentKind;
              setDocKind(next);
              if (next === "photo" && canKeepPhotos) setSource("photo");
              else if (source === "photo") setSource("url");
            }}
          >
            {DOCUMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(DOC_KEY[k])}
              </option>
            ))}
          </select>
          {ablago && (
            <div class="segmented" role="group" aria-label={t("memory.where")}>
              <button
                type="button"
                aria-pressed={source === "url"}
                onClick={() => {
                  setSource("url");
                }}
              >
                {t("memory.url")}
              </button>
              <button
                type="button"
                aria-pressed={fromAblago}
                onClick={() => {
                  setSource("ablago");
                }}
              >
                {t("memory.fromAblago")}
              </button>
              {docKind === "photo" && canKeepPhotos && (
                <button
                  type="button"
                  aria-pressed={takePhoto}
                  onClick={() => {
                    setSource("photo");
                  }}
                >
                  {t("memory.photoTake")}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {kind === "document" && fromAblago && ablago && (
        <AblagoPicker
          info={ablago}
          t={t}
          idPrefix={idPrefix}
          onInfo={(info) => onAblago?.(info)}
          onChoice={(c) => {
            setChoice(c);
            if (c && title.trim() === "") setTitle(c.title);
          }}
        />
      )}
      {kind === "document" && takePhoto && homeId && (
        <>
          <label for={id("photo")}>{t("memory.photoChoose")}</label>
          <input
            id={id("photo")}
            type="file"
            accept="image/*"
            capture="environment"
            aria-describedby={id("photo-hint")}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) return;
              setPhoto(undefined);
              setPhotoState("busy");
              shrinkPhoto(file)
                .then((small) => keepPhoto(homeId, small))
                .then(
                  (kept) => {
                    setPhoto(kept);
                    setPhotoState("idle");
                  },
                  (error: unknown) => {
                    setPhotoState(error instanceof PhotoProblem ? error.problem : "server");
                  },
                );
            }}
          />
          <p id={id("photo-hint")} class="memory__hint">
            {t("memory.photoHint")}
          </p>
          <p
            role="status"
            class={photoState === "idle" && !photo ? "visually-hidden" : "memory__hint"}
          >
            {photoState === "busy"
              ? t("memory.photoBusy")
              : photoState !== "idle"
                ? t(PHOTO_PROBLEM[photoState])
                : photo
                  ? t("memory.photoKept")
                  : ""}
          </p>
          {photo && (
            <img
              class="memory__preview"
              src={documentHref({ photo }, undefined, homeId)}
              alt={t("memory.photoPreview")}
              width={160}
              height={120}
            />
          )}
        </>
      )}
      {kind === "document" && !fromAblago && !takePhoto && (
        <>
          <label for={id("url")}>{t("memory.url")}</label>
          <input
            id={id("url")}
            type="url"
            required
            inputMode="url"
            placeholder={t("memory.urlPlaceholder")}
            value={url}
            aria-describedby={id("url-hint")}
            onInput={(event) => {
              setUrl(event.currentTarget.value);
            }}
          />
          <p id={id("url-hint")} class="memory__hint">
            {t("memory.urlHint")}
          </p>
        </>
      )}
      {kind === "facts" && (
        <>
          <label for={id("maker")}>{t("memory.maker")}</label>
          <input
            id={id("maker")}
            type="text"
            maxLength={120}
            autoComplete="off"
            value={maker}
            onInput={(event) => {
              setMaker(event.currentTarget.value);
            }}
          />
          <label for={id("model")}>{t("memory.model")}</label>
          <input
            id={id("model")}
            type="text"
            maxLength={120}
            autoComplete="off"
            value={model}
            onInput={(event) => {
              setModel(event.currentTarget.value);
            }}
          />
          <label for={id("installed")}>{t("memory.installed")}</label>
          <input
            id={id("installed")}
            type="date"
            value={installed}
            max={today}
            onInput={(event) => {
              setInstalled(event.currentTarget.value);
            }}
          />
          <label for={id("warranty")}>{t("memory.warrantyUntil")}</label>
          <input
            id={id("warranty")}
            type="date"
            value={warranty}
            aria-describedby={id("warranty-hint")}
            onInput={(event) => {
              setWarranty(event.currentTarget.value);
            }}
          />
          <p id={id("warranty-hint")} class="memory__hint">
            {t("memory.warrantyHint")}
          </p>
        </>
      )}
      {kind === "note" && (
        <>
          <label for={id("text")}>{t("memory.text")}</label>
          <textarea
            id={id("text")}
            required
            rows={3}
            maxLength={1000}
            value={text}
            onInput={(event) => {
              setText(event.currentTarget.value);
            }}
          />
        </>
      )}
      <div class="memory__buttons">
        <button type="submit" class="primary" disabled={!ready}>
          {t("memory.save")}
        </button>
        <button type="button" class="secondary" onClick={onCancel}>
          {t("memory.cancel")}
        </button>
      </div>
    </form>
  );
}

/**
 * The life story of a part (device life story): when it was put in, every
 * maintenance done, every note and the end of the warranty, newest first.
 * Folded, so the room panel stays calm.
 */
function LifeStory({
  house,
  about,
  language,
  t,
}: {
  readonly house: House;
  readonly about: string;
  readonly language: Language;
  readonly t: Translate;
}) {
  const story = lifeStory(house, about);
  if (story.length === 0) return null;
  return (
    <details class="memory__story">
      <summary>{t("memory.lifeStory")}</summary>
      <ol>
        {story.map((event, i) => (
          <li key={`${event.date}-${String(i)}`}>
            <span class="memory__when">{formatDay(language, event.date)}</span>{" "}
            {event.kind === "installed"
              ? t("memory.storyInstalled")
              : event.kind === "warrantyEnds"
                ? t("memory.storyWarranty")
                : event.kind === "done"
                  ? `${localize(event.entry.title, language)}${
                      event.done.note ? `: ${event.done.note}` : ""
                    }`
                  : `${localize(event.entry.title, language)}: ${localize(event.entry.text, language)}`}
          </li>
        ))}
      </ol>
    </details>
  );
}
