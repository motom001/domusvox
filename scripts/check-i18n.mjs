#!/usr/bin/env node
// Translation check (feature F26):
// 1. Every language must have the same keys, plural forms and placeholders as
//    English. German must always be complete.
// 2. No hard-coded UI text in the Hallway View: visible JSX text and texts in
//    aria-label, title, alt and placeholder must come from the message files.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

// The paths below are fixed inside the repository, not user input.
/* eslint-disable security/detect-non-literal-fs-filename */
const dir = new URL("../packages/wall/src/i18n/", import.meta.url).pathname;
const load = (file) => JSON.parse(readFileSync(join(dir, file), "utf8"));
const source = load("en.json");
const placeholders = (text) =>
  [...text.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1])
    .sort()
    .join(",");

let problems = 0;
const report = (message) => {
  problems += 1;
  console.error(`✗ ${message}`);
};

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "en.json")) {
  const target = load(file);
  for (const [key, value] of Object.entries(source)) {
    const translated = target[key];
    if (translated === undefined) {
      report(`${file}: missing "${key}"`);
      continue;
    }
    if (typeof value !== typeof translated) {
      report(`${file}: "${key}" must be a ${typeof value === "string" ? "text" : "plural object"}`);
      continue;
    }
    const pairs =
      typeof value === "string"
        ? [[value, translated]]
        : Object.keys(value).map((form) => [value[form], translated[form] ?? value.other]);
    if (typeof value === "object") {
      for (const form of ["one", "other"]) {
        if (typeof translated[form] !== "string")
          report(`${file}: "${key}" needs the plural form "${form}"`);
      }
    }
    for (const [en, other] of pairs) {
      if (typeof other === "string" && other.trim() === "") report(`${file}: "${key}" is empty`);
      if (typeof other === "string" && placeholders(en) !== placeholders(other)) {
        report(`${file}: "${key}" must use the placeholders {${placeholders(en)}}`);
      }
    }
  }
  for (const key of Object.keys(target)) {
    if (!(key in source)) report(`${file}: "${key}" is not in en.json`);
  }
  console.log(`${file}: checked ${Object.keys(source).length} texts`);
}

// --- One word for one thing (docs/guides/glossary.md) ---
// German texts say "Geschoss", never "Etage" or "Stockwerk", and "Einrichtung",
// never "Objekt" for things in a room.
const AVOID_DE = [
  [/\b(Etage|Etagen|Stockwerk|Stockwerke|Stockwerks)\b/u, "Geschoss"],
  [/\b(Objekt|Objekte|Objekten)\b/u, "Einrichtung"],
];
const german = load("de.json");
for (const [key, value] of Object.entries(german)) {
  for (const text of typeof value === "string" ? [value] : Object.values(value)) {
    for (const [pattern, instead] of AVOID_DE) {
      const found = text.match(pattern);
      if (found)
        report(
          `de.json: "${key}" says "${found[0]}". Say "${instead}" (see docs/guides/glossary.de.md).`,
        );
    }
  }
}

// --- Hard-coded UI text ---
// Names and symbols that are the same in every language.
const ALLOWED_TEXT = new Set(["DomusVox", "Apache-2.0", "·"]);
const TEXT_ATTRIBUTES = new Set(["aria-label", "title", "alt", "placeholder", "aria-description"]);
const repo = new URL("..", import.meta.url).pathname;
const srcDir = new URL("../packages/wall/src/", import.meta.url).pathname;
const sourceFiles = (folder) =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
const isText = (text) =>
  /\p{L}/u.test(text) &&
  !text
    .split(/[\s·]+/)
    .filter(Boolean)
    .every((word) => ALLOWED_TEXT.has(word));

let tsxFiles = 0;
for (const file of sourceFiles(srcDir)) {
  tsxFiles += 1;
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const where = (node) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    return `${relative(repo, file)}:${line + 1}`;
  };
  const visit = (node) => {
    if (ts.isJsxText(node) && isText(node.text)) {
      report(`${where(node)}: hard-coded text "${node.text.trim()}". Use t("…") from i18n.`);
    }
    if (
      ts.isJsxAttribute(node) &&
      TEXT_ATTRIBUTES.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      isText(node.initializer.text)
    ) {
      report(
        `${where(node)}: hard-coded ${node.name.getText(source)}="${node.initializer.text}". Use t("…") from i18n.`,
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
console.log(`Hallway View: checked ${tsxFiles} components for hard-coded text`);

if (problems > 0) {
  console.error(`\n${problems} translation problem(s). English (en.json) is the source.`);
  process.exit(1);
}
console.log("All translations complete.");
