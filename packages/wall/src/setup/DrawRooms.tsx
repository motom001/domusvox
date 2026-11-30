import type { Rect, Room } from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";

interface Pixel {
  readonly x: number;
  readonly y: number;
}

/** Smallest room that can be drawn, in metres. */
const MIN_SIDE = 0.5;

const parseMetres = (value: string): number | undefined => {
  const n = Number(value.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * Rooms without a scan (issue #11): drawn as rectangles on a floor plan image,
 * or added by name and size without drawing (Z6). The image is shown from
 * memory only; it is not saved and never leaves the device.
 */
export function DrawRooms({
  t,
  language,
  rooms,
  onAdd,
}: {
  t: Translate;
  language: Language;
  /** Rooms on the current floor, drawn on the image once the scale is known. */
  rooms: readonly Room[];
  onAdd: (name: string, area: Rect) => void;
}) {
  const [image, setImage] = useState<{ url: string; width: number; height: number }>();
  /** Metres per image pixel. */
  const [scale, setScale] = useState<number | undefined>();
  const [imageWidth, setImageWidth] = useState("");
  const [measuring, setMeasuring] = useState(false);
  const [marks, setMarks] = useState<readonly Pixel[]>([]);
  const [known, setKnown] = useState("");
  const [drag, setDrag] = useState<{ from: Pixel; to: Pixel } | undefined>();
  const [drawn, setDrawn] = useState<Rect | undefined>();
  const [drawnName, setDrawnName] = useState("");
  const [sizeName, setSizeName] = useState("");
  const [width, setWidth] = useState("");
  const [depth, setDepth] = useState("");
  const svg = useRef<SVGSVGElement>(null);
  /** Reading a PDF, or a file that could not be shown. */
  const [loading, setLoading] = useState<"reading" | "error" | undefined>();

  // The image lives only as an object URL in this page.
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.url);
    },
    [image],
  );

  const number = (value: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value);

  async function choose(file: File) {
    setLoading(undefined);
    let source: Blob = file;
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      setLoading("reading");
      try {
        // The first page becomes the image; the PDF is read here and not kept.
        const { pdfFirstPage } = await import("./pdfPage.ts");
        source = await pdfFirstPage(file);
      } catch {
        setLoading("error");
        return;
      }
    }
    const url = URL.createObjectURL(source);
    const probe = new Image();
    probe.onload = () => {
      setLoading(undefined);
      setImage({ url, width: probe.naturalWidth, height: probe.naturalHeight });
      setScale(undefined);
      setMarks([]);
      setDrawn(undefined);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(url);
      setLoading("error");
    };
    probe.src = url;
  }

  function toPixel(event: PointerEvent): Pixel | undefined {
    const element = svg.current;
    const matrix = element?.getScreenCTM();
    if (!element || !matrix) return undefined;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function rectOf(a: Pixel, b: Pixel, s: number): Rect {
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      x: round(Math.min(a.x, b.x) * s),
      y: round(Math.min(a.y, b.y) * s),
      width: round(Math.abs(a.x - b.x) * s),
      depth: round(Math.abs(a.y - b.y) * s),
    };
  }

  const markLength =
    marks.length === 2 && marks[0] && marks[1]
      ? Math.hypot(marks[0].x - marks[1].x, marks[0].y - marks[1].y)
      : undefined;
  const sizeWidth = parseMetres(width);
  const sizeDepth = parseMetres(depth);
  const preview = drag && scale ? rectOf(drag.from, drag.to, scale) : drawn;

  function addBySize() {
    if (!sizeWidth || !sizeDepth) return;
    // Next to the rooms already on this floor, so nothing overlaps.
    const right = Math.max(0, ...rooms.map((r) => r.area.x + r.area.width));
    onAdd(sizeName.trim(), {
      x: right > 0 ? right : 0,
      y: 0,
      width: sizeWidth,
      depth: sizeDepth,
    });
    setSizeName("");
    setWidth("");
    setDepth("");
  }

  return (
    <section class="setup__draw" aria-labelledby="setup-draw">
      <h4 id="setup-draw">{t("setup.draw.heading")}</h4>
      <p class="setup__hint">{t("setup.draw.intro")}</p>
      <label class="setup__file">
        <span>{t("setup.draw.file")}</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void choose(file);
          }}
        />
      </label>
      <div role="status" class="setup__status">
        {loading === "reading" && <p>{t("setup.draw.readingPdf")}</p>}
        {loading === "error" && <p class="setup__error">{t("setup.draw.fileError")}</p>}
      </div>

      {image && (
        <>
          <fieldset class="setup__choices">
            <legend>{t("setup.draw.scaleHeading")}</legend>
            <label class="setup__field">
              <span>{t("setup.draw.imageWidth")}</span>
              <input
                type="text"
                inputMode="decimal"
                value={imageWidth}
                onInput={(event) => {
                  const value = event.currentTarget.value;
                  setImageWidth(value);
                  const metres = parseMetres(value);
                  if (metres) setScale(metres / image.width);
                }}
              />
            </label>
            <p class="setup__actions">
              <button
                type="button"
                class="toggle"
                aria-pressed={measuring}
                onClick={() => {
                  setMeasuring(!measuring);
                  setMarks([]);
                }}
              >
                {t("setup.draw.measure")}
              </button>
              {measuring && <span class="setup__hint">{t("setup.draw.measureHint")}</span>}
            </p>
            {markLength !== undefined && (
              <label class="setup__field">
                <span>{t("setup.draw.knownLength")}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={known}
                  onInput={(event) => {
                    const value = event.currentTarget.value;
                    setKnown(value);
                    const metres = parseMetres(value);
                    if (metres && markLength > 0) {
                      setScale(metres / markLength);
                      setImageWidth(number((metres / markLength) * image.width));
                    }
                  }}
                />
              </label>
            )}
            {scale && (
              <p role="status">
                {t("setup.draw.scaleSet", { width: number(scale * image.width) })}
              </p>
            )}
          </fieldset>

          {scale && !measuring && <p class="setup__hint">{t("setup.draw.dragHint")}</p>}
          <div class="setup__image">
            <img src={image.url} alt={t("setup.draw.imageAlt")} />
            {/* Pointer drawing on top of the image; the forms around it do the same by keyboard. */}
            <svg
              ref={svg}
              viewBox={`0 0 ${image.width} ${image.height}`}
              preserveAspectRatio="none"
              aria-hidden="true"
              class={scale || measuring ? "setup__image-draw" : undefined}
              onPointerDown={(event) => {
                const p = toPixel(event);
                if (!p) return;
                if (measuring) {
                  const next = marks.length >= 2 ? [p] : [...marks, p];
                  setMarks(next);
                  if (next.length === 2) setMeasuring(false);
                  return;
                }
                if (!scale) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag({ from: p, to: p });
              }}
              onPointerMove={(event) => {
                if (!drag) return;
                const p = toPixel(event);
                if (p) setDrag({ ...drag, to: p });
              }}
              onPointerUp={() => {
                if (!drag || !scale) return;
                const rect = rectOf(drag.from, drag.to, scale);
                setDrag(undefined);
                if (rect.width >= MIN_SIDE && rect.depth >= MIN_SIDE) setDrawn(rect);
              }}
            >
              {scale &&
                rooms.map((r) => (
                  <rect
                    key={r.id}
                    x={r.area.x / scale}
                    y={r.area.y / scale}
                    width={r.area.width / scale}
                    height={r.area.depth / scale}
                    class="setup__image-room"
                  />
                ))}
              {preview && scale && (
                <rect
                  x={preview.x / scale}
                  y={preview.y / scale}
                  width={preview.width / scale}
                  height={preview.depth / scale}
                  class="setup__image-new"
                />
              )}
              {marks.length > 0 && (
                <polyline
                  points={marks.map((m) => `${m.x},${m.y}`).join(" ")}
                  class="setup__image-mark"
                />
              )}
            </svg>
          </div>

          {drawn && (
            <div class="setup__choices">
              <p role="status">
                {t("setup.draw.drawn", { width: number(drawn.width), depth: number(drawn.depth) })}
              </p>
              <label class="setup__field setup__field--wide">
                <span>{t("setup.draw.name")}</span>
                <input
                  type="text"
                  value={drawnName}
                  onInput={(event) => {
                    setDrawnName(event.currentTarget.value);
                  }}
                />
              </label>
              <p class="setup__actions">
                <button
                  type="button"
                  class="setup__primary"
                  onClick={() => {
                    onAdd(drawnName.trim(), drawn);
                    setDrawn(undefined);
                    setDrawnName("");
                  }}
                >
                  {t("setup.rooms.addRoom")}
                </button>
                <button
                  type="button"
                  class="toggle"
                  onClick={() => {
                    setDrawn(undefined);
                  }}
                >
                  {t("setup.rooms.discard")}
                </button>
              </p>
            </div>
          )}
        </>
      )}

      <fieldset class="setup__choices">
        <legend>{t("setup.draw.bySize")}</legend>
        <label class="setup__field setup__field--wide">
          <span>{t("setup.draw.sizeName")}</span>
          <input
            type="text"
            value={sizeName}
            onInput={(event) => {
              setSizeName(event.currentTarget.value);
            }}
          />
        </label>
        <label class="setup__field">
          <span>{t("setup.draw.width")}</span>
          <input
            type="text"
            inputMode="decimal"
            value={width}
            onInput={(event) => {
              setWidth(event.currentTarget.value);
            }}
          />
        </label>
        <label class="setup__field">
          <span>{t("setup.draw.depth")}</span>
          <input
            type="text"
            inputMode="decimal"
            value={depth}
            onInput={(event) => {
              setDepth(event.currentTarget.value);
            }}
          />
        </label>
        <button
          type="button"
          class="setup__primary"
          disabled={!sizeWidth || !sizeDepth}
          onClick={addBySize}
        >
          {t("setup.draw.addBySize")}
        </button>
      </fieldset>
    </section>
  );
}
