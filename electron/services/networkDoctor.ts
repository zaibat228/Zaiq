import { existsSync } from "node:fs";
import path from "node:path";
import type {
  DoctorCheck,
  DoctorFixResult,
  DoctorReport,
  LogLevel,
  TargetsConfig,
} from "../../src/types/zaiq";
import type { DnsBypass } from "./dnsBypass";
import { isSuspectMetaAddress, resolveViaDoh } from "./dohResolver";
import type { HealthCheck } from "./healthCheck";
import type { ProcessManager } from "./processManager";
import type { SettingsStore } from "./settingsStore";
import type { TGzaiqfix } from "./tgzaiqfix";
import type { TikTokBypass } from "./tiktokBypass";

interface NetworkDoctorOptions {
  projectRoot: string;
  isAdmin: () => Promise<boolean>;
  processManager: ProcessManager;
  dnsBypass: DnsBypass;
  healthCheck: HealthCheck;
  tgzaiqfix: TGzaiqfix;
  tiktok: TikTokBypass;
  store: SettingsStore;
  loadTargets: () => TargetsConfig;
  onLog: (level: LogLevel, message: string) => void;
}

const MAX_SAMPLE_TARGETS = 8;

function statusText(status: DoctorCheck["status"]): string {
  switch (status) {
    case "ok":
      return "ок";
    case "warn":
      return "внимание";
    case "fail":
      return "ошибка";
    case "running":
      return "проверка";
    default:
      return "ожидание";
  }
}

/** Network Doctor: чек-лист состояния сети/движка и автоисправление типовых проблем. */
export class NetworkDoctor {
  private readonly deps: NetworkDoctorOptions;

  constructor(deps: NetworkDoctorOptions) {
    this.deps = deps;
  }

  async run(): Promise<DoctorReport> {
    const startedAt = new Date().toISOString();
    {
      const checks: DoctorCheck[] = [];
      const settings = this.deps.store.get();
      const status = await this.deps.processManager.getStatus();

      const admin = await this.deps.isAdmin();
      checks.push({
        id: "admin",
        title: "Права администратора",
        status: admin ? "ok" : "fail",
        detail: admin
          ? "Zaiq запущен с повышенными правами"
          : "Нет прав администратора — драйвер перехвата может не запуститься",
        fixable: false,
      });

      const exe = path.join(this.deps.projectRoot, "runtime", "bin", "zaiq-engine.exe");
      const configOk = existsSync(path.join(this.deps.projectRoot, "config", "presets.json"))
        && existsSync(path.join(this.deps.projectRoot, "config", "targets.json"));
      checks.push({
        id: "engine-files",
        title: "Файлы движка и конфигурация",
        status: existsSync(exe) && configOk ? "ok" : "fail",
        detail: existsSync(exe)
          ? configOk
            ? "Движок и конфигурация на месте"
            : "Не найдены presets.json или targets.json"
          : "Не найден runtime/bin/zaiq-engine.exe",
        fixable: false,
      });

      checks.push({
        id: "driver",
        title: "Драйвер WinDivert",
        status: status.driver.filePresent ? "ok" : "fail",
        detail: status.driver.filePresent
          ? `Файлы драйвера на месте · служба: ${status.driver.serviceState === "running" ? "работает" : status.driver.serviceState === "stopped" ? "остановлена" : status.driver.serviceState === "absent" ? "появится при запуске движка" : "неизвестно"}`
          : "В runtime/bin нет WinDivert.dll или WinDivert64.sys",
        fixable: !status.driver.filePresent ? false : status.driver.serviceState === "stopped",
      });

      const engineActive = status.state === "running" || status.state === "starting";
      checks.push({
        id: "engine",
        title: "Сетевой движок",
        status:
          status.state === "running"
            ? "ok"
            : status.state === "starting" || status.state === "stopping"
              ? "warn"
              : status.state === "error"
                ? "fail"
                : "warn",
        detail:
          status.state === "running"
            ? `Работает${status.profileName ? `: ${status.profileName}` : ""}`
            : status.state === "error"
              ? status.error ?? "Движок остановился с ошибкой"
              : "Движок выключен — включите защиту на главной",
        fixable: status.state === "error",
      });

      checks.push({
        id: "duplicates",
        title: "Лишние копии движка",
        status: status.duplicatePids.length === 0 ? "ok" : "warn",
        detail:
          status.duplicatePids.length === 0
            ? "Посторонних процессов не найдено"
            : `Найдены процессы движка: PID ${status.duplicatePids.join(", ")}`,
        fixable: status.duplicatePids.length > 0,
      });

      const dnsApplied = this.deps.dnsBypass.isApplied();
      checks.push({
        id: "dns",
        title: "DNS-обход (DoH / NRPT)",
        status: !settings.dnsBypass ? "warn" : engineActive && !dnsApplied ? "warn" : "ok",
        detail: !settings.dnsBypass
          ? "DNS-обход выключен в настройках"
          : engineActive
            ? dnsApplied
              ? "Временные записи hosts и правила NRPT применены"
              : "Движок работает, но DNS-обход не применён"
            : "Применится автоматически при запуске движка",
        fixable: settings.dnsBypass && engineActive && !dnsApplied,
      });

      const proxy = this.deps.tgzaiqfix.getStatus();
      checks.push({
        id: "tgzaiqfix",
        title: "Прокси TGzaiqfix для Telegram",
        status: proxy.running ? "ok" : "warn",
        detail: proxy.running
          ? `Работает на ${proxy.host}:${proxy.port}`
          : "Локальный прокси не запущен",
        fixable: !proxy.running,
      });

      const tiktok = this.deps.tiktok.getState();
      checks.push({
        id: "tiktok",
        title: "TikTok-обход",
        status: tiktok.phase === "error" ? "warn" : "ok",
        detail:
          tiktok.phase === "connected"
            ? `Подключён: ${tiktok.countryName ?? tiktok.country ?? "зарубежный сервер"}`
            : tiktok.phase === "error"
              ? tiktok.error ?? "Ошибка подключения"
              : tiktok.phase === "starting"
                ? "Подбирается сервер…"
                : "Выключен",
        fixable: false,
      });

      // DNS WhatsApp: проверяем, что резолвер отдаёт рабочий адрес (57.144.x), а не 157.240.x/31.13.x.
      const whatsappAddresses = await resolveViaDoh("web.whatsapp.com", 2500).catch(() => []);
      const whatsapp = whatsappAddresses[0] ?? null;
      checks.push({
        id: "whatsapp-dns",
        title: "DNS WhatsApp (Яндекс-резолвер)",
        status: whatsapp === null || isSuspectMetaAddress(whatsapp) ? "warn" : "ok",
        detail:
          whatsapp === null
            ? "Не удалось получить адрес web.whatsapp.com"
            : isSuspectMetaAddress(whatsapp)
              ? `Резолвер вернул недоступный адрес ${whatsapp}`
              : `web.whatsapp.com → ${whatsapp} (рабочий адрес)`,
        fixable: whatsapp === null || isSuspectMetaAddress(whatsapp),
      });

      // Выборочная проверка доступности включённых сервисов.
      const allTargets = this.deps.loadTargets();
      const disabled = new Set(settings.disabledCategories);
      const seenCategories = new Set<string>();
      const sample = [];
      for (const target of allTargets.targets) {
        if (target.kind !== "https") continue;
        if (disabled.has(target.category) || seenCategories.has(target.category)) continue;
        seenCategories.add(target.category);
        sample.push(target);
        if (sample.length >= MAX_SAMPLE_TARGETS) break;
      }
      if (sample.length === 0) {
        checks.push({
          id: "targets",
          title: "Доступность сервисов",
          status: "warn",
          detail: "Все сервисы выключены — нечего проверять",
          fixable: false,
        });
      } else {
        const report = await this.deps.healthCheck.check(
          { ...allTargets, targets: sample },
          { timeoutMs: 2500, concurrency: Math.min(8, sample.length) },
        );
        const failedCategories = [
          ...new Set(
            report.results
              .filter((result) => result.status !== "ok")
              .map((result) => result.category),
          ),
        ];
        checks.push({
          id: "targets",
          title: "Доступность сервисов",
          status:
            report.failed === 0 ? "ok" : report.passed === 0 ? "fail" : "warn",
          detail:
            report.failed === 0
              ? `Отвечают все проверенные сервисы (${report.passed} из ${report.total})`
              : `Доступно ${report.passed} из ${report.total}${failedCategories.length > 0 ? ` · не отвечают: ${failedCategories.slice(0, 4).join(", ")}` : ""}`,
          fixable: report.failed > 0,
        });
      }

      const failed = checks.filter((check) => check.status === "fail").length;
      const warned = checks.filter((check) => check.status === "warn").length;
      const ok = failed === 0 && warned === 0;
      const summary =
        ok
          ? "Все проверки пройдены — сеть и обход работают штатно"
          : failed > 0
            ? `Найдено ошибок: ${failed}, предупреждений: ${warned}`
            : `Предупреждений: ${warned} — можно попробовать автоисправление`;
      const report: DoctorReport = {
        startedAt,
        finishedAt: new Date().toISOString(),
        ok,
        checks,
        summary,
      };
      this.deps.onLog(
        ok ? "info" : "warn",
        `Network Doctor: ${summary} (${checks.map((check) => `${check.title}: ${statusText(check.status)}`).join("; ")})`,
      );
      return report;
    }
  }

  async fix(): Promise<DoctorFixResult> {
    const actions: string[] = [];
    const settings = this.deps.store.get();
    const before = await this.deps.processManager.getStatus();
    const wasActive = before.state === "running" || before.state === "starting";
    const profileId = before.profileId ?? settings.presetId;

    const cleanup = await this.deps.processManager.cleanup();
    actions.push(...cleanup.actions);

    try {
      await this.deps.dnsBypass.restore();
      actions.push("DNS-обход сброшен (временные записи hosts и правила NRPT удалены)");
    } catch (error) {
      actions.push(
        `Не удалось сбросить DNS-обход: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!this.deps.tgzaiqfix.getStatus().running) {
      try {
        await this.deps.tgzaiqfix.start();
        actions.push("Прокси TGzaiqfix перезапущен");
      } catch (error) {
        actions.push(
          `Не удалось запустить TGzaiqfix: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (wasActive) {
      try {
        const status = await this.deps.processManager.start(profileId);
        actions.push(
          status.state === "running"
            ? `Профиль «${status.profileName ?? profileId}» перезапущен, DNS-обход применён заново`
            : `Не удалось перезапустить профиль: ${status.error ?? status.state}`,
        );
      } catch (error) {
        actions.push(
          `Не удалось перезапустить движок: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else {
      actions.push("Движок был выключен — оставлен в ожидании");
    }

    this.deps.onLog("info", `Network Doctor: автоисправление — ${actions.join("; ")}`);
    const report = await this.run();
    return { actions, report };
  }
}
