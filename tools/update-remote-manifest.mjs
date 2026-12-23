// Обновляет SHA-256 и размеры файлов в remote/manifest.json по текущим config/*.json.
// Запуск: node tools/update-remote-manifest.mjs (после правок config/presets.json,
// targets.json, service-domains.json или dns-bypass.json).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const FILES = ["presets.json", "targets.json", "service-domains.json", "dns-bypass.json"];
const manifest = JSON.parse(readFileSync("remote/manifest.json", "utf8"));

for (const name of FILES) {
  const buffer = readFileSync(`config/${name}`);
  manifest.files[name] = {
    url: `https://raw.githubusercontent.com/zaibat228/Zaiq/main/config/${name}`,
    sha256: createHash("sha256").update(buffer).digest("hex"),
    size: buffer.length,
  };
}

manifest.version = 1;
manifest.generatedAt = new Date().toISOString();
writeFileSync("remote/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log("remote/manifest.json обновлён:");
for (const name of FILES) console.log(`  ${name}: ${manifest.files[name].sha256}`);
