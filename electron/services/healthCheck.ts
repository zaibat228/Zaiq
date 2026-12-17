import { execFile } from "node:child_process";
import https from "node:https";
import { promisify } from "node:util";
import { createFixedLookup, resolvePublicAddress } from "./dohResolver";
import type {
  CheckTarget,
  HealthCheckOptions,
  HealthReport,
  HealthStatus,
  TargetCheckResult,
  TargetsConfig,
} from "../../src/types/zaiq";

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY = 32;

interface HttpsProbeResult {
  httpStatus: number;
  latencyMs: number;
}

export interface HealthCheckDeps {
  /** Рабочий IP для домена, когда DNS-обход активен (например, Telegram). */
  getStaticHost?: (hostname: string) => string | null;
}

export class HealthCheck {
  private readonly getStaticHost: ((hostname: string) => string | null) | null;

  constructor(deps: HealthCheckDeps = {}) {
    this.getStaticHost = deps.getStaticHost ?? null;
  }

  async check(targetsConfig: TargetsConfig, options: HealthCheckOptions = {}): Promise<HealthReport> {
    const timeoutMs = clamp(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500, 30000);
    const concurrency = clamp(options.concurrency ?? DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY);
    const selected = this.selectTargets(targetsConfig, options.targetKeys);

    const startedAt = new Date();
    const failFast = typeof options.failFast === "number" && options.failFast > 0 ? options.failFast : null;
    let failedCount = 0;
    let stopLaunching = false;
    const results = await mapLimit(
      selected,
      concurrency,
      async (target) => {
        const result = await this.checkTarget(target, timeoutMs);
        if (result.status !== "ok") {
          failedCount += 1;
          if (failFast !== null && failedCount >= failFast) stopLaunching = true;
        }
        return result;
      },
      () => stopLaunching,
    );
    const finishedAt = new Date();
    const passed = results.filter((result) => result.status === "ok").length;

    return {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      total: results.length,
      passed,
      failed: results.length - passed,
      results,
    };
  }

  /** Проверяет произвольный адрес: HTTPS-доступность или ping для IP. */
  async checkSite(host: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<TargetCheckResult> {
    const clean = host.trim().replace(/\s+/g, "");
    if (clean.length === 0) throw new Error("Укажите домен или IP-адрес");
    if (clean.length > 300) throw new Error("Адрес слишком длинный");

    const isIp = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean);
    const isUrl = /^https?:\/\//i.test(clean);
    const target: CheckTarget = isIp
      ? { key: clean, category: "Пользовательская проверка", kind: "ping", host: clean }
      : {
          key: clean,
          category: "Пользовательская проверка",
          kind: "https",
          url: isUrl ? clean : `https://${clean}`,
        };

    return this.checkTarget(target, clamp(timeoutMs, 500, 30000));
  }

  private selectTargets(config: TargetsConfig, keys?: string[]): CheckTarget[] {
    if (!keys || keys.length === 0) return config.targets;
    const wanted = new Set(keys);
    return config.targets.filter((target) => wanted.has(target.key));
  }

  private async checkTarget(target: CheckTarget, timeoutMs: number): Promise<TargetCheckResult> {
    const base = {
      key: target.key,
      category: target.category,
      kind: target.kind,
      target: target.kind === "https" ? target.url : target.host,
    };

    if (target.kind === "ping") {
      return { ...base, ...(await this.ping(target.host, timeoutMs)) };
    }
    return { ...base, ...(await this.probeHttps(target.url, timeoutMs)) };
  }

  private async probeHttps(url: string, timeoutMs: number): Promise<{
    status: HealthStatus;
    latencyMs: number | null;
    httpStatus: number | null;
    error: string | null;
  }> {
    const started = Date.now();
    try {
      const parsed = new URL(url);
      // Статический обход (Telegram) или DoH при DNS-подмене (Instagram).
      const staticAddress = this.getStaticHost?.(parsed.hostname) ?? null;
      const dohAddress =
        staticAddress ?? (await resolvePublicAddress(parsed.hostname, Math.min(2500, timeoutMs)));
      const requestTimeout = Math.max(500, timeoutMs - (Date.now() - started));
      const result: HttpsProbeResult = await new Promise((resolve, reject) => {
        const request = https.request(
          {
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port: parsed.port || 443,
            path: `${parsed.pathname}${parsed.search}`,
            method: "GET",
            timeout: requestTimeout,
            headers: { "user-agent": "Zaiq/0.1", accept: "*/*" },
            ...(dohAddress !== null ? { lookup: createFixedLookup(dohAddress, 4) } : {}),
          },
          (response) => {
            const latencyMs = Date.now() - started;
            const httpStatus = response.statusCode ?? 0;
            response.destroy();
            resolve({ httpStatus, latencyMs });
          },
        );
        request.on("timeout", () => {
          request.destroy(new Error("таймаут"));
        });
        request.on("error", reject);
        request.end();
      });
      return {
        status: result.httpStatus > 0 ? "ok" : "fail",
        latencyMs: result.latencyMs,
        httpStatus: result.httpStatus,
        error: result.httpStatus > 0 ? null : "нет HTTP-ответа",
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const timeout = message.includes("таймаут") || message.includes("timeout");
      return {
        status: timeout ? "timeout" : "fail",
        latencyMs: null,
        httpStatus: null,
        error: message,
      };
    }
  }

  private async ping(host: string, timeoutMs: number): Promise<{
    status: HealthStatus;
    latencyMs: number | null;
    httpStatus: number | null;
    error: string | null;
  }> {
    const started = Date.now();
    try {
      await execFileAsync(
        "ping",
        ["-n", "1", "-w", String(timeoutMs), host],
        { windowsHide: true, timeout: timeoutMs + 1000 },
      );
      return {
        status: "ok",
        latencyMs: Date.now() - started,
        httpStatus: null,
        error: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: /timeout|таймаут/i.test(message) ? "timeout" : "fail",
        latencyMs: null,
        httpStatus: null,
        error: message,
      };
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
  shouldStop?: () => boolean,
): Promise<R[]> {
  const results = new Array<R | undefined>(items.length);
  let cursor = 0;

  async function run(): Promise<void> {
    while (cursor < items.length) {
      if (shouldStop?.()) break;
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined || index >= items.length) continue;
      results[index] = await worker(item);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results.filter((item): item is R => item !== undefined);
}
