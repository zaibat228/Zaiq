import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Clock3,
  FolderOpen,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { Card } from "../components/Card";
import { processStateLabel, processStateTone } from "../lib/format";
import type {
  AppInfo,
  CleanupResult,
  HealthReport,
  HealthStatus,
  ListInfo,
  LogEntry,
  LogLevel,
  ProcessStatus,
  TargetCheckResult,
  TargetsConfig,
  TGzaiqfixStats,
  ZaiqSettings,
} from "../types/zaiq";

const MAX_LOGS = 400;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function logTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

interface CheckItem {
  key: string;
  label: string;
  detail: string;
  ok: boolean;
  critical: boolean;
}

function HealthBadge({ status }: { status: HealthStatus }) {
  if (status === "ok") {
    return (
      <span className="inline-flex items-center gap-1 text-[#34d399]">
        <CheckCircle2 className="size-3.5" aria-hidden /> ok
      </span>
    );
  }
  if (status === "timeout") {
    return (
      <span className="inline-flex items-center gap-1 text-amber-300">
        <Clock3 className="size-3.5" aria-hidden /> таймаут
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-rose-300">
      <XCircle className="size-3.5" aria-hidden /> fail
    </span>
  );
}

export function DiagnosticsPage() {
  const api = window.zaiqAPI;
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [status, setStatus] = useState<ProcessStatus | null>(null);
  const [targets, setTargets] = useState<TargetsConfig | null>(null);
  const [lists, setLists] = useState<ListInfo[]>([]);
  const [settings, setSettings] = useState<ZaiqSettings | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState<LogLevel | "all">("all");
  const [autoScroll, setAutoScroll] = useState(true);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [cleanup, setCleanup] = useState<CleanupResult | null>(null);
  const [siteHost, setSiteHost] = useState("");
  const [siteResult, setSiteResult] = useState<TargetCheckResult | null>(null);
  const [tgzaiqfix, setTGzaiqfix] = useState<TGzaiqfixStats | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  async function reloadEnvironment(): Promise<void> {
    const [info, nextStatus, nextTargets, nextLists, nextSettings, nextTelegram] = await Promise.all([
      api.app.info(),
      api.process.status(),
      api.targets.list(),
      api.lists.list(),
      api.settings.get(),
      api.tgzaiqfix.status(),
    ]);
    setAppInfo(info);
    setStatus(nextStatus);
    setTargets(nextTargets);
    setLists(nextLists);
    setSettings(nextSettings);
    setTGzaiqfix(nextTelegram);
  }

  useEffect(() => {
    let mounted = true;
    const unsubscribeStatus = api.process.onStatus((next) => setStatus(next));
    const unsubscribeLogs = api.logs.onEntry((entry) => {
      if (mounted) setLogs((current) => [...current, entry].slice(-MAX_LOGS));
    });

    void Promise.all([
      api.app.info(),
      api.process.status(),
      api.targets.list(),
      api.lists.list(),
      api.settings.get(),
      api.logs.list(MAX_LOGS),
      api.tgzaiqfix.status(),
    ])
      .then(([info, nextStatus, nextTargets, nextLists, nextSettings, snapshot, nextTelegram]) => {
        if (!mounted) return;
        setAppInfo(info);
        setStatus(nextStatus);
        setTargets(nextTargets);
        setLists(nextLists);
        setSettings(nextSettings);
        setLogs(snapshot.entries.slice(-MAX_LOGS));
        setTGzaiqfix(nextTelegram);
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(errorMessage(loadError));
      });

    const tgzaiqfixTimer = window.setInterval(() => {
      void api.tgzaiqfix
        .status()
        .then((next) => {
          if (mounted) setTGzaiqfix(next);
        })
        .catch(() => undefined);
    }, 5000);

    return () => {
      mounted = false;
      window.clearInterval(tgzaiqfixTimer);
      unsubscribeStatus();
      unsubscribeLogs();
    };
  }, [api]);

  async function openTgzaiqfix(): Promise<void> {
    setError(null);
    try {
      await api.tgzaiqfix.open();
      setNotice("В Telegram открыто окно прокси. Нажмите «Подключить прокси», если он ещё не активен.");
    } catch (openError: unknown) {
      setError(errorMessage(openError));
    }
  }

  const filteredLogs = logs.filter((entry) => {
    if (level !== "all" && entry.level !== level) return false;
    const query = search.trim().toLowerCase();
    if (query.length === 0) return true;
    return (
      entry.message.toLowerCase().includes(query) ||
      entry.stream.toLowerCase().includes(query)
    );
  });

  useEffect(() => {
    if (!autoScroll) return;
    const element = logRef.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [filteredLogs.length, autoScroll, level, search]);

  async function runHealthCheck(): Promise<void> {
    if (busy !== null) return;
    setBusy("health");
    setError(null);
    try {
      const report = await api.health.check({ timeoutMs: settings?.healthTimeoutMs ?? 4000 });
      setHealth(report);
      if (report.failed === 0) {
        setStatus(await api.process.status());
      }
    } catch (healthError) {
      setError(errorMessage(healthError));
    } finally {
      setBusy(null);
    }
  }

  async function fixEngine(): Promise<void> {
    if (busy !== null) return;
    if (!window.confirm("Остановить сетевой движок и службу драйвера перехвата? Текущий профиль будет отключён.")) {
      return;
    }
    setBusy("cleanup");
    setError(null);
    try {
      const result = await api.process.cleanup();
      setCleanup(result);
      setStatus(result.status);
    } catch (cleanupError) {
      setError(errorMessage(cleanupError));
    } finally {
      setBusy(null);
    }
  }

  async function clearLogs(): Promise<void> {
    if (busy !== null) return;
    setBusy("logs");
    setError(null);
    try {
      await api.logs.clear();
      setLogs([]);
    } catch (clearError) {
      setError(errorMessage(clearError));
    } finally {
      setBusy(null);
    }
  }

  async function refreshAll(): Promise<void> {
    if (busy !== null) return;
    setBusy("reload");
    setError(null);
    try {
      await reloadEnvironment();
      const snapshot = await api.logs.list(MAX_LOGS);
      setLogs(snapshot.entries.slice(-MAX_LOGS));
    } catch (reloadError) {
      setError(errorMessage(reloadError));
    } finally {
      setBusy(null);
    }
  }

  async function checkSite(): Promise<void> {
    if (busy !== null) return;
    const host = siteHost.trim();
    if (host.length === 0) {
      setError("Укажите домен или IP-адрес для проверки");
      return;
    }
    setBusy("site");
    setError(null);
    setNotice(null);
    try {
      setSiteResult(await api.health.checkSite(host, settings?.healthTimeoutMs ?? 4000));
    } catch (siteError) {
      setError(errorMessage(siteError));
    } finally {
      setBusy(null);
    }
  }

  async function copyReport(): Promise<void> {
    const lines: string[] = [
      `Zaiq ${appInfo?.version ?? ""} — диагностический отчёт`,
      `Дата: ${new Date().toLocaleString("ru-RU")}`,
      `Платформа: ${appInfo?.platform ?? "—"}`,
      `Права: ${appInfo?.isAdmin ? "администратор" : "пользователь"}`,
      `Модуль движка: ${appInfo?.engineReady ? "готов" : "не найден"}`,
      `Драйвер: ${status?.driver.filePresent ? "файлы на месте" : "файлы отсутствуют"}`,
      `Служба драйвера: ${serviceStateLabel}`,
      ...(settings !== null && settings.disabledCategories.length > 0
        ? [`Выключенные сервисы: ${settings.disabledCategories.join(", ")}`]
        : []),
      "",
      "Чеклист:",
      ...checks.map((check) => `${check.ok ? "[ok]" : "[!]"} ${check.label} — ${check.detail}`),
    ];
    if (health !== null) {
      lines.push("", `Проверка целей: успешно ${health.passed} из ${health.total}`);
      for (const result of health.results) {
        const http = result.httpStatus === null ? "" : ` · HTTP ${result.httpStatus}`;
        lines.push(
          `${result.status === "ok" ? "ok" : result.status} ${result.key} · ${result.latencyMs ?? "—"} мс${http}`,
        );
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join("\r\n"));
      setNotice("Диагностический отчёт скопирован в буфер обмена");
    } catch {
      setError("Буфер обмена недоступен. Попробуйте ещё раз.");
    }
  }

  const serviceStateLabel =
    status?.driver.serviceState === "running"
      ? "работает"
      : status?.driver.serviceState === "stopped"
        ? "остановлена"
        : status?.driver.serviceState === "absent"
          ? "не зарегистрирована"
          : "неизвестно";

  const disabledCategories = settings?.disabledCategories ?? [];
  const disabledCategorySet = new Set(disabledCategories);
  const enabledTargetsCount =
    targets === null
      ? 0
      : targets.targets.filter((target) => !disabledCategorySet.has(target.category)).length;

  const checks: CheckItem[] = [
    {
      key: "admin",
      label: "Права администратора",
      detail:
        appInfo === null
          ? "Проверка…"
          : appInfo.isAdmin
            ? "Запущено с повышенными правами"
            : "Обычные права: драйвер перехвата может не запуститься",
      ok: appInfo?.isAdmin === true,
      critical: true,
    },
    {
      key: "engine",
      label: "Файлы движка и конфигурация",
      detail:
        appInfo === null
          ? "Проверка…"
          : appInfo.engineReady
            ? "Модуль движка, presets.json и targets.json на месте"
            : "Не найден модуль движка или файлы config",
      ok: appInfo?.engineReady === true,
      critical: true,
    },
    {
      key: "driver",
      label: "Файлы драйвера перехвата",
      detail: status?.driver.filePresent ? "Файлы драйвера на месте" : "Файлы драйвера отсутствуют",
      ok: status?.driver.filePresent === true,
      critical: true,
    },
    {
      key: "service",
      label: "Служба драйвера перехвата",
      detail: `Состояние: ${serviceStateLabel}`,
      ok: status?.driver.serviceState === "running",
      critical: true,
    },
    {
      key: "targets",
      label: "Цели проверки сети",
      detail:
        targets === null
          ? "Проверка…"
          : disabledCategories.length > 0
            ? `Загружено целей: ${targets.targets.length} · проверяется ${enabledTargetsCount} (выключено сервисов: ${disabledCategories.length})`
            : `Загружено целей: ${targets.targets.length}`,
      ok: enabledTargetsCount > 0,
      critical: false,
    },
    {
      key: "lists",
      label: "Списки маршрутизации",
      detail:
        lists.length === 0
          ? "Проверка…"
          : `Найдено списков: ${lists.filter((item) => item.exists).length} из ${lists.length}`,
      ok: lists.length > 0 && lists.some((item) => item.exists),
      critical: false,
    },
    {
      key: "duplicates",
      label: "Зависшие процессы движка",
      detail:
        status === null
          ? "Проверка…"
          : status.duplicatePids.length === 0
            ? "Дублей не найдено"
            : `Найдены PID: ${status.duplicatePids.join(", ")}`,
      ok: status !== null && status.duplicatePids.length === 0,
      critical: false,
    },
  ];

  const failedChecks = checks.filter((check) => !check.ok);
  const sortedResults = health
    ? [...health.results].sort((a, b) => {
        const rank = (value: HealthStatus): number =>
          value === "ok" ? 2 : value === "timeout" ? 1 : 0;
        return rank(a.status) - rank(b.status);
      })
    : [];
  const failingResults = sortedResults.filter((result) => result.status !== "ok");
  const instagramFailed =
    sortedResults.some((result) => result.category === "instagram") &&
    sortedResults
      .filter((result) => result.category === "instagram")
      .every((result) => result.status !== "ok");
  const telegramFailed =
    sortedResults.some((result) => result.category === "telegram") &&
    sortedResults
      .filter((result) => result.category === "telegram")
      .every((result) => result.status !== "ok");

  const levelOptions: { value: LogLevel | "all"; label: string }[] = [
    { value: "all", label: "Все" },
    { value: "info", label: "Info" },
    { value: "warn", label: "Warn" },
    { value: "error", label: "Error" },
  ];

  return (
    <div className="flex flex-col gap-5">
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-[15px] text-rose-200">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-3 rounded-xl border border-[#34d399]/30 bg-[#34d399]/10 px-4 py-3 text-[15px] text-[#b5ffd4]">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#34d399]" aria-hidden />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          title="Чеклист"
          subtitle={`Проверка окружения · проблем: ${failedChecks.length}`}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void copyReport()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[12px] text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399]"
              >
                <ClipboardCopy className="size-3.5" aria-hidden />
                Отчёт
              </button>
              <button
                type="button"
                onClick={() => void api.app.openFolder("engine")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[12px] text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399]"
              >
                <FolderOpen className="size-3.5" aria-hidden />
                runtime
              </button>
              <button
                type="button"
                onClick={() => void refreshAll()}
                disabled={busy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[12px] text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-60"
              >
                <RefreshCw className={`size-3.5 ${busy === "reload" ? "animate-spin" : ""}`} aria-hidden />
                Обновить
              </button>
            </div>
          }
        >
          <ul className="space-y-1.5">
            {checks.map((check) => (
              <li
                key={check.key}
                className={`flex items-start gap-2.5 rounded-lg border px-2.5 py-2 ${
                  check.ok
                    ? "border-white/5 bg-white/[0.02]"
                    : check.critical
                      ? "border-rose-400/25 bg-rose-500/5"
                      : "border-amber-400/25 bg-amber-400/5"
                }`}
              >
                {check.ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#34d399]" aria-hidden />
                ) : (
                  <ShieldAlert
                    className={`mt-0.5 size-4 shrink-0 ${check.critical ? "text-rose-300" : "text-amber-300"}`}
                    aria-hidden
                  />
                )}
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-slate-200">{check.label}</p>
                  <p
                    className={`mt-0.5 text-[12px] ${
                      check.ok ? "text-slate-500" : check.critical ? "text-rose-200/80" : "text-amber-200/80"
                    }`}
                  >
                    {check.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/5 pt-3 text-[12px] text-slate-500">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${processStateTone(status?.state ?? "stopped")}`}
            >
              <span className="size-1.5 rounded-full bg-current" />
              {processStateLabel(status?.state ?? "stopped")}
            </span>
            {status?.profileName && <span className="truncate">Профиль: {status.profileName}</span>}
            {status && status.uptimeMs > 0 && (
              <span>Аптайм: {Math.floor(status.uptimeMs / 1000)} с</span>
            )}
          </div>
        </Card>

        <Card
          title="Что отвалилось"
          subtitle={
            health === null
              ? "Проверка доступности включённых сервисов"
              : `Успешно ${health.passed} из ${health.total} за ${(health.durationMs / 1000).toFixed(1)} с`
          }
          actions={
            <button
              type="button"
              onClick={() => void runHealthCheck()}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#34d399]/30 bg-[#34d399]/10 px-3 py-1.5 text-[12px] font-medium text-[#34d399] transition hover:bg-[#34d399]/15 disabled:opacity-60"
            >
              {busy === "health" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Stethoscope className="size-3.5" aria-hidden />
              )}
              Проверить
            </button>
          }
        >
          {health === null ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <ShieldCheck className="size-8 text-slate-600" aria-hidden />
              <p className="max-w-sm text-[13px] leading-relaxed text-slate-500">
                Тест проверит включённые сервисы из блока «Сервисы» на главной: Discord, YouTube,
                Steam, Twitch, Epic Games, Riot Games, игры, мессенджеры, соцсети и рабочие сервисы —
                каждый включается отдельно. Выключенные в «Настроить» сервисы не проверяются, а их
                трафик идёт напрямую. Если профиль не запущен, будут видны проблемы обычного
                подключения.
              </p>
              {status?.state !== "running" && (
                <p className="inline-flex items-center gap-1.5 text-[12px] text-amber-300">
                  <AlertTriangle className="size-3.5" aria-hidden />
                  Процесс не запущен — сначала включите профиль
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="rounded-full border border-[#34d399]/30 bg-[#34d399]/10 px-2.5 py-1 text-[#34d399]">
                  Успешно: {health.passed}
                </span>
                <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-rose-200">
                  Проблем: {health.failed}
                </span>
                {failingResults.length > 0 && (
                  <span className="text-slate-500">
                    {failingResults.map((result) => result.key).join(", ")}
                  </span>
                )}
              </div>
              <div className="max-h-60 overflow-y-auto rounded-lg border border-white/5">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 bg-[#0e131b] text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Цель</th>
                      <th className="px-3 py-2 font-medium">Статус</th>
                      <th className="px-3 py-2 font-medium">Задержка</th>
                      <th className="px-3 py-2 font-medium">Ошибка</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedResults.map((result) => (
                      <tr key={result.key} className="border-t border-white/5 text-slate-300">
                        <td className="px-3 py-1.5">
                          <span className="block">{result.key}</span>
                          <span className="block text-[11px] text-slate-500">{result.category}</span>
                        </td>
                        <td className="px-3 py-1.5">
                          <HealthBadge status={result.status} />
                        </td>
                        <td className="px-3 py-1.5">
                          {result.latencyMs === null ? "—" : `${result.latencyMs} мс`}
                        </td>
                        <td className="max-w-40 truncate px-3 py-1.5 text-[12px] text-rose-200/70" title={result.error ?? undefined}>
                          {result.error ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {status?.state === "running" && instagramFailed && (
                <p className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-[12px] leading-relaxed text-amber-200/80">
                  Instagram не прошёл проверку: провайдер блокирует IP-адреса сервиса, а не только DNS или SNI.
                  Обход DPI не помогает при IP-блокировке — нужен VPN или прокси.
                </p>
              )}
              {status?.state === "running" && telegramFailed && (
                <p className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-[12px] leading-relaxed text-amber-200/80">
                  Telegram не прошёл проверку: IP-адреса дата-центров могут быть заблокированы провайдером.
                  Включите профиль с обходом DPI и опцию «Обходить DNS-подмену через DoH» — веб-версия
                  переключится на рабочий IP. Для приложения Telegram используйте встроенный прокси
                  TGzaiqfix в блоке ниже (кнопка «Подключить в Telegram»).
                </p>
              )}
            </div>
          )}
        </Card>
      </div>

      <Card
        title="TGzaiqfix"
        subtitle="Встроенный локальный MTProto-прокси Zaiq для Telegram — работает, только пока запущен Zaiq"
        actions={
          <button
            type="button"
            onClick={() => void openTgzaiqfix()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#34d399]/30 bg-[#34d399]/10 px-3 py-1.5 text-[12px] font-medium text-[#34d399] transition hover:bg-[#34d399]/15"
          >
            <Send className="size-3.5" aria-hidden />
            Подключить в Telegram
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-slate-400">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
              tgzaiqfix?.running
                ? "border-[#34d399]/30 bg-[#34d399]/10 text-[#34d399]"
                : "border-rose-400/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            <span className="size-1.5 rounded-full bg-current" />
            {tgzaiqfix?.running ? "Прокси активен" : "Прокси не запущен"}
          </span>
          <span className="font-mono text-slate-300">
            {tgzaiqfix ? `${tgzaiqfix.host}:${tgzaiqfix.port}` : "127.0.0.1:1443"}
          </span>
          <span>Активных подключений: {tgzaiqfix?.activeConnections ?? 0}</span>
          <span>Всего: {tgzaiqfix?.totalConnections ?? 0}</span>
          {tgzaiqfix && (tgzaiqfix.bytesUp > 0 || tgzaiqfix.bytesDown > 0) && (
            <span>
              Трафик: {(tgzaiqfix.bytesUp / 1024).toFixed(1)} КБ ↑ /{" "}
              {(tgzaiqfix.bytesDown / 1024).toFixed(1)} КБ ↓
            </span>
          )}
        </div>
        {tgzaiqfix?.lastError && !tgzaiqfix.lastError.includes("CF-прокси") && (
          <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-[12px] leading-relaxed text-amber-200/80">
            Ошибка прокси: {tgzaiqfix.lastError}
          </p>
        )}
        <p className="mt-3 text-[13px] leading-relaxed text-slate-500">
          Telegram Desktop должен использовать MTProto-прокси{" "}
          <span className="font-mono text-slate-300">127.0.0.1:1443</span> с секретом{" "}
          <span className="font-mono text-slate-300">{tgzaiqfix ? `dd${tgzaiqfix.secret}` : "dd…"}</span>. Кнопка выше
          открывает готовое окно подключения. Закройте Zaiq — TGzaiqfix остановится, и Telegram перестанет
          подключаться через него.
        </p>
      </Card>

      <Card
        title="Проверка адреса"
        subtitle="Произвольный домен или IP-адрес: доступность, задержка и HTTP-статус"
      >
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            void checkSite();
          }}
        >
          <label className="relative block flex-1">
            <Globe
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
            <input
              value={siteHost}
              onChange={(event) => setSiteHost(event.target.value)}
              placeholder="example.com или 1.1.1.1"
              className="w-full rounded-lg border border-white/10 bg-[#0b0f15] py-2 pl-9 pr-3 text-[15px] text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-[#34d399]/40"
            />
          </label>
          <button
            type="submit"
            disabled={busy !== null}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#34d399] px-4 py-2 text-[13px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-50"
          >
            {busy === "site" ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Search className="size-3.5" aria-hidden />
            )}
            Проверить
          </button>
        </form>
        {siteResult !== null && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-[12px] text-slate-400">
            <HealthBadge status={siteResult.status} />
            <span className="truncate font-mono text-[12px] text-slate-300" title={siteResult.target}>
              {siteResult.target}
            </span>
            <span>
              Задержка:{" "}
              <span className="text-slate-200">
                {siteResult.latencyMs === null ? "—" : `${siteResult.latencyMs} мс`}
              </span>
            </span>
            {siteResult.httpStatus !== null && (
              <span>
                HTTP: <span className="text-slate-200">{siteResult.httpStatus}</span>
              </span>
            )}
            {siteResult.error !== null && (
              <span className="text-rose-300/80">{siteResult.error}</span>
            )}
          </div>
        )}
      </Card>

      <Card
        title="Драйвер и аварийная очистка"
        subtitle={`Служба: ${serviceStateLabel} · файлы: ${status?.driver.filePresent ? "на месте" : "отсутствуют"}`}
        actions={
          <button
            type="button"
            onClick={() => void fixEngine()}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[12px] font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-60"
          >
            {busy === "cleanup" ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Stethoscope className="size-3.5" aria-hidden />
            )}
            Починить драйвер
          </button>
        }
      >
        {cleanup === null ? (
          <p className="text-[13px] leading-relaxed text-slate-500">
            Если профиль не запускается или остался зависший процесс движка — очистка остановит
            процесс и службу драйвера перехвата. Запустите Zaiq от администратора для повторного старта.
          </p>
        ) : (
          <ul className="space-y-1 text-[13px] text-slate-300">
            <li className="flex items-center gap-2">
              {cleanup.status.state === "stopped" ? (
                <CheckCircle2 className="size-3.5 text-[#34d399]" aria-hidden />
              ) : (
                <AlertTriangle className="size-3.5 text-amber-300" aria-hidden />
              )}
              Итоговое состояние: {processStateLabel(cleanup.status.state)}
            </li>
            {cleanup.actions.map((action) => (
              <li key={action} className="pl-5 text-slate-400">
                {action}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Логи сетевого движка"
        subtitle={`Показано ${filteredLogs.length} из ${logs.length}`}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <label className="relative block">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500"
                aria-hidden
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Поиск по логам"
                className="w-52 rounded-lg border border-white/10 bg-[#0b0f15] py-1.5 pl-8 pr-3 text-[13px] text-slate-200 outline-none transition focus:border-[#34d399]/40"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-slate-400">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(event) => setAutoScroll(event.target.checked)}
                className="size-3.5 accent-[#34d399]"
              />
              Автоскролл
            </label>
            <button
              type="button"
              onClick={() => void clearLogs()}
              disabled={busy !== null || logs.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[12px] text-slate-300 transition hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-50"
            >
              {busy === "logs" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Trash2 className="size-3.5" aria-hidden />
              )}
              Очистить
            </button>
          </div>
        }
      >
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {levelOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setLevel(option.value)}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium uppercase tracking-wide transition ${
                level === option.value
                  ? "border-[#34d399]/40 bg-[#34d399]/10 text-[#34d399]"
                  : "border-white/10 text-slate-500 hover:text-slate-300"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div
          ref={logRef}
          className="h-72 overflow-y-auto rounded-lg border border-white/5 bg-[#070a0e] p-2 font-mono text-[12px] leading-relaxed"
        >
          {filteredLogs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-slate-600">
              <Terminal className="size-6" aria-hidden />
              <span>{logs.length === 0 ? "Логов пока нет" : "Ничего не найдено"}</span>
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="flex items-start gap-2">
                <span className="shrink-0 tabular-nums text-slate-600">{logTime(entry.timestamp)}</span>
                <span
                  className={`w-9 shrink-0 uppercase ${
                    entry.level === "error"
                      ? "text-rose-400"
                      : entry.level === "warn"
                        ? "text-amber-400"
                        : "text-slate-500"
                  }`}
                >
                  {entry.level}
                </span>
                <span className="w-12 shrink-0 text-slate-600">{entry.stream}</span>
                <span
                  className={`min-w-0 whitespace-pre-wrap break-words ${
                    entry.level === "error"
                      ? "text-rose-200"
                      : entry.level === "warn"
                        ? "text-amber-100/90"
                        : "text-slate-300"
                  }`}
                >
                  {entry.message}
                </span>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
