import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  CheckTarget,
  Preset,
  PresetGroup,
  PresetProfile,
  PresetTemplate,
  PresetsConfig,
  TargetsConfig,
} from "../src/types/zaiq";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, what: string): JsonRecord {
  if (!isRecord(value)) throw new Error(`Некорректный JSON: ожидался объект ${what}`);
  return value;
}

function requireString(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`Некорректный JSON: ${what} должен быть строкой`);
  return value;
}

function requireNumber(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Некорректный JSON: ${what} должен быть числом`);
  }
  return value;
}

function requireStringArray(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`Некорректный JSON: ${what} должен быть массивом строк`);
  }
  return value;
}

function readJson(filePath: string): unknown {
  const text = readFileSync(filePath, "utf8");
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

/**
 * Путь к конфигу: сначала проверенный кэш удалённой конфигурации
 * (core/remote), затем локальные файлы config/.
 */
export function resolveConfigFile(projectRoot: string, fileName: string): string {
  const remote = path.join(projectRoot, "core", "remote", fileName);
  if (existsSync(remote)) return remote;
  return path.join(projectRoot, "config", fileName);
}

const PRESET_GROUPS: readonly PresetGroup[] = [
  "base",
  "alt",
  "fake-tls-auto",
  "simple-fake",
  "experimental",
];

function isPresetGroup(value: string): value is PresetGroup {
  return (PRESET_GROUPS as readonly string[]).includes(value);
}

function parseTemplate(value: unknown): PresetTemplate {
  const record = requireRecord(value, "template");
  return {
    name: requireString(record["name"], "template.name"),
    args: requireStringArray(record["args"], "template.args"),
  };
}

function parseProfile(value: unknown): PresetProfile {
  const record = requireRecord(value, "profile");
  return {
    name: requireString(record["name"], "profile.name"),
    args: requireStringArray(record["args"], "profile.args"),
  };
}

function parsePreset(value: unknown): Preset {
  const record = requireRecord(value, "preset");
  const group = requireString(record["group"], "preset.group");
  if (!isPresetGroup(group)) throw new Error(`Неизвестная группа пресета: ${group}`);
  const templates = record["templates"];
  const profiles = record["profiles"];
  if (!Array.isArray(templates) || !Array.isArray(profiles)) {
    throw new Error("Некорректный JSON: preset.templates/profiles должны быть массивами");
  }
  return {
    id: requireString(record["id"], "preset.id"),
    name: requireString(record["name"], "preset.name"),
    group,
    file: requireString(record["file"], "preset.file"),
    globalArgs: requireStringArray(record["globalArgs"], "preset.globalArgs"),
    templates: templates.map(parseTemplate),
    profiles: profiles.map(parseProfile),
    args: requireStringArray(record["args"], "preset.args"),
    placeholders: requireStringArray(record["placeholders"], "preset.placeholders"),
  };
}

export function parsePresetsConfig(value: unknown): PresetsConfig {
  const record = requireRecord(value, "presets");
  const presets = record["presets"];
  if (!Array.isArray(presets)) throw new Error("Некорректный JSON: presets должен быть массивом");
  if (presets.length === 0) throw new Error("Некорректный JSON: presets пуст");

  const defaults = requireRecord(record["defaults"], "defaults");
  const paths = requireRecord(record["paths"], "paths");
  const variables = requireRecord(defaults["variables"], "defaults.variables");
  const gameFilter = requireRecord(defaults["gameFilter"], "defaults.gameFilter");
  const youtube = requireRecord(defaults["youtubeWS"], "defaults.youtubeWS");

  const variablesMap: Record<string, string> = {};
  for (const [key, value] of Object.entries(variables)) {
    variablesMap[key] = requireString(value, `defaults.variables.${key}`);
  }

  return {
    version: requireNumber(record["version"], "version"),
    generatedAt: requireString(record["generatedAt"], "generatedAt"),
    source: requireString(record["source"], "source"),
    executable: requireString(record["executable"], "executable"),
    paths: {
      bin: requireString(paths["bin"], "paths.bin"),
      lists: requireString(paths["lists"], "paths.lists"),
      lua: requireString(paths["lua"], "paths.lua"),
      utils: requireString(paths["utils"], "paths.utils"),
    },
    defaults: {
      variables: variablesMap,
      gameFilter: {
        tcp: requireString(gameFilter["tcp"], "defaults.gameFilter.tcp"),
        udp: requireString(gameFilter["udp"], "defaults.gameFilter.udp"),
        modes: requireStringArray(gameFilter["modes"], "defaults.gameFilter.modes"),
      },
      youtubeWS: {
        settingsFile: requireString(youtube["settingsFile"], "defaults.youtubeWS.settingsFile"),
        defaultMode: requireString(youtube["defaultMode"], "defaults.youtubeWS.defaultMode"),
      },
    },
    presets: presets.map(parsePreset),
  };
}

export function loadPresets(projectRoot: string): PresetsConfig {
  return parsePresetsConfig(readJson(resolveConfigFile(projectRoot, "presets.json")));
}

function parseTarget(value: unknown): CheckTarget {
  const record = requireRecord(value, "target");
  const key = requireString(record["key"], "target.key");
  const category = requireString(record["category"], "target.category");
  const kind = requireString(record["kind"], "target.kind");
  if (kind === "https") {
    return { key, category, kind, url: requireString(record["url"], "target.url") };
  }
  if (kind === "ping") {
    return { key, category, kind, host: requireString(record["host"], "target.host") };
  }
  throw new Error(`Неизвестный тип цели: ${kind}`);
}

export function parseTargetsConfig(value: unknown): TargetsConfig {
  const record = requireRecord(value, "targets");
  const targets = record["targets"];
  const lists = requireRecord(record["lists"], "lists");
  if (!Array.isArray(targets)) throw new Error("Некорректный JSON: targets должен быть массивом");
  if (targets.length === 0) throw new Error("Некорректный JSON: targets пуст");

  const listsMap: TargetsConfig["lists"] = {};
  for (const [key, value] of Object.entries(lists)) {
    const meta = requireRecord(value, `lists.${key}`);
    listsMap[key] = {
      path: requireString(meta["path"], `lists.${key}.path`),
      entries: requireNumber(meta["entries"], `lists.${key}.entries`),
      description: requireString(meta["description"], `lists.${key}.description`),
    };
  }

  return {
    version: requireNumber(record["version"], "version"),
    generatedAt: requireString(record["generatedAt"], "generatedAt"),
    source: requireString(record["source"], "source"),
    targets: targets.map(parseTarget),
    lists: listsMap,
    userLists: requireStringArray(record["userLists"], "userLists"),
  };
}

export function loadTargets(projectRoot: string): TargetsConfig {
  return parseTargetsConfig(readJson(resolveConfigFile(projectRoot, "targets.json")));
}

export function findPreset(config: PresetsConfig, presetId: string): Preset {
  const preset = config.presets.find((item) => item.id === presetId);
  if (!preset) throw new Error(`Пресет не найден: ${presetId}`);
  return preset;
}
