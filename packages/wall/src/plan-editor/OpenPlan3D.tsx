import { localize, type House, type LocalizedName } from "@domusvox/core";
import {
  applyOpenPlan,
  houseToOpenPlan,
  OPENPLAN3D_APP,
  openPlanFileName,
  openPlanLink,
  OpenPlanLinkError,
  readOpenPlanFile,
  sortedJson,
  trimChar,
} from "@domusvox/openplan3d";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";

const ADDRESS_KEY = "domusvox.openplan3d.origin";

function loadAddress(): string {
  try {
    return localStorage.getItem(ADDRESS_KEY) ?? OPENPLAN3D_APP;
  } catch {
    return OPENPLAN3D_APP;
  }
}

/** An address openPlan3D can run at: http or https, nothing else. */
function validAddress(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    return url.protocol === "https:" || url.protocol === "http:"
      ? `${url.origin}${trimChar(url.pathname, "/", false)}`
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Hands the plan to openPlan3D (#187) and takes plans saved there back. The
 * plan travels in the link after the #, which the browser never sends to a
 * server; openPlan3D keeps it in the browser too. openPlan3D adds furniture,
 * 3D, materials, DXF and PDF.
 */
export function OpenPlan3D({
  house,
  language,
  t,
  newName,
  onLoad,
  onSay,
}: {
  house: House;
  language: Language;
  t: Translate;
  newName: (n: number) => LocalizedName;
  onLoad: (house: House, said: string) => void;
  onSay: (said: string) => void;
}) {
  const [problem, setProblem] = useState("");
  const [address, setAddress] = useState(loadAddress);
  const [draft, setDraft] = useState(address);
  const draftOk = validAddress(draft) !== undefined;

  const open = () => {
    // Opened at once, so the browser does not take it for a pop-up; filled when the link is made.
    const tab = window.open("about:blank", "_blank");
    const plan = houseToOpenPlan(house, { language });
    openPlanLink(plan, address).then(
      (link) => {
        if (tab) {
          tab.opener = null;
          tab.location.href = link;
        } else window.location.href = link;
        onSay(t("edit.saidOpenPlan"));
      },
      (error: unknown) => {
        tab?.close();
        // Too big for a link, or no compression here: as a file to open there.
        const name = openPlanFileName(localize(house.building.name, language));
        const url = URL.createObjectURL(new Blob([sortedJson(plan)], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
        onSay(
          t(
            error instanceof OpenPlanLinkError && error.reason === "too-large"
              ? "edit.saidOpenPlanFileBig"
              : "edit.saidOpenPlanFile",
            { name },
          ),
        );
      },
    );
  };

  return (
    <section class="editor__file" aria-labelledby="editor-openplan">
      <h2 id="editor-openplan">{t("edit.openPlanTitle")}</h2>
      <p class="editor__keys">{t("edit.openPlanNote")}</p>
      <div class="toolbar">
        <button type="button" onClick={open}>
          {t("edit.openPlanOpen")}
        </button>
        <label class="editor__load">
          {t("edit.openPlanBack")}
          <input
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              void file
                .arrayBuffer()
                .then((buffer) => readOpenPlanFile(new Uint8Array(buffer)))
                .then((plan) => {
                  const result = applyOpenPlan(house, plan, { newName, language });
                  setProblem("");
                  onLoad(
                    result.house,
                    t("edit.saidOpenPlanBack", {
                      walls: result.walls,
                      openings: result.openings,
                      rooms: result.rooms,
                      furniture: result.furniture,
                    }),
                  );
                })
                .catch(() => {
                  setProblem(t("edit.openPlanProblem"));
                  onSay(t("edit.openPlanProblem"));
                });
            }}
          />
        </label>
      </div>
      <details class="editor__numbers">
        <summary>{t("edit.openPlanWhere")}</summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const valid = validAddress(draft);
            if (!valid) return;
            setAddress(valid);
            setDraft(valid);
            try {
              localStorage.setItem(ADDRESS_KEY, valid);
            } catch {
              // Storage blocked: the address lasts for this visit.
            }
            onSay(t("edit.saidOpenPlanWhere", { address: valid }));
          }}
        >
          <label>
            {t("edit.openPlanAddress")}
            <input
              type="url"
              value={draft}
              aria-invalid={!draftOk}
              onInput={(event) => {
                setDraft(event.currentTarget.value);
              }}
            />
          </label>
          <button type="submit" disabled={!draftOk}>
            {t("edit.apply")}
          </button>
        </form>
      </details>
      {problem && (
        <p class="editor__problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
