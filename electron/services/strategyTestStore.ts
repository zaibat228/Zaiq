import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  LogLevel,
  StrategyTestReport,
  StrategyTestResult,
} from "../../src/types/zaiq";

/** Сколько последних отчётов автоподбора хранить в core/strategy-tests.json. */
const MAX_REPORTS = 20;

interface StrategyTestStoreOptions {
  projectRoot: string;
  onLog: (level: LogLevel, message: string) => void;
}

interface StoredData {
  reports: StrategyTestReport[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseResult(value: unknown): StrategyTestResult | null {
  if (!isRecord(value)) return null;
  const {
    profileId,
    profileName,
    passed,
    failed,
    total,
    durationMs,
    score,
    error,
  } = value;
  if (
    typeof profileId !== "string" ||
    typeof profileName !== "string" ||
    typeof passed !== "number" ||
    typeof failed !== "number" ||
    typeof total !== "number" ||
    typeof durationMs !== "number" ||
    typeof score !== "number"
  ) {
    return null;
  }
  return {
    profileId,
    profileName,
    passed,
    failed,
    total,
    durationMs,
    score,
    error: typeof error === "string" ? error : null,
  };
}

function parseReport(value: unknown): StrategyTestReport | null {
  if (!isRecord(value)) return null;
  const { startedAt, finishedAt, cancelled, results } = value;
  if (
    typeof startedAt !== "string" ||
    typeof finishedAt !== "string" ||
    typeof cancelled !== "boolean" ||
    !Array.isArray(results)
  ) {
    return null;
  }
  const parsedResults = results
    .map(parseResult)
    .filter((item): item is StrategyTestResult => item !== null);
  return {
    startedAt,
    finishedAt,
    cancelled,
    results: parsedResults,
  };
}

function cloneReport(report: StrategyTestReport): StrategyTestReport {
  return {
    startedAt: report.startedAt,
    finishedAt: report.finishedAt,
    cancelled: report.cancelled,
    results: report.results.map((result) => ({ ...result })),
  };
}

/**
 * Хранит результаты автоподбора стратегий (core/strategy-tests.json), чтобы
 * таблица лучших результатов не пропадала при переходе между вкладками
 * и после перезапуска приложения.
 */
export class StrategyTestStore {
  private readonly filePath: string;
  private readonly onLog: StrategyTestStoreOptions["onLog"];
  private reports: StrategyTestReport[] = [];
  private writeChain: Promise<void> = Promise.resolve();

  constructor(options: StrategyTestStoreOptions) {
    this.filePath = path.join(options.projectRoot, "core", "strategy-tests.json");
    this.onLog = options.onLog;
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      const items = Array.isArray(parsed)
        ? parsed
        : isRecord(parsed) && Array.isArray(parsed["reports"])
          ? parsed["reports"]
          : [];
      this.reports = items
        .map(parseReport)
        .filter((report): report is StrategyTestReport => report !== null)
        .slice(-MAX_REPORTS);
    } catch {
      this.reports = [];
    }
  }

  /** Последний сохранённый отчёт или null, если автоподбор ещё не запускался. */
  latest(): StrategyTestReport | null {
    const last = this.reports[this.reports.length - 1];
    return last ? cloneReport(last) : null;
  }

  async save(report: StrategyTestReport): Promise<void> {
    this.reports = [...this.reports, cloneReport(report)].slice(-MAX_REPORTS);
    await this.persist();
  }

  private persist(): Promise<void> {
    const data: StoredData = { reports: this.reports };
    const snapshot = `${JSON.stringify(data, null, 2)}\n`;
    this.writeChain = this.writeChain
      .then(async () => {
        await mkdir(path.dirname(this.filePath), { recursive: true });
        const temp = `${this.filePath}.tmp`;
        await writeFile(temp, snapshot, "utf8");
        await rename(temp, this.filePath);
      })
      .catch((error: unknown) => {
        this.onLog(
          "warn",
          `Не удалось сохранить результаты автоподбора: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    return this.writeChain;
  }
}
