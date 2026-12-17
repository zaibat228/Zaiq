import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { findPreset, loadPresets } from "../config";
import { migratePresetId } from "../legacyIds";
import type {
  Preset,
  ProfilePatch,
  ZaiqProfile,
} from "../../src/types/zaiq";

interface ProfileStoreOptions {
  projectRoot: string;
}

interface StoredProfile {
  id: string;
  name: string;
  description: string;
  basePresetId: string;
  enabledProfiles: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LaunchPlan {
  profile: ZaiqProfile;
  preset: Preset;
  args: string[];
}

/**
 * Профили Zaiq: встроенные (по одному на каждый пресет из config/presets.json) и
 * пользовательские копии с отредактированным набором стратегий.
 */
export class ProfileStore {
  private readonly projectRoot: string;
  private readonly filePath: string;

  constructor(options: ProfileStoreOptions) {
    this.projectRoot = options.projectRoot;
    this.filePath = path.join(options.projectRoot, "core", "profiles.json");
  }

  async list(): Promise<ZaiqProfile[]> {
    const presets = loadPresets(this.projectRoot);
    const groupOrder: Record<string, number> = {
      base: 0,
      alt: 1,
      "fake-tls-auto": 2,
      "simple-fake": 3,
      experimental: 4,
    };
    const ordered = [...presets.presets].sort((a, b) => {
      const rank = (groupOrder[a.group] ?? 99) - (groupOrder[b.group] ?? 99);
      return rank !== 0 ? rank : a.name.localeCompare(b.name, "ru");
    });
    const builtins = ordered.map((preset) => this.builtinProfile(preset));
    const custom = await this.readCustom();
    const validCustom = custom.filter((profile) => {
      const preset = presets.presets.find((item) => item.id === profile.basePresetId);
      return preset !== undefined && this.filterEnabled(preset, profile.enabledProfiles).length > 0;
    });
    return [...builtins, ...validCustom.map((profile) => ({ ...profile, builtin: false }))];
  }

  async has(id: string): Promise<boolean> {
    return (await this.list()).some((profile) => profile.id === id);
  }

  async resolve(id: string): Promise<LaunchPlan> {
    const presets = loadPresets(this.projectRoot);
    const builtinPreset = presets.presets.find((preset) => preset.id === id);
    if (builtinPreset) {
      const profile = this.builtinProfile(builtinPreset);
      return {
        profile,
        preset: builtinPreset,
        args: this.buildArgs(builtinPreset, profile.enabledProfiles),
      };
    }

    const custom = (await this.readCustom()).find((profile) => profile.id === id);
    if (!custom) throw new Error(`Профиль не найден: ${id}`);
    const preset = findPreset(presets, custom.basePresetId);
    const enabled = this.filterEnabled(preset, custom.enabledProfiles);
    if (enabled.length === 0) throw new Error("В профиле не выбрано ни одной стратегии");
    return {
      profile: { ...custom, builtin: false },
      preset,
      args: this.buildArgs(preset, enabled),
    };
  }

  async clone(baseId: string, name: string): Promise<ZaiqProfile> {
    const plans = await this.list();
    const base = plans.find((profile) => profile.id === baseId);
    if (!base) throw new Error(`Профиль не найден: ${baseId}`);
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Укажите название профиля");
    if (cleanName.length > 64) throw new Error("Название профиля слишком длинное");

    const now = new Date().toISOString();
    const stored: StoredProfile = {
      id: await this.newId(plans),
      name: cleanName,
      description: `Копия профиля «${base.name}»`,
      basePresetId: base.basePresetId,
      enabledProfiles: [...base.enabledProfiles],
      createdAt: now,
      updatedAt: now,
    };
    const custom = await this.readCustom();
    custom.push(stored);
    await this.persist(custom);
    return { ...stored, builtin: false };
  }

  async update(id: string, patch: ProfilePatch): Promise<ZaiqProfile> {
    const custom = await this.readCustom();
    const index = custom.findIndex((profile) => profile.id === id);
    if (index === -1) throw new Error("Встроенные профили нельзя редактировать — создайте копию");

    const current = custom[index];
    if (!current) throw new Error(`Профиль не найден: ${id}`);

    const presets = loadPresets(this.projectRoot);
    const basePresetId =
      typeof patch.basePresetId === "string" && patch.basePresetId.length > 0
        ? patch.basePresetId
        : current.basePresetId;
    const preset = findPreset(presets, basePresetId);

    const name = typeof patch.name === "string" ? patch.name.trim() : current.name;
    if (!name) throw new Error("Название профиля не может быть пустым");
    if (name.length > 64) throw new Error("Название профиля слишком длинное");

    const enabledSource =
      basePresetId !== current.basePresetId
        ? preset.profiles.map((profile) => profile.name)
        : patch.enabledProfiles ?? current.enabledProfiles;
    const enabledProfiles = this.filterEnabled(preset, enabledSource);
    if (enabledProfiles.length === 0) throw new Error("Выберите хотя бы одну стратегию");

    const updated: StoredProfile = {
      ...current,
      name,
      description: patch.description ?? current.description,
      basePresetId,
      enabledProfiles,
      updatedAt: new Date().toISOString(),
    };
    custom[index] = updated;
    await this.persist(custom);
    return { ...updated, builtin: false };
  }

  async remove(id: string): Promise<void> {
    const custom = await this.readCustom();
    const next = custom.filter((profile) => profile.id !== id);
    if (next.length === custom.length) {
      throw new Error("Встроенные профили нельзя удалить");
    }
    await this.persist(next);
  }

  private builtinProfile(preset: Preset): ZaiqProfile {
    return {
      id: preset.id,
      name: preset.name,
      description: "Готовая основа: клонируйте профиль, чтобы изменить набор стратегий",
      basePresetId: preset.id,
      enabledProfiles: preset.profiles.map((profile) => profile.name),
      builtin: true,
      createdAt: "",
      updatedAt: "",
    };
  }

  private filterEnabled(preset: Preset, enabled: string[]): string[] {
    const wanted = new Set(enabled);
    return preset.profiles
      .map((profile) => profile.name)
      .filter((name) => wanted.has(name));
  }

  /**
   * Собирает командную строку движка: глобальные параметры,
   * затем шаблоны и стратегии — каждый блок отделяется «--new».
   * Без разделителей движок не закрывает шаблон и падает с «template 'i' not found».
   */
  private buildArgs(preset: Preset, enabledProfiles: string[]): string[] {
    const wanted = new Set(enabledProfiles);
    const blocks = [
      ...preset.templates.map((template) => template.args),
      ...preset.profiles
        .filter((profile) => wanted.has(profile.name))
        .map((profile) => profile.args),
    ].filter((block) => block.length > 0);
    return [
      ...preset.globalArgs,
      ...blocks.flatMap((block, index) => (index === 0 ? block : ["--new", ...block])),
    ];
  }

  private async newId(profiles: ZaiqProfile[]): Promise<string> {
    const used = new Set(profiles.map((profile) => profile.id));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      if (!used.has(id)) return id;
    }
    throw new Error("Не удалось создать идентификатор профиля");
  }

  private async readCustom(): Promise<StoredProfile[]> {
    if (!existsSync(this.filePath)) return [];
    try {
      const raw: unknown = JSON.parse(await readFile(this.filePath, "utf8"));
      if (!isRecord(raw) || !Array.isArray(raw["profiles"])) return [];
      const result: StoredProfile[] = [];
      for (const item of raw["profiles"]) {
        const profile = parseStoredProfile(item);
        if (profile) result.push(profile);
      }
      return result;
    } catch {
      return [];
    }
  }

  private async persist(profiles: StoredProfile[]): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    await writeFile(
      tempPath,
      `${JSON.stringify({ version: 1, profiles }, null, 2)}\n`,
      "utf8",
    );
    await rename(tempPath, this.filePath);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStoredProfile(value: unknown): StoredProfile | null {
  if (!isRecord(value)) return null;
  const { id, name, description, basePresetId, enabledProfiles, createdAt, updatedAt } = value;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof description !== "string" ||
    typeof basePresetId !== "string" ||
    !Array.isArray(enabledProfiles) ||
    enabledProfiles.some((item) => typeof item !== "string") ||
    typeof createdAt !== "string" ||
    typeof updatedAt !== "string"
  ) {
    return null;
  }
  return {
    id,
    name,
    description,
    basePresetId: migratePresetId(basePresetId),
    enabledProfiles: enabledProfiles.filter((item): item is string => typeof item === "string"),
    createdAt,
    updatedAt,
  };
}
