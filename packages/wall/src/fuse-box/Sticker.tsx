import { localize, type DistributionBoard } from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { QrCode } from "../tablets/qr.tsx";
import { isOwnComputer, stickerLink } from "./sticker-link.ts";

/**
 * A QR sticker for the box door (#462): it opens this box at Home on a phone,
 * so everyone sees what belongs where. The code holds only the address of
 * this DomusVox in the home network and the box; nothing goes to the
 * internet. Printed together with the labels.
 */
export function Sticker({
  board,
  language,
  t,
}: {
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
}) {
  const name = localize(board.name, language);
  return (
    <section class="fuse-box__sticker" aria-labelledby="fuse-sticker">
      <h2 id="fuse-sticker">{t("fuse.sticker.title")}</h2>
      <p class="fuse-box__sticker-hint">{t("fuse.sticker.hint")}</p>
      {isOwnComputer() && <p class="fuse-box__sticker-hint note">{t("fuse.sticker.local")}</p>}
      <figure class="fuse-box__sticker-card">
        <QrCode text={stickerLink(board.id)} label={t("fuse.sticker.qrLabel", { name })} />
        <figcaption>
          <strong>{name}</strong>
          <span>{t("fuse.sticker.caption")}</span>
        </figcaption>
      </figure>
    </section>
  );
}
