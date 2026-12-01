import { houseToGlb, parseHouse, type House } from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

/** Hands a file to the browser to save; nothing leaves the device. */
function download(bytes: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Saves the plan as a DomusVox file (the whole house) or as a 3D model of
 * this floor (GLB, read again by the scan import), and loads a DomusVox file
 * (#157). Files are made and read in the browser.
 */
export function PlanFile({
  house,
  floorId,
  t,
  onLoad,
  onSay,
}: {
  house: House;
  floorId: string;
  t: Translate;
  onLoad: (house: House) => void;
  onSay: (said: string) => void;
}) {
  const [problem, setProblem] = useState("");
  return (
    <section class="editor__file" aria-labelledby="editor-file">
      <h2 id="editor-file">{t("edit.file")}</h2>
      <div class="toolbar">
        <button
          type="button"
          onClick={() => {
            download(JSON.stringify(house, null, 2), "application/json", "domusvox-plan.json");
            onSay(t("edit.saidSavedJson"));
          }}
        >
          {t("edit.saveJson")}
        </button>
        <button
          type="button"
          onClick={() => {
            download(
              new Uint8Array(houseToGlb(house, floorId)),
              "model/gltf-binary",
              "domusvox-plan.glb",
            );
            onSay(t("edit.saidSavedGlb"));
          }}
        >
          {t("edit.saveGlb")}
        </button>
        <label class="editor__load">
          {t("edit.load")}
          <input
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              void file.text().then((text) => {
                try {
                  onLoad(parseHouse(JSON.parse(text)));
                  setProblem("");
                } catch {
                  setProblem(t("edit.loadProblem"));
                  onSay(t("edit.loadProblem"));
                }
              });
            }}
          />
        </label>
      </div>
      <p class="editor__keys">{t("edit.fileNote")}</p>
      {problem && (
        <p class="editor__problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
