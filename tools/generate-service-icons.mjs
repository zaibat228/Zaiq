// Генерирует src/lib/serviceBrands.ts из пакета simple-icons.
// Запуск: node tools/generate-service-icons.mjs (после обновления simple-icons).
import { writeFileSync } from "node:fs";
import * as simpleIcons from "simple-icons";

const MAP = {
  discord: "siDiscord",
  youtube: "siYoutube",
  google: "siGoogle",
  cloudflare: "siCloudflare",
  instagram: "siInstagram",
  telegram: "siTelegram",
  threads: "siThreads",
  x: "siX",
  tiktok: "siTiktok",
  steam: "siSteam",
  twitch: "siTwitch",
  epic: "siEpicgames",
  riot: "siRiotgames",
  leagueoflegends: "siLeagueoflegends",
  valorant: "siValorant",
  gog: "siGogdotcom",
  blizzard: "siBattledotnet",
  ea: "siEa",
  ubisoft: "siUbisoft",
  rockstar: "siRockstargames",
  whatsapp: "siWhatsapp",
  signal: "siSignal",
  element: "siElement",
  matrix: "siMatrix",
  reddit: "siReddit",
  bluesky: "siBluesky",
  pinterest: "siPinterest",
  tumblr: "siTumblr",
  soundcloud: "siSoundcloud",
  github: "siGithub",
  notion: "siNotion",
  figma: "siFigma",
};

const lines = [
  "// Сгенерировано автоматически: node tools/generate-service-icons.mjs",
  "// Источник: simple-icons (CC0 1.0). Не редактируйте вручную.",
  "",
  "export interface BrandGlyph {",
  "  readonly hex: string;",
  "  readonly path: string;",
  "}",
  "",
  "export const BRAND_GLYPHS: Readonly<Record<string, BrandGlyph>> = {",
];

for (const [id, exportName] of Object.entries(MAP)) {
  const glyph = simpleIcons[exportName];
  if (!glyph) throw new Error(`В simple-icons нет ${exportName}`);
  lines.push(`  ${JSON.stringify(id)}: {`);
  lines.push(`    hex: ${JSON.stringify(glyph.hex)},`);
  lines.push(`    path: ${JSON.stringify(glyph.path)},`);
  lines.push("  },");
}

lines.push("};", "");
writeFileSync("src/lib/serviceBrands.ts", lines.join("\n"), "utf8");
console.log(`serviceBrands.ts: ${Object.keys(MAP).length} иконок`);
