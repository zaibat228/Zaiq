/**
 * Соответствие старых ID встроенных профилей новым (до версии 0.3.0).
 * Нужно, чтобы сохранённые настройки и пользовательские профили
 * продолжили работать после переименования.
 */
const LEGACY_PRESET_IDS: Readonly<Record<string, string>> = {
  "general": "origin",
  "general-alt": "nova",
  "general-alt2": "pulse",
  "general-alt3": "flux",
  "general-alt4": "drift",
  "general-alt5": "vertex",
  "general-alt6": "orbit",
  "general-alt7": "prism",
  "general-alt8": "echo",
  "general-alt9": "aurora",
  "general-alt10": "helix",
  "general-alt11": "cascade",
  "general-alt12": "nimbus",
  "general-alt13": "vector",
  "general-alt14": "photon",
  "general-fake-tls-auto": "stealth",
  "general-fake-tls-auto-alt": "stealth-2",
  "general-fake-tls-auto-alt2": "stealth-3",
  "general-fake-tls-auto-alt3": "stealth-4",
  "general-fake-tls-auto-alt4": "stealth-prime",
  "general-simple-fake": "lite",
  "general-simple-fake-alt": "lite-2",
  "general-simple-fake-alt2": "lite-prime",
  "general-exp": "lab",
};

/** Возвращает актуальный ID пресета (старый ID заменяется на новый). */
export function migratePresetId(id: string): string {
  return LEGACY_PRESET_IDS[id] ?? id;
}

/** Старые имена файлов списков → новые. */
const LEGACY_LIST_FILES: Readonly<Record<string, string>> = {
  "list-general.txt": "list-main.txt",
  "list-general-user.txt": "list-main-user.txt",
};

/** Переводит путь из старого снимка (runtime/lists/<старое имя>) в актуальный. */
export function migrateProjectPath(relativePath: string): string {
  const parts = relativePath.split("/");
  const last = parts[parts.length - 1] ?? "";
  const renamed = LEGACY_LIST_FILES[last];
  if (renamed === undefined) return relativePath;
  parts[parts.length - 1] = renamed;
  return parts.join("/");
}
