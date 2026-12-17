import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, Loader2, Power, RefreshCw, RotateCw } from "lucide-react";
import { AvailabilityHistory } from "../components/AvailabilityHistory";
import { Card } from "../components/Card";
import { useToast } from "../components/Toast";
import { useEngine } from "../lib/engine";
import { formatUptime } from "../lib/format";
import { errorMessage, type NavTarget } from "../lib/navigation";
import type { AppInfo, HealthHistoryPoint, HealthReport } from "../types/zaiq";

interface HomePageProps {
  onNavigate: (target: NavTarget) => void;
}

interface ServiceChip {
  name: string;
  passed: number;
  total: number;
  latencyMs: number | null;
}

function chipsFromReport(report: HealthReport): ServiceChip[] {
  const map = new Map<string, ServiceChip & { latencySum: number; latencyCount: number }>();
  for (const result of report.results) {
    const chip = map.get(result.category) ?? {
      name: result.category,
      passed: 0,
      total: 0,
      latencyMs: null,
      latencySum: 0,
      latencyCount: 0,
    };
    chip.total += 1;
    if (result.status === "ok") {
      chip.passed += 1;
      if (result.latencyMs !== null) {
        chip.latencySum += result.latencyMs;
        chip.latencyCount += 1;
      }
    }
    map.set(result.category, chip);
  }
  return [...map.values()].map((chip) => ({
    name: chip.name,
    passed: chip.passed,
    total: chip.total,
    latencyMs: chip.latencyCount > 0 ? Math.round(chip.latencySum / chip.latencyCount) : null,
  }));
}

function chipsFromPoint(point: HealthHistoryPoint): ServiceChip[] {
  return point.categories.map((category) => ({ ...category, latencyMs: null }));
}

/** Отдельный маленький компонент, чтобы секундный таймер не перерисовывал всю страницу. */
function UptimeLabel({ startedAt }: { startedAt: string | null | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const uptime = startedAt ? Math.max(0, now - Date.parse(startedAt)) : 0;
  return <>{formatUptime(uptime)}</>;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const api = window.zaiqAPI;
  const engine = useEngine();
  const toast = useToast();
  const [history, setHistory] = useState<HealthHistoryPoint[]>([]);
  const [report, setReport] = useState<HealthReport | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let mounted = true;
    const offPoint = api.history.onPoint((point) => {
      if (mounted) setHistory((current) => [...current, point].slice(-288));
    });
    void Promise.all([api.history.list(), api.app.info()])
      .then(([points, info]) => {
        if (!mounted) return;
        setHistory(points);
        setAppInfo(info);
      })
      .catch((error: unknown) => toast.push("error", "Не удалось загрузить данные", errorMessage(error)));
    void engine.reloadProfiles().catch(() => undefined);
    return () => {
      mounted = false;
      offPoint();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const { status, settings, profiles, busy, active, selectedProfile } = engine;
  const state = status?.state ?? "stopped";
  const transitioning = state === "starting" || state === "stopping";

  const headline =
    state === "running"
      ? "Защита включена"
      : state === "starting"
        ? "Включение…"
        : state === "stopping"
          ? "Выключение…"
          : state === "error"
            ? "Движок остановился с ошибкой"
            : "Защита выключена";

  const lastPoint = history[history.length - 1];
  const chips = useMemo<ServiceChip[]>(() => {
    if (report !== null) return chipsFromReport(report);
    return lastPoint !== undefined ? chipsFromPoint(lastPoint) : [];
  }, [report, lastPoint]);

  const issues: string[] = [];
  if (appInfo !== null && !appInfo.isAdmin) issues.push("Нет прав администратора — драйвер может не запуститься.");
  if (appInfo !== null && !appInfo.engineReady) issues.push("Не найдены файлы сетевого движка или конфигурации.");
  if (status !== null && !status.driver.filePresent) issues.push("В runtime/bin нет файлов драйвера перехвата.");
  if (status !== null && status.duplicatePids.length > 0) {
    issues.push(`Запущены посторонние копии движка (PID ${status.duplicatePids.join(", ")}).`);
  }

  async function toggle(): Promise<void> {
    try {
      await engine.toggle();
    } catch (error) {
      toast.push("error", active ? "Не удалось выключить" : "Не удалось включить", errorMessage(error));
    }
  }

  async function restart(): Promise<void> {
    try {
      await engine.restart();
    } catch (error) {
      toast.push("error", "Не удалось перезапустить", errorMessage(error));
    }
  }

  async function changeProfile(profileId: string): Promise<void> {
    try {
      await engine.selectProfile(profileId);
      const name = profiles.find((profile) => profile.id === profileId)?.name ?? profileId;
      toast.push("info", `Профиль: ${name}`, state === "running" ? "Движок перезапущен с новым профилем" : undefined);
    } catch (error) {
      toast.push("error", "Не удалось сменить профиль", errorMessage(error));
    }
  }

  async function check(): Promise<void> {
    if (checking) return;
    setChecking(true);
    try {
      const next = await api.health.check({ timeoutMs: settings?.healthTimeoutMs ?? 4000 });
      setReport(next);
      const tone = next.failed === 0 ? "success" : next.passed === 0 ? "error" : "warning";
      toast.push(tone, `Доступно ${next.passed} из ${next.total}`, next.failed === 0 ? "Все сервисы отвечают" : undefined);
    } catch (error) {
      toast.push("error", "Проверка не удалась", errorMessage(error));
    } finally {
      setChecking(false);
    }
  }

  async function clearHistory(): Promise<void> {
    if (!window.confirm("Очистить историю доступности?")) return;
    try {
      await api.history.clear();
      setHistory([]);
    } catch (error) {
      toast.push("error", "Не удалось очистить историю", errorMessage(error));
    }
  }

  const builtin = profiles.filter((profile) => profile.builtin);
  const own = profiles.filter((profile) => !profile.builtin);

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col items-center gap-6 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-6 py-10 md:flex-row md:gap-10 md:px-10">
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy || transitioning || settings === null}
          aria-label={active ? "Выключить" : "Включить"}
          className={`power-button group relative flex size-32 shrink-0 items-center justify-center rounded-full border transition-all duration-300 disabled:cursor-wait ${
            active
              ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
              : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200"
          }`}
          data-active={active ? "true" : "false"}
        >
          {busy || transitioning ? (
            <Loader2 className="size-10 animate-spin" aria-hidden />
          ) : (
            <Power className="size-10" strokeWidth={1.6} aria-hidden />
          )}
        </button>

        <div className="flex min-w-0 flex-1 flex-col items-center gap-4 text-center md:items-start md:text-left">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-50">{headline}</h2>
            <p className="mt-1.5 text-[13px] text-slate-400">
              {state === "running" ? (
                <>
                  {status?.profileName ?? selectedProfile?.name ?? "—"} · работает{" "}
                  <UptimeLabel startedAt={status?.startedAt} />
                </>
              ) : (
                "Нажмите кнопку, чтобы включить выбранный профиль"
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Профиль</span>
              <select
                value={settings?.presetId ?? ""}
                disabled={busy || settings === null}
                onChange={(event) => void changeProfile(event.target.value)}
                className="h-9 appearance-none rounded-lg border border-white/[0.08] bg-white/[0.03] pr-8 pl-3 text-[13px] text-slate-200 outline-none transition-colors hover:border-white/15 focus:border-emerald-400/40"
              >
                {own.length > 0 && (
                  <optgroup label="Мои профили">
                    {own.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Встроенные">
                  {builtin.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-slate-500" aria-hidden />
            </label>
            {state === "running" && (
              <button
                type="button"
                onClick={() => void restart()}
                disabled={busy}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-100 disabled:opacity-50"
              >
                <RotateCw className="size-3.5" aria-hidden />
                Перезапустить
              </button>
            )}
          </div>

          {state === "error" && status?.error && (
            <p className="flex max-w-xl items-start gap-2 text-left text-[12px] text-rose-300/90">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                {status.error}{" "}
                <button type="button" className="underline underline-offset-2 hover:text-rose-200" onClick={() => onNavigate("diagnostics")}>
                  Открыть журнал
                </button>
              </span>
            </p>
          )}
        </div>
      </section>

      {issues.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl border border-amber-400/15 bg-amber-400/[0.04] px-4 py-3">
          {issues.map((issue) => (
            <p key={issue} className="flex items-start gap-2 text-[12px] text-amber-200/90">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {issue}
            </p>
          ))}
        </div>
      )}

      <Card
        title="Сервисы"
        actions={
          <button
            type="button"
            onClick={() => void check()}
            disabled={checking}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-[12px] text-slate-300 transition-colors hover:border-white/15 hover:text-slate-100 disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} aria-hidden />
            {checking ? "Проверка…" : "Проверить"}
          </button>
        }
      >
        {chips.length === 0 ? (
          <p className="text-[13px] text-slate-500">Нажмите «Проверить», чтобы узнать, какие сервисы доступны.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {chips.map((chip) => {
              const tone =
                chip.passed === chip.total ? "bg-emerald-400" : chip.passed > 0 ? "bg-amber-300" : "bg-rose-400";
              return (
                <span
                  key={chip.name}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.02] py-1.5 pr-3 pl-2.5 text-[12px] text-slate-300"
                  title={`${chip.passed} из ${chip.total}`}
                >
                  <span className={`size-1.5 rounded-full ${tone}`} />
                  {chip.name}
                  {chip.latencyMs !== null && <span className="text-slate-500 tabular-nums">{chip.latencyMs} мс</span>}
                </span>
              );
            })}
          </div>
        )}
        {report === null && lastPoint !== undefined && (
          <p className="mt-3 text-[11px] text-slate-600">
            Последний замер: {new Date(lastPoint.at).toLocaleString("ru-RU")}
          </p>
        )}
      </Card>

      <Card title="История доступности">
        <AvailabilityHistory points={history} onClear={() => void clearHistory()} />
      </Card>
    </div>
  );
}
