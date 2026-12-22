import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { COLDEST, padValue, typed, WARMEST, type RoomWarmth } from "./facts.ts";

/**
 * Heating by number (#850): the temperature is typed as on a phone, not
 * stepped up and down. Nothing changes until "Set".
 */
export function NumberPad({
  room,
  warmth,
  language,
  t,
  onSet,
  onClose,
}: {
  readonly room: string;
  readonly warmth: RoomWarmth;
  readonly language: Language;
  readonly t: Translate;
  readonly onSet: (celsius: number) => void;
  readonly onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [tried, setTried] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (box && typeof box.showModal === "function" && !box.open) box.showModal();
  }, []);
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const value = padValue(text);
  const set = () => {
    if (value === undefined) setTried(true);
    else onSet(value);
  };
  const key = (digit: string) => {
    setTried(false);
    setText((before) => typed(before, digit));
  };
  // The digits of a keyboard work as well as the keys on the screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/u.test(e.key)) key(e.key);
      if (e.key === "Backspace") setText((before) => before.slice(0, -1));
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const shown =
    text !== "" ? text : warmth.target === undefined ? "–" : number.format(warmth.target);
  const wrong = value === undefined && (tried || text.length === 2);
  return (
    <dialog ref={dialog} class="glance-pad" aria-labelledby="glance-pad-title" onClose={onClose}>
      <h2 id="glance-pad-title">{t("glance.padTitle", { room })}</h2>
      <p class={`glance-pad__number${text === "" ? " glance-pad__number--old" : ""}`} role="status">
        {shown}°
      </p>
      <p class="glance-pad__hint" role={wrong ? "alert" : undefined}>
        {wrong
          ? t("glance.padRange", { from: COLDEST, to: WARMEST })
          : warmth.celsius === undefined
            ? t("glance.padHint")
            : t("glance.padNow", { temperature: `${number.format(warmth.celsius)}°` })}
      </p>
      <div class="glance-pad__keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => {
              key(d);
            }}
          >
            {d}
          </button>
        ))}
        <button type="button" class="glance-pad__word" onClick={onClose}>
          {t("glance.cancel")}
        </button>
        <button
          type="button"
          onClick={() => {
            key("0");
          }}
        >
          0
        </button>
        <button type="button" class="glance-pad__word glance-main" onClick={set}>
          {t("glance.set")}
        </button>
      </div>
    </dialog>
  );
}
