import {
  checkResult,
  checkScope,
  fitOuterWalls,
  GERMAN_STATES,
  houseRegion,
  isGermanState,
  NEW_WALL_THICKNESS,
  outerRing,
  smokeAlarmRule,
  localize,
  MOUNTING_HEIGHTS,
  roomOutline,
  type House,
  type PlanCheck,
  type PlanProfile,
  type Point,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { floorsTopDown } from "../components/subviews.ts";
import { roomNames } from "../room-words.ts";
import { findingText } from "../setup/Findings.tsx";
import { HouseReportView } from "./HouseReport.tsx";
import { pieceWhat } from "../pipes/parts.ts";

/** Findings DomusVox can fix by itself. */
export const FIXABLE: ReadonlySet<string> = new Set(["smoke-alarm-missing"]);

/** Half the width of the band drawn around an opening to show it, in metres. */
const OPENING_BAND = 0.15;

/** One finding of the plan check as a plain sentence with its numbers (#752). */
export function checkText(
  t: Translate,
  language: Language,
  house: House,
  check: PlanCheck,
): string {
  if (check.finding) return findingText(t, language, house, check.finding);
  const hint = check.hint;
  const name = roomNames(house, language, t);
  const floor = house.building.floors.find((f) => f.id === check.floorId);
  const metres = (n: number | undefined) =>
    (n ?? 0).toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const id = check.ids[0];
  const opening = (house.apartment.openings ?? []).find((o) => o.id === id);
  const rooms = opening ? opening.roomIds.map((r) => name(r)).join(" – ") : "";
  const piece = (house.apartment.furniture ?? []).find((f) => f.id === id);
  if (check.code === "smoke-alarm-missing")
    // The rooms and the code of the house's state (#780).
    return t(
      smokeAlarmRule(houseRegion(house)) === "habitable"
        ? "check.smoke-alarm-missing.habitable"
        : "check.smoke-alarm-missing",
      {
        floor: floor ? localize(floor.name, language) : check.floorId,
        room: name(id),
        code: buildingCodeName(t, houseRegion(house)),
      },
    );
  if (check.code === "outer-walls-off")
    return t("check.outer-walls-off", {
      floor: floor ? localize(floor.name, language) : check.floorId,
      count: check.ids.length,
    });
  if (piece && check.code === "plot-piece-unreachable")
    return t("check.plot-piece-unreachable", {
      floor: floor ? localize(floor.name, language) : check.floorId,
      piece: pieceWhat(piece, t),
      room: name(piece.roomId),
    });
  if (piece && PIECE_CODES.has(check.code)) {
    // A piece out of place (#801): what it is, its room, the numbers and where they come from.
    const rule = MOUNTING_HEIGHTS[piece.category];
    const ceiling = check.code === "piece-height-unusual" && rule?.usual === "ceiling";
    const source = rule && rule.source !== "usual" ? ` (${rule.source})` : "";
    return t(`check.${check.code}${ceiling ? ".ceiling" : ""}` as MessageKey, {
      floor: floor ? localize(floor.name, language) : check.floorId,
      piece: pieceName(piece, t),
      room: name(piece.roomId),
      value: metres(hint?.value),
      limit: metres(hint?.limit),
      max: metres(hint?.max),
      source,
    });
  }
  if (check.code === "stair-landing-too-small") {
    return t("check.stair-landing-too-small", {
      floor: floor ? localize(floor.name, language) : check.floorId,
      end: t(check.ids[1] === "head" ? "check.stairEnd.head" : "check.stairEnd.foot"),
      value: metres(hint?.value),
      limit: metres(hint?.limit),
    });
  }
  if (check.code.startsWith("route-")) {
    // A line where nothing holds it (#786): the line, the room it runs in, the opening it crosses.
    const route = (house.routes ?? []).find((r) => r.id === id);
    const crossed = (house.apartment.openings ?? []).find((o) => check.ids.includes(o.id));
    return t(`check.${check.code}` as MessageKey, {
      floor: floor ? localize(floor.name, language) : check.floorId,
      line: route ? t(`report.line.${route.kind}` as MessageKey) : "",
      room: name(check.ids[1] ?? ""),
      height: metres(route?.height),
      opening: crossed
        ? t(`check.opening.${crossed.kind}` as MessageKey, {
            rooms: crossed.roomIds.map((r) => name(r)).join(" – "),
          })
        : "",
    });
  }
  if (piece && check.code.startsWith("drain-")) {
    // Fall of the waste water (#753): the device, its room, the way and the numbers.
    const number = (n: number | undefined, digits: number) =>
      (n ?? 0).toLocaleString(language, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
    const percent = check.code === "drain-fall-low";
    return t(`check.${check.code}` as MessageKey, {
      floor: floor ? localize(floor.name, language) : check.floorId,
      piece: pieceWhat(piece, t),
      room: name(piece.roomId),
      length: number(hint?.length, 1),
      way: t(hint?.estimated ? "check.drainEstimated" : "check.drainDrawn"),
      value: percent ? number((hint?.value ?? 0) * 100, 1) : number(hint?.value, 2),
      limit: percent ? number((hint?.limit ?? 0) * 100, 1) : number(hint?.limit, 2),
    });
  }
  return t(`check.${check.code}${hint?.profile ? `.${hint.profile}` : ""}` as MessageKey, {
    floor: floor ? localize(floor.name, language) : check.floorId,
    room: name(id),
    opening: opening ? t(`check.opening.${opening.kind}` as MessageKey, { rooms }) : "",
    // Sockets are counted, not measured (#780).
    value: check.code === "sockets-few" ? String(hint?.value ?? 0) : metres(hint?.value),
    limit: check.code === "sockets-few" ? String(hint?.limit ?? 0) : metres(hint?.limit),
    share: String(Math.round((hint?.value ?? 0) * 100)),
  });
}

/** How sure a finding is, or the profile that asks for it: a word over the finding and on the plan. */
export function levelLabel(t: Translate, check: PlanCheck): string {
  return check.hint?.profile
    ? t(`check.profile.${check.hint.profile}` as MessageKey)
    : t(`check.level.${check.level}` as MessageKey);
}

/** Findings about one piece, named by what it is (#801). */
const PIECE_CODES = new Set([
  "piece-height-unusual",
  "piece-floating",
  "piece-door-blocked",
  "kitchen-front-narrow",
  "piece-before-window",
  "toilet-frame-before-window",
]);

/** Pieces with a word of their own in the plan check; the rest as the pipes name them. */
const PIECE_NAMES = new Set([
  "refrigerator",
  "wardrobe",
  "storage",
  "bookshelf",
  "counter",
  "television",
  "socket",
  "lightSwitch",
  "smokeAlarm",
  "ceilingLamp",
  "pendantLight",
  "radiator",
  "wallbox",
  "gardenSocket",
]);

function pieceName(
  piece: { name?: string; element?: string; category: string },
  t: Translate,
): string {
  if (!piece.name && PIECE_NAMES.has(piece.category))
    return t(`check.piece.${piece.category}` as MessageKey);
  return pieceWhat(piece, t);
}

/** The building code of the state the house lies in, or the state building code in general (#780). */
export function buildingCodeName(t: Translate, region: string | undefined): string {
  return isGermanState(region)
    ? t(`buildingCode.${region}` as MessageKey)
    : t("buildingCode.general");
}

/** Where a finding lies on the plan, in metres: the room's outline or a band around the opening. */
export function checkPlace(house: House, check: PlanCheck): readonly Point[] | undefined {
  const id = check.ids[0];
  const room = house.apartment.rooms.find((r) => r.id === id);
  if (room) return roomOutline(room);
  const piece = (house.apartment.furniture ?? []).find((f) => f.id === id);
  if (piece) return piece.footprint;
  // A stair (#796): a square where one steps on or off.
  const stair = (house.building.stairs ?? []).find((s) => s.id === id);
  if (stair) {
    const at = check.ids[1] === "head" ? stair.head : stair.foot;
    const r = 0.5;
    return [
      { x: at.x - r, y: at.y - r },
      { x: at.x + r, y: at.y - r },
      { x: at.x + r, y: at.y + r },
      { x: at.x - r, y: at.y + r },
    ];
  }
  // A line (#786): the box round it, a little wider.
  const route = (house.routes ?? []).find((r) => r.id === id);
  if (route) {
    const xs = route.points.map((p) => p.x);
    const ys = route.points.map((p) => p.y);
    const [x0, x1, y0, y1] = [
      Math.min(...xs) - OPENING_BAND,
      Math.max(...xs) + OPENING_BAND,
      Math.min(...ys) - OPENING_BAND,
      Math.max(...ys) + OPENING_BAND,
    ];
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
  }
  // An opening, or a wall (#780), as a band along it.
  const o =
    (house.apartment.openings ?? []).find((x) => x.id === id) ??
    (house.apartment.walls ?? []).find((x) => x.id === id);
  if (!o) return undefined;
  const length = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y) || 1;
  const nx = (-(o.end.y - o.start.y) / length) * OPENING_BAND;
  const ny = ((o.end.x - o.start.x) / length) * OPENING_BAND;
  return [
    { x: o.start.x + nx, y: o.start.y + ny },
    { x: o.end.x + nx, y: o.end.y + ny },
    { x: o.end.x - nx, y: o.end.y - ny },
    { x: o.start.x - nx, y: o.start.y - ny },
  ];
}

/**
 * Puts the outer walls of a floor with their outer face on the house outline
 * (#780), as thick as they really are: rooms along them come out as measured
 * inside. Offered on the finding "outer-walls-off".
 */
function OuterWallsFix({
  house,
  floorId,
  t,
  onFit,
}: {
  house: House;
  floorId: string;
  t: Translate;
  onFit: (house: House, said: string) => void;
}) {
  const locked = (house.apartment.walls ?? []).filter((w) => w.locked && w.floorId === floorId);
  const [cm, setCm] = useState(() =>
    String(Math.round((locked[0]?.thickness ?? NEW_WALL_THICKNESS) * 100)),
  );
  const value = Number(cm.replace(",", "."));
  const ok = Number.isFinite(value) && value >= 5 && value <= 150;
  return (
    <form
      class="plancheck__outer"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ok) return;
        const result = fitOuterWalls(house, floorId, outerRing(house, floorId), value / 100);
        onFit(
          result.house,
          result.walls > 0
            ? t("edit.saidOuterWalls", { count: result.walls, thickness: Math.round(value) })
            : t("edit.saidOuterWallsNone"),
        );
      }}
    >
      <label>
        {t("edit.outerWallsThickness")}
        <input
          type="text"
          inputMode="decimal"
          size={4}
          value={cm}
          aria-invalid={!ok}
          onInput={(event) => {
            setCm(event.currentTarget.value);
          }}
        />
      </label>
      <button type="submit" disabled={!ok}>
        {t("edit.outerWallsApply")}
      </button>
    </form>
  );
}

/**
 * The plan check on request (#752): this floor or all, every finding with
 * where it is and what to do, "Meant so" for what is right as it is, and
 * the accepted ones below with "Check again".
 */
export function PlanCheckPanel({
  house,
  language,
  t,
  onShow,
  onAccept,
  onReopen,
  onOverhang,
  onFix,
  onFitOuterWalls,
  onRegion,
  onShowRoom,
  onClose,
  workplace,
  onWorkplace,
}: {
  house: House;
  language: Language;
  t: Translate;
  onShow: (check: PlanCheck) => void;
  onAccept: (check: PlanCheck) => void;
  onReopen: (key: string) => void;
  /** A room sticking out of the house is built out on purpose (an oriel): kept on the room. */
  onOverhang: (roomId: string, overhang: boolean) => void;
  /** Fixes what can be fixed by itself, e.g. puts a smoke alarm in the room (#758). */
  onFix: (check: PlanCheck) => void;
  /** Puts the outer walls of a floor on the house outline (#780). */
  onFitOuterWalls: (house: House, said: string) => void;
  /** Keeps the state the house lies in on its site, for the building code the hints name (#780). */
  onRegion: (region: string | undefined) => void;
  /** Shows a room in the plan, from the house in numbers. */
  onShowRoom: (roomId: string) => void;
  onClose: () => void;
  /** Profile "workplace" (#759): kept by the editor, as the escape routes follow it too. */
  workplace: boolean;
  onWorkplace: (on: boolean) => void;
}) {
  const [floorId, setFloorId] = useState("");
  const [barrierFree, setBarrierFree] = useState(false);
  const [outlets, setOutlets] = useState(false);
  const [view, setView] = useState<"check" | "report">("check");
  const profiles: PlanProfile[] = [
    ...(barrierFree ? (["barrier-free"] as const) : []),
    ...(workplace ? (["workplace"] as const) : []),
    ...(outlets ? (["outlets"] as const) : []),
  ];
  const options = { ...(floorId ? { floorId } : {}), profiles };
  const result = checkResult(house, options);
  const scope = checkScope(house, options);
  const floors = floorsTopDown(house);
  const floorName = (id: string) => {
    const floor = floors.find((f) => f.id === id);
    return floor ? localize(floor.name, language) : id;
  };
  const name = roomNames(house, language, t);
  const builtOut = house.apartment.rooms.filter(
    (r) => r.overhang && (!floorId || r.floorId === floorId),
  );
  return (
    <aside
      class={view === "report" ? "plancheck plancheck--wide" : "plancheck"}
      aria-labelledby="plancheck-title"
    >
      <header class="plancheck__head">
        <h3 id="plancheck-title">{t("check.title")}</h3>
        <button type="button" onClick={onClose}>
          {t("check.close")}
        </button>
      </header>
      {/* Two views of the same house: what to look at, and the house in numbers (#755). */}
      <div class="plancheck__views" role="group" aria-label={t("check.views")}>
        <button
          type="button"
          aria-pressed={view === "check"}
          onClick={() => {
            setView("check");
          }}
        >
          {t("check.viewCheck")}
        </button>
        <button
          type="button"
          aria-pressed={view === "report"}
          onClick={() => {
            setView("report");
          }}
        >
          {t("check.viewReport")}
        </button>
      </div>
      {view === "report" ? (
        <HouseReportView house={house} language={language} t={t} onShow={onShowRoom} />
      ) : (
        <>
          <div class="plancheck__scope">
            <label>
              {t("check.floor")}{" "}
              <select
                value={floorId}
                onChange={(event) => {
                  setFloorId(event.currentTarget.value);
                }}
              >
                <option value="">{t("check.allFloors")}</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {localize(f.name, language)}
                  </option>
                ))}
              </select>
            </label>
            {house.building.site && (
              <label>
                {t("check.region")}{" "}
                <select
                  value={houseRegion(house) ?? ""}
                  onChange={(event) => {
                    onRegion(event.currentTarget.value || undefined);
                  }}
                >
                  <option value="">{t("check.regionUnknown")}</option>
                  {GERMAN_STATES.map((code) => (
                    <option key={code} value={code}>
                      {t(`region.${code}` as MessageKey)}
                    </option>
                  ))}
                  {houseRegion(house) !== undefined && !isGermanState(houseRegion(house)) && (
                    <option value={houseRegion(house)}>{houseRegion(house)}</option>
                  )}
                </select>
              </label>
            )}
            <label class="form-choice">
              <input
                type="checkbox"
                checked={barrierFree}
                onChange={(event) => {
                  setBarrierFree(event.currentTarget.checked);
                }}
              />
              {t("check.barrierFree")}
            </label>
            <label class="form-choice">
              <input
                type="checkbox"
                checked={workplace}
                onChange={(event) => {
                  onWorkplace(event.currentTarget.checked);
                }}
              />
              {t("check.workplace")}
            </label>
            <label class="form-choice">
              <input
                type="checkbox"
                checked={outlets}
                onChange={(event) => {
                  setOutlets(event.currentTarget.checked);
                }}
              />
              {t("check.outlets")}
            </label>
          </div>
          <p class="plancheck__summary" role="status">
            {result.open.length === 0
              ? t("check.none")
              : t("check.count", { count: result.open.length })}
          </p>
          {/* What was looked at (#780): open when there is nothing to do, so "all fine" says on what. */}
          <details class="plancheck__covered" open={result.open.length === 0}>
            <summary>{t("check.scopeTitle")}</summary>
            <ul>
              <li>{t("check.scope.rooms", { count: scope.rooms })}</li>
              <li>{t("check.scope.openings", { count: scope.openings })}</li>
              <li>{t("check.scope.hallways", { count: scope.hallways })}</li>
              <li>
                {t(
                  smokeAlarmRule(houseRegion(house)) === "habitable"
                    ? "check.scope.habitable"
                    : "check.scope.sleeping",
                  { count: scope.sleeping },
                )}
              </li>
              <li>
                {scope.heated !== undefined
                  ? t("check.scope.heated", { count: scope.heated })
                  : t("check.scope.heatingUnknown")}
              </li>
              {scope.lines > 0 && <li>{t("check.scope.lines", { count: scope.lines })}</li>}
              {barrierFree && <li>{t("check.scope.barrierFree")}</li>}
              {workplace && <li>{t("check.scope.workplace")}</li>}
              {scope.sockets !== undefined && (
                <li>
                  {t("check.scope.sockets", {
                    count: scope.sockets,
                    drawn: String(scope.socketsDrawn),
                  })}
                </li>
              )}
            </ul>
          </details>
          {scope.untyped.length > 0 && (
            <p class="plancheck__untyped">
              {t("check.scope.untyped", {
                count: scope.untyped.length,
                rooms: scope.untyped.map((id) => name(id)).join(", "),
              })}
            </p>
          )}
          {result.open.length > 0 && (
            <ul class="plancheck__list">
              {result.open.map((check) => {
                const roomId = check.code === "room-outside" ? check.ids[0] : undefined;
                return (
                  <li key={check.key} class={`plancheck__item plancheck__item--${check.level}`}>
                    <span class="plancheck__level">
                      {levelLabel(t, check)} · {floorName(check.floorId)}
                    </span>
                    <span class="plancheck__text">{checkText(t, language, house, check)}</span>
                    {check.code === "outer-walls-off" && (
                      <OuterWallsFix
                        house={house}
                        floorId={check.floorId}
                        t={t}
                        onFit={onFitOuterWalls}
                      />
                    )}
                    <span class="openplan__finding-actions">
                      {check.ids.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onShow(check);
                          }}
                        >
                          {t("edit.openPlanShow")}
                        </button>
                      )}
                      {FIXABLE.has(check.code) && (
                        <button
                          type="button"
                          onClick={() => {
                            onFix(check);
                          }}
                        >
                          {t(`check.fix.${check.code}` as MessageKey)}
                        </button>
                      )}
                      {check.level !== "error" && (
                        <button
                          type="button"
                          onClick={() => {
                            if (roomId) onOverhang(roomId, true);
                            else onAccept(check);
                          }}
                        >
                          {t("check.accept")}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {(result.accepted.length > 0 || builtOut.length > 0) && (
            <section class="plancheck__accepted" aria-labelledby="plancheck-accepted">
              <h4 id="plancheck-accepted">{t("check.accepted")}</h4>
              <ul class="plancheck__list">
                {result.accepted.map((check) => (
                  <li key={check.key} class="plancheck__item">
                    <span class="plancheck__level">{floorName(check.floorId)}</span>
                    <span class="plancheck__text">{checkText(t, language, house, check)}</span>
                    <span class="openplan__finding-actions">
                      <button
                        type="button"
                        onClick={() => {
                          onReopen(check.key);
                        }}
                      >
                        {t("check.again")}
                      </button>
                    </span>
                  </li>
                ))}
                {builtOut.map((room) => (
                  <li key={room.id} class="plancheck__item">
                    <span class="plancheck__level">{floorName(room.floorId)}</span>
                    <span class="plancheck__text">
                      {t("check.builtOut", { room: name(room.id) })}
                    </span>
                    <span class="openplan__finding-actions">
                      <button
                        type="button"
                        onClick={() => {
                          onOverhang(room.id, false);
                        }}
                      >
                        {t("check.again")}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </aside>
  );
}
