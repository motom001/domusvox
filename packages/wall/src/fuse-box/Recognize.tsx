import type { ModuleKind } from "@domusvox/core";
import type { MessageKey, Translate } from "../i18n/index.ts";
import { DeviceFace } from "./DeviceFace.tsx";
import { PALETTE, kindName } from "./texts.ts";

/**
 * "How do I tell the parts apart?" (#440): each kind with a drawing of its
 * front and one or two plain sentences, for people who have never named the
 * parts in their fuse box. Folded away until asked for.
 */
export function Recognize({ t }: { readonly t: Translate }) {
  return (
    <details class="fuse-box__recognize">
      <summary>{t("fuse.recognize.title")}</summary>
      <p class="note">{t("fuse.recognize.intro")}</p>
      <ul class="fuse-box__recognize-list">
        {PALETTE.map((kind: ModuleKind) => (
          <li key={kind}>
            <span class="fuse-box__recognize-face">
              <DeviceFace kind={kind} />
            </span>
            <div>
              <strong>{kindName(kind, t)}</strong>
              <p>{t(`fuse.hint.${kind}` as MessageKey)}</p>
            </div>
          </li>
        ))}
      </ul>
      <p class="note">{t("fuse.recognize.safety")}</p>
    </details>
  );
}
