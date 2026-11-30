#!/usr/bin/env node
// Translation check (feature F26): every language must have the same keys,
// plural forms and placeholders as English. German must always be complete.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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

if (problems > 0) {
  console.error(`\n${problems} translation problem(s). English (en.json) is the source.`);
  process.exit(1);
}
console.log("All translations complete.");
