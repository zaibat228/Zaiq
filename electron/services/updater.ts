import { open, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { net, shell } from "electron";
import type { LogLevel, UpdateInfo, UpdateState } from "../../src/types/zaiq";

const RELEASES_API_URL =
  process.env["ZAIQ_UPDATER_API_URL"] ??
  "https://api.github.com/repos/zaibat228/Zaiq/releases/latest";
const UPDATE_DIR_NAME = "zaiq-update";

interface UpdaterOptions {
  currentVersion: string;
  tempRoot: string;
  beforeInstall: () => Promise<void>;
  onQuit: () => void;
  onState: (state: UpdateState) => void;
  onLog: (level: LogLevel, message: string) => void;
}

interface ParsedSemver {
  core: [number, number, number];
  prerelease: string[];
}

function parseSemver(value: string): ParsedSemver | null {
  const clean = value.trim().replace(/^v/i, "").split("+")[0] ?? "";
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(clean);
  if (!match) return null;
  const major = Number.parseInt(match[1] ?? "0", 10);
  const minor = Number.parseInt(match[2] ?? "0", 10);
  const patch = Number.parseInt(match[3] ?? "0", 10);
  if (![major, minor, patch].every((part) => Number.isFinite(part))) return null;
  const prerelease = match[4] ? match[4].split(".").filter((part) => part.length > 0) : [];
  return { core: [major, minor, patch], prerelease };
}

/** Сравнение semver без внешних библиотек: >0 — a новее b, <0 — старее, 0 — равно. */
export function compareSemver(a: string, b: string): number {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (left === null && right === null) return a.trim().localeCompare(b.trim());
  if (left === null) return -1;
  if (right === null) return 1;
  for (let index = 0; index < 3; index += 1) {
    const diff = (left.core[index] ?? 0) - (right.core[index] ?? 0);
    if (diff !== 0) return diff;
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const l = left.prerelease[index];
    const r = right.prerelease[index];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const lNum = /^\d+$/.test(l);
    const rNum = /^\d+$/.test(r);
    if (lNum && rNum) return Number(l) - Number(r);
    if (lNum) return -1;
    if (rNum) return 1;
    return l.localeCompare(r);
  }
  return 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

interface ParsedRelease {
  tagName: string;
  version: string;
  releaseName: string;
  body: string;
  releaseUrl: string;
  publishedAt: string | null;
  assetName: string | null;
  assetUrl: string | null;
  assetSize: number | null;
}

function parseRelease(raw: unknown): ParsedRelease {
  if (!isRecord(raw)) throw new Error("Некорректный ответ GitHub Releases");
  const tagName = asString(raw["tag_name"]);
  if (tagName.length === 0) throw new Error("В релизе нет tag_name");
  const assetsRaw = Array.isArray(raw["assets"]) ? raw["assets"] : [];
  interface Asset {
    name: string;
    url: string;
    size: number | null;
  }
  const assets: Asset[] = [];
  for (const item of assetsRaw) {
    if (!isRecord(item)) continue;
    const name = asString(item["name"]);
    const url = asString(item["browser_download_url"]);
    const size = typeof item["size"] === "number" ? item["size"] : null;
    if (name.length > 0 && url.length > 0) assets.push({ name, url, size });
  }
  const isInstaller = (name: string): boolean =>
    /\.exe$/i.test(name) && !/\.blockmap$/i.test(name);
  const installer =
    assets.find((asset) => isInstaller(asset.name) && /^Zaiq-Setup-/i.test(asset.name)) ??
    assets.find((asset) => isInstaller(asset.name)) ??
    assets.find((asset) => /\.zip$/i.test(asset.name)) ??
    null;
  const publishedAt = asString(raw["published_at"]);
  return {
    tagName,
    version: tagName.replace(/^v/i, ""),
    releaseName: asString(raw["name"]) || tagName,
    body: asString(raw["body"]),
    releaseUrl: asString(raw["html_url"]),
    publishedAt: publishedAt.length > 0 ? publishedAt : null,
    assetName: installer?.name ?? null,
    assetUrl: installer?.url ?? null,
    assetSize: installer !== null ? installer.size : null,
  };
}

function sanitizeAssetName(name: string): string {
  const base = path.basename(name);
  const clean = base.replace(/[^A-Za-z0-9._-]/g, "_");
  if (clean.length === 0 || clean.startsWith(".")) return "Zaiq-Setup-update.exe";
  return clean;
}

function cloneState(state: UpdateState): UpdateState {
  return {
    ...state,
    info: state.info === null ? null : { ...state.info },
  };
}

/**
 * Обновления Zaiq: проверка последнего релиза на GitHub, скачивание установщика
 * с прогрессом и безопасный запуск после остановки движка/DNS/WinDivert.
 */
export class UpdaterService {
  private readonly deps: UpdaterOptions;
  private state: UpdateState = {
    phase: "idle",
    info: null,
    percent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    filePath: null,
    error: null,
    checkedAt: null,
  };
  private checking = false;
  private downloading = false;
  private installing = false;

  constructor(deps: UpdaterOptions) {
    this.deps = deps;
  }

  getState(): UpdateState {
    return cloneState(this.state);
  }

  /** Плановая проверка при старте (с задержкой, чтобы не тормозить запуск). */
  scheduleStartupCheck(delayMs = 6000): void {
    const timer = setTimeout(() => {
      void this.check().catch(() => undefined);
    }, delayMs);
    timer.unref();
  }

  async check(): Promise<UpdateState> {
    if (this.checking || this.downloading || this.installing) return this.getState();
    if (this.state.phase === "ready") return this.getState();
    this.checking = true;
    this.update({ phase: "checking", error: null, checkedAt: new Date().toISOString() });
    try {
      const response = await net.fetch(RELEASES_API_URL, {
        headers: {
          accept: "application/vnd.github+json",
          "user-agent": `Zaiq/${this.deps.currentVersion}`,
          "cache-control": "no-cache",
        },
      });
      if (!response.ok) throw new Error(`GitHub API ответил HTTP ${response.status}`);
      const raw: unknown = await response.json();
      const release = parseRelease(raw);
      const current = this.deps.currentVersion;
      const available = compareSemver(release.version, current) > 0;
      const info: UpdateInfo = {
        currentVersion: current,
        latestVersion: release.version,
        tagName: release.tagName,
        releaseName: release.releaseName,
        body: release.body,
        releaseUrl: release.releaseUrl,
        publishedAt: release.publishedAt,
        assetName: release.assetName,
        assetUrl: release.assetUrl,
        assetSize: release.assetSize,
      };
      if (available) {
        this.deps.onLog("info", `Доступно обновление Zaiq ${release.version} (установлена ${current})`);
        this.update({
          phase: "available",
          info,
          error: null,
          checkedAt: new Date().toISOString(),
          percent: 0,
          transferredBytes: 0,
          totalBytes: release.assetSize ?? 0,
          filePath: null,
        });
      } else {
        this.deps.onLog("info", `Обновлений нет: установлена последняя версия ${current}`);
        this.update({
          phase: "up-to-date",
          info,
          error: null,
          checkedAt: new Date().toISOString(),
        });
      }
      return this.getState();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.deps.onLog("warn", `Не удалось проверить обновления: ${message}`);
      this.update({
        phase: "error",
        error: message,
        checkedAt: new Date().toISOString(),
      });
      return this.getState();
    } finally {
      this.checking = false;
    }
  }

  async download(): Promise<UpdateState> {
    if (this.downloading || this.installing) return this.getState();
    const info = this.state.info;
    if (info === null || info.assetUrl === null || info.assetName === null) {
      this.update({ phase: "error", error: "В релизе нет установщика для скачивания" });
      return this.getState();
    }
    if (this.state.phase !== "available" && this.state.phase !== "error" && this.state.phase !== "ready") {
      if (this.state.phase !== "downloading") {
        this.update({ phase: "error", error: "Сначала проверьте обновления" });
        return this.getState();
      }
    }
    this.downloading = true;
    this.update({
      phase: "downloading",
      percent: 0,
      transferredBytes: 0,
      totalBytes: info.assetSize ?? 0,
      error: null,
      filePath: null,
    });

    const dir = path.join(this.deps.tempRoot, UPDATE_DIR_NAME);
    const fileName = sanitizeAssetName(info.assetName);
    const filePath = path.join(dir, fileName);
    let fileHandle: Awaited<ReturnType<typeof open>> | null = null;
    try {
      await mkdir(dir, { recursive: true });
      const response = await net.fetch(info.assetUrl, {
        headers: { "user-agent": `Zaiq/${this.deps.currentVersion}` },
      });
      if (!response.ok || response.body === null) {
        throw new Error(`Не удалось скачать обновление: HTTP ${response.status}`);
      }
      const headerLength = Number.parseInt(response.headers.get("content-length") ?? "", 10);
      const total =
        Number.isFinite(headerLength) && headerLength > 0
          ? headerLength
          : (info.assetSize ?? 0);
      fileHandle = await open(filePath, "w");
      const reader = response.body.getReader();
      let transferred = 0;
      let lastPercent = -1;
      let lastEmitAt = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const value = chunk.value;
        if (value.byteLength === 0) continue;
        await fileHandle.write(value);
        transferred += value.byteLength;
        const percent = total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 0;
        const now = Date.now();
        if (percent !== lastPercent || now - lastEmitAt > 200) {
          lastPercent = percent;
          lastEmitAt = now;
          this.update({
            phase: "downloading",
            percent,
            transferredBytes: transferred,
            totalBytes: total > 0 ? total : transferred,
          });
        }
      }
      await fileHandle.close();
      fileHandle = null;
      const fileStat = await stat(filePath);
      if (fileStat.size === 0) throw new Error("Скачанный файл пуст");
      this.deps.onLog("info", `Обновление скачано: ${filePath} (${fileStat.size} байт)`);
      this.update({
        phase: "ready",
        percent: 100,
        transferredBytes: fileStat.size,
        totalBytes: fileStat.size,
        filePath,
        error: null,
      });
      return this.getState();
    } catch (error) {
      try {
        await fileHandle?.close();
      } catch {
        // Дескриптор уже закрыт.
      }
      await rm(filePath, { force: true }).catch(() => undefined);
      const message = error instanceof Error ? error.message : String(error);
      this.deps.onLog("warn", `Скачивание обновления не удалось: ${message}`);
      this.update({ phase: "error", error: message, percent: 0, filePath: null });
      return this.getState();
    } finally {
      this.downloading = false;
    }
  }

  /**
   * Запуск установщика: сначала полностью останавливаем обход DPI (движок,
   * дочерние процессы, служба WinDivert, DNS-обход), затем открываем установщик.
   */
  async install(): Promise<void> {
    if (this.installing) return;
    const filePath = this.state.filePath;
    if (this.state.phase !== "ready" || filePath === null) {
      throw new Error("Обновление ещё не скачано");
    }
    this.installing = true;
    this.update({ phase: "installing", error: null });
    try {
      try {
        await this.deps.beforeInstall();
      } catch (error) {
        this.deps.onLog(
          "warn",
          `Не удалось полностью остановить обход перед установкой: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      if (/\.exe$/i.test(filePath)) {
        const problem = await shell.openPath(filePath);
        if (problem) throw new Error(problem);
        this.deps.onLog("info", "Установщик обновления запущен, Zaiq закрывается");
        setTimeout(() => this.deps.onQuit(), 1200);
      } else {
        shell.showItemInFolder(filePath);
        this.update({ phase: "ready" });
        this.deps.onLog("info", `Архив обновления открыт в проводнике: ${filePath}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.deps.onLog("error", `Не удалось запустить установщик: ${message}`);
      this.update({ phase: "error", error: message });
    } finally {
      this.installing = false;
    }
  }

  private update(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.deps.onState(this.getState());
  }
}
