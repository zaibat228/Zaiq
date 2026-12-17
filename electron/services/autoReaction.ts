import type {
  AutoReactionSettings,
  AutoReactionState,
  HealthReport,
  LogLevel,
  TargetsConfig,
} from "../../src/types/zaiq";
import type { HealthCheck } from "./healthCheck";
import type { ProcessManager } from "./processManager";

interface AutoReactionOptions {
  healthCheck: HealthCheck;
  processManager: ProcessManager;
  loadTargets: () => TargetsConfig;
  getFallbackPresetId: () => string;
  initialSettings: AutoReactionSettings;
  /** Не запускать фоновую проверку, пока идёт автоподбор профилей. */
  isPaused?: () => boolean;
  onAction: (message: string) => void;
  notify: (title: string, body: string) => void;
  onLog: (level: LogLevel, message: string) => void;
}

const MIN_INTERVAL_MS = 5000;
const MAX_INTERVAL_MS = 15 * 60 * 1000;
const MIN_COOLDOWN_MS = 30 * 1000;
const MAX_COOLDOWN_MS = 60 * 60 * 1000;

const REACTION_ACTIONS: readonly AutoReactionSettings["action"][] = [
  "notify",
  "restart",
  "restart-and-notify",
];

function isReactionAction(value: string): value is AutoReactionSettings["action"] {
  return (REACTION_ACTIONS as readonly string[]).includes(value);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function mergeSettings(
  base: AutoReactionSettings,
  patch: Partial<AutoReactionSettings>,
): AutoReactionSettings {
  return {
    enabled: patch.enabled ?? base.enabled,
    intervalMs: clamp(patch.intervalMs ?? base.intervalMs, MIN_INTERVAL_MS, MAX_INTERVAL_MS),
    failureThreshold: clamp(patch.failureThreshold ?? base.failureThreshold, 1, 10),
    action:
      patch.action !== undefined && isReactionAction(patch.action) ? patch.action : base.action,
    cooldownMs: clamp(patch.cooldownMs ?? base.cooldownMs, MIN_COOLDOWN_MS, MAX_COOLDOWN_MS),
  };
}

/**
 * Авто-реакция на падение доступности целей.
 * По умолчанию выключена и активируется только через настройки.
 */
export class AutoReaction {
  private readonly deps: AutoReactionOptions;
  private settings: AutoReactionSettings;
  private timer: NodeJS.Timeout | null = null;
  private checking = false;
  private consecutiveFailures = 0;
  private lastCheckAt: string | null = null;
  private lastActionAt: string | null = null;
  private lastAction: string | null = null;

  constructor(deps: AutoReactionOptions) {
    this.deps = deps;
    this.settings = mergeSettings(
      {
        enabled: false,
        intervalMs: 60 * 1000,
        failureThreshold: 3,
        action: "restart",
        cooldownMs: 5 * 60 * 1000,
      },
      deps.initialSettings,
    );
    if (this.settings.enabled) this.start();
  }

  getState(): AutoReactionState {
    return {
      settings: { ...this.settings },
      running: this.timer !== null,
      lastCheckAt: this.lastCheckAt,
      consecutiveFailures: this.consecutiveFailures,
      lastActionAt: this.lastActionAt,
      lastAction: this.lastAction,
    };
  }

  configure(patch: Partial<AutoReactionSettings>): AutoReactionState {
    this.settings = mergeSettings(this.settings, patch);
    if (this.settings.enabled) this.start();
    else this.stop();
    return this.getState();
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      // Не тратим ресурсы, когда движок выключен или идёт автоподбор.
      if (this.deps.processManager.currentStatus().state !== "running") return;
      if (this.deps.isPaused?.() === true) return;
      void this.checkNow().catch((error: unknown) => {
        this.deps.onLog(
          "error",
          `Авто-реакция: ошибка проверки — ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, this.settings.intervalMs);
    this.timer.unref();
    this.deps.onLog("info", "Авто-реакция включена");
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.deps.onLog("info", "Авто-реакция выключена");
  }

  async checkNow(): Promise<HealthReport> {
    if (this.checking) {
      throw new Error("Проверка сети уже выполняется");
    }
    this.checking = true;
    try {
      // Ping-цели не показывают обход DPI и только создают лишние процессы.
      const allTargets = this.deps.loadTargets();
      const targets = {
        ...allTargets,
        targets: allTargets.targets.filter((target) => target.kind !== "ping"),
      };
      const report = await this.deps.healthCheck.check(targets, {
        timeoutMs: 3000,
        concurrency: 8,
      });
      this.lastCheckAt = new Date().toISOString();

      if (report.failed > 0) {
        this.consecutiveFailures += 1;
        this.deps.onLog(
          "warn",
          `Авто-реакция: неудачных проверок ${report.failed} из ${report.total} (подряд: ${this.consecutiveFailures})`,
        );
      } else {
        this.consecutiveFailures = 0;
      }

      if (
        this.settings.enabled &&
        this.consecutiveFailures >= this.settings.failureThreshold &&
        this.cooldownPassed()
      ) {
        await this.react(report);
      }
      return report;
    } finally {
      this.checking = false;
    }
  }

  private async react(report: HealthReport): Promise<void> {
    const message = `Недоступно целей: ${report.failed} из ${report.total}`;
    this.lastActionAt = new Date().toISOString();
    this.lastAction = message;
    this.consecutiveFailures = 0;

    if (this.settings.action === "notify" || this.settings.action === "restart-and-notify") {
      this.deps.notify("Zaiq: проблемы с сетью", message);
    }

    if (this.settings.action === "restart" || this.settings.action === "restart-and-notify") {
      const status = await this.deps.processManager.getStatus();
      if (status.state !== "running") {
        this.deps.onLog("warn", "Авто-реакция: процесс не запущен, перезапуск пропущен");
        return;
      }
      const profileId = status.profileId ?? this.deps.getFallbackPresetId();
      this.deps.onLog("warn", `Авто-реакция: перезапуск профиля ${profileId}`);
      await this.deps.processManager.start(profileId);
    }

    this.deps.onAction(message);
  }

  private cooldownPassed(): boolean {
    if (this.lastActionAt === null) return true;
    const elapsed = Date.now() - Date.parse(this.lastActionAt);
    return Number.isFinite(elapsed) && elapsed >= this.settings.cooldownMs;
  }
}
