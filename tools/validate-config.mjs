// Sanity checks for config/presets.json and config/targets.json.
// Run: node tools/validate-config.mjs
import { readFileSync } from "node:fs";

const presets = JSON.parse(readFileSync("config/presets.json", "utf8"));
const targets = JSON.parse(readFileSync("config/targets.json", "utf8"));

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

console.log(`presets: ${presets.presets.length}`);
console.log(`profiles total: ${presets.presets.reduce((n, p) => n + p.profiles.length, 0)}`);
console.log(`targets: ${targets.targets.length}`);
console.log(`problems: ${problems.length}`);
for (const problem of problems) console.log(`  - ${problem}`);
process.exitCode = problems.length > 0 ? 1 : 0;
