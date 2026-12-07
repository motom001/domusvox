import { WHOLE_HOUSE, memoryOf, type House } from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { HouseMemory } from "./HouseMemory.tsx";
import { MaintenanceProof } from "./MaintenanceProof.tsx";
import type { AblagoInfo } from "./ablago-client.ts";

export interface MemoryPanelProps {
  readonly house: House;
  readonly today: string;
  readonly language: Language;
  readonly t: Translate;
  readonly onHouseChange: ((house: House) => void) | undefined;
  readonly ablago?: AblagoInfo | undefined;
  readonly onAblago?: ((info: AblagoInfo) => void) | undefined;
  readonly onClose: () => void;
}

/**
 * The whole house memory in one place (#408): everything due first, with the
 * room or device it belongs to, and what belongs to the whole house (heating,
 * gutters). Opened from the memory line under the status; works like the room
 * panel: heading read first, Escape or "Close" goes back. From here the
 * maintenance proof of a flat (#411) is printed or saved.
 */
export function MemoryPanel({
  house,
  today,
  language,
  t,
  onHouseChange,
  ablago,
  onAblago,
  onClose,
}: MemoryPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [proof, setProof] = useState(false);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <section class="room-panel" aria-labelledby="memory-panel-title">
      <div class="room-panel__head">
        <h2 id="memory-panel-title" tabIndex={-1} ref={heading}>
          {t("memory.heading")}
        </h2>
        <button type="button" onClick={onClose}>
          {t("roomPanel.close")}
        </button>
      </div>
      {proof ? (
        <MaintenanceProof
          house={house}
          today={today}
          language={language}
          t={t}
          ablagoAddress={ablago?.address}
          onBack={() => {
            setProof(false);
          }}
        />
      ) : (
        <>
          <HouseMemory
            house={house}
            entries={memoryOf(house)}
            parts={[WHOLE_HOUSE, ...house.apartment.rooms.map((r) => r.id)]}
            today={today}
            language={language}
            t={t}
            onChange={onHouseChange}
            ablago={ablago}
            onAblago={onAblago}
            idPrefix="house"
            ownPanel
          />
          {memoryOf(house).some((e) => e.kind === "maintenance") && (
            <button
              type="button"
              class="secondary memory__proof"
              onClick={() => {
                setProof(true);
              }}
            >
              {t("proof.open")}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The calm line under the status: what is due, or that nothing is. The whole line is the way in,
 * one compact button, so it fits the hallway tablet even with larger text.
 */
export function MemoryLine({
  line,
  open,
  t,
  onOpen,
}: {
  readonly line: string | undefined;
  readonly open: boolean;
  readonly t: Translate;
  readonly onOpen: () => void;
}) {
  return (
    <button
      type="button"
      class={`memory-line${line ? " memory-line--due" : ""}`}
      aria-expanded={open}
      onClick={onOpen}
    >
      <span>{line ?? t("memory.nothingDue")}</span>
      <span class="visually-hidden"> · {t("memory.open")}</span>
      <span class="memory-line__more" aria-hidden="true">
        ›
      </span>
    </button>
  );
}
