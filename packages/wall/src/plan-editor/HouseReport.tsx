import { houseReport, localize, type House, type RoomReport, type RouteKind } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { floorsTopDown } from "../components/subviews.ts";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { roomNames } from "../room-words.ts";

/**
 * The house in numbers (#755): areas, wall areas, line lengths and outlets,
 * per house and per floor, each room with "Show" to find it in the plan.
 */
export function HouseReportView({
  house,
  language,
  t,
  onShow,
}: {
  house: House;
  language: Language;
  t: Translate;
  onShow: (roomId: string) => void;
}) {
  const report = houseReport(house);
  const m2 = (n: number) =>
    `${n.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²`;
  const metres = (n: number) =>
    `${n.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m`;
  const floors = floorsTopDown(house);
  const lines = Object.entries(report.lines) as [RouteKind, number][];
  if (report.floors.length === 0) return <p class="plancheck__summary">{t("report.empty")}</p>;
  return (
    <div class="housereport">
      <dl class="housereport__totals">
        <dt>{t("report.area")}</dt>
        <dd>{m2(report.area)}</dd>
        <dt>{t("report.livingArea")}</dt>
        <dd>
          {m2(report.livingArea)}
          <span class="form-hint">{t("report.livingAreaHint")}</span>
        </dd>
        <dt>{t("report.outlets")}</dt>
        <dd>
          {t("report.outletCounts", {
            sockets: report.outlets.sockets,
            network: report.outlets.network,
            switches: report.outlets.switches,
          })}
        </dd>
        {lines.length > 0 && (
          <>
            <dt>{t("report.lines")}</dt>
            <dd>
              {lines
                .map(
                  ([kind, length]) => `${t(`report.line.${kind}` as MessageKey)} ${metres(length)}`,
                )
                .join(" · ")}
            </dd>
          </>
        )}
      </dl>
      {report.floors.map((floor) => {
        const f = floors.find((x) => x.id === floor.floorId);
        return (
          <details key={floor.floorId} class="housereport__floor" open>
            <summary>
              {f ? localize(f.name, language) : floor.floorId} · {m2(floor.area)}
            </summary>
            <RoomTable
              rooms={floor.rooms}
              house={house}
              language={language}
              t={t}
              m2={m2}
              // Without any socket drawn yet, "0 of 5" in every room would only alarm.
              compare={report.outlets.sockets > 0}
              onShow={onShow}
            />
          </details>
        );
      })}
    </div>
  );
}

function RoomTable({
  rooms,
  house,
  language,
  t,
  m2,
  compare,
  onShow,
}: {
  rooms: readonly RoomReport[];
  compare: boolean;
  house: House;
  language: Language;
  t: Translate;
  m2: (n: number) => string;
  onShow: (roomId: string) => void;
}) {
  const name = roomNames(house, language, t);
  const sort = useTableSort<RoomReport>({
    room: (r) => name(r.roomId),
    area: (r) => r.area,
    wall: (r) => r.wallArea,
    sockets: (r) => r.sockets,
    network: (r) => r.network,
    switches: (r) => r.switches,
  });
  return (
    <table class="housereport__table">
      <thead>
        <tr>
          <SortHeader sort={sort} column="room" t={t}>
            {t("report.room")}
          </SortHeader>
          <SortHeader sort={sort} column="area" t={t}>
            {t("report.floorArea")}
          </SortHeader>
          <SortHeader sort={sort} column="wall" t={t}>
            {t("report.wallArea")}
          </SortHeader>
          <SortHeader sort={sort} column="sockets" t={t}>
            {t("report.sockets")}
          </SortHeader>
          <SortHeader sort={sort} column="network" t={t}>
            {t("report.network")}
          </SortHeader>
          <SortHeader sort={sort} column="switches" t={t}>
            {t("report.switches")}
          </SortHeader>
          <th scope="col">
            <span class="visually-hidden">{t("report.actions")}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {sort.apply(rooms).map((r) => {
          const few =
            compare &&
            r.socketsWanted !== undefined &&
            r.sockets > 0 &&
            r.sockets < r.socketsWanted;
          return (
            <tr key={r.roomId}>
              <th scope="row">{name(r.roomId)}</th>
              <td>{m2(r.area)}</td>
              <td>{m2(r.wallArea)}</td>
              <td>
                {compare && r.socketsWanted !== undefined
                  ? t("report.socketsOf", { count: r.sockets, wanted: r.socketsWanted })
                  : String(r.sockets)}
                {few && <span class="housereport__few"> {t("report.fewer")}</span>}
              </td>
              <td>{r.network}</td>
              <td>{r.switches}</td>
              <td>
                <button
                  type="button"
                  aria-label={t("report.showRoom", { room: name(r.roomId) })}
                  onClick={() => {
                    onShow(r.roomId);
                  }}
                >
                  {t("edit.openPlanShow")}
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
