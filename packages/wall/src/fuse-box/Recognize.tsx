import type { ModuleKind } from "@domusvox/core";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import type { MessageKey, Translate } from "../i18n/index.ts";
import { DeviceFace } from "./DeviceFace.tsx";
import { LICENSE_URL, PART_PHOTOS, photoSource, type PartPhoto } from "./photos.ts";
import { PALETTE, kindName } from "./texts.ts";

/**
 * Rough outer diameters of the usual house cables in mm, from manufacturers'
 * data sheets (they differ by maker and sheath): cores × cross-section →
 * [NYM-J from, to, NYY-J from, to]. Only a hint; the print on the sheath tells.
 */
const CABLE_SIZES: readonly (readonly [string, number, number, number, number, number])[] = [
  ["3 × 1,5", 1.5, 8, 9.5, 10, 11],
  ["3 × 2,5", 2.5, 9, 10.5, 11, 12],
  ["5 × 1,5", 1.5, 9.5, 11, 12, 13],
  ["5 × 2,5", 2.5, 11, 12.5, 13, 14],
  ["5 × 4", 4, 13, 14, 15, 16],
  ["5 × 6", 6, 14, 16, 16, 17.5],
  ["5 × 10", 10, 17, 19, 18, 20],
  ["5 × 16", 16, 20, 22, 21, 23],
];

/** Diameter of one solid copper conductor in mm: d = 2 √(A / π). */
const conductor = (crossSection: number) => 2 * Math.sqrt(crossSection / Math.PI);

/** Telling the cross-section from a cable's outer diameter, NYM-J and NYY-J side by side. */
function CableSizes({ t, language }: { readonly t: Translate; readonly language: string }) {
  type Row = (typeof CABLE_SIZES)[number];
  const sort = useTableSort<Row>({
    cable: (r) => r[1] * 10 + (r[0].startsWith("5") ? 1 : 0),
    nym: (r) => r[2],
    nyy: (r) => r[4],
    core: (r) => r[1],
  });
  const lang = language;
  const n = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: 2 });
  return (
    <div class="fuse-box__cable-sizes">
      <strong>{t("fuse.cableSizes.title")}</strong>
      <p>{t("fuse.cableSizes.intro")}</p>
      <table>
        <thead>
          <tr>
            <SortHeader sort={sort} column="cable" t={t}>
              {t("fuse.cableSizes.cable")}
            </SortHeader>
            <SortHeader sort={sort} column="nym" t={t}>
              {t("fuse.cableSizes.nym")}
            </SortHeader>
            <SortHeader sort={sort} column="nyy" t={t}>
              {t("fuse.cableSizes.nyy")}
            </SortHeader>
            <SortHeader sort={sort} column="core" t={t}>
              {t("fuse.cableSizes.core")}
            </SortHeader>
          </tr>
        </thead>
        <tbody>
          {sort.apply(CABLE_SIZES).map((r) => (
            <tr key={r[0]}>
              <td>
                {t("fuse.mm2", { value: r[0].replace(",", lang.startsWith("de") ? "," : ".") })}
              </td>
              <td>{t("fuse.cableSizes.range", { from: n(r[2]), to: n(r[3]) })}</td>
              <td>{t("fuse.cableSizes.range", { from: n(r[4]), to: n(r[5]) })}</td>
              <td>
                {t("fuse.cableSizes.mm", { value: n(Math.round(conductor(r[1]) * 100) / 100) })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="note">{t("fuse.cableSizes.how")}</p>
      <p>{t("fuse.cableSizes.colours")}</p>
    </div>
  );
}

/**
 * A photo of a real part with the print framed, and where it comes from.
 * Loaded only when the list is opened.
 */
function PartPhotoFigure({
  kind,
  photo,
  t,
}: {
  readonly kind: ModuleKind;
  readonly photo: PartPhoto;
  readonly t: Translate;
}) {
  const [left, top, width, height] = photo.mark ?? [0, 0, 0, 0];
  return (
    <figure class="fuse-box__photo">
      <span class="fuse-box__photo-frame">
        <img
          src={photo.src}
          width={photo.width}
          height={photo.height}
          loading="lazy"
          decoding="async"
          alt={t("fuse.photo.alt", { kind: kindName(kind, t) })}
        />
        {photo.mark && (
          <span
            class="fuse-box__photo-mark"
            aria-hidden="true"
            style={{
              left: `${String(left)}%`,
              top: `${String(top)}%`,
              width: `${String(width)}%`,
              height: `${String(height)}%`,
            }}
          />
        )}
      </span>
      <figcaption>
        {t(`fuse.photo.${kind}` as MessageKey)}{" "}
        <small class="fuse-box__photo-credit">
          <a href={photoSource(photo)} target="_blank" rel="noopener noreferrer">
            {t("fuse.photo.source")}
          </a>
          {photo.author ? `, ${photo.author}` : ""},{" "}
          <a href={LICENSE_URL[photo.license]} target="_blank" rel="noopener noreferrer">
            {photo.license}
          </a>
          {photo.author ? `, ${t("fuse.photo.changed")}` : ""}
        </small>
      </figcaption>
    </figure>
  );
}

/**
 * "How do I tell the parts apart?" (#440): each kind with a drawing of its
 * front and one or two plain sentences, for people who have never named the
 * parts in their fuse box. Folded away until asked for.
 */
export function Recognize({ t, language }: { readonly t: Translate; readonly language: string }) {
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
              {PART_PHOTOS[kind] && <PartPhotoFigure kind={kind} photo={PART_PHOTOS[kind]} t={t} />}
            </div>
          </li>
        ))}
      </ul>
      <CableSizes t={t} language={language} />
      <p class="note">{t("fuse.recognize.safety")}</p>
    </details>
  );
}
