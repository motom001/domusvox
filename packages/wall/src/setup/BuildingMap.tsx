import {
  fromLocalMetres,
  toLocalMetres,
  type AerialSource,
  type GeoPoint,
  type RankedBuilding,
} from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";
import { parcelLabelPoint } from "./parcel-label.ts";

/** How far in the map can be zoomed: eight times, enough to tell a garage from the house. */
const MAX_ZOOM = 8;
/** Movement in pixels before a press counts as dragging the map, not as a tap. */
const DRAG = 6;

interface View {
  /** Zoom factor, 1 = everything in sight. */
  readonly zoom: number;
  /** The middle of the view in metres (x east, y south). */
  readonly x: number;
  readonly y: number;
}

const WHOLE: View = { zoom: 1, x: 0, y: 0 };

/**
 * The buildings around the address as a simple drawing, north up, with the
 * chosen one highlighted and a number on each building that matches the list.
 * It zooms with the mouse wheel, two fingers or the buttons below, and moves
 * by dragging, so that close neighbours and small differences can be told apart;
 * the numbers keep their size while the buildings grow.
 * Where the region has open aerial photos and the person keeps them on, one
 * picture of the whole drawing lies behind it (#265); nothing else is loaded.
 */
export function BuildingMap({
  buildings,
  chosenId,
  plotIds = [],
  parcels = [],
  aerial,
  label,
  north,
  t,
}: {
  buildings: readonly RankedBuilding[];
  chosenId: string | undefined;
  /** Further buildings ticked as part of the same plot (#77). */
  plotIds?: readonly string[];
  /**
   * Parcels around the chosen building (#77): the chosen ones dashed and
   * stronger, the bordering ones thinner, each with its number (#550); tapping one adds or removes it (the list does the same).
   */
  parcels?: readonly {
    ring: readonly GeoPoint[];
    /** Its number in the land register, or a letter. */
    letter: string;
    chosen: boolean;
    onTap: () => void;
  }[];
  /** An aerial photo behind the drawing, if the region has one and it is switched on. */
  aerial?: AerialSource | undefined;
  label: string;
  /** The letter for north in the current language. */
  north: string;
  t: Translate;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>(WHOLE);
  const first = buildings[0]?.candidate.outline[0];
  // Centre on the best guess so it is in the middle of the drawing.
  const origin: GeoPoint | undefined = first
    ? (buildings[0]?.candidate.outline.reduce(
        (sum, p, _i, all) => ({
          lat: sum.lat + p.lat / all.length,
          lon: sum.lon + p.lon / all.length,
        }),
        { lat: 0, lon: 0 },
      ) ?? first)
    : undefined;
  const shapes = origin ? buildings.map((b) => toLocalMetres(b.candidate.outline, origin)) : [];
  const grounds = origin
    ? parcels
        .filter((p) => p.ring.length >= 3)
        .map((p) => ({ ...p, local: toLocalMetres(p.ring, origin) }))
    : [];
  const all = [...shapes.flat(), ...grounds.filter((g) => g.chosen).flatMap((g) => g.local)];
  const extent = Math.max(20, ...all.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) + 4;

  /** Keeps the view inside the drawing and the zoom within bounds. */
  const clamp = (next: View): View => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, next.zoom));
    const room = extent - extent / zoom;
    return {
      zoom,
      x: Math.min(room, Math.max(-room, next.x)),
      y: Math.min(room, Math.max(-room, next.y)),
    };
  };
  /** Zooms by a factor, keeping the point `at` (metres) where it is on screen. */
  const zoomAt = (current: View, factor: number, at?: { x: number; y: number }): View => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, current.zoom * factor));
    const p = at ?? { x: current.x, y: current.y };
    const keep = current.zoom / zoom;
    return clamp({ zoom, x: p.x + (current.x - p.x) * keep, y: p.y + (current.y - p.y) * keep });
  };

  // Pointer state: where each finger or the mouse is, and whether this press drags.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{ x: number; y: number; dragging: boolean } | undefined>(undefined);
  const pinch = useRef<number | undefined>(undefined);
  const viewRef = useRef(view);
  viewRef.current = view;

  /** Screen pixels to metres at the current view. */
  const metresPerPixel = () => {
    const box = svg.current?.getBoundingClientRect();
    return box && box.width > 0 ? (extent * 2) / viewRef.current.zoom / box.width : 0;
  };
  /** A screen point as a point on the map, in metres. */
  const toMap = (clientX: number, clientY: number) => {
    const box = svg.current?.getBoundingClientRect();
    const v = viewRef.current;
    if (!box || box.width === 0) return { x: v.x, y: v.y };
    const size = (extent * 2) / v.zoom;
    return {
      x: v.x - size / 2 + ((clientX - box.left) / box.width) * size,
      y: v.y - size / 2 + ((clientY - box.top) / box.height) * size,
    };
  };

  // The wheel zooms the map only, not the page: a listener that may cancel scrolling.
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = toMap(event.clientX, event.clientY);
      setView((current) => zoomAt(current, Math.exp(-event.deltaY * 0.0015), at));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", onWheel);
    };
  });

  // Another house or other parcels: start from the whole map again.
  const key = `${chosenId ?? ""}|${String(buildings.length)}|${String(extent)}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      setView(WHOLE);
    }
  }, [key]);

  if (!origin) return null;

  const size = (extent * 2) / view.zoom;
  const viewBox = [view.x - size / 2, view.y - size / 2, size, size]
    .map((n) => n.toFixed(2))
    .join(" ");
  // Text and lines keep their size on screen while the buildings grow.
  const fontSize = extent / 14 / view.zoom;
  const zoomed = view.zoom > 1.01;
  // One picture of the whole drawing, about 20 cm per pixel, at most 2048 pixels.
  const [south, north_] = [
    fromLocalMetres([{ x: 0, y: extent }], origin)[0],
    fromLocalMetres([{ x: 0, y: -extent }], origin)[0],
  ];
  const [west, east] = [
    fromLocalMetres([{ x: -extent, y: 0 }], origin)[0],
    fromLocalMetres([{ x: extent, y: 0 }], origin)[0],
  ];
  const pixels = Math.min(2048, Math.round((extent * 2) / 0.2));
  const photo =
    aerial && south && north_ && west && east
      ? aerial.url(
          { south: south.lat, west: west.lon, north: north_.lat, east: east.lon },
          pixels,
          pixels,
        )
      : undefined;

  return (
    <div class="setup__mapbox">
      <svg
        ref={svg}
        class={`setup__map${photo ? " has-aerial" : ""}`}
        viewBox={viewBox}
        role="img"
        aria-label={label}
        onPointerDown={(event) => {
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointers.current.size === 1) {
            press.current = { x: event.clientX, y: event.clientY, dragging: false };
          } else if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinch.current = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : undefined;
            if (press.current) press.current.dragging = true;
            svg.current?.setPointerCapture(event.pointerId);
          }
        }}
        onPointerMove={(event) => {
          const before = pointers.current.get(event.pointerId);
          if (!before) return;
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          if (pointers.current.size >= 2) {
            // Two fingers: zoom about the point between them.
            const [a, b] = [...pointers.current.values()];
            if (!a || !b || pinch.current === undefined) return;
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            const at = toMap((a.x + b.x) / 2, (a.y + b.y) / 2);
            const factor = distance / Math.max(1, pinch.current);
            pinch.current = distance;
            setView((current) => zoomAt(current, factor, at));
            return;
          }
          const start = press.current;
          if (!start) return;
          if (
            !start.dragging &&
            Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG
          )
            return;
          if (!start.dragging) {
            start.dragging = true;
            // From now on the drag belongs to the map, so lifting the finger is no tap.
            svg.current?.setPointerCapture(event.pointerId);
          }
          const scale = metresPerPixel();
          const dx = (event.clientX - before.x) * scale;
          const dy = (event.clientY - before.y) * scale;
          setView((current) => clamp({ ...current, x: current.x - dx, y: current.y - dy }));
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId);
          if (pointers.current.size < 2) pinch.current = undefined;
          // After a drag the flag stays until the click that follows it, which must not
          // toggle a parcel; the next press starts afresh.
          if (pointers.current.size === 0 && !press.current?.dragging) press.current = undefined;
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          pinch.current = undefined;
          press.current = undefined;
        }}
        onClickCapture={(event) => {
          if (press.current?.dragging) {
            event.stopPropagation();
            press.current = undefined;
          }
        }}
      >
        {photo && (
          <image
            class="setup__aerial"
            href={photo}
            x={-extent}
            y={-extent}
            width={extent * 2}
            height={extent * 2}
            preserveAspectRatio="none"
          />
        )}
        {grounds.map((g) => {
          const points = g.local.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
          const width = fontSize * (g.chosen ? 0.16 : 0.1);
          // A dark edge under a light dashed line (#550), so the boundary shows on
          // grass, roofs and the plain map alike.
          return (
            <g
              key={g.letter}
              class={`setup__parcel${g.chosen ? " is-chosen" : ""}`}
              onClick={g.onTap}
            >
              <polygon class="setup__parcel-edge" points={points} stroke-width={width * 2.2} />
              <polygon
                class="setup__parcel-line"
                points={points}
                stroke-width={width}
                stroke-dasharray={`${String(fontSize * 0.6)} ${String(fontSize * 0.35)}`}
              />
            </g>
          );
        })}
        {shapes.map((outline, i) => {
          const id = buildings[i]?.candidate.id;
          const chosen = id === chosenId;
          const onPlot = id !== undefined && !chosen && plotIds.includes(id);
          const cx = outline.reduce((s, p) => s + p.x, 0) / Math.max(outline.length, 1);
          const cy = outline.reduce((s, p) => s + p.y, 0) / Math.max(outline.length, 1);
          return (
            <g
              key={id}
              class={`setup__building${chosen ? " is-chosen" : ""}${onPlot ? " is-plot" : ""}`}
            >
              <polygon
                points={outline.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")}
              />
              <text
                x={cx}
                y={cy}
                font-size={fontSize}
                text-anchor="middle"
                dominant-baseline="middle"
              >
                {i + 1}
              </text>
            </g>
          );
        })}
        {grounds.map((g) => {
          // The parcel's number on a small label inside it, off the buildings (#550),
          // so it is not taken for a building number.
          const at = parcelLabelPoint(g.local, shapes);
          const size = fontSize * 0.8;
          const width = size * (0.62 * g.letter.length + 0.8);
          const height = size * 1.45;
          return (
            <g
              key={`label-${g.letter}`}
              class={`setup__parcel-label${g.chosen ? " is-chosen" : ""}`}
              onClick={g.onTap}
            >
              <rect
                x={at.x - width / 2}
                y={at.y - height / 2}
                width={width}
                height={height}
                rx={height * 0.3}
                stroke-width={size * 0.08}
              />
              <text
                x={at.x}
                y={at.y}
                font-size={size}
                text-anchor="middle"
                dominant-baseline="central"
              >
                {g.letter}
              </text>
            </g>
          );
        })}
        <g
          class="setup__north"
          transform={`translate(${String(view.x + size / 2 - fontSize * 1.5)} ${String(view.y - size / 2 + fontSize * 1.5)})`}
        >
          <path
            d={`M0 ${String(-fontSize)} L${String(fontSize / 2)} ${String(fontSize / 2)} L0 0 L${String(-fontSize / 2)} ${String(fontSize / 2)} Z`}
          />
          <text y={fontSize * 1.6} font-size={fontSize * 0.9} text-anchor="middle">
            {north}
          </text>
        </g>
      </svg>
      <div class="setup__mapzoom" role="group" aria-label={t("setup.mapZoom")}>
        <button
          type="button"
          class="toggle"
          disabled={view.zoom >= MAX_ZOOM}
          onClick={() => {
            setView((current) => zoomAt(current, 1.6));
          }}
        >
          {t("setup.mapZoomIn")}
        </button>
        <button
          type="button"
          class="toggle"
          disabled={!zoomed}
          onClick={() => {
            setView((current) => zoomAt(current, 1 / 1.6));
          }}
        >
          {t("setup.mapZoomOut")}
        </button>
        <button
          type="button"
          class="toggle"
          disabled={!zoomed}
          onClick={() => {
            setView(WHOLE);
          }}
        >
          {t("setup.mapZoomAll")}
        </button>
        <span class="setup__hint">{t("setup.mapZoomHint")}</span>
      </div>
    </div>
  );
}
