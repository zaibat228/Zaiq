// Sanity checks for config/presets.json, config/targets.json, config/service-domains.json,
// config/dns-bypass.json, runtime/lists/* and remote/manifest.json.
// Run: node tools/validate-config.mjs
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const presets = JSON.parse(readFileSync("config/presets.json", "utf8"));
const targets = JSON.parse(readFileSync("config/targets.json", "utf8"));
const serviceDomains = JSON.parse(readFileSync("config/service-domains.json", "utf8"));
const dnsBypass = JSON.parse(readFileSync("config/dns-bypass.json", "utf8"));

const problems = [];
const seen = new Set();

for (const preset of presets.presets) {
  if (seen.has(preset.id)) problems.push(`duplicate preset id: ${preset.id}`);
  seen.add(preset.id);
  if (preset.args.length === 0) problems.push(`${preset.id}: no args`);
  if (preset.profiles.length === 0) problems.push(`${preset.id}: no profiles`);
  if (preset.args.some((arg) => arg.includes('"'))) problems.push(`${preset.id}: stray quote`);
  if (preset.args.some((arg) => arg.trim() === "")) problems.push(`${preset.id}: empty arg`);
  if (preset.args.some((arg) => arg === "--new")) problems.push(`${preset.id}: --new leaked`);
  for (const profile of preset.profiles) {
    if (profile.args[0] !== `--name=${profile.name}`) {
      problems.push(`${preset.id}/${profile.name}: bad start`);
    }
  }
  for (const template of preset.templates) {
    if (template.args[0] !== `--template=${template.name}`) {
      problems.push(`${preset.id}#${template.name}: bad start`);
    }
  }
}

if (targets.targets.length === 0) problems.push("targets: empty");

const targetCategories = new Set(targets.targets.map((target) => target.category));
const serviceCategories =
  serviceDomains.categories !== null && typeof serviceDomains.categories === "object"
    ? Object.entries(serviceDomains.categories)
    : [];
if (serviceCategories.length === 0) problems.push("service-domains: no categories");
const configuredCategories = new Set(serviceCategories.map(([category]) => category));
for (const category of targetCategories) {
  if (!configuredCategories.has(category)) {
    problems.push(`service-domains: missing category ${category}`);
  }
}
for (const [category, roots] of serviceCategories) {
  if (!targetCategories.has(category)) {
    problems.push(`service-domains: unknown category ${category}`);
  }
  if (!Array.isArray(roots)) {
    problems.push(`service-domains/${category}: expected array`);
    continue;
  }
  for (const root of roots) {
    if (
      typeof root !== "string" ||
      !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(root) ||
      root.includes("..")
    ) {
      problems.push(`service-domains/${category}: bad domain ${String(root)}`);
    }
  }
}

// DNS-обход: WhatsApp должен иметь рабочие домены и override для wa.me.
if (!Array.isArray(dnsBypass.domains) || dnsBypass.domains.length === 0) {
  problems.push("dns-bypass: нет массива domains");
}
for (const required of ["whatsapp.com", "whatsapp.net", "web.whatsapp.com", "wa.me"]) {
  if (!Array.isArray(dnsBypass.domains) || !dnsBypass.domains.includes(required)) {
    problems.push(`dns-bypass: нет домена ${required}`);
  }
}
if (
  dnsBypass.overrides === null ||
  typeof dnsBypass.overrides !== "object" ||
  !Array.isArray(dnsBypass.overrides["wa.me"]) ||
  dnsBypass.overrides["wa.me"].length === 0
) {
  problems.push("dns-bypass: нет override для wa.me");
}

// Списки: число записей в метаданных targets.json должно совпадать с файлом.
for (const [key, meta] of Object.entries(targets.lists ?? {})) {
  if (!existsSync(meta.path)) {
    problems.push(`lists/${key}: файл ${meta.path} не найден`);
    continue;
  }
  const actual = readFileSync(meta.path, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "" && !line.trim().startsWith("#")).length;
  if (actual !== meta.entries) {
    problems.push(`lists/${key}: entries=${meta.entries}, фактически ${actual}`);
  }
}

// Удалённая конфигурация: манифест должен ссылаться на config/ и совпадать по SHA-256.
const manifestPath = "remote/manifest.json";
if (!existsSync(manifestPath)) {
  problems.push("remote/manifest.json не найден");
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const files = manifest.files ?? {};
  for (const name of ["presets.json", "targets.json", "service-domains.json", "dns-bypass.json"]) {
    const entry = files[name];
    if (entry === undefined) {
      problems.push(`remote/manifest.json: нет ${name}`);
      continue;
    }
    if (
      typeof entry.url !== "string" ||
      !entry.url.startsWith("https://raw.githubusercontent.com/zaibat228/Zaiq/main/config/")
    ) {
      problems.push(`remote/manifest.json: неверный URL для ${name}`);
    }
    const digest = createHash("sha256").update(readFileSync(`config/${name}`)).digest("hex");
    if (entry.sha256 !== digest) {
      problems.push(`remote/manifest.json: SHA-256 для ${name} устарел`);
    }
  }
}

console.log(`presets: ${presets.presets.length}`);
console.log(`profiles total: ${presets.presets.reduce((n, p) => n + p.profiles.length, 0)}`);
console.log(`targets: ${targets.targets.length}`);
console.log(`service-domains: ${serviceCategories.length} categories`);
console.log(`problems: ${problems.length}`);
for (const problem of problems) console.log(`  - ${problem}`);
process.exitCode = problems.length > 0 ? 1 : 0;
