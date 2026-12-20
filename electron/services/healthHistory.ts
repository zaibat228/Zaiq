import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadTargets } from "../config";
import type {
  HealthHistoryCategory,
  HealthHistoryPoint,
  HealthHistorySource,
  HealthReport,
} from "../../src/types/zaiq";

/** Сколько точек хранить: при шаге 10 минут это примерно двое суток. */
const MAX_POINTS = 288;
/** Шаг фоновой проверки. */
export const HISTORY_INTERVAL_MS = 10 * 60 * 1000;

export interface HistoryContext {
  engineRunning: boolean;
  profileName: string | null;
}

interface HealthHistoryOptions {
  projectRoot: string;
  /** Выполняет полную проверку целей. */
  runCheck: () => Promise<HealthReport>;
  /** Текущее состояние движка — сохраняется вместе с точкой. */
  getContext: () => HistoryContext;
  onPoint: (point: HealthHistoryPoint) => void;
  onLog: (level: "info" | "warn" | "error", message: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePoint(value: unknown): HealthHistoryPoint | null {
  if (!isRecord(value)) return null;
  const { at, source, engineRunning, profileName, total, passed, avgLatencyMs, categories } = value;
  if (typeof at !== "string" || typeof total !== "number" || typeof passed !== "number") return null;
  const parsedCategories: HealthHistoryCategory[] = Array.isArray(categories)
    ? categories.flatMap((item): HealthHistoryCategory[] => {
        if (!isRecord(item)) return [];
        const name = item["name"];
        const ok = item["passed"];
        const all = item["total"];
        if (typeof name !== "string" || typeof ok !== "number" || typeof all !== "number") return [];
        return [{ name, passed: ok, total: all }];
      })
    : [];
  return {
    at,
    source: source === "manual" ? "manual" : "auto",
    engineRunning: engineRunning === true,
    profileName: typeof profileName === "string" ? profileName : null,
    total,
    passed,
    avgLatencyMs: typeof avgLatencyMs === "number" ? avgLatencyMs : null,
    categories: parsedCategories,
  };
}

/**
 * Убирает из старых точек категории, которых больше нет в targets.json
 * (например, старые группы games/messengers/social/work) или у которых
 * изменилось число целей (старая общая категория riot из трёх целей).
 * Итоги точки пересчитываются по оставшимся категориям.
 */
function migratePoint(
  point: HealthHistoryPoint,
  expectedByCategory: ReadonlyMap<string, number>,
): HealthHistoryPoint | null {
  const categories = point.categories.filter((category) => {
    const expected = expectedByCategory.get(category.name);
    return expected !== undefined && expected === category.total;
  });
  const total = categories.reduce((sum, category) => sum + category.total, 0);
  if (total === 0) return null;
  const passed = categories.reduce((sum, category) => sum + category.passed, 0);
  if (
    categories.length === point.categories.length &&
    total === point.total &&
    passed === point.passed
  ) {
    return point;
  }
  return { ...point, total, passed, categories };
}

/** Хранит историю проверок доступности (core/history.json) и делает фоновые замеры. */
export class HealthHistory {
  private readonly filePath: string;
  private points: HealthHistoryPoint[] = [];
  private timer: NodeJS.Timeout | null = null;
  private soonTimer: NodeJS.Timeout | null = null;
  private busy = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly options: HealthHistoryOptions) {
    this.filePath = path.join(options.projectRoot, "core", "history.json");
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      const items = Array.isArray(parsed) ? parsed : [];
      const expectedByCategory = new Map<string, number>();
      for (const target of loadTargets(this.options.projectRoot).targets) {
        expectedByCategory.set(
          target.category,
          (expectedByCategory.get(target.category) ?? 0) + 1,
        );
      }
      let changed = false;
      const normalized: HealthHistoryPoint[] = [];
      for (const item of items) {
        const point = parsePoint(item);
        if (point === null) {
          changed = true;
          continue;
        }
        const migrated = migratePoint(point, expectedByCategory);
        if (migrated === null) {
          changed = true;
          continue;
        }
        if (migrated !== point) changed = true;
        normalized.push(migrated);
      }
      this.points = normalized.slice(-MAX_POINTS);
      if (changed) await this.persist();
    } catch {
      this.points = [];
    }
  }

  list(): HealthHistoryPoint[] {
    return [...this.points];
  }

  async clear(): Promise<void> {
    this.points = [];
    await this.persist();
  }

  /** Превращает отчёт проверки в точку истории и сохраняет её. */
  record(report: HealthReport, source: HealthHistorySource): HealthHistoryPoint {
    const context = this.options.getContext();
    const byCategory = new Map<string, HealthHistoryCategory>();
    for (const result of report.results) {
      const entry = byCategory.get(result.category) ?? { name: result.category, passed: 0, total: 0 };
      entry.total += 1;
      if (result.status === "ok") entry.passed += 1;
      byCategory.set(result.category, entry);
    }
    const latencies = report.results
      .filter((result) => result.status === "ok" && result.latencyMs !== null)
      .map((result) => result.latencyMs ?? 0);
    const avgLatencyMs =
      latencies.length > 0
        ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length)
        : null;

    const point: HealthHistoryPoint = {
      at: report.finishedAt,
      source,
      engineRunning: context.engineRunning,
      profileName: context.profileName,
      total: report.total,
      passed: report.passed,
      avgLatencyMs,
      categories: [...byCategory.values()],
    };
    this.points = [...this.points, point].slice(-MAX_POINTS);
    void this.persist();
    this.options.onPoint(point);
    return point;
  }

  /** Фоновая проверка: только когда движок работает, иначе график бессмыслен. */
  start(intervalMs = HISTORY_INTERVAL_MS): void {
    this.stop();
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.soonTimer !== null) clearTimeout(this.soonTimer);
    this.soonTimer = null;
  }

  /** Замер через небольшую паузу после запуска движка (с дебаунсом). */
  scheduleSoon(delayMs = 20000): void {
    if (this.soonTimer !== null) clearTimeout(this.soonTimer);
    this.soonTimer = setTimeout(() => {
      this.soonTimer = null;
      void this.tick();
    }, delayMs);
    this.soonTimer.unref();
  }

  private async tick(): Promise<void> {
    if (this.busy || !this.options.getContext().engineRunning) return;
    this.busy = true;
    try {
      const report = await this.options.runCheck();
      if (report.total > 0) this.record(report, "auto");
    } catch (error) {
      this.options.onLog(
        "warn",
        `История доступности: проверка не удалась — ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.busy = false;
    }
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.points, null, 1);
    this.writeChain = this.writeChain
      .then(async () => {
        await mkdir(path.dirname(this.filePath), { recursive: true });
        const temp = `${this.filePath}.tmp`;
        await writeFile(temp, snapshot, "utf8");
        await rename(temp, this.filePath);
      })
      .catch((error: unknown) => {
        this.options.onLog(
          "warn",
          `Не удалось сохранить историю доступности: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    return this.writeChain;
  }
}
