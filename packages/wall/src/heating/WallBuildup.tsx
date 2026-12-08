import {
  GLASER_CLIMATE,
  LAYER_MATERIAL_KEYS,
  glaser,
  localize,
  outsideSides,
  putOutsideWallLayers,
  putWallLayers,
  type House,
  type LayerMaterial,
  type Wall,
  type WallLayer,
} from "@domusvox/core";
import { useMemo, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";

/** A sensible start for an old outside wall: plaster, brick, plaster. */
const START: readonly WallLayer[] = [
  { material: "gypsum_plaster", thickness: 15 },
  { material: "solid_brick", thickness: 365 },
  { material: "lime_plaster", thickness: 20 },
];

/**
 * Wall build-up and condensation inside the wall (#570): Ben enters the
 * layers of an outside wall from inside to outside and sees its U-value and
 * whether moisture would condense inside it in winter, and in which layer.
 * In Home it is only shown for walls that have layers.
 */
export function WallBuildup({
  house,
  language,
  t,
  atHome,
  onSave,
}: {
  readonly house: House;
  readonly language: Language;
  readonly t: Translate;
  readonly atHome: boolean;
  readonly onSave: (next: House, message: string) => void;
}) {
  const anyOutside = useMemo(
    () => house.apartment.rooms.some((r) => outsideSides(house, r.id).length > 0),
    [house],
  );
  const walls = useMemo(() => {
    const out: { wall: Wall; label: string }[] = [];
    for (const room of house.apartment.rooms) {
      const roomName = localize(room.name, language);
      outsideSides(house, room.id).forEach((side, i) => {
        if (!side.wall) return;
        const length = Math.hypot(side.end.x - side.start.x, side.end.y - side.start.y);
        out.push({
          wall: side.wall,
          label: t("wall.layers.wallName", {
            room: roomName,
            number: i + 1,
            length: new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(length),
          }),
        });
      });
    }
    return out;
  }, [house, language, t]);
  // "" stands for all outside walls without their own build-up.
  const [chosen, setChosen] = useState("");
  const current = walls.find((w) => w.wall.id === chosen);
  const [draft, setDraft] = useState<readonly WallLayer[] | undefined>();
  const saved = current ? current.wall.layers : house.building.outsideWallLayers;
  const layers = draft ?? saved ?? [];
  const result = useMemo(() => glaser(layers), [layers]);
  if (!anyOutside) return null;
  if (atHome && !house.building.outsideWallLayers && !walls.some((w) => w.wall.layers?.length))
    return null;
  const number = (value: number, digits = 0) =>
    new Intl.NumberFormat(language, {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  const materialName = (m: LayerMaterial) => t(`wall.layers.material.${m}`);
  const change = (next: readonly WallLayer[]) => {
    setDraft(next);
  };

  return (
    <section class="fuse-box__legend" aria-labelledby="wall-layers">
      <h2 id="wall-layers">{t("wall.layers")}</h2>
      <p class="note">
        {t("wall.layers.rough", {
          inside: GLASER_CLIMATE.inside.celsius,
          insideHumidity: GLASER_CLIMATE.inside.humidity,
          outside: GLASER_CLIMATE.outside.celsius,
          outsideHumidity: GLASER_CLIMATE.outside.humidity,
        })}
      </p>
      <label class="fuse-box__field">
        {t("wall.layers.wall")}
        <select
          value={chosen}
          onChange={(e) => {
            setChosen(e.currentTarget.value);
            setDraft(undefined);
          }}
        >
          <option value="">
            {t("wall.layers.allWalls")}
            {house.building.outsideWallLayers?.length ? ` · ${t("wall.layers.known")}` : ""}
          </option>
          {walls.map((w) => (
            <option key={w.wall.id} value={w.wall.id}>
              {w.label}
              {w.wall.layers?.length ? ` · ${t("wall.layers.known")}` : ""}
            </option>
          ))}
        </select>
      </label>

      {layers.length === 0 ? (
        <p>
          {t("wall.layers.none")}{" "}
          {!atHome && (
            <button
              type="button"
              onClick={() => {
                change(START);
              }}
            >
              {t("wall.layers.start")}
            </button>
          )}
        </p>
      ) : (
        <table>
          <caption>{t("wall.layers.table")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("wall.layers.layer")}</th>
              <th scope="col">{t("wall.layers.material")}</th>
              <th scope="col">{t("wall.layers.thickness")}</th>
              <th scope="col">{t("wall.layers.state")}</th>
              {!atHome && <th scope="col">{t("wall.layers.actions")}</th>}
            </tr>
          </thead>
          <tbody>
            {layers.map((layer, i) => (
              <tr key={i}>
                <th scope="row">
                  {i === 0
                    ? t("wall.layers.inside")
                    : i === layers.length - 1
                      ? t("wall.layers.outside")
                      : String(i + 1)}
                </th>
                <td>
                  {atHome ? (
                    materialName(layer.material)
                  ) : (
                    <select
                      aria-label={t("wall.layers.materialOf", { number: i + 1 })}
                      value={layer.material}
                      onChange={(e) => {
                        const material = e.currentTarget.value as LayerMaterial;
                        change(layers.map((l, n) => (n === i ? { ...l, material } : l)));
                      }}
                    >
                      {LAYER_MATERIAL_KEYS.map((m) => (
                        <option key={m} value={m}>
                          {materialName(m)}
                        </option>
                      ))}
                    </select>
                  )}
                </td>
                <td>
                  {atHome ? (
                    t("wall.layers.mm", { mm: number(layer.thickness, 1) })
                  ) : (
                    <input
                      type="number"
                      min={0.1}
                      max={2000}
                      step={0.1}
                      aria-label={t("wall.layers.thicknessOf", { number: i + 1 })}
                      value={layer.thickness}
                      onChange={(e) => {
                        const v = e.currentTarget.valueAsNumber;
                        if (!Number.isFinite(v) || v <= 0 || v > 2000) return;
                        change(layers.map((l, n) => (n === i ? { ...l, thickness: v } : l)));
                      }}
                    />
                  )}
                </td>
                <td>
                  {result?.wetLayers.includes(i) ? t("wall.layers.wet") : t("wall.layers.dry")}
                </td>
                {!atHome && (
                  <td>
                    <button
                      type="button"
                      disabled={i === 0}
                      aria-label={t("wall.layers.up", { number: i + 1 })}
                      onClick={() => {
                        const next = [...layers];
                        const [moved] = next.splice(i, 1);
                        if (moved) next.splice(i - 1, 0, moved);
                        change(next);
                      }}
                    >
                      ↑
                    </button>{" "}
                    <button
                      type="button"
                      aria-label={t("wall.layers.remove", { number: i + 1 })}
                      onClick={() => {
                        change(layers.filter((_, n) => n !== i));
                      }}
                    >
                      {t("heating.remove")}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {result && (
        <p>
          <strong>
            {result.condensation
              ? t("wall.layers.condensation", {
                  u: number(result.uValue, 2),
                  layers: result.wetLayers
                    .map((i) => {
                      const l = layers[i];
                      return l ? materialName(l.material) : "";
                    })
                    .join(", "),
                })
              : t("wall.layers.dryResult", { u: number(result.uValue, 2) })}
          </strong>{" "}
          {result.condensation && t("wall.layers.advice")}
        </p>
      )}

      {!atHome && (
        <div class="fuse-box__bar">
          <button
            type="button"
            onClick={() => {
              const l = layers[layers.length - 1];
              change([...layers, { material: l?.material ?? "mineral_wool", thickness: 60 }]);
            }}
          >
            {t("wall.layers.add")}
          </button>
          <button
            type="button"
            disabled={draft === undefined}
            onClick={() => {
              onSave(
                current
                  ? putWallLayers(house, [current.wall.id], layers)
                  : putOutsideWallLayers(house, layers),
                t("wall.layers.saved"),
              );
              setDraft(undefined);
            }}
          >
            {t("wall.layers.save")}
          </button>
        </div>
      )}
    </section>
  );
}
