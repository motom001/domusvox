import type { FacadeOpening } from "@domusvox/core";
import {
  suggestOpenings,
  type Point,
  type RgbaImage,
  type WallCorners,
} from "@domusvox/facade-photo";
import { useEffect, useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";

/** Photos are scaled down to this many pixels on the long side; enough for windows. */
const MAX_SIZE = 1024;
const CORNER_HINTS: readonly MessageKey[] = [
  "setup.photoTapTopLeft",
  "setup.photoTapTopRight",
  "setup.photoTapBottomRight",
  "setup.photoTapBottomLeft",
];

interface Photo {
  url: string;
  pixels: RgbaImage;
}

async function loadPhoto(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, MAX_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(image, 0, 0, width, height);
  return { url, pixels: context.getImageData(0, 0, width, height) };
}

/**
 * Suggests windows and doors of one side from the person's own photo (#66):
 * choose a photo, tap the four corners of the wall, and DomusVox looks for
 * openings by brightness, locally. The photo stays in this page only and is
 * neither stored nor sent anywhere.
 */
export function PhotoSuggest({
  t,
  length,
  levels,
  onSuggest,
}: {
  t: Translate;
  length: number;
  levels: number;
  onSuggest: (openings: FacadeOpening[]) => void;
}) {
  const [photo, setPhoto] = useState<Photo | undefined>();
  const [corners, setCorners] = useState<Point[]>([]);
  const [status, setStatus] = useState<string>("");

  // Let go of the photo when it is replaced or the step is left.
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo],
  );

  const choose = (event: Event) => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    loadPhoto(file).then(
      (loaded) => {
        setPhoto(loaded);
        setCorners([]);
        setStatus("");
      },
      () => {
        setStatus(t("setup.photoUnreadable"));
      },
    );
  };

  const tap = (event: MouseEvent) => {
    if (!photo || corners.length >= 4) return;
    const svg = event.currentTarget as SVGSVGElement;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    setCorners([...corners, { x: p.x, y: p.y }]);
  };

  const find = () => {
    const [a, b, c, d] = corners;
    if (!photo || !a || !b || !c || !d) return;
    const wall: WallCorners = [a, b, c, d];
    const found = suggestOpenings(photo.pixels, wall, { length, levels });
    const windows = found.filter((o) => o.kind === "window").length;
    const doors = found.filter((o) => o.kind === "door").length;
    setStatus(
      found.length === 0 ? t("setup.photoNone") : t("setup.photoFound", { windows, doors }),
    );
    if (found.length > 0) onSuggest(found);
  };

  const next = CORNER_HINTS[corners.length];
  const size = photo ? Math.max(photo.pixels.width, photo.pixels.height) : 1;

  return (
    <details class="setup__photo">
      <summary>{t("setup.photoHeading")}</summary>
      <p class="setup__hint">{t("setup.photoHint")}</p>
      <label class="setup__photo-file">
        {t("setup.photoChoose")}
        <input type="file" accept="image/*" capture="environment" onChange={choose} />
      </label>
      {photo && (
        <>
          <svg
            class="setup__photo-view"
            viewBox={`0 0 ${String(photo.pixels.width)} ${String(photo.pixels.height)}`}
            role="img"
            aria-label={t("setup.photoLabel")}
            onClick={tap}
          >
            <image href={photo.url} width={photo.pixels.width} height={photo.pixels.height} />
            {corners.length > 1 && (
              <polygon
                class="setup__photo-outline"
                points={corners.map((p) => `${String(p.x)},${String(p.y)}`).join(" ")}
                stroke-width={size / 200}
              />
            )}
            {corners.map((p, i) => (
              <circle
                key={i}
                class="setup__photo-corner"
                cx={p.x}
                cy={p.y}
                r={size / 80}
                stroke-width={size / 300}
              />
            ))}
          </svg>
          <p>{next ? t(next) : t("setup.photoReady")}</p>
          <div class="setup__nav">
            {corners.length > 0 && (
              <button
                type="button"
                class="toggle"
                onClick={() => {
                  setCorners([]);
                  setStatus("");
                }}
              >
                {t("setup.photoRestart")}
              </button>
            )}
            {corners.length === 4 && (
              <button type="button" class="toggle" onClick={find}>
                {t("setup.photoFind")}
              </button>
            )}
          </div>
        </>
      )}
      <p role="status">{status}</p>
    </details>
  );
}
