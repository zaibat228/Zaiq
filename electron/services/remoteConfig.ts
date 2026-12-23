import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parsePresetsConfig, parseTargetsConfig, resolveConfigFile } from "../config";
import type { LogLevel, RemoteConfigState } from "../../src/types/zaiq";

const DEFAULT_MANIFEST_URL =
  "https://raw.githubusercontent.com/zaibat228/Zaiq/main/remote/manifest.json";
const FETCH_TIMEOUT_MS = 8000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Файлы, которые разрешено обновлять удалённо (только они попадают в core/remote). */
const ALLOWED_FILES = [
  "presets.json",
  "targets.json",
  "service-domains.json",
  "dns-bypass.json",
] as const;

type RemoteFileName = (typeof ALLOWED_FILES)[number];

interface ManifestEntry {
  url: string;
  sha256: string;
}

interface RemoteConfigOptions {
  projectRoot: string;
  onLog: (level: LogLevel, message: string) => void;
  onState: (state: RemoteConfigState) => void;
  /** Вызывается после успешного обновления хотя бы одного файла. */
  onApplied?: () => void | Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Хеш текста с нормализованными переводами строк: локальные файлы на Windows
 * могут быть с CRLF, а raw-файлы GitHub — с LF; содержимое при этом одинаковое.
 */
function sha256TextNormalized(buffer: Buffer): string {
  const normalized = buffer.toString("utf8").replace(/\r\n/g, "\n");
  return sha256Hex(Buffer.from(normalized, "utf8"));
}

function isAllowedFile(name: string): name is RemoteFileName {
  return (ALLOWED_FILES as readonly string[]).includes(name);
}

function parseManifest(value: unknown): Map<RemoteFileName, ManifestEntry> {
  if (!isRecord(value)) throw new Error("Манифест должен быть JSON-объектом");
  const files = value["files"];
  if (!isRecord(files)) throw new Error("В манифесте нет объекта files");
  const result = new Map<RemoteFileName, ManifestEntry>();
  // Разрешаем только raw-файлы GitHub этого репозитория или локальный тестовый сервер.
  const allowedHosts = new Set(["raw.githubusercontent.com", "github.com"]);
  const testUrl = process.env["ZAIQ_REMOTE_MANIFEST_URL"];
  let testHost: string | null = null;
  if (testUrl !== undefined) {
    try {
      const parsedTest = new URL(testUrl);
      allowedHosts.add(parsedTest.hostname);
      testHost = parsedTest.host;
    } catch {
      // Некорректный тестовый URL игнорируем.
    }
  }
  for (const [name, raw] of Object.entries(files)) {
    if (!isAllowedFile(name)) continue;
    if (!isRecord(raw)) continue;
    const url = raw["url"];
    const sha256 = raw["sha256"];
    if (typeof url !== "string") continue;
    if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(sha256)) continue;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      continue;
    }
    const isTestHost = testHost !== null && parsedUrl.host === testHost;
    const protocolOk = parsedUrl.protocol === "https:" || (isTestHost && parsedUrl.protocol === "http:");
    if (!protocolOk || !allowedHosts.has(parsedUrl.hostname)) continue;
    result.set(name, { url: parsedUrl.toString(), sha256: sha256.toLowerCase() });
  }
  return result;
}

/** Структурная проверка JSON перед применением (в дополнение к SHA-256). */
function validateConfigJson(name: RemoteFileName, value: unknown): void {
  if (name === "presets.json") {
    const config = parsePresetsConfig(value);
    if (config.presets.length === 0) throw new Error("Пустой список пресетов");
    return;
  }
  if (name === "targets.json") {
    const config = parseTargetsConfig(value);
    if (config.targets.length === 0) throw new Error("Пустой список целей");
    return;
  }
  if (name === "service-domains.json") {
    if (!isRecord(value) || !isRecord(value["categories"])) {
      throw new Error("service-domains: нет объекта categories");
    }
    for (const [category, roots] of Object.entries(value["categories"])) {
      if (!Array.isArray(roots) || roots.some((item) => typeof item !== "string")) {
        throw new Error(`service-domains: некорректная категория ${category}`);
      }
    }
    return;
  }
  if (!isRecord(value) || !Array.isArray(value["domains"])) {
    throw new Error("dns-bypass: нет массива domains");
  }
  if (value["domains"].some((item) => typeof item !== "string")) {
    throw new Error("dns-bypass: domains должен быть массивом строк");
  }
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  timer.unref();
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "Zaiq/1.0",
        accept: "application/json, text/plain, */*",
        "cache-control": "no-cache",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Удалённая конфигурация: при запуске в фоне скачивает JSON-манифест с raw GitHub,
 * проверяет SHA-256 и структуру каждого файла и кладёт валидные копии в core/remote.
 * Любая ошибка означает безопасный фолбэк на локальные файлы config/.
 */
export class RemoteConfigService {
  private readonly projectRoot: string;
  private readonly cacheDir: string;
  private readonly manifestUrl: string;
  private readonly onLog: RemoteConfigOptions["onLog"];
  private readonly onState: RemoteConfigOptions["onState"];
  private readonly onApplied: RemoteConfigOptions["onApplied"];
  private running = false;
  private state: RemoteConfigState = {
    status: "local",
    checkedAt: null,
    applied: [],
    skipped: [],
    error: null,
  };

  constructor(options: RemoteConfigOptions) {
    this.projectRoot = options.projectRoot;
    this.cacheDir = path.join(options.projectRoot, "core", "remote");
    this.manifestUrl = process.env["ZAIQ_REMOTE_MANIFEST_URL"] ?? DEFAULT_MANIFEST_URL;
    this.onLog = options.onLog;
    this.onState = options.onState;
    this.onApplied = options.onApplied;
  }

  getState(): RemoteConfigState {
    return { ...this.state, applied: [...this.state.applied], skipped: [...this.state.skipped] };
  }

  async refresh(): Promise<RemoteConfigState> {
    if (this.running) return this.getState();
    this.running = true;
    const applied: string[] = [];
    const skipped: string[] = [];
    const failed: string[] = [];
    let error: string | null = null;
    try {
      const response = await fetchWithTimeout(this.manifestUrl);
      if (!response.ok) throw new Error(`Манифест недоступен: HTTP ${response.status}`);
      const manifestRaw: unknown = await response.json();
      const entries = parseManifest(manifestRaw);
      if (entries.size === 0) throw new Error("В манифесте нет подходящих файлов");

      await mkdir(this.cacheDir, { recursive: true });
      for (const [name, entry] of entries) {
        try {
          const fileResponse = await fetchWithTimeout(entry.url);
          if (!fileResponse.ok) throw new Error(`HTTP ${fileResponse.status}`);
          const buffer = Buffer.from(await fileResponse.arrayBuffer());
          if (buffer.byteLength > MAX_FILE_BYTES) throw new Error("файл слишком большой");
          const digest = sha256Hex(buffer);
          if (digest !== entry.sha256) {
            throw new Error(`SHA-256 не совпадает (${digest.slice(0, 12)}…)`);
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(buffer.toString("utf8"));
          } catch {
            throw new Error("некорректный JSON");
          }
          validateConfigJson(name, parsed);
          const targetPath = path.join(this.cacheDir, name);
          const localPath = path.join(this.projectRoot, "config", name);
          if (existsSync(localPath)) {
            const localDigest = sha256TextNormalized(await readFile(localPath));
            const remoteDigest = sha256TextNormalized(buffer);
            if (localDigest === remoteDigest) {
              // Удалённая версия совпадает с локальной: кэш не нужен,
              // устаревшую удалённую копию убираем, чтобы не перекрывать config/.
              if (existsSync(targetPath)) await rm(targetPath, { force: true });
              skipped.push(`${name} (актуально)`);
              continue;
            }
          }
          let previous: Buffer | null = null;
          if (existsSync(targetPath)) previous = await readFile(targetPath);
          if (previous !== null && sha256Hex(previous) === digest) {
            skipped.push(`${name} (без изменений)`);
            continue;
          }
          const temp = `${targetPath}.tmp`;
          await writeFile(temp, buffer);
          await rename(temp, targetPath);
          applied.push(name);
          this.onLog("info", `Удалённая конфигурация: обновлён ${name}`);
        } catch (fileError) {
          const message = fileError instanceof Error ? fileError.message : String(fileError);
          const entryText = `${name} (${message})`;
          skipped.push(entryText);
          failed.push(entryText);
          this.onLog("warn", `Удалённая конфигурация: ${name} пропущен — ${message}`);
        }
      }

      if (applied.length > 0) {
        this.state = {
          status: "updated",
          checkedAt: new Date().toISOString(),
          applied,
          skipped,
          error: null,
        };
        try {
          await this.onApplied?.();
        } catch (applyError) {
          this.onLog(
            "warn",
            `Удалённая конфигурация: не удалось применить изменения — ${
              applyError instanceof Error ? applyError.message : String(applyError)
            }`,
          );
        }
      } else if (failed.length > 0) {
        const reason = `Проверка не пройдена: ${failed.join("; ")}`;
        this.state = {
          status: "error",
          checkedAt: new Date().toISOString(),
          applied: [],
          skipped,
          error: reason,
        };
        this.onLog(
          "warn",
          `Удалённая конфигурация отклонена, используются локальные файлы config/: ${reason}`,
        );
      } else {
        this.state = {
          status: "up-to-date",
          checkedAt: new Date().toISOString(),
          applied: [],
          skipped,
          error: null,
        };
        this.onLog("info", "Удалённая конфигурация: обновлений нет, используются текущие файлы");
      }
    } catch (refreshError) {
      error = refreshError instanceof Error ? refreshError.message : String(refreshError);
      this.state = {
        status: "error",
        checkedAt: new Date().toISOString(),
        applied: [],
        skipped,
        error,
      };
      this.onLog(
        "warn",
        `Удалённая конфигурация недоступна, используются локальные файлы config/: ${error}`,
      );
    } finally {
      this.running = false;
      this.onState(this.getState());
    }
    return this.getState();
  }

  /**
   * Сбрасывает удалённый кэш (используется, если файл в core/remote повреждён
   * или не прошёл валидацию при загрузке).
   */
  async resetToLocal(): Promise<void> {
    this.state = {
      status: "local",
      checkedAt: this.state.checkedAt,
      applied: [],
      skipped: [],
      error: null,
    };
    this.onState(this.getState());
  }

  /** Локальный путь к конфигу с учётом кэша (для диагностики). */
  resolvePath(fileName: RemoteFileName): string {
    return resolveConfigFile(this.projectRoot, fileName);
  }
}
