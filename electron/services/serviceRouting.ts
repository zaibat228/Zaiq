import { readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolveConfigFile } from "../config";

/** Заглушка для пустого hostlist: движок не принимает пустые файлы списков. */
const HOSTLIST_PLACEHOLDER = "domain.example.abc";

/**
 * Стратегии, которые не читают list-main/list-google или матчат трафик в обход
 * hostlist-exclude. При выключении категории такие блоки убираются из аргументов.
 */
const SPECIAL_STRATEGY_CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  "Discord Voice": ["discord"],
  "Discord Media": ["discord"],
  Googlevideo: ["youtube"],
  Telegram: ["telegram"],
};

/** Базовые списки -> активные списки, которые формируются с учётом настроек. */
const ACTIVE_LIST_REWRITES: Readonly<Record<string, string>> = {
  "runtime/lists/list-main.txt": "runtime/lists/list-main-active.txt",
  "runtime/lists/list-google.txt": "runtime/lists/list-google-active.txt",
};

export interface FilteredDnsEntries {
  domains: string[];
  overrides: Map<string, string[]>;
  nrptSuffixes: string[];
}

export interface ActiveListsInfo {
  mainEntries: number;
  googleEntries: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeDomain(value: string): string | null {
  let clean = value.trim().toLowerCase();
  if (clean.startsWith("^")) clean = clean.slice(1);
  if (clean.startsWith("*.")) clean = clean.slice(2);
  clean = clean.replace(/\.+$/, "");
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(clean)) return null;
  return clean;
}

/** Загружает карту «категория -> корневые домены» из config/service-domains.json. */
export function loadServiceDomainMap(projectRoot: string): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, readonly string[]>();
  try {
    const raw: unknown = JSON.parse(
      readFileSync(resolveConfigFile(projectRoot, "service-domains.json"), "utf8"),
    );
    if (!isRecord(raw) || !isRecord(raw["categories"])) return map;
    for (const [category, value] of Object.entries(raw["categories"])) {
      if (!Array.isArray(value)) continue;
      const roots = value
        .filter((item): item is string => typeof item === "string")
        .map((item) => normalizeDomain(item))
        .filter((item): item is string => item !== null);
      map.set(category.trim().toLowerCase(), [...new Set(roots)]);
    }
  } catch {
    // Без карты сервисов списки формируются без исключений.
  }
  return map;
}

export function collectDisabledRoots(
  categories: ReadonlyMap<string, readonly string[]>,
  disabledCategories: readonly string[],
): string[] {
  const disabled = new Set(
    disabledCategories.map((category) => category.trim().toLowerCase()).filter((item) => item.length > 0),
  );
  if (disabled.size === 0) return [];
  // Если домен встречается в нескольких категориях (например, общий CDN),
  // он исключается только когда выключены все категории-владельцы.
  const owners = new Map<string, Set<string>>();
  for (const [category, list] of categories) {
    for (const root of list) {
      const normalized = normalizeDomain(root);
      if (normalized === null) continue;
      let categorySet = owners.get(normalized);
      if (categorySet === undefined) {
        categorySet = new Set<string>();
        owners.set(normalized, categorySet);
      }
      categorySet.add(category.trim().toLowerCase());
    }
  }
  const roots: string[] = [];
  for (const [root, categorySet] of owners) {
    let allDisabled = true;
    for (const category of categorySet) {
      if (!disabled.has(category)) {
        allDisabled = false;
        break;
      }
    }
    if (allDisabled) roots.push(root);
  }
  return roots;
}

export function matchesAnyRoot(host: string, roots: readonly string[]): boolean {
  if (roots.length === 0) return false;
  const clean = normalizeDomain(host);
  if (clean === null) return false;
  for (const root of roots) {
    const normalizedRoot = normalizeDomain(root);
    if (normalizedRoot === null) continue;
    if (clean === normalizedRoot || clean.endsWith(`.${normalizedRoot}`)) return true;
  }
  return false;
}

/** Убирает из текста hostlist строки, относящиеся к выключенным сервисам. */
export function filterHostlistText(text: string, roots: readonly string[]): string {
  const source = text.replace(/^\uFEFF/, "");
  if (roots.length === 0) return source.endsWith("\n") ? source : `${source}\n`;
  const lines = source.split(/\r?\n/);
  const kept: string[] = [];
  let hosts = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0) continue;
    if (line.startsWith("#")) {
      kept.push(line);
      continue;
    }
    const host = normalizeDomain(line);
    if (host !== null && matchesAnyRoot(host, roots)) continue;
    kept.push(line);
    if (host !== null) hosts += 1;
  }
  if (hosts === 0) kept.push(HOSTLIST_PLACEHOLDER);
  return `${kept.join("\n")}\n`;
}

/** Подменяет базовые hostlist-файлы на активные (сформированные под настройки). */
export function rewriteActiveListArg(arg: string): string {
  if (!arg.startsWith("--hostlist=")) return arg;
  const target = arg.slice("--hostlist=".length);
  const normalized = target.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
  const replacement = ACTIVE_LIST_REWRITES[normalized];
  if (replacement === undefined) return arg;
  return `--hostlist=${target.startsWith("./") ? `./${replacement}` : replacement}`;
}

/**
 * Удаляет из аргументов движка блоки стратегий, которые обрабатывают выключенный
 * сервис без общего hostlist (Discord Voice/Media, Googlevideo, Telegram).
 */
export function filterDisabledStrategyBlocks(
  args: readonly string[],
  disabledCategories: readonly string[],
): string[] {
  const disabled = new Set(disabledCategories.map((category) => category.trim().toLowerCase()));
  const disabledNames = new Set<string>();
  for (const [name, categories] of Object.entries(SPECIAL_STRATEGY_CATEGORIES)) {
    if (categories.some((category) => disabled.has(category))) disabledNames.add(name);
  }
  if (disabledNames.size === 0) return [...args];

  const blocks: string[][] = [];
  let current: string[] = [];
  for (const arg of args) {
    if (arg === "--new") {
      blocks.push(current);
      current = [];
      continue;
    }
    current.push(arg);
  }
  blocks.push(current);

  const kept = blocks.filter((block) => {
    const nameArg = block.find((arg) => arg.startsWith("--name="));
    if (nameArg === undefined) return true;
    return !disabledNames.has(nameArg.slice("--name=".length));
  });
  return kept.flatMap((block, index) => (index === 0 ? block : ["--new", ...block]));
}

/** Фильтрует domains/overrides/nrptSuffixes DNS-обхода по выключенным сервисам. */
export function filterDnsEntries(
  domains: readonly string[],
  overrides: ReadonlyMap<string, readonly string[]>,
  nrptSuffixes: readonly string[],
  disabledRoots: readonly string[],
): FilteredDnsEntries {
  const filteredOverrides = new Map<string, string[]>();
  for (const [domain, ips] of overrides) {
    if (!matchesAnyRoot(domain, disabledRoots)) filteredOverrides.set(domain, [...ips]);
  }
  return {
    domains: domains.filter((domain) => !matchesAnyRoot(domain, disabledRoots)),
    overrides: filteredOverrides,
    nrptSuffixes: nrptSuffixes.filter(
      (suffix) => !matchesAnyRoot(suffix.replace(/^\./, ""), disabledRoots),
    ),
  };
}

function countHosts(text: string): number {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && line !== HOSTLIST_PLACEHOLDER)
    .length;
}

function writeActiveFile(filePath: string, content: string): void {
  const tempPath = `${filePath}.tmp`;
  writeFileSync(tempPath, content, "utf8");
  try {
    renameSync(tempPath, filePath);
  } catch {
    writeFileSync(filePath, content, "utf8");
  }
}

/**
 * Формирует runtime/lists/list-main-active.txt и list-google-active.txt:
 * базовые списки минус домены выключенных сервисов.
 */
export function writeActiveLists(
  projectRoot: string,
  disabledCategories: readonly string[],
): ActiveListsInfo {
  const listsDir = path.join(projectRoot, "runtime", "lists");
  const categories = loadServiceDomainMap(projectRoot);
  const roots = collectDisabledRoots(categories, disabledCategories);
  const mainBase = readFileSync(path.join(listsDir, "list-main.txt"), "utf8");
  const googleBase = readFileSync(path.join(listsDir, "list-google.txt"), "utf8");
  const mainActive = filterHostlistText(mainBase, roots);
  const googleActive = filterHostlistText(googleBase, roots);
  writeActiveFile(path.join(listsDir, "list-main-active.txt"), mainActive);
  writeActiveFile(path.join(listsDir, "list-google-active.txt"), googleActive);
  return {
    mainEntries: countHosts(mainActive),
    googleEntries: countHosts(googleActive),
  };
}
