#!/usr/bin/env node
// Compares the screenshots of the persona journeys (packages/wall/journeys) with
// those of main and writes what a reviewer needs (docs/guides/journeys.md):
//   <out>/comment.md   the pull request comment: what changed, before and after
//   <out>/index.html   every screen of every journey, for the artifact
//   <out>/diff/…       a picture of each change, the changed pixels in red
// Usage:
//   node scripts/journeys-report.mjs --current <dir> [--baseline <dir>] --out <dir>
//     [--current-url <url>] [--baseline-url <url>] [--title <text>] [--details <url>]
// The URLs are where the folders can be seen on the web (for images in the comment);
// without them, the comment names the files only.
// Paths come from the command line of the workflow and from the journeys themselves.
/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const { values: args } = parseArgs({
  options: {
    current: { type: "string" },
    baseline: { type: "string" },
    out: { type: "string" },
    "current-url": { type: "string", default: "" },
    "baseline-url": { type: "string", default: "" },
    title: { type: "string", default: "Persona journeys" },
    details: { type: "string", default: "" },
  },
});
if (!args.current || !args.out) {
  console.error("Usage: journeys-report.mjs --current <dir> [--baseline <dir>] --out <dir>");
  process.exit(2);
}

/** Share of pixels that may differ before a screen counts as changed (anti-aliasing noise). */
const CHANGED_SHARE = 0.001;

/** One journey.json per folder, sorted by persona and id. */
function readJourneys(dir) {
  if (!dir || !existsSync(dir)) return new Map();
  const found = new Map();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name, "journey.json");
    if (entry.isDirectory() && existsSync(file)) {
      found.set(entry.name, JSON.parse(readFileSync(file, "utf8")));
    }
  }
  return new Map([...found].sort(([a], [b]) => a.localeCompare(b)));
}

function readPng(path) {
  return PNG.sync.read(readFileSync(path));
}

/** Compares two screenshots; a different size counts as changed without a diff picture. */
function compare(beforePath, afterPath, diffPath) {
  const before = readPng(beforePath);
  const after = readPng(afterPath);
  if (before.width !== after.width || before.height !== after.height) {
    return { changed: true, share: 1, sizeChanged: true };
  }
  const diff = new PNG({ width: after.width, height: after.height });
  const pixels = pixelmatch(before.data, after.data, diff.data, after.width, after.height, {
    threshold: 0.1,
    alpha: 0.3,
  });
  const share = pixels / (after.width * after.height);
  const changed = share > CHANGED_SHARE;
  if (changed) writeFileSync(diffPath, PNG.sync.write(diff));
  return { changed, share, sizeChanged: false };
}

const current = readJourneys(args.current);
const baseline = readJourneys(args.baseline);
mkdirSync(join(args.out, "diff"), { recursive: true });

const rows = [];
for (const [id, journey] of current) {
  const before = baseline.get(id);
  journey.shots.forEach((shot, index) => {
    const old = before?.shots[index];
    const row = { id, journey, shot, index, old, state: "new" };
    if (old && existsSync(join(args.baseline, old.file))) {
      const diffFile = `diff/${shot.file}`;
      mkdirSync(join(args.out, "diff", id), { recursive: true });
      const result = compare(
        join(args.baseline, old.file),
        join(args.current, shot.file),
        join(args.out, diffFile),
      );
      row.state = result.changed ? "changed" : "same";
      row.share = result.share;
      row.sizeChanged = result.sizeChanged;
      row.diffFile = result.changed && !result.sizeChanged ? diffFile : undefined;
    }
    rows.push(row);
  });
}
const gone = [...baseline.keys()].filter((id) => !current.has(id));
const failed = [...current.values()].filter((j) => j.failed);
const changed = rows.filter((r) => r.state === "changed");
const added = rows.filter((r) => r.state === "new");

const img = (base, file, alt, width = 420) =>
  base ? `<img src="${base}/${file}" alt="${escape(alt)}" width="${width}">` : `\`${file}\``;

function escape(text) {
  return String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

// --- The pull request comment ---
const md = [`### ${args.title}`, ""];
const total = rows.length;
const summary = [
  `${total} screens in ${current.size} journeys`,
  baseline.size ? `${changed.length} changed` : "no screens of main to compare with yet",
  added.length && baseline.size ? `${added.length} new` : "",
  failed.length ? `**${failed.length} journeys stopped**` : "",
].filter(Boolean);
md.push(summary.join(" · "), "");

for (const journey of failed) {
  md.push(
    `> [!WARNING]`,
    `> **${journey.persona}: ${journey.title}** — ${escape(journey.failed)}`,
    "",
  );
}

if (changed.length) {
  md.push("#### Changed", "", "| Before (main) | After (this change) |", "| --- | --- |");
  for (const row of changed) {
    const label = `${row.journey.persona}: ${row.shot.caption}`;
    md.push(
      `| **${escape(label)}**<br>${img(args["baseline-url"], row.old.file, `Before: ${label}`)} | ` +
        `${(row.share * 100).toFixed(1)} % of the screen${row.sizeChanged ? ", new size" : ""}<br>` +
        `${img(args["current-url"], row.shot.file, `After: ${label}`)} |`,
    );
  }
  md.push("");
}

if (added.length && baseline.size) {
  md.push("#### New screens", "");
  for (const row of added) {
    const label = `${row.journey.persona}: ${row.shot.caption}`;
    md.push(`**${escape(label)}**`, "", img(args["current-url"], row.shot.file, label), "");
  }
}
if (gone.length) md.push(`Journeys no longer run: ${gone.join(", ")}`, "");

md.push("<details><summary>All journeys, step by step</summary>", "");
for (const journey of current.values()) {
  md.push(`#### ${escape(journey.persona)}: ${escape(journey.title)}`, "");
  md.push(
    journey.shots
      .map(
        (s, i) =>
          `${i + 1}. ${escape(s.caption)}<br>${img(args["current-url"], s.file, s.caption, 300)}`,
      )
      .join("\n"),
    "",
  );
  if (journey.failed) md.push(`**Stopped:** ${escape(journey.failed)}`, "");
}
md.push("</details>", "");
if (args.details) md.push(`All screens in full size: [run of this check](${args.details})`, "");
writeFileSync(join(args.out, "comment.md"), `${md.join("\n")}\n`);

// --- A page with every screen, for the artifact (opens without a server) ---
const html = [
  "<!DOCTYPE html>",
  '<html lang="en"><meta charset="utf-8"><title>DomusVox persona journeys</title>',
  "<style>body{font:16px system-ui,sans-serif;margin:2rem;background:#eef1f5;color:#1b2430}",
  "figure{display:inline-block;margin:0 1rem 1.5rem 0;vertical-align:top;max-width:440px}",
  "img{max-width:100%;border:1px solid #c5ccd6;background:#fff}.changed{outline:4px solid #c0392b}",
  ".failed{color:#a02a1e;font-weight:600}</style>",
  `<h1>${escape(args.title)}</h1><p>${escape(summary.join(" · ").replaceAll("**", ""))}</p>`,
];
for (const [id, journey] of current) {
  html.push(`<h2 id="${escape(id)}">${escape(journey.persona)}: ${escape(journey.title)}</h2>`);
  if (journey.failed) html.push(`<p class="failed">Stopped: ${escape(journey.failed)}</p>`);
  for (const row of rows.filter((r) => r.id === id)) {
    const cls = row.state === "changed" ? ' class="changed"' : "";
    html.push(
      `<figure><img${cls} src="screens/${escape(row.shot.file)}" alt="${escape(row.shot.caption)}">`,
      `<figcaption>${row.index + 1}. ${escape(row.shot.caption)}${
        row.state === "changed" ? ` — changed (${(row.share * 100).toFixed(1)} %)` : ""
      }${row.diffFile ? ` · <a href="${escape(row.diffFile)}">what changed</a>` : ""}</figcaption></figure>`,
    );
  }
}
writeFileSync(join(args.out, "index.html"), `${html.join("\n")}\n`);

console.log(summary.join(" · ").replaceAll("**", ""));
for (const journey of failed) console.log(`✗ ${journey.id}: ${journey.failed}`);
