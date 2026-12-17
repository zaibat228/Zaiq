import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type {
  SnapshotApplyResult,
  SnapshotFile,
  SnapshotMeta,
} from "../../src/types/zaiq";
import { migratePresetId, migrateProjectPath } from "../legacyIds";

const SNAPSHOT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAX_SNAPSHOTS = 20;

interface SnapshotManagerOptions {
  projectRoot: string;
}

interface SnapshotManifest extends SnapshotMeta {
  version: 1;
}

export class SnapshotManager {
  private readonly projectRoot: string;
  private readonly snapshotsDir: string;

  constructor(options: SnapshotManagerOptions) {
    this.projectRoot = options.projectRoot;
    this.snapshotsDir = path.join(options.projectRoot, "core", "snapshots");
  }

  async list(): Promise<SnapshotMeta[]> {
    await this.ensureDir();
    const entries = await readdir(this.snapshotsDir, { withFileTypes: true });
    const snapshots: SnapshotMeta[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SNAPSHOT_ID_PATTERN.test(entry.name)) continue;
      const manifest = await this.readManifest(entry.name);
      if (manifest) snapshots.push(stripVersion(manifest));
    }
    return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async create(label: string | undefined, presetId: string | null = null): Promise<SnapshotMeta> {
    await this.ensureDir();
    const createdAt = new Date().toISOString();
    const id = `${createdAt.replace(/[:.]/g, "-")}-${randomSuffix()}`;
    const snapshotDir = path.join(this.snapshotsDir, id);

    const files = await this.collectFiles();
    const copied: SnapshotFile[] = [];

    for (const relativePath of files) {
      const source = path.join(this.projectRoot, relativePath);
      const destination = path.join(snapshotDir, "files", relativePath);
      try {
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(source, destination, { force: true });
        const data = await readFile(source);
        copied.push({ path: relativePath, bytes: data.byteLength });
      } catch {
        // Файл мог исчезнуть между сканированием и копированием — пропускаем.
      }
    }

    const manifest: SnapshotManifest = {
      version: 1,
      id,
      label: label?.trim() || `Снапшот ${createdAt}`,
      createdAt,
      presetId,
      files: copied,
      totalBytes: copied.reduce((sum, file) => sum + file.bytes, 0),
    };

    await writeFile(
      path.join(snapshotDir, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
    await this.prune();
    return stripVersion(manifest);
  }

  async apply(id: string): Promise<SnapshotApplyResult> {
    this.assertId(id);
    const snapshotDir = path.join(this.snapshotsDir, id);
    const manifest = await this.readManifest(id);
    if (!manifest) throw new Error(`Снапшот не найден: ${id}`);

    const restored: string[] = [];
    const missing: string[] = [];

    for (const file of manifest.files) {
      const source = path.join(snapshotDir, "files", file.path);
      const destination = path.join(this.projectRoot, migrateProjectPath(file.path));
      if (!isInside(this.projectRoot, destination) || !existsSync(source)) {
        missing.push(file.path);
        continue;
      }
      await mkdir(path.dirname(destination), { recursive: true });
      await cp(source, destination, { force: true });
      restored.push(file.path);
    }

    return { meta: stripVersion(manifest), restored, missing, restartRequired: restored.length > 0 };
  }

  async remove(id: string): Promise<void> {
    this.assertId(id);
    await rm(path.join(this.snapshotsDir, id), { recursive: true, force: true });
  }

  private async prune(): Promise<void> {
    const snapshots = await this.list();
    for (const snapshot of snapshots.slice(MAX_SNAPSHOTS)) {
      await rm(path.join(this.snapshotsDir, snapshot.id), { recursive: true, force: true });
    }
  }

  private async collectFiles(): Promise<string[]> {
    const relativeCandidates = [
      "config/presets.json",
      "config/targets.json",
      "core/settings.json",
    ];
    const files = relativeCandidates.filter((relative) =>
      existsSync(path.join(this.projectRoot, relative)),
    );

    const listsDir = path.join(this.projectRoot, "runtime", "lists");
    if (existsSync(listsDir)) {
      const entries = await readdir(listsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !/\.txt$/i.test(entry.name)) continue;
        files.push(path.posix.join("runtime", "lists", entry.name));
      }
    }
    return files;
  }

  private async readManifest(id: string): Promise<SnapshotManifest | null> {
    this.assertId(id);
    try {
      const raw: unknown = JSON.parse(
        await readFile(path.join(this.snapshotsDir, id, "manifest.json"), "utf8"),
      );
      return parseManifest(raw);
    } catch {
      return null;
    }
  }

  private async ensureDir(): Promise<void> {
    await mkdir(this.snapshotsDir, { recursive: true });
  }

  private assertId(id: string): void {
    if (!SNAPSHOT_ID_PATTERN.test(id)) throw new Error("Некорректный идентификатор снапшота");
  }
}

function stripVersion(manifest: SnapshotManifest): SnapshotMeta {
  return {
    id: manifest.id,
    label: manifest.label,
    createdAt: manifest.createdAt,
    presetId: manifest.presetId,
    files: manifest.files,
    totalBytes: manifest.totalBytes,
  };
}

function randomSuffix(): string {
  return Math.random().toString(16).slice(2, 6).padEnd(4, "0");
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function parseManifest(value: unknown): SnapshotManifest | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const { id, label, createdAt, files, totalBytes } = record;
  if (typeof id !== "string" || typeof label !== "string" || typeof createdAt !== "string") {
    return null;
  }
  if (!Array.isArray(files) || typeof totalBytes !== "number") return null;
  const parsedFiles: SnapshotFile[] = [];
  for (const item of files) {
    if (typeof item !== "object" || item === null) return null;
    const file = item as Record<string, unknown>;
    if (typeof file["path"] !== "string" || typeof file["bytes"] !== "number") return null;
    parsedFiles.push({ path: file["path"], bytes: file["bytes"] });
  }
  const presetId = record["presetId"];
  return {
    version: 1,
    id,
    label,
    createdAt,
    presetId: typeof presetId === "string" ? migratePresetId(presetId) : null,
    files: parsedFiles,
    totalBytes,
  };
}
