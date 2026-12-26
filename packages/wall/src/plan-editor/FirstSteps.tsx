import type { House } from "@domusvox/core";
import type { MessageKey, Translate } from "../i18n/index.ts";
import { currentStep, FIRST_STEPS, stepDone } from "./first-steps.ts";

/**
 * Three steps above the editor for somebody who draws for the first time (#855): walls, doors
 * and windows, look at it on the tablet. One sentence says what to do now.
 */
export function FirstSteps({ t, house, onEnd }: { t: Translate; house: House; onEnd: () => void }) {
  const current = currentStep(house);
  return (
    <section class="firststeps" aria-label={t("edit.steps.title")}>
      <ol class="firststeps__list">
        {FIRST_STEPS.map((step) => {
          const done = stepDone(house, step);
          return (
            <li
              key={step}
              class={done ? "firststeps__step firststeps__step--done" : "firststeps__step"}
              aria-current={step === current ? "step" : undefined}
            >
              {t(`edit.steps.${step}` as MessageKey)}
              {done && <span class="visually-hidden"> {t("edit.steps.done")}</span>}
            </li>
          );
        })}
      </ol>
      <p class="firststeps__hint" role="status">
        {t(`edit.steps.${current}Hint` as MessageKey)}
      </p>
      {current === "tablet" && (
        <a
          class="firststeps__look"
          href="./?wall=preview"
          target="_blank"
          rel="noopener"
          onClick={onEnd}
        >
          {t("edit.steps.look")}
        </a>
      )}
      <button type="button" onClick={onEnd}>
        {t("edit.steps.hide")}
      </button>
    </section>
  );
}
