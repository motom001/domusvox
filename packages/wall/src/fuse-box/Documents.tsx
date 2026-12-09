import {
  cableText,
  electricalOf,
  localize,
  modulesOn,
  singleLine,
  type BoardModule,
  type Circuit,
  type DistributionBoard,
  type House,
  type LineNode,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { partText } from "./CircuitsPanel.tsx";
import { feedParts } from "./parts.ts";
import { kindName, moduleText, ratingText } from "./texts.ts";

/** What the circuit feeds, in the words of the plan. */
function feedsOf(house: House, circuit: Circuit, language: Language, t: Translate): string {
  const parts = feedParts(house, language);
  return circuit.feeds
    .flatMap((id) => {
      const part = parts.find((p) => p.id === id);
      return part ? [partText(part, t)] : [];
    })
    .join(", ");
}

/**
 * The documents of a board for the electrician (#568), drawn only from what
 * was entered: the cable list and the parts list. The single-line diagram
 * stands above them (SingleLineDiagram, #658); all print with the labels.
 */
export function Documents({
  house,
  board,
  language,
  t,
}: {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
}) {
  const holder = (c: Circuit) => electricalOf(house).modules.find((m) => m.id === c.protectedBy);
  const cableSort = useTableSort<Circuit>({
    label: (c) => {
      const b = holder(c);
      return b ? moduleText(house, b, t, language, { labelOnly: true }) : undefined;
    },
    circuit: (c) => localize(c.name, language),
    cable: (c) => (c.cable ? cableText(c.cable, language) : undefined),
  });
  const partSort = useTableSort<{ kind: BoardModule["kind"]; rating: string; count: number }>({
    count: (p) => p.count,
    kind: (p) => kindName(p.kind, t),
    rating: (p) => p.rating,
  });
  const tree = singleLine(house, board.id);
  if (tree.length === 0) return null;
  const circuits = tree.flatMap(function all(n: LineNode): Circuit[] {
    return [...n.circuits, ...n.children.flatMap(all)];
  });

  // The parts list: equal parts counted together, as an electrician orders them.
  const parts = new Map<string, { kind: BoardModule["kind"]; rating: string; count: number }>();
  for (const m of modulesOn(house, board.id)) {
    if (m.kind === "blank") continue;
    const rating = ratingText(m);
    const key = `${m.kind}|${rating}`;
    const had = parts.get(key);
    parts.set(key, { kind: m.kind, rating, count: (had?.count ?? 0) + 1 });
  }

  return (
    <section class="fuse-box__documents" aria-labelledby="fuse-documents">
      <h2 id="fuse-documents">{t("fuse.docs.title")}</h2>
      <p class="note fuse-box__documents-hint">{t("fuse.docs.intro")}</p>

      {circuits.length > 0 && (
        <>
          <h3 id="fuse-cables">{t("fuse.docs.cables")}</h3>
          <table aria-labelledby="fuse-cables">
            <thead>
              <tr>
                <SortHeader sort={cableSort} column="label" t={t}>
                  {t("fuse.label")}
                </SortHeader>
                <SortHeader sort={cableSort} column="circuit" t={t}>
                  {t("fuse.docs.circuit")}
                </SortHeader>
                <SortHeader sort={cableSort} column="cable" t={t}>
                  {t("fuse.cable")}
                </SortHeader>
                <th scope="col">{t("fuse.feeds")}</th>
              </tr>
            </thead>
            <tbody>
              {cableSort.apply(circuits).map((c) => {
                const b = holder(c);
                return (
                  <tr key={c.id}>
                    <td>{b ? moduleText(house, b, t, language, { labelOnly: true }) : ""}</td>
                    <td>{localize(c.name, language)}</td>
                    <td>{c.cable ? cableText(c.cable, language) : t("fuse.docs.unknown")}</td>
                    <td>{feedsOf(house, c, language, t)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}

      <h3 id="fuse-parts">{t("fuse.docs.parts")}</h3>
      <table aria-labelledby="fuse-parts">
        <thead>
          <tr>
            <SortHeader sort={partSort} column="count" t={t}>
              {t("fuse.docs.count")}
            </SortHeader>
            <SortHeader sort={partSort} column="kind" t={t}>
              {t("fuse.kind")}
            </SortHeader>
            <SortHeader sort={partSort} column="rating" t={t}>
              {t("fuse.rating")}
            </SortHeader>
          </tr>
        </thead>
        <tbody>
          {partSort.apply([...parts.values()]).map((p) => (
            <tr key={`${p.kind}|${p.rating}`}>
              <td>{p.count}</td>
              <td>{kindName(p.kind, t)}</td>
              <td>{p.rating}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
