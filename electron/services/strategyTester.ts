import type {
  CheckTarget,
  HealthReport,
  LogLevel,
  TargetCheckResult,
  TargetsConfig,
} from "../../src/types/zaiq";
import type { HealthCheck } from "./healthCheck";
import type { ProcessManager } from "./processManager";
import type { ProfileStore } from "./profileStore";
import type {
  StrategyTestOptions,
  StrategyTestProgress,
  StrategyTestReport,
  StrategyTestResult,
} from "../../src/types/zaiq";

interface StrategyTesterOptions {
  processManager: ProcessManager;
  healthCheck: HealthCheck;
  profiles: ProfileStore;
  loadTargets: () => TargetsConfig;
  onProgress: (progress: StrategyTestProgress) => void;
  onLog: (level: LogLevel, message: string) => void;
}

const DEFAULT_SETTLE_MS = 250;
const DEFAULT_TIMEOUT_MS = 1500;
const FAST_STAGE_TIMEOUT_MS = 1000;
const FAST_CONCURRENCY = 16;
const FAST_STAGE_MIN_PASSED = 4;
const STAGE2_FAIL_FAST = 2;
// Для автоподбора достаточно представителей всех ключевых сервисов:
// полная проверка всех HTTPS-целей сильно удлиняет перебор 24 профилей.
const FAST_TARGET_KEYS: readonly string[] = [
  "DiscordMain",
  "YouTubeWeb",
  "GoogleMain",
  "CloudflareWeb",
  "InstagramWeb",
  "InstagramAPI",
  "InstagramCDN",
  "InstagramCaptcha",
  "ThreadsMain",
  "ThreadsNet",
  "XMain",
  "XAPI",
  "XCDN",
  "TelegramWeb",
  "TikTokWeb",
  "TikTokCDN",
  "SteamStore",
  "SteamImage",
];
const FAST_STAGE_KEYS: readonly string[] = [
  "DiscordMain",
  "YouTubeWeb",
  "InstagramWeb",
  "ThreadsMain",
  "XMain",
];

function scoreOf(passed: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((passed / total) * 100);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function mergeReports(first: HealthReport, second: HealthReport): HealthReport {
  const results = [...first.results, ...second.results];
  const passed = results.filter((result) => result.status === "ok").length;
  return {
    startedAt: first.startedAt,
    finishedAt: second.finishedAt,
    durationMs: Math.max(0, new Date(second.finishedAt).getTime() - new Date(first.startedAt).getTime()),
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}

function fillSkipped(
  report: HealthReport,
  allTargets: readonly CheckTarget[],
  reason: string,
): HealthReport {
  const checked = new Set(report.results.map((result) => result.key));
  const skipped: TargetCheckResult[] = allTargets
    .filter((target) => !checked.has(target.key))
    .map((target) => ({
      key: target.key,
      category: target.category,
      kind: target.kind,
      target: target.kind === "https" ? target.url : target.host,
      status: "fail",
      latencyMs: null,
      httpStatus: null,
      error: reason,
    }));
  if (skipped.length === 0) return report;
  const results = [...report.results, ...skipped];
  const passed = results.filter((result) => result.status === "ok").length;
  return {
    ...report,
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}

/**
 * Автоподбор: запускает каждый профиль, ждёт краткой стабилизации и проверяет
 * доступность целей. Быстрый двухэтапный отбор отсекает заведомо плохие
 * профили, а DNS-обход применяется один раз на весь цикл тестирования.
 */
export class StrategyTester {
  private readonly deps: StrategyTesterOptions;
  private running = false;
  private cancelRequested = false;

  constructor(deps: StrategyTesterOptions) {
    this.deps = deps;
  }

  isRunning(): boolean {
    return this.running;
  }

  cancel(): void {
    this.cancelRequested = true;
  }

  async run(
    profileIds?: string[],
    options: StrategyTestOptions = {},
  ): Promise<StrategyTestReport> {
    if (this.running) throw new Error("Автоподбор уже выполняется");

    const all = await this.deps.profiles.list();
    const wanted = profileIds && profileIds.length > 0 ? new Set(profileIds) : null;
    const candidates = wanted
      ? all.filter((profile) => wanted.has(profile.id))
      : all.filter((profile) => profile.builtin);
    if (candidates.length === 0) throw new Error("Нет профилей для тестирования");

    const settleMs = Math.max(150, options.settleMs ?? DEFAULT_SETTLE_MS);
    const timeoutMs = Math.max(400, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const allTargetsConfig = this.deps.loadTargets();
    if (allTargetsConfig.targets.length === 0) {
      throw new Error("Все сервисы выключены — включите хотя бы один сервис на главной");
    }
    const requestedKeys = options.targetKeys && options.targetKeys.length > 0 ? new Set(options.targetKeys) : null;
    const fastKeys = new Set(FAST_TARGET_KEYS);
    // Ping-цели всегда доступны и не помогают отличить стратегии — в автоподборе пропускаем их.
    const selectedTargets = requestedKeys
      ? allTargetsConfig.targets.filter((target) => requestedKeys.has(target.key))
      : allTargetsConfig.targets.filter((target) => target.kind !== "ping" && fastKeys.has(target.key));
    const targets = selectedTargets.length > 0 ? selectedTargets : allTargetsConfig.targets;
    const selectedKeys = new Set(targets.map((target) => target.key));
    const stage1Keys = requestedKeys ? [] : FAST_STAGE_KEYS.filter((key) => selectedKeys.has(key));
    const targetsConfig: TargetsConfig = { ...allTargetsConfig, targets };
    const stage1Set = new Set(stage1Keys);

    this.running = true;
    this.cancelRequested = false;
    this.deps.processManager.setHoldCleanup(true);
    const initial = await this.deps.processManager.getStatus();
    const startedAt = new Date().toISOString();
    const results: StrategyTestResult[] = [];
    let holdReleased = false;

    try {
      for (let index = 0; index < candidates.length; index += 1) {
        if (this.cancelRequested) break;
        const profile = candidates[index];
        if (!profile) continue;

        const started = Date.now();
        this.deps.onProgress({
          profileId: profile.id,
          profileName: profile.name,
          index,
          totalProfiles: candidates.length,
          passed: 0,
          failed: 0,
          total: 0,
          durationMs: 0,
          score: 0,
          error: null,
          state: "running",
        });

        try {
          await this.deps.processManager.start(profile.id);
          if (!this.cancelRequested) await sleep(settleMs);

          let report: HealthReport | null = null;
          if (!this.cancelRequested) {
            if (stage1Keys.length >= 3) {
              const stage1Targets = targets.filter((target) => stage1Set.has(target.key));
              const stage1Report = await this.deps.healthCheck.check(
                { ...targetsConfig, targets: stage1Targets },
                { timeoutMs: Math.min(timeoutMs, FAST_STAGE_TIMEOUT_MS), concurrency: stage1Targets.length },
              );
              if (!this.cancelRequested && stage1Report.passed >= FAST_STAGE_MIN_PASSED) {
                const stage2Targets = targets.filter((target) => !stage1Set.has(target.key));
                if (stage2Targets.length > 0) {
                  const stage2Report = await this.deps.healthCheck.check(
                    { ...targetsConfig, targets: stage2Targets },
                    { timeoutMs, concurrency: FAST_CONCURRENCY, failFast: STAGE2_FAIL_FAST },
                  );
                  report = mergeReports(stage1Report, stage2Report);
                } else {
                  report = stage1Report;
                }
              } else {
                report = fillSkipped(
                  stage1Report,
                  targets,
                  "не проверялось: профиль не прошёл быстрый отбор",
                );
              }
            } else {
              report = await this.deps.healthCheck.check(targetsConfig, {
                timeoutMs,
                concurrency: FAST_CONCURRENCY,
                failFast: STAGE2_FAIL_FAST,
              });
            }
            if (report !== null && report.results.length < targets.length) {
              report = fillSkipped(report, targets, "не проверялось: достигнут лимит ошибок");
            }
          }

          const result: StrategyTestResult = {
            profileId: profile.id,
            profileName: profile.name,
            passed: report?.passed ?? 0,
            failed: report?.failed ?? 0,
            total: report?.total ?? 0,
            durationMs: Date.now() - started,
            score: report ? scoreOf(report.passed, report.total) : 0,
            error: this.cancelRequested ? "Тестирование отменено" : null,
          };
          results.push(result);
          this.deps.onProgress({
            ...result,
            index,
            totalProfiles: candidates.length,
            state: this.cancelRequested ? "error" : "done",
          });
          this.deps.onLog(
            result.score >= 100 ? "info" : "warn",
            `Автоподбор: ${profile.name} — ${result.score}% (${result.passed}/${result.total}), ${(result.durationMs / 1000).toFixed(1)} с`,
          );
        } catch (error) {
          const result: StrategyTestResult = {
            profileId: profile.id,
            profileName: profile.name,
            passed: 0,
            failed: 0,
            total: 0,
            durationMs: Date.now() - started,
            score: 0,
            error: error instanceof Error ? error.message : String(error),
          };
          results.push(result);
          this.deps.onProgress({
            ...result,
            index,
            totalProfiles: candidates.length,
            state: "error",
          });
          this.deps.onLog("error", `Автоподбор: ${profile.name} — ${result.error ?? "ошибка"}`);
        }
      }
    } finally {
      // Возвращаем исходный профиль или останавливаем процесс.
      try {
        if (initial.state === "running" && initial.profileId !== null) {
          // holdCleanup ещё включён: DNS-обход не снимается и не применяется заново.
          await this.deps.processManager.start(initial.profileId);
        } else {
          this.deps.processManager.setHoldCleanup(false);
          holdReleased = true;
          await this.deps.processManager.stop();
        }
      } catch (error) {
        this.deps.onLog(
          "error",
          `Автоподбор: не удалось восстановить исходное состояние — ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      } finally {
        if (!holdReleased) this.deps.processManager.setHoldCleanup(false);
        this.running = false;
        this.deps.processManager.emitStatus();
      }
    }

    return {
      startedAt,
      finishedAt: new Date().toISOString(),
      cancelled: this.cancelRequested,
      results,
    };
  }
}
