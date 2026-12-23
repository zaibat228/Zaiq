import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Globe,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { Card } from "../components/Card";
import { NetworkDoctorPanel } from "../components/NetworkDoctorPanel";
import { processStateLabel } from "../lib/format";
import type {
  AppInfo,
  CleanupResult,
  DoctorReport,
  HealthReport,
  HealthStatus,
  LogEntry,
  LogLevel,
  ProcessStatus,
  TargetCheckResult,
  TGzaiqfixStats,
  ZaiqSettings,
} from "../types/zaiq";

const MAX_LOGS = 400;
const QUICK_SITES = ["web.whatsapp.com", "discord.com", "youtube.com", "tiktok.com"] as const;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function logTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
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

/** Единый раздел «Диагностика»: Network Doctor, доступность сервисов, инструменты и журнал. */
export function DiagnosticsPage() {
  const api = window.zaiqAPI;
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [status, setStatus] = useState<ProcessStatus | null>(null);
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
  const [doctorReport, setDoctorReport] = useState<DoctorReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsubscribeStatus = api.process.onStatus((next) => setStatus(next));
    const unsubscribeLogs = api.logs.onEntry((entry) => {
      if (mounted) setLogs((current) => [...current, entry].slice(-MAX_LOGS));
    });
    const unsubscribeSettings = api.settings.onChange((next) => {
      if (mounted) setSettings(next);
    });

    void Promise.all([
      api.app.info(),
      api.process.status(),
      api.settings.get(),
      api.logs.list(MAX_LOGS),
      api.tgzaiqfix.status(),
    ])
      .then(([info, nextStatus, nextSettings, snapshot, nextTelegram]) => {
        if (!mounted) return;
        setAppInfo(info);
        setStatus(nextStatus);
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
      unsubscribeSettings();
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
    return entry.message.toLowerCase().includes(query) || entry.stream.toLowerCase().includes(query);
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

  async function runCleanup(): Promise<void> {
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
      setNotice("Аварийная очистка драйвера выполнена");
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

  async function checkSite(hostOverride?: string): Promise<void> {
    if (busy !== null) return;
    const host = (hostOverride ?? siteHost).trim();
    if (host.length === 0) {
      setError("Укажите домен или IP-адрес для проверки");
      return;
    }
    if (hostOverride !== undefined) setSiteHost(hostOverride);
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
      "Network Doctor:",
      ...(doctorReport === null
        ? ["Проверка ещё не выполнялась"]
        : doctorReport.checks.map(
            (check) =>
              `${check.status === "ok" ? "[ok]" : check.status === "warn" ? "[warn]" : "[fail]"} ${check.title} — ${check.detail}`,
          )),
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
    <div className="flex flex-col gap-5" data-testid="diagnostics-page">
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

      <NetworkDoctorPanel
        onReportChange={setDoctorReport}
        onCopyReport={() => void copyReport()}
        onCleanupDriver={() => void runCleanup()}
        cleanupBusy={busy === "cleanup"}
      />

      {cleanup !== null && (
        <div className="brutal-panel border-warn bg-warn-soft px-3.5 py-2.5 text-[12px] leading-relaxed text-soft">
          <p className="flex items-center gap-2 font-bold text-ink">
            {cleanup.status.state === "stopped" ? (
              <CheckCircle2 className="size-3.5 text-accent" aria-hidden />
            ) : (
              <AlertTriangle className="size-3.5 text-warn" aria-hidden />
            )}
            Аварийная очистка: {processStateLabel(cleanup.status.state)}
          </p>
          {cleanup.actions.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-muted">
              {cleanup.actions.map((action) => (
                <li key={action}>{action}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Card
        title="Доступность сервисов"
        subtitle={
          health === null
            ? "Проверка включённых сервисов и что не отвечает"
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
              <ShieldCheck className="size-3.5" aria-hidden />
            )}
            Проверить
          </button>
        }
      >
        {health === null ? (
          <div className="flex flex-col items-center gap-2 py-7 text-center">
            <ShieldCheck className="size-8 text-faint" aria-hidden />
            <p className="max-w-md text-[13px] leading-relaxed text-muted">
              Проверит включённые плитки из блока «Сервисы» на Главной: Discord, YouTube, Steam,
              Twitch, Epic Games, Riot Games, мессенджеры, соцсети и рабочие сервисы. Выключенные
              сервисы не проверяются, а их трафик идёт напрямую.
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
            <div className="brutal-inset max-h-64 overflow-y-auto">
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
                Instagram не прошёл проверку: провайдер блокирует IP-адреса сервиса, а не только DNS или
                SNI. Обход DPI не помогает при IP-блокировке — нужен VPN или прокси.
              </p>
            )}
            {status?.state === "running" && telegramFailed && (
              <p className="brutal-panel border-warn bg-warn-soft px-3 py-2 text-[12px] leading-relaxed text-soft/90">
                Telegram не прошёл проверку: IP-адреса дата-центров могут быть заблокированы
                провайдером. Включите профиль с обходом DPI и опцию «Обходить DNS-подмену через DoH» —
                веб-версия переключится на рабочий IP. Для приложения Telegram используйте встроенный
                прокси TGzaiqfix (кнопка «Подключить в Telegram» в блоке ниже).
              </p>
            )}
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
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
          <div className="mt-4 border-t-[1.5px] border-line pt-3">
            <p className="mb-2 font-mono text-[10px] font-bold tracking-[0.12em] text-faint uppercase">
              Быстрая проверка
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_SITES.map((host) => (
                <button
                  key={host}
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void checkSite(host)}
                  className="brutal-tab px-2.5 py-1 font-mono text-[11px] font-semibold"
                >
                  {host}
                </button>
              ))}
            </div>
          </div>
        </Card>

        <Card title="TGzaiqfix" subtitle="Локальный MTProto-прокси для Telegram">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] text-muted">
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
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
            <div className="brutal-inset px-2 py-2">
              <span className="block text-[9.5px] tracking-wide text-faint uppercase">Активных</span>
              <span className="mt-0.5 block text-[13px] font-bold text-ink">
                {tgzaiqfix?.activeConnections ?? 0}
              </span>
            </div>
            <div className="brutal-inset px-2 py-2">
              <span className="block text-[9.5px] tracking-wide text-faint uppercase">Всего</span>
              <span className="mt-0.5 block text-[13px] font-bold text-ink">
                {tgzaiqfix?.totalConnections ?? 0}
              </span>
            </div>
            <div className="brutal-inset px-2 py-2">
              <span className="block text-[9.5px] tracking-wide text-faint uppercase">Трафик</span>
              <span className="mt-0.5 block text-[11px] font-bold text-ink">
                {tgzaiqfix
                  ? `${((tgzaiqfix.bytesUp + tgzaiqfix.bytesDown) / 1024).toFixed(1)} КБ`
                  : "0 КБ"}
              </span>
            </div>
          </div>
          {tgzaiqfix?.lastError && !tgzaiqfix.lastError.includes("CF-прокси") && (
            <p className="brutal-panel mt-3 border-warn bg-warn-soft px-3 py-2 text-[12px] leading-relaxed text-soft/90">
              Ошибка прокси: {tgzaiqfix.lastError}
            </p>
          )}
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            Подключение в Telegram Desktop:{" "}
            <span className="font-mono font-semibold text-soft">127.0.0.1:1443</span>, секрет{" "}
            <span className="font-mono font-semibold text-soft">
              {tgzaiqfix ? `dd${tgzaiqfix.secret}` : "dd…"}
            </span>
            . Работает, только пока запущен Zaiq.
          </p>
          <button
            type="button"
            onClick={() => void openTgzaiqfix()}
            className="btn-brutal btn-accent mt-3 h-9 w-full justify-center text-[12.5px]"
          >
            <Send className="size-3.5" aria-hidden />
            Подключить в Telegram
          </button>
        </Card>
      </div>

      <Card
        title="Журнал движка"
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
                className="w-44 py-1.5 pr-3 pl-8 text-[13px]"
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
