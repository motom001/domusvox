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
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { partText } from "./CircuitsPanel.tsx";
import { feedParts } from "./parts.ts";
import { kindName, moduleText, ratingText } from "./texts.ts";

const ROW = 30;
const STEP = 32;
const BOX = 22;

interface Row {
  readonly depth: number;
  readonly module?: BoardModule;
  readonly circuit?: Circuit;
  /** Row index of the part above it in the tree, for the line. */
  readonly parent?: number;
}

function rowsOf(tree: readonly LineNode[]): Row[] {
  const rows: Row[] = [];
  const walk = (node: LineNode, depth: number, parent?: number) => {
    const at = rows.length;
    rows.push({ depth, module: node.module, ...(parent !== undefined && { parent }) });
    for (const c of node.circuits) rows.push({ depth: depth + 1, circuit: c, parent: at });
    for (const child of node.children) walk(child, depth + 1, at);
  };
  for (const node of tree) walk(node, 1, -1);
  return rows;
}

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
 * was entered: a single-line diagram (feed → RCDs → breakers → circuits),
 * the cable list and the parts list. The drawing has a list in words next
 * to it for screen readers; all three print with the labels.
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
  const rows = rowsOf(tree);
  const circuits = rows.flatMap((r) => (r.circuit ? [r.circuit] : []));
  const height = (rows.length + 1) * ROW;
  const maxDepth = Math.max(...rows.map((r) => r.depth));
  const width = 40 + maxDepth * STEP + 420;
  const x = (depth: number) => 12 + depth * STEP;
  const y = (index: number) => (index + 1) * ROW + ROW / 2;
  const name = localize(board.name, language);

  const words = (nodes: readonly LineNode[]) => (
    <ul>
      {nodes.map((n) => (
        <li key={n.module.id}>
          {moduleText(house, n.module, t, language)}
          {(n.circuits.length > 0 || n.children.length > 0) && (
            <ul>
              {n.circuits.map((c) => (
                <li key={c.id}>
                  {[localize(c.name, language), c.cable ? cableText(c.cable, language) : ""]
                    .filter(Boolean)
                    .join(", ")}
                </li>
              ))}
              {n.children.length > 0 && <li>{words(n.children)}</li>}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );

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

      <h3>{t("fuse.docs.diagram")}</h3>
      <svg
        class="fuse-box__line"
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        width={width}
        height={height}
        aria-hidden="true"
      >
        <text x={4} y={ROW - 8} class="fuse-box__line-feed">
          {t("fuse.docs.feed", { name })}
        </text>
        <line x1={x(0) + BOX / 2} y1={ROW - 4} x2={x(0) + BOX / 2} y2={y(rows.length - 1)} />
        {rows.map((r, i) => {
          const from = r.parent === undefined || r.parent < 0 ? undefined : r.parent;
          const px = x(r.depth - 1) + BOX / 2;
          const top = from === undefined ? ROW - 4 : y(from) + BOX / 2;
          const label = r.module
            ? moduleText(house, r.module, t, language)
            : [
                localize(r.circuit?.name ?? "", language),
                r.circuit?.cable ? cableText(r.circuit.cable, language) : "",
              ]
                .filter(Boolean)
                .join(" · ");
          return (
            <g key={r.module?.id ?? r.circuit?.id}>
              <polyline
                points={`${String(px)},${String(top)} ${String(px)},${String(y(i))} ${String(x(r.depth))},${String(y(i))}`}
              />
              {r.module ? (
                <>
                  <rect x={x(r.depth)} y={y(i) - BOX / 2} width={BOX} height={BOX} rx={2} />
                  <text x={x(r.depth) + BOX / 2} y={y(i) + 4} class="fuse-box__line-short">
                    {t(`fuse.short.${r.module.kind}` as MessageKey)}
                  </text>
                </>
              ) : (
                <circle cx={x(r.depth) + 4} cy={y(i)} r={4} />
              )}
              <text x={x(r.depth) + BOX + 8} y={y(i) + 4}>
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      <div class="visually-hidden">
        <p>{t("fuse.docs.feed", { name })}</p>
        {words(tree)}
      </div>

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
