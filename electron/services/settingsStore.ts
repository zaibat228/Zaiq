import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type {
  AutoReactionAction,
  AutoReactionSettings,
  SettingsPatch,
  ZaiqSettings,
} from "../../src/types/zaiq";
import { migratePresetId } from "../legacyIds";

const ACTIONS: readonly AutoReactionAction[] = ["notify", "restart", "restart-and-notify"];
const MAX_DISABLED_CATEGORIES = 64;

export const DEFAULT_SETTINGS: ZaiqSettings = {
  presetId: "origin",
  minimizeToTray: false,
  closeToTray: true,
  autoStart: false,
  autoStartEngine: false,
  healthTimeoutMs: 4000,
  dnsBypass: true,
  disabledCategories: [],
  autoHeal: false,
  reduceMotion: false,
  autoReaction: {
    enabled: false,
    intervalMs: 60 * 1000,
    failureThreshold: 3,
    action: "restart",
    cooldownMs: 5 * 60 * 1000,
  },
};

interface SettingsStoreOptions {
  projectRoot: string;
}

export class SettingsStore {
  private readonly filePath: string;
  private settings: ZaiqSettings = cloneSettings(DEFAULT_SETTINGS);

  constructor(options: SettingsStoreOptions) {
    this.filePath = path.join(options.projectRoot, "core", "settings.json");
  }

  async load(): Promise<ZaiqSettings> {
    if (!existsSync(this.filePath)) return this.get();
    try {
      const raw: unknown = JSON.parse(await readFile(this.filePath, "utf8"));
      this.settings = normalizeSettings(raw);
    } catch {
      this.settings = cloneSettings(DEFAULT_SETTINGS);
    }
    return this.get();
  }

  get(): ZaiqSettings {
    return cloneSettings(this.settings);
  }

  async save(patch: SettingsPatch): Promise<ZaiqSettings> {
    this.settings = mergePatch(this.settings, patch);
    await this.persist();
    return this.get();
  }

  async saveAutoReaction(patch: Partial<AutoReactionSettings>): Promise<ZaiqSettings> {
    return this.save({ autoReaction: patch });
  }

  private async persist(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(this.settings, null, 2)}\n`, "utf8");
    await rename(tempPath, this.filePath);
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isAction(value: string): value is AutoReactionAction {
  return (ACTIONS as readonly string[]).includes(value);
}

function cloneSettings(settings: ZaiqSettings): ZaiqSettings {
  return {
    ...settings,
    disabledCategories: [...settings.disabledCategories],
    autoReaction: { ...settings.autoReaction },
  };
}

function normalizeDisabledCategories(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const id = item.trim().toLowerCase().slice(0, 80);
    if (id.length === 0 || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_DISABLED_CATEGORIES) break;
  }
  return result;
}

function mergeAutoReaction(
  base: AutoReactionSettings,
  patch: Partial<AutoReactionSettings>,
): AutoReactionSettings {
  return {
    enabled: patch.enabled ?? base.enabled,
    intervalMs: clamp(patch.intervalMs ?? base.intervalMs, 5000, 15 * 60 * 1000),
    failureThreshold: clamp(patch.failureThreshold ?? base.failureThreshold, 1, 10),
    action: patch.action !== undefined && isAction(patch.action) ? patch.action : base.action,
    cooldownMs: clamp(patch.cooldownMs ?? base.cooldownMs, 30 * 1000, 60 * 60 * 1000),
  };
}

function mergePatch(base: ZaiqSettings, patch: SettingsPatch): ZaiqSettings {
  return {
    presetId: typeof patch.presetId === "string" && patch.presetId ? patch.presetId : base.presetId,
    minimizeToTray: patch.minimizeToTray ?? base.minimizeToTray,
    closeToTray: patch.closeToTray ?? base.closeToTray,
    autoStart: patch.autoStart ?? base.autoStart,
    autoStartEngine: patch.autoStartEngine ?? base.autoStartEngine,
    healthTimeoutMs: clamp(patch.healthTimeoutMs ?? base.healthTimeoutMs, 1000, 30000),
    dnsBypass: patch.dnsBypass ?? base.dnsBypass,
    disabledCategories:
      patch.disabledCategories !== undefined
        ? normalizeDisabledCategories(patch.disabledCategories)
        : [...base.disabledCategories],
    autoHeal: patch.autoHeal ?? base.autoHeal,
    reduceMotion: patch.reduceMotion ?? base.reduceMotion,
    autoReaction: mergeAutoReaction(base.autoReaction, patch.autoReaction ?? {}),
  };
}

function normalizeSettings(value: unknown): ZaiqSettings {
  const record = isRecord(value) ? value : {};
  const auto = isRecord(record["autoReaction"]) ? record["autoReaction"] : {};
  return mergePatch(DEFAULT_SETTINGS, {
    presetId: typeof record["presetId"] === "string" ? migratePresetId(record["presetId"]) : undefined,
    minimizeToTray:
      typeof record["minimizeToTray"] === "boolean" ? record["minimizeToTray"] : undefined,
    closeToTray: typeof record["closeToTray"] === "boolean" ? record["closeToTray"] : undefined,
    autoStart: typeof record["autoStart"] === "boolean" ? record["autoStart"] : undefined,
    autoStartEngine:
      typeof record["autoStartEngine"] === "boolean" ? record["autoStartEngine"] : undefined,
    healthTimeoutMs:
      typeof record["healthTimeoutMs"] === "number" ? record["healthTimeoutMs"] : undefined,
    dnsBypass: typeof record["dnsBypass"] === "boolean" ? record["dnsBypass"] : undefined,
    disabledCategories: Array.isArray(record["disabledCategories"])
      ? normalizeDisabledCategories(record["disabledCategories"])
      : undefined,
    autoHeal: typeof record["autoHeal"] === "boolean" ? record["autoHeal"] : undefined,
    reduceMotion: typeof record["reduceMotion"] === "boolean" ? record["reduceMotion"] : undefined,
    autoReaction: {
      enabled: typeof auto["enabled"] === "boolean" ? auto["enabled"] : undefined,
      intervalMs: typeof auto["intervalMs"] === "number" ? auto["intervalMs"] : undefined,
      failureThreshold:
        typeof auto["failureThreshold"] === "number" ? auto["failureThreshold"] : undefined,
      action: typeof auto["action"] === "string" && isAction(auto["action"]) ? auto["action"] : undefined,
      cooldownMs: typeof auto["cooldownMs"] === "number" ? auto["cooldownMs"] : undefined,
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
