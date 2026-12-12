#!/usr/bin/env node
// Genera tokens.css desde tokens.json y verifica los contrastes WCAG declarados.
// Uso: node tools/build-tokens.mjs [--check]   (--check: no escribe, solo verifica)
// Sale con código 1 si algún par no alcanza el mínimo.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = JSON.parse(readFileSync(join(root, "tokens.json"), "utf8"));

const resolve = (value) => {
  const m = /^\{([\w-]+)\.([\w-]+)\}$/.exec(value);
  if (!m) return value;
  const v = tokens.primitive[m[1]]?.[m[2]];
  if (!v) throw new Error(`Referencia rota: ${value}`);
  return v;
};

// --- CSS ---------------------------------------------------------------
const lines = ["/* GENERADO desde tokens.json por tools/build-tokens.mjs: no editar a mano. */", ":root {"];
for (const [k, v] of Object.entries(tokens.semantic.color)) lines.push(`  --color-${k}: ${resolve(v)};`);
for (const [k, v] of Object.entries(tokens.semantic.syntax)) lines.push(`  --syntax-${k}: ${resolve(v)};`);
for (const [k, v] of Object.entries(tokens.typography)) lines.push(`  --${k}: ${v};`);
for (const [k, v] of Object.entries(tokens.space)) lines.push(`  --space-${k}: ${v};`);
for (const [k, v] of Object.entries(tokens.size)) lines.push(`  --size-${k}: ${v};`);
for (const [k, v] of Object.entries(tokens.radius)) lines.push(`  --radius-${k}: ${v};`);
for (const [k, v] of Object.entries(tokens.elevation)) lines.push(`  --elevation-${k}: ${v};`);
for (const [k, v] of Object.entries(tokens.motion)) lines.push(`  --motion-${k}: ${v};`);
lines.push("}", "");
lines.push("@media (prefers-reduced-motion: reduce) {", "  :root {");
for (const k of Object.keys(tokens.motion).filter((k) => k.startsWith("duration-"))) lines.push(`    --motion-${k}: 0ms;`);
lines.push("  }", "}", "");

// --- Contraste ---------------------------------------------------------
const lookup = (name) => {
  const [group, key] = name.includes(".") ? name.split(".") : ["color", name];
  const v = tokens.semantic[group]?.[key];
  if (!v) throw new Error(`Token desconocido: ${name}`);
  return resolve(v);
};
const lum = (hex) => {
  const c = hex.replace("#", "").match(/../g).map((h) => parseInt(h, 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

let failures = 0;
const report = [];
for (const check of tokens.contrastChecks) {
  for (const bg of check.bg) {
    const r = ratio(lookup(check.fg), lookup(bg));
    const ok = r >= check.min;
    if (!ok) failures++;
    report.push(`${ok ? "ok  " : "FALLA"}  ${r.toFixed(2).padStart(5)}:1  (mín ${check.min})  ${check.fg} sobre ${bg}  [${check.role}]`);
  }
}
console.log(report.join("\n"));
console.log(`\n${report.length - failures}/${report.length} pares cumplen.`);

if (!process.argv.includes("--check")) {
  writeFileSync(join(root, "tokens.css"), lines.join("\n"));
  console.log("tokens.css escrito.");
}
process.exit(failures ? 1 : 0);
