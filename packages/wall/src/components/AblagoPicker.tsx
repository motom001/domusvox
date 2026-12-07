import { useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";
import {
  AblagoProblemError,
  ablagoFolder,
  connectAblago,
  searchAblago,
  type AblagoFolder,
  type AblagoFolderDetails,
  type AblagoInfo,
  type AblagoProblem,
} from "./ablago-client.ts";

export interface AblagoChoice {
  readonly folderId: string;
  readonly documentId?: string;
  /** The folder's or document's title, to name the link. */
  readonly title: string;
}

const PROBLEM: Record<AblagoProblem, Parameters<Translate>[0]> = {
  address: "ablago.problem.address",
  unreachable: "ablago.problem.unreachable",
  refused: "ablago.problem.refused",
  answer: "ablago.problem.answer",
  missing: "ablago.problem.missing",
  server: "ablago.problem.server",
};

const problemOf = (error: unknown): AblagoProblem =>
  error instanceof AblagoProblemError ? error.problem : "server";

/**
 * Connects Ablago once and then finds a folder (and maybe one of its
 * documents) by a word from its title (#409). Only the link is kept.
 */
export function AblagoPicker({
  info,
  t,
  idPrefix,
  onInfo,
  onChoice,
}: {
  readonly info: AblagoInfo;
  readonly t: Translate;
  readonly idPrefix: string;
  readonly onInfo: (info: AblagoInfo) => void;
  readonly onChoice: (choice: AblagoChoice | undefined) => void;
}) {
  const id = (field: string) => `${idPrefix}-ablago-${field}`;
  const [address, setAddress] = useState("");
  const [key, setKey] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AblagoProblem | undefined>(undefined);
  const [found, setFound] = useState<readonly AblagoFolder[] | undefined>(undefined);
  const [folder, setFolder] = useState<AblagoFolderDetails | undefined>(undefined);
  const [documentId, setDocumentId] = useState("");
  const [picked, setPicked] = useState("");

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  };

  const message = problem && (
    <p class="memory__problem" role="alert">
      {t(PROBLEM[problem])}
    </p>
  );

  if (!info.set) {
    return (
      <div class="memory__ablago" role="group" aria-labelledby={id("connect")}>
        <p id={id("connect")} class="memory__hint">
          {t("ablago.connectHint")}
        </p>
        <label for={id("address")}>{t("ablago.address")}</label>
        <input
          id={id("address")}
          type="url"
          inputMode="url"
          placeholder={t("ablago.addressPlaceholder")}
          value={address}
          onInput={(event) => {
            setAddress(event.currentTarget.value);
          }}
        />
        <label for={id("key")}>{t("ablago.key")}</label>
        <input
          id={id("key")}
          type="password"
          autoComplete="off"
          value={key}
          aria-describedby={id("key-hint")}
          onInput={(event) => {
            setKey(event.currentTarget.value);
          }}
        />
        <p id={id("key-hint")} class="memory__hint">
          {t("ablago.keyHint")}
        </p>
        {message}
        <button
          type="button"
          class="secondary"
          disabled={busy || address.trim() === "" || key.trim() === ""}
          onClick={() => {
            void run(async () => {
              onInfo(await connectAblago(address.trim(), key.trim()));
            });
          }}
        >
          {busy ? t("ablago.connecting") : t("ablago.connect")}
        </button>
      </div>
    );
  }

  return (
    <div class="memory__ablago" role="group" aria-label={t("ablago.pick")}>
      <label for={id("search")}>{t("ablago.search")}</label>
      <div class="memory__buttons">
        <input
          id={id("search")}
          type="search"
          value={text}
          onInput={(event) => {
            setText(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.parentElement?.querySelector("button")?.click();
            }
          }}
        />
        <button
          type="button"
          class="secondary"
          disabled={busy || text.trim() === ""}
          onClick={() => {
            void run(async () => {
              setFolder(undefined);
              onChoice(undefined);
              setFound(await searchAblago(text.trim()));
            });
          }}
        >
          {t("ablago.find")}
        </button>
      </div>
      {message}
      {found?.length === 0 && <p class="memory__hint">{t("ablago.none")}</p>}
      {found && found.length > 0 && (
        <fieldset class="memory__found">
          <legend>{t("ablago.folders")}</legend>
          {found.map((f) => (
            <label key={f.id} class="memory__choice">
              <input
                type="radio"
                name={id("folder")}
                checked={picked === f.id}
                onChange={() => {
                  setPicked(f.id);
                  void run(async () => {
                    const details = await ablagoFolder(f.id);
                    setFolder(details);
                    setDocumentId("");
                    onChoice({ folderId: details.id, title: details.title });
                  });
                }}
              />
              {f.title}
              {f.type && <span class="memory__why"> · {f.type}</span>}
            </label>
          ))}
        </fieldset>
      )}
      {folder && folder.documents.length > 0 && (
        <>
          <label for={id("document")}>{t("ablago.document")}</label>
          <select
            id={id("document")}
            value={documentId}
            onChange={(event) => {
              const chosen = folder.documents.find((d) => d.id === event.currentTarget.value);
              setDocumentId(chosen?.id ?? "");
              onChoice(
                chosen
                  ? { folderId: folder.id, documentId: chosen.id, title: chosen.name }
                  : { folderId: folder.id, title: folder.title },
              );
            }}
          >
            <option value="">{t("ablago.wholeFolder")}</option>
            {folder.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
}
