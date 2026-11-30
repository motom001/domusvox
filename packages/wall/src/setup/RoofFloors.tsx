import {
  floorName,
  gableChoices,
  hasGables,
  localize,
  roofShapeOf,
  ROOF_SHAPES,
  suggestFloorKinds,
  type FloorKind,
  type Point,
  type RoofShape,
  type Site,
  type SiteFacade,
} from "@domusvox/core";
import { ChoiceList } from "../components/ChoiceList.tsx";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import type { SetupState } from "./state.ts";

const ABOVE_GROUND: readonly FloorKind[] = ["full", "attic", "attic-unused", "top-loft"];

/** The roof: as the person chose it, else as the data say, else the usual gabled roof. */
export function roofOf(state: SetupState, site: Site | undefined): RoofShape {
  return state.roof ?? roofShapeOf(site?.roof) ?? "gabled";
}

/** What each floor above ground is, from the ground floor up; a suggestion until changed. */
export function floorKindsOf(state: SetupState, roof: RoofShape): FloorKind[] {
  const levels = Math.max(1, state.levels ?? 1);
  const chosen = state.floorKinds;
  return chosen?.length === levels ? [...chosen] : suggestFloorKinds(levels, roof);
}

/** The gable ends by facade index, for roofs that have them; the short sides unless chosen. */
export function gablesOf(state: SetupState, site: Site | undefined, roof: RoofShape): number[] {
  if (!hasGables(roof) || !site?.facades) return [];
  if (state.gables) return [...state.gables];
  const choices = gableChoices(site.outline, sides(site.facades));
  return choices ? choices[0].map((s) => s.index) : [];
}

const sides = (facades: readonly SiteFacade[]) => facades.filter((f) => f.length >= 2);

/** A small front view of a roof shape, next to its name (never instead of it). */
function RoofIcon({ shape }: { shape: RoofShape }) {
  const paths: Record<RoofShape, string> = {
    gabled: "M2 12 L12 3 L22 12 Z",
    hipped: "M2 12 L8 5 L16 5 L22 12 Z",
    "half-hipped": "M2 12 L9 4 L12 3 L15 4 L22 12 Z",
    flat: "M2 12 L2 10 L22 10 L22 12 Z",
    skillion: "M2 12 L2 5 L22 10 L22 12 Z",
    mansard: "M2 12 L5 6 L12 3 L19 6 L22 12 Z",
    pyramidal: "M2 12 L12 2 L22 12 Z",
  };
  return (
    <svg class="setup__roof-icon" viewBox="0 0 24 18" aria-hidden="true">
      <path class="setup__roof-icon-roof" d={paths[shape]} />
      <rect class="setup__roof-icon-wall" x={4} y={12} width={16} height={5} />
    </svg>
  );
}

/** The house from above with the gable ends drawn thick. */
function GableMap({ outline, gables }: { outline: readonly Point[]; gables: SiteFacade[] }) {
  const size = Math.max(4, ...outline.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.25;
  const n = outline.length;
  return (
    <svg
      class="setup__gable-map"
      viewBox={`${String(-size)} ${String(-size)} ${String(size * 2)} ${String(size * 2)}`}
      aria-hidden="true"
    >
      <polygon
        class="setup__sidemap-house"
        points={outline.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")}
      />
      {gables.flatMap((side) =>
        Array.from({ length: side.edges ?? 1 }, (_, i) => {
          const a = outline[(side.index + i) % n];
          const b = outline[(side.index + i + 1) % n];
          return a && b ? (
            <line
              key={`${String(side.index)}-${String(i)}`}
              class="setup__sidemap-side"
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke-width={size / 10}
            />
          ) : null;
        }),
      )}
    </svg>
  );
}

/**
 * Roof shape, where the gables face, and what each floor is (#101): a
 * suggestion from the data that the person confirms or corrects.
 */
export function RoofFloors({
  t,
  language,
  site,
  state,
  onChange,
}: {
  t: Translate;
  language: Language;
  site: Site | undefined;
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
}) {
  const roof = roofOf(state, site);
  const kinds = floorKindsOf(state, roof);
  const gables = gablesOf(state, site, roof);
  const choices = site?.facades ? gableChoices(site.outline, sides(site.facades)) : undefined;
  const roofName = (shape: RoofShape) => t(`roof.${shape}` as MessageKey);
  const kindName = (kind: FloorKind) => t(`floorKind.${kind}` as MessageKey);
  const directions = (list: readonly SiteFacade[]) =>
    list.map((s) => t(`compass.${s.facing}` as MessageKey)).join(t("setup.and"));

  const shareChoices = ["1", "0.75", "0.5", "0.25", "unknown"] as const;
  const shareName = (value: (typeof shareChoices)[number]) =>
    t(`setup.basementShare.${value}` as MessageKey);
  const share = state.basementShare === undefined ? "unknown" : String(state.basementShare);
  return (
    <>
      {state.basement && (
        <ChoiceList
          label={t("setup.basementShareQuestion")}
          name="setup-basement-share"
          summary={shareName(shareChoices.find((c) => c === share) ?? "unknown")}
          choices={shareChoices.map((value) => ({ value, label: shareName(value) }))}
          selected={[share]}
          onChange={([value]) => {
            onChange({
              basementShare: value === undefined || value === "unknown" ? undefined : Number(value),
            });
          }}
        />
      )}
      <ChoiceList
        label={t("setup.roofQuestion")}
        name="setup-roof"
        summary={roofName(roof)}
        choices={ROOF_SHAPES.map((shape) => ({
          value: shape,
          label: (
            <span class="setup__roof-choice">
              <RoofIcon shape={shape} />
              {roofName(shape)}
            </span>
          ),
        }))}
        selected={[roof]}
        onChange={([value]) => {
          const shape = ROOF_SHAPES.find((s) => s === value);
          if (shape) onChange({ roof: shape, gables: undefined, floorKinds: undefined });
        }}
      />

      {hasGables(roof) && choices && site && (
        <fieldset class="setup__choices">
          <legend>{t("setup.gablesQuestion")}</legend>
          {choices.map((pair, i) => {
            const checked = pair.every((s) => gables.includes(s.index));
            return (
              <label key={i} class="setup__choice setup__gable-choice">
                <input
                  type="radio"
                  name="setup-gables"
                  checked={checked}
                  onChange={() => {
                    onChange({ gables: pair.map((s) => s.index) });
                  }}
                />
                <GableMap outline={site.outline} gables={pair} />
                <span>{t("setup.gablesFacing", { directions: directions(pair) })}</span>
              </label>
            );
          })}
        </fieldset>
      )}

      <section class="setup__floors" aria-labelledby="setup-floors-heading">
        <h4 id="setup-floors-heading" class="setup__subheading">
          {t("setup.floorsHeading")}
        </h4>
        <p class="setup__hint">{t("setup.floorsKindHint")}</p>
        {kinds.map((kind, level) => (
          <ChoiceList
            key={level}
            label={t("setup.floorLevel", {
              n: level + 1,
              name: localize(floorName(level), language),
            })}
            name={`setup-floor-${String(level)}`}
            summary={kindName(kind)}
            choices={ABOVE_GROUND.map((k) => ({ value: k, label: kindName(k) }))}
            selected={[kind]}
            onChange={([value]) => {
              const next = ABOVE_GROUND.find((k) => k === value);
              if (!next) return;
              onChange({ floorKinds: kinds.map((k, i) => (i === level ? next : k)) });
            }}
          />
        ))}
      </section>
    </>
  );
}
