import https from "node:https";
import type { AutoHealState, LogLevel } from "../../src/types/zaiq";
import { createFixedLookup, resolvePublicAddress } from "./dohResolver";
import type { ProcessManager } from "./processManager";
import type { StrategyTestStore } from "./strategyTestStore";

/** Интервал фоновой проверки: 6 минут (в пределах 5–10 минут). */
const CHECK_INTERVAL_MS = 6 * 60 * 1000;
const PROBE_TIMEOUT_MS = 4000;
const COOLDOWN_MS = 45 * 1000;

/** Контрольные URL: без обхода DPI они недоступны — значит профиль не работает. */
const CONTROL_URLS = ["https://www.instagram.com/", "https://discord.com/"] as const;

interface AutoHealOptions {
  processManager: ProcessManager;
  strategyTestStore: StrategyTestStore;
  getFallbackProfileId: () => string;
  resolveProfileName: (profileId: string) => string;
  initialEnabled: boolean;
  /** Не проверять, пока идёт автоподбор или обновление. */
  isPaused?: () => boolean;
  /** Переключить профиль с сохранением настроек и перезапуском движка. */
  switchProfile: (profileId: string) => Promise<void>;
  notify: (title: string, body: string) => void;
  onState: (state: AutoHealState) => void;
  onLog: (level: LogLevel, message: string) => void;
}

function probeHead(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    void (async () => {
      let address: string | null = null;
      try {
        const parsed = new URL(url);
        address = await resolvePublicAddress(parsed.hostname, Math.min(2500, timeoutMs));
        if (settled) return;
        const request = https.request(
          {
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port: parsed.port || 443,
            path: `${parsed.pathname}${parsed.search}`,
            method: "HEAD",
            timeout: timeoutMs,
            headers: { "user-agent": "Zaiq/1.0", accept: "*/*" },
            ...(address !== null ? { lookup: createFixedLookup(address, 4) } : {}),
          },
          (response) => {
            const status = response.statusCode ?? 0;
            response.resume();
            response.destroy();
            finish(status > 0);
          },
        );
        request.on("timeout", () => {
          request.destroy(new Error("таймаут"));
          finish(false);
        });
        request.on("error", () => finish(false));
        request.end();
      } catch {
        finish(false);
      }
    })();
    const timer = setTimeout(() => finish(false), timeoutMs + 500);
    timer.unref();
  });
}

/**
 * Auto-Heal: раз в 6 минут проверяет контрольные URL через активный профиль.
 * Если обход перестал работать — перезапускает текущий профиль или переключается
 * на следующую рабочую стратегию из кэша автоподбора и тихо уведомляет в трее.
 */
export class AutoHealService {
  private readonly deps: AutoHealOptions;
  private enabled: boolean;
  private timer: NodeJS.Timeout | null = null;
  private checking = false;
  private consecutiveFailures = 0;
  private lastCheckAt: string | null = null;
  private nextCheckAt: string | null = null;
  private lastActionAt: string | null = null;
  private lastAction: string | null = null;
  private lastError: string | null = null;
  private stopped = false;

  constructor(deps: AutoHealOptions) {
    this.deps = deps;
    this.enabled = deps.initialEnabled;
    if (this.enabled) this.start();
  }

  getState(): AutoHealState {
    return {
      enabled: this.enabled,
      running: this.timer !== null,
      checking: this.checking,
      lastCheckAt: this.lastCheckAt,
      nextCheckAt: this.nextCheckAt,
      lastActionAt: this.lastActionAt,
      lastAction: this.lastAction,
      lastError: this.lastError,
    };
  }

  configure(enabled: boolean): AutoHealState {
    this.enabled = enabled;
    if (enabled) this.start();
    else this.stop();
    this.emit();
    return this.getState();
  }

  start(): void {
    if (this.stopped || this.timer !== null) return;
    this.schedule(CHECK_INTERVAL_MS);
    this.deps.onLog("info", "Auto-Heal включён: проверка каждые 6 минут");
  }

  stop(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.nextCheckAt = null;
  }

  shutdown(): void {
    this.stopped = true;
    this.stop();
  }

  private schedule(delayMs: number): void {
    if (this.stopped || !this.enabled) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.nextCheckAt = new Date(Date.now() + delayMs).toISOString();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick();
    }, delayMs);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    if (this.stopped || !this.enabled) return;
    try {
      if (this.deps.isPaused?.() !== true) {
        const state = this.deps.processManager.currentStatus().state;
        if (state === "running") await this.checkNow();
      }
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
    } finally {
      this.schedule(CHECK_INTERVAL_MS);
      this.emit();
    }
  }

  async checkNow(): Promise<AutoHealState> {
    if (this.checking) return this.getState();
    this.checking = true;
    this.emit();
    try {
      const results = await Promise.all(
        CONTROL_URLS.map((url) => probeHead(url, PROBE_TIMEOUT_MS)),
      );
      this.lastCheckAt = new Date().toISOString();
      if (results.some(Boolean)) {
        this.consecutiveFailures = 0;
        this.lastError = null;
        return this.getState();
      }
      this.consecutiveFailures += 1;
      this.lastError = "Контрольные URL не отвечают";
      this.deps.onLog(
        "warn",
        `Auto-Heal: контрольные URL не отвечают (подряд: ${this.consecutiveFailures})`,
      );
      if (this.enabled && this.cooldownPassed()) await this.heal();
      return this.getState();
    } finally {
      this.checking = false;
      this.emit();
    }
  }

  private cooldownPassed(): boolean {
    if (this.lastActionAt === null) return true;
    const elapsed = Date.now() - Date.parse(this.lastActionAt);
    return !Number.isFinite(elapsed) || elapsed >= COOLDOWN_MS;
  }

  /** Следующая рабочая стратегия из последнего отчёта автоподбора. */
  private pickNextProfile(currentProfileId: string): string | null {
    const report = this.deps.strategyTestStore.latest();
    if (report === null) return null;
    const sorted = [...report.results].sort((a, b) => b.score - a.score);
    const working = sorted.filter((item) => item.error === null && item.total > 0 && item.failed === 0);
    const next = working.find((item) => item.profileId !== currentProfileId);
    if (next !== undefined) return next.profileId;
    const fallback = sorted.find(
      (item) => item.profileId !== currentProfileId && item.passed > 0,
    );
    return fallback?.profileId ?? null;
  }

  private async heal(): Promise<void> {
    const status = this.deps.processManager.currentStatus();
    if (status.state !== "running") return;
    const currentProfileId = status.profileId ?? this.deps.getFallbackProfileId();
    const currentName =
      status.profileName ?? this.deps.resolveProfileName(currentProfileId);
    const nextProfileId = this.pickNextProfile(currentProfileId);
    this.lastActionAt = new Date().toISOString();
    this.consecutiveFailures = 0;

    try {
      if (nextProfileId !== null) {
        const nextName = this.deps.resolveProfileName(nextProfileId);
        this.deps.onLog(
          "warn",
          `Auto-Heal: переключение профиля «${currentName}» → «${nextName}»`,
        );
        await this.deps.switchProfile(nextProfileId);
        this.lastAction = `Профиль «${currentName}» не отвечал — включён «${nextName}»`;
        this.deps.notify("Zaiq: Auto-Heal", this.lastAction);
      } else {
        this.deps.onLog(
          "warn",
          `Auto-Heal: рабочей альтернативы нет — перезапуск «${currentName}»`,
        );
        await this.deps.processManager.start(currentProfileId);
        this.lastAction = `Обход перезапущен: «${currentName}»`;
        this.deps.notify("Zaiq: Auto-Heal", this.lastAction);
      }
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.deps.onLog("error", `Auto-Heal: не удалось восстановить обход — ${this.lastError}`);
    }
  }

  private emit(): void {
    this.deps.onState(this.getState());
  }
}
