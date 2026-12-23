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
      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] font-bold text-accent">
        <CheckCircle2 className="size-3.5" aria-hidden /> ok
      </span>
    );
  }
  if (status === "timeout") {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11.5px] font-bold text-warn">
        <Clock3 className="size-3.5" aria-hidden /> таймаут
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11.5px] font-bold text-danger">
      <XCircle className="size-3.5" aria-hidden /> fail
    </span>
  );
}

interface DiagnosticsPageProps {
  onOpenDoctor?: () => void;
}

export function DiagnosticsPage({ onOpenDoctor }: DiagnosticsPageProps) {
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
        <div className="brutal-panel flex items-start gap-3 border-danger bg-danger-soft px-4 py-3 text-[13.5px] text-danger">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="brutal-panel flex items-start gap-3 border-accent bg-accent-soft px-4 py-3 text-[13.5px] text-soft">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          title="Чеклист"
          subtitle={`Проверка окружения · проблем: ${failedChecks.length}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {onOpenDoctor !== undefined && (
                <button
                  type="button"
                  onClick={onOpenDoctor}
                  className="btn-brutal btn-accent h-8 px-2.5 text-[12px]"
                >
                  <Stethoscope className="size-3.5" aria-hidden />
                  Network Doctor
                </button>
              )}
              <button
                type="button"
                onClick={() => void copyReport()}
                className="btn-brutal h-8 px-2.5 text-[12px]"
              >
                <ClipboardCopy className="size-3.5 text-accent" aria-hidden />
                Отчёт
              </button>
              <button
                type="button"
                onClick={() => void api.app.openFolder("engine")}
                className="btn-brutal h-8 px-2.5 text-[12px]"
              >
                <FolderOpen className="size-3.5 text-accent" aria-hidden />
                runtime
              </button>
              <button
                type="button"
                onClick={() => void refreshAll()}
                disabled={busy !== null}
                className="btn-brutal h-8 px-2.5 text-[12px]"
              >
                <RefreshCw
                  className={`size-3.5 text-accent ${busy === "reload" ? "animate-spin" : ""}`}
                  aria-hidden
                />
                Обновить
              </button>
            </div>
          }
        >
          <ul className="space-y-1.5">
            {checks.map((check) => (
              <li
                key={check.key}
                className={`flex items-start gap-2.5 rounded-[3px] border-[1.5px] px-2.5 py-2 ${
                  check.ok
                    ? "border-line bg-surface2"
                    : check.critical
                      ? "border-danger bg-danger-soft"
                      : "border-warn bg-warn-soft"
                }`}
              >
                {check.ok ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                ) : (
                  <ShieldAlert
                    className={`mt-0.5 size-4 shrink-0 ${check.critical ? "text-danger" : "text-warn"}`}
                    aria-hidden
                  />
                )}
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-ink">{check.label}</p>
                  <p
                    className={`mt-0.5 text-[12px] ${
                      check.ok ? "text-muted" : check.critical ? "text-danger" : "text-warn"
                    }`}
                  >
                    {check.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t-[1.5px] border-line pt-3 font-mono text-[11.5px] text-muted">
            <span className={`brutal-badge ${processStateTone(status?.state ?? "stopped")}`}>
              <span className="size-2 border-[1.5px] border-current bg-current" aria-hidden />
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
              className="btn-brutal btn-accent h-8 px-3 text-[12px]"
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
              <ShieldCheck className="size-8 text-faint" aria-hidden />
              <p className="max-w-sm text-[13px] leading-relaxed text-muted">
                Тест проверит включённые сервисы из блока «Сервисы» на главной: Discord, YouTube,
                Steam, Twitch, Epic Games, Riot Games, игры, мессенджеры, соцсети и рабочие сервисы —
                каждый включается отдельно. Выключенные в «Настроить» сервисы не проверяются, а их
                трафик идёт напрямую. Если профиль не запущен, будут видны проблемы обычного
                подключения.
              </p>
              {status?.state !== "running" && (
                <p className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-warn">
                  <AlertTriangle className="size-3.5" aria-hidden />
                  Процесс не запущен — сначала включите профиль
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="brutal-badge brutal-badge-accent">Успешно: {health.passed}</span>
                <span className="brutal-badge brutal-badge-danger">Проблем: {health.failed}</span>
                {failingResults.length > 0 && (
                  <span className="truncate font-mono text-[11px] text-muted">
                    {failingResults.map((result) => result.key).join(", ")}
                  </span>
                )}
              </div>
              <div className="brutal-inset max-h-60 overflow-y-auto">
                <table className="brutal-table text-[13px]">
                  <thead className="sticky top-0 z-10 bg-surface2 text-muted">
                    <tr>
                      <th>Цель</th>
                      <th>Статус</th>
                      <th>Задержка</th>
                      <th>Ошибка</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedResults.map((result) => (
                      <tr key={result.key} className="text-soft">
                        <td className="px-3 py-1.5">
                          <span className="block font-semibold text-ink">{result.key}</span>
                          <span className="block font-mono text-[10.5px] text-muted">{result.category}</span>
                        </td>
                        <td className="px-3 py-1.5">
                          <HealthBadge status={result.status} />
                        </td>
                        <td className="px-3 py-1.5 font-mono text-[12px]">
                          {result.latencyMs === null ? "—" : `${result.latencyMs} мс`}
                        </td>
                        <td
                          className="max-w-40 truncate px-3 py-1.5 text-[12px] text-danger/80"
                          title={result.error ?? undefined}
                        >
                          {result.error ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {status?.state === "running" && instagramFailed && (
                <p className="brutal-panel border-warn bg-warn-soft px-3 py-2 text-[12px] leading-relaxed text-soft/90">
                  Instagram не прошёл проверку: провайдер блокирует IP-адреса сервиса, а не только DNS или SNI.
                  Обход DPI не помогает при IP-блокировке — нужен VPN или прокси.
                </p>
              )}
              {status?.state === "running" && telegramFailed && (
                <p className="brutal-panel border-warn bg-warn-soft px-3 py-2 text-[12px] leading-relaxed text-soft/90">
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
            className="btn-brutal btn-accent h-8 px-3 text-[12px]"
          >
            <Send className="size-3.5" aria-hidden />
            Подключить в Telegram
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-muted">
          <span
            className={`brutal-badge ${
              tgzaiqfix?.running ? "brutal-badge-accent" : "brutal-badge-danger"
            }`}
          >
            <span className="size-2 border-[1.5px] border-current bg-current" aria-hidden />
            {tgzaiqfix?.running ? "Прокси активен" : "Прокси не запущен"}
          </span>
          <span className="font-mono font-semibold text-soft">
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
          <p className="brutal-panel mt-3 border-warn bg-warn-soft px-3 py-2 text-[12px] leading-relaxed text-soft/90">
            Ошибка прокси: {tgzaiqfix.lastError}
          </p>
        )}
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          Telegram Desktop должен использовать MTProto-прокси{" "}
          <span className="font-mono font-semibold text-soft">127.0.0.1:1443</span> с секретом{" "}
          <span className="font-mono font-semibold text-soft">{tgzaiqfix ? `dd${tgzaiqfix.secret}` : "dd…"}</span>. Кнопка выше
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
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-faint"
              aria-hidden
            />
            <input
              value={siteHost}
              onChange={(event) => setSiteHost(event.target.value)}
              placeholder="example.com или 1.1.1.1"
              className="w-full py-2 pr-3 pl-9 text-[14px]"
            />
          </label>
          <button
            type="submit"
            disabled={busy !== null}
            className="btn-brutal btn-accent h-9 px-4 text-[13px]"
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
          <div className="brutal-inset mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-[12px] text-muted">
            <HealthBadge status={siteResult.status} />
            <span className="truncate font-mono text-[12px] font-semibold text-soft" title={siteResult.target}>
              {siteResult.target}
            </span>
            <span>
              Задержка:{" "}
              <span className="font-mono font-semibold text-ink">
                {siteResult.latencyMs === null ? "—" : `${siteResult.latencyMs} мс`}
              </span>
            </span>
            {siteResult.httpStatus !== null && (
              <span>
                HTTP: <span className="font-mono font-semibold text-ink">{siteResult.httpStatus}</span>
              </span>
            )}
            {siteResult.error !== null && (
              <span className="text-danger/85">{siteResult.error}</span>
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
            className="btn-brutal btn-danger h-8 px-3 text-[12px]"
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
          <p className="text-[13px] leading-relaxed text-muted">
            Если профиль не запускается или остался зависший процесс движка — очистка остановит
            процесс и службу драйвера перехвата. Запустите Zaiq от администратора для повторного старта.
          </p>
        ) : (
          <ul className="space-y-1 text-[13px] text-soft">
            <li className="flex items-center gap-2">
              {cleanup.status.state === "stopped" ? (
                <CheckCircle2 className="size-3.5 text-accent" aria-hidden />
              ) : (
                <AlertTriangle className="size-3.5 text-warn" aria-hidden />
              )}
              Итоговое состояние: {processStateLabel(cleanup.status.state)}
            </li>
            {cleanup.actions.map((action) => (
              <li key={action} className="pl-5 text-muted">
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
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint"
                aria-hidden
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Поиск по логам"
                className="w-52 py-1.5 pr-3 pl-8 text-[13px]"
              />
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-muted">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(event) => setAutoScroll(event.target.checked)}
                className="size-3.5"
              />
              Автоскролл
            </label>
            <button
              type="button"
              onClick={() => void clearLogs()}
              disabled={busy !== null || logs.length === 0}
              className="btn-brutal h-8 px-2.5 text-[12px]"
            >
              {busy === "logs" ? (
                <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
              ) : (
                <Trash2 className="size-3.5 text-danger" aria-hidden />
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
              data-active={level === option.value ? "true" : "false"}
              className="brutal-tab px-2.5 py-1 font-mono text-[11px] font-bold tracking-wide uppercase"
            >
              {option.label}
            </button>
          ))}
        </div>

        <div
          ref={logRef}
          className="brutal-inset h-72 overflow-y-auto bg-bg-deep p-2 font-mono text-[12px] leading-relaxed"
        >
          {filteredLogs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-faint">
              <Terminal className="size-6" aria-hidden />
              <span>{logs.length === 0 ? "Логов пока нет" : "Ничего не найдено"}</span>
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="flex items-start gap-2">
                <span className="shrink-0 text-faint tabular-nums">{logTime(entry.timestamp)}</span>
                <span
                  className={`w-9 shrink-0 font-bold uppercase ${
                    entry.level === "error"
                      ? "text-danger"
                      : entry.level === "warn"
                        ? "text-warn"
                        : "text-muted"
                  }`}
                >
                  {entry.level}
                </span>
                <span className="w-12 shrink-0 text-faint">{entry.stream}</span>
                <span
                  className={`min-w-0 break-words whitespace-pre-wrap ${
                    entry.level === "error"
                      ? "text-danger/90"
                      : entry.level === "warn"
                        ? "text-warn/90"
                        : "text-soft"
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
