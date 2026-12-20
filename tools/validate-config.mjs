// Sanity checks for config/presets.json, config/targets.json and config/service-domains.json.
// Run: node tools/validate-config.mjs
import { readFileSync } from "node:fs";

const presets = JSON.parse(readFileSync("config/presets.json", "utf8"));
const targets = JSON.parse(readFileSync("config/targets.json", "utf8"));
const serviceDomains = JSON.parse(readFileSync("config/service-domains.json", "utf8"));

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

console.log(`presets: ${presets.presets.length}`);
console.log(`profiles total: ${presets.presets.reduce((n, p) => n + p.profiles.length, 0)}`);
console.log(`targets: ${targets.targets.length}`);
console.log(`service-domains: ${serviceCategories.length} categories`);
console.log(`problems: ${problems.length}`);
for (const problem of problems) console.log(`  - ${problem}`);
process.exitCode = problems.length > 0 ? 1 : 0;
