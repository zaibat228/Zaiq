import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Loader2,
  Music2,
  Network,
  Play,
  Power,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { AvailabilityHistory } from "../components/AvailabilityHistory";
import { Card } from "../components/Card";
import { ServicesModal } from "../components/ServicesModal";
import { useToast } from "../components/Toast";
import { useEngine } from "../lib/engine";
import { formatUptime } from "../lib/format";
import { errorMessage, type NavTarget } from "../lib/navigation";
import { categoriesFromTargets, serviceVisual } from "../lib/services";
import type { AppInfo, HealthHistoryPoint, HealthReport, TargetsConfig, TikTokState } from "../types/zaiq";

interface HomePageProps {
  onNavigate: (target: NavTarget) => void;
}

interface ServiceChip {
  name: string;
  passed: number;
  total: number;
  latencyMs: number | null;
}

const EMPTY_DISABLED: readonly string[] = [];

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
  return <span className="font-mono tracking-tight tabular-nums">{formatUptime(uptime)}</span>;
}

function MiniCard({
  icon: Icon,
  label,
  value,
  sub,
  badge,
  valueClass = "text-slate-100",
  mono = true,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub: string;
  badge?: ReactNode;
  valueClass?: string;
  mono?: boolean;
}) {
  return (
    <div className="glass-panel group relative overflow-hidden rounded-2xl p-3.5 transition-all duration-300 hover:border-white/[0.12] hover:bg-white/[0.04]">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/15 bg-emerald-400/[0.07] text-emerald-300 transition-colors duration-300 group-hover:border-emerald-400/25 group-hover:bg-emerald-400/[0.11]">
          <Icon className="size-4" strokeWidth={1.8} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[10px] font-semibold tracking-[0.16em] text-slate-500 uppercase">{label}</p>
            {badge}
          </div>
          <p
            className={`mt-0.5 truncate text-[15px] font-semibold tracking-tight ${mono ? "font-mono" : "font-display"} ${valueClass}`}
          >
            {value}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-500">{sub}</p>
        </div>
      </div>
    </div>
  );
}

function ServiceTile({ chip }: { chip: ServiceChip }) {
  const visual = serviceVisual(chip.name);
  const Icon = visual.icon;
  const tested = chip.total > 0;
  const full = tested && chip.passed === chip.total;
  const partial = tested && chip.passed > 0 && !full;
  const failed = tested && chip.passed === 0;

  const dot = !tested
    ? "bg-slate-600"
    : full
      ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.85)]"
      : partial
        ? "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.8)]"
        : "bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.75)]";
  const ping = !tested
    ? "— ms"
    : chip.latencyMs !== null
      ? `${chip.latencyMs} ms`
      : failed
        ? "таймаут"
        : "— ms";
  const pingTone = !tested
    ? "text-slate-600"
    : full
      ? "text-emerald-300/90"
      : partial
        ? "text-amber-300/90"
        : "text-rose-300/90";
  const label = !tested ? "нет данных" : full ? "доступно" : partial ? "частично" : "недоступно";
  const labelTone = !tested
    ? "text-slate-600"
    : full
      ? "text-emerald-300/70"
      : partial
        ? "text-amber-300/75"
        : "text-rose-300/75";

  return (
    <div
      className="service-tile glass-panel group relative overflow-hidden rounded-2xl p-3.5"
      title={`${chip.passed} из ${chip.total}${chip.latencyMs !== null ? ` · ${chip.latencyMs} ms` : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex size-8 shrink-0 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-105 ${visual.badge}`}
          >
            <Icon className="size-[15px]" strokeWidth={1.9} aria-hidden />
          </span>
          <span className="truncate text-[12.5px] font-semibold text-slate-100">{visual.label}</span>
        </div>
        <span className={`mt-1 size-1.5 shrink-0 rounded-full ${dot}`} />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className={`font-mono text-[11px] tabular-nums ${pingTone}`}>{ping}</span>
        <span className={`text-[10.5px] font-medium ${labelTone}`}>{label}</span>
      </div>
    </div>
  );
}

export function HomePage({ onNavigate }: HomePageProps) {
  const api = window.zaiqAPI;
  const engine = useEngine();
  const toast = useToast();
  const [history, setHistory] = useState<HealthHistoryPoint[]>([]);
  const [report, setReport] = useState<HealthReport | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [targets, setTargets] = useState<TargetsConfig | null>(null);
  const [checking, setChecking] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [servicesBusy, setServicesBusy] = useState(false);
  const [servicesOverride, setServicesOverride] = useState<string[] | null>(null);
  const [tiktok, setTiktok] = useState<TikTokState | null>(null);
  const [tiktokBusy, setTiktokBusy] = useState(false);
  const [quickPing, setQuickPing] = useState<{ state: "idle" | "loading" | "ok" | "timeout" | "fail"; latencyMs: number | null }>({
    state: "idle",
    latencyMs: null,
  });

  useEffect(() => {
    let mounted = true;
    const offTiktok = api.tiktok.onState((next) => {
      if (mounted) setTiktok(next);
    });
    void api.tiktok
      .state()
      .then((next) => {
        if (mounted) setTiktok(next);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      offTiktok();
    };
  }, [api]);

  useEffect(() => {
    let mounted = true;
    const offPoint = api.history.onPoint((point) => {
      if (mounted) setHistory((current) => [...current, point].slice(-288));
    });
    void Promise.all([api.history.list(), api.app.info(), api.targets.list()])
      .then(([points, info, nextTargets]) => {
        if (!mounted) return;
        setHistory(points);
        setAppInfo(info);
        setTargets(nextTargets);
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
  const serverDisabled = settings?.disabledCategories;
  const disabledCategories = servicesOverride ?? serverDisabled ?? EMPTY_DISABLED;

  // Когда настройки приходят из main-процесса, локальная optimistic-копия больше не нужна.
  useEffect(() => {
    setServicesOverride(null);
  }, [serverDisabled]);

  const disabledSet = useMemo(() => new Set(disabledCategories), [disabledCategories]);
  const categories = useMemo(() => categoriesFromTargets(targets?.targets), [targets]);
  const enabledCategories = useMemo(
    () => categories.filter((item) => !disabledSet.has(item.id)),
    [categories, disabledSet],
  );

  // Быстрый пинг для мини-карточки в верхнем Bento-блоке.
  useEffect(() => {
    let alive = true;
    const run = async (): Promise<void> => {
      setQuickPing((prev) => (prev.state === "idle" ? { ...prev, state: "loading" } : prev));
      try {
        const result = await api.health.checkSite("www.google.com", 2500);
        if (!alive) return;
        setQuickPing({
          state: result.status === "ok" ? "ok" : result.status === "timeout" ? "timeout" : "fail",
          latencyMs: result.latencyMs,
        });
      } catch {
        if (alive) setQuickPing({ state: "fail", latencyMs: null });
      }
    };
    void run();
    const timer = window.setInterval(() => {
      void run();
    }, 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [api, state]);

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
  const chipByName = useMemo(() => new Map(chips.map((chip) => [chip.name, chip])), [chips]);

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
    if (restarting) return;
    setRestarting(true);
    try {
      await engine.restart();
    } catch (error) {
      toast.push("error", "Не удалось перезапустить", errorMessage(error));
    } finally {
      setRestarting(false);
    }
  }

  async function openTikTok(): Promise<void> {
    if (tiktokBusy) return;
    setTiktokBusy(true);
    try {
      const next = await api.tiktok.open();
      setTiktok(next);
      if (next.phase === "error") {
        toast.push("error", "TikTok не подключился", next.error ?? "Попробуйте ещё раз");
      }
    } catch (error) {
      toast.push("error", "Не удалось открыть TikTok", errorMessage(error));
    } finally {
      setTiktokBusy(false);
    }
  }

  async function disableTikTok(): Promise<void> {
    if (tiktokBusy) return;
    setTiktokBusy(true);
    try {
      const next = await api.tiktok.disable();
      setTiktok(next);
      toast.push("info", "TikTok-обход выключен", "Системные настройки прокси восстановлены");
    } catch (error) {
      toast.push("error", "Не удалось выключить TikTok", errorMessage(error));
    } finally {
      setTiktokBusy(false);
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

  async function updateDisabledCategories(next: string[]): Promise<void> {
    if (servicesBusy) return;
    setServicesOverride(next);
    setServicesBusy(true);
    try {
      await api.settings.save({ disabledCategories: next });
    } catch (error) {
      setServicesOverride(null);
      toast.push("error", "Не удалось сохранить сервисы", errorMessage(error));
    } finally {
      setServicesBusy(false);
    }
  }

  async function check(): Promise<void> {
    if (checking) return;
    if (enabledCategories.length === 0) {
      toast.push("info", "Все сервисы выключены", "Включите нужные в разделе «Настроить»");
      return;
    }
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
  const profileName = status?.profileName ?? selectedProfile?.name ?? "—";
  const localIp = appInfo?.localIp ?? "—";
  const pingBusy = quickPing.state === "idle" || quickPing.state === "loading";
  const pingValue =
    quickPing.state === "ok" && quickPing.latencyMs !== null
      ? `${quickPing.latencyMs} ms`
      : quickPing.state === "timeout"
        ? "таймаут"
        : quickPing.state === "fail"
          ? "ошибка"
          : "…";
  const pingTone =
    quickPing.state === "ok"
      ? "text-emerald-300"
      : quickPing.state === "timeout"
        ? "text-amber-300"
        : quickPing.state === "fail"
          ? "text-rose-300"
          : "text-slate-400";
  const dotTone = active
    ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.85)]"
    : state === "error"
      ? "bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.75)]"
      : transitioning
        ? "bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.75)]"
        : "bg-slate-600";

  return (
    <div className="flex flex-col gap-4">
      <section className="glass-card relative overflow-hidden rounded-[24px] p-5 sm:p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_46%_90%_at_8%_50%,rgba(16,185,129,0.09),transparent_68%)]" />
        <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1.12fr)_minmax(300px,0.88fr)] lg:items-center">
          <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:text-left">
            <div className="power-orb-wrap shrink-0">
              <span className="power-aura" data-active={active ? "true" : "false"} aria-hidden />
              <span className="power-ring" data-active={active ? "true" : "false"} aria-hidden />
              <button
                type="button"
                onClick={() => void toggle()}
                disabled={busy || transitioning || settings === null}
                aria-label={active ? "Выключить" : "Включить"}
                className="power-button size-36 disabled:cursor-wait sm:size-40"
                data-active={active ? "true" : "false"}
              >
                {busy || transitioning ? (
                  <Loader2 className="size-11 animate-spin" aria-hidden />
                ) : (
                  <Power className="size-11" strokeWidth={1.5} aria-hidden />
                )}
              </button>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center gap-3 sm:items-start">
              <span
                className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[10px] font-semibold tracking-[0.16em] uppercase ${
                  active
                    ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300"
                    : state === "error"
                      ? "border-rose-400/25 bg-rose-500/10 text-rose-300"
                      : "border-white/10 bg-white/[0.03] text-slate-400"
                }`}
              >
                <span className={`size-1.5 rounded-full ${dotTone}`} />
                {active ? "DPI активен" : state === "error" ? "Ошибка движка" : transitioning ? "Переход…" : "Ожидание"}
              </span>

              <div>
                <h1 className="font-display text-[29px] leading-[1.08] font-semibold tracking-tight text-white">
                  {headline}
                </h1>
                <p className="mt-2 text-[13px] text-slate-400">
                  {state === "running" ? (
                    <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
                      <span className="font-medium text-slate-200">{profileName}</span>
                      <span className="text-slate-600">·</span>
                      <span>
                        работает <UptimeLabel startedAt={status?.startedAt} />
                      </span>
                    </span>
                  ) : (
                    "Нажмите кнопку, чтобы включить выбранный профиль"
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <label className="relative">
                  <span className="sr-only">Профиль</span>
                  <select
                    value={settings?.presetId ?? ""}
                    disabled={busy || settings === null}
                    onChange={(event) => void changeProfile(event.target.value)}
                    className="h-9 min-w-[146px] appearance-none rounded-xl border border-white/[0.08] bg-white/[0.035] pr-8 pl-3 text-[13px] font-medium text-slate-100 outline-none transition-colors hover:border-white/[0.16] focus:border-emerald-400/40"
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
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-slate-500"
                    aria-hidden
                  />
                </label>
                {state === "running" && (
                  <button
                    type="button"
                    onClick={() => void restart()}
                    disabled={busy || restarting}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-transparent px-3 text-[12.5px] font-medium text-slate-400 transition-all duration-200 hover:border-white/[0.08] hover:bg-white/[0.045] hover:text-slate-100 disabled:opacity-60"
                  >
                    <RotateCw className={`size-3.5 ${restarting ? "animate-spin text-emerald-300" : ""}`} aria-hidden />
                    {restarting ? "Перезапуск…" : "Перезапустить"}
                  </button>
                )}
              </div>

              {state === "error" && status?.error && (
                <p className="flex max-w-xl items-start gap-2 text-left text-[12px] text-rose-300/90">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    {status.error}{" "}
                    <button
                      type="button"
                      className="underline underline-offset-2 hover:text-rose-200"
                      onClick={() => onNavigate("diagnostics")}
                    >
                      Открыть журнал
                    </button>
                  </span>
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
            <MiniCard
              icon={Network}
              label="Текущий IP"
              value={localIp}
              sub={active ? "Маршрут: через движок Zaiq" : "Маршрут: напрямую"}
              valueClass="text-slate-50"
              badge={
                <span
                  className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wide ${
                    active
                      ? "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-300"
                      : "border-white/10 bg-white/[0.03] text-slate-500"
                  }`}
                >
                  {active ? "DPI" : "DIRECT"}
                </span>
              }
            />
            <MiniCard
              icon={ShieldCheck}
              label="Активный режим"
              value={state === "running" ? profileName : state === "starting" ? "Запуск…" : "Ожидание"}
              sub={
                active
                  ? "WinDivert · перехват включён"
                  : state === "error"
                    ? status?.error ?? "Ошибка запуска"
                    : "Движок выключен"
              }
              mono={false}
              badge={
                <span
                  className={`size-1.5 rounded-full ${
                    active ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" : "bg-slate-600"
                  }`}
                />
              }
            />
            <MiniCard
              icon={Activity}
              label="Быстрый пинг"
              value={pingValue}
              sub="Google · обновление каждые 15 с"
              valueClass={pingTone}
              badge={
                pingBusy ? (
                  <Loader2 className="size-3 animate-spin text-emerald-300/80" aria-hidden />
                ) : (
                  <span
                    className={`size-1.5 rounded-full ${
                      quickPing.state === "ok"
                        ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                        : quickPing.state === "timeout"
                          ? "bg-amber-300"
                          : "bg-rose-400"
                    }`}
                  />
                )
              }
            />
          </div>
        </div>
      </section>

      {(() => {
        const phase = tiktok?.phase ?? "off";
        const starting = phase === "starting";
        const connected = phase === "connected";
        const failed = phase === "error";
        const badgeTone = connected
          ? "border-emerald-400/25 bg-emerald-400/[0.08] text-emerald-300"
          : starting
            ? "border-amber-300/25 bg-amber-300/[0.08] text-amber-200"
            : failed
              ? "border-rose-400/25 bg-rose-500/10 text-rose-300"
              : "border-white/10 bg-white/[0.03] text-slate-400";
        const dotTone = connected
          ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
          : starting
            ? "bg-amber-300"
            : failed
              ? "bg-rose-400"
              : "bg-slate-600";
        const badgeLabel = connected
          ? "Активно"
          : starting
            ? "Подключение"
            : failed
              ? "Ошибка"
              : "Автоподбор сервера";
        const statusText = connected
          ? `Подключено: ${tiktok?.countryName ?? "зарубежный сервер"}${
              tiktok?.latencyMs != null ? ` · ${tiktok.latencyMs} мс` : ""
            } · резерв: ${Math.max(0, (tiktok?.poolSize ?? 1) - 1)} · через прокси идёт только трафик TikTok`
          : starting
            ? `Подбираем рабочий сервер… проверено ${tiktok?.checked ?? 0}${
                tiktok?.poolSize ? ` · готово серверов: ${tiktok.poolSize}` : ""
              }`
            : failed
              ? tiktok?.error ?? "Не удалось подключиться. Нажмите «Повторить»."
              : "Новые видео без VPN и ручной настройки — Zaiq сам подберёт зарубежный сервер и откроет TikTok в браузере.";
        return (
          <section className="glass-card relative overflow-hidden rounded-[22px] p-4 sm:px-5">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_36%_140%_at_8%_50%,rgba(236,72,153,0.11),transparent_65%),radial-gradient(ellipse_36%_140%_at_92%_50%,rgba(34,211,238,0.09),transparent_62%)]" />
            <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-cyan-400/20 via-slate-800/60 to-rose-400/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_0_28px_-10px_rgba(34,211,238,0.5)]">
                <Music2 className="size-5" strokeWidth={1.9} aria-hidden />
              </span>
              <div className="min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[15px] font-semibold tracking-tight text-white">TikTok</h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] uppercase ${badgeTone}`}
                  >
                    {starting ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden />
                    ) : (
                      <span className={`size-1.5 rounded-full ${dotTone}`} />
                    )}
                    {badgeLabel}
                  </span>
                </div>
                <p className={`mt-1 text-[12.5px] leading-relaxed ${failed ? "text-rose-300/90" : "text-slate-400"}`}>
                  {statusText}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {connected && (
                  <button
                    type="button"
                    onClick={() => void disableTikTok()}
                    disabled={tiktokBusy}
                    className="h-9 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-[12.5px] font-medium text-slate-300 transition-all duration-200 hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                  >
                    Выключить
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void openTikTok()}
                  disabled={tiktokBusy || starting}
                  className="inline-flex h-9 items-center gap-2 rounded-xl border border-emerald-300/25 bg-gradient-to-r from-emerald-400 to-teal-300 px-4 text-[12.5px] font-semibold text-emerald-950 shadow-[0_8px_28px_-12px_rgba(16,185,129,0.9),inset_0_1px_0_rgba(255,255,255,0.35)] transition-all duration-200 hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
                >
                  {starting || (tiktokBusy && !connected) ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Play className="size-3.5" fill="currentColor" aria-hidden />
                  )}
                  {starting
                    ? "Подключение…"
                    : connected
                      ? "Открыть TikTok"
                      : tiktokBusy
                        ? "Запуск…"
                        : failed
                          ? "Повторить"
                          : "Включить TikTok"}
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {issues.length > 0 && (
        <div className="glass-panel flex flex-col gap-1 rounded-2xl border-amber-400/15 bg-amber-400/[0.04] px-4 py-3">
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
        subtitle={
          disabledCategories.length > 0
            ? `Доступность направлений и средний отклик · включено ${enabledCategories.length} из ${categories.length}`
            : "Доступность направлений и средний отклик"
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setServicesOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.025] px-3 text-[12px] font-medium text-slate-300 transition-all duration-200 hover:border-emerald-400/25 hover:bg-emerald-400/[0.06] hover:text-emerald-200"
            >
              <SlidersHorizontal className="size-3.5" aria-hidden />
              Настроить
            </button>
            <button
              type="button"
              onClick={() => void check()}
              disabled={checking || enabledCategories.length === 0}
              title={enabledCategories.length === 0 ? "Все сервисы выключены" : undefined}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.025] px-3 text-[12px] font-medium text-slate-300 transition-all duration-200 hover:border-emerald-400/25 hover:bg-emerald-400/[0.06] hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checking ? (
                <Loader2 className="size-3.5 animate-spin text-emerald-300" aria-hidden />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden />
              )}
              {checking ? "Проверка…" : "Проверить"}
            </button>
          </div>
        }
      >
        {enabledCategories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/[0.08] px-4 py-6 text-center text-[13px] text-slate-500">
            Все сервисы выключены. Нажмите «Настроить», чтобы включить нужные.
          </p>
        ) : chips.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/[0.08] px-4 py-6 text-center text-[13px] text-slate-500">
            Нажмите «Проверить», чтобы узнать, какие сервисы доступны.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            {enabledCategories.map((category) => (
              <ServiceTile
                key={category.id}
                chip={
                  chipByName.get(category.id) ?? {
                    name: category.id,
                    passed: 0,
                    total: 0,
                    latencyMs: null,
                  }
                }
              />
            ))}
          </div>
        )}
        {report === null && lastPoint !== undefined && (
          <p className="mt-3 font-mono text-[10.5px] text-slate-600">
            Последний замер: {new Date(lastPoint.at).toLocaleString("ru-RU")}
          </p>
        )}
      </Card>

      <Card title="История доступности" subtitle="Тонкие срезы доступности по времени">
        <AvailabilityHistory
          points={history}
          hiddenCategories={disabledCategories}
          onClear={() => void clearHistory()}
        />
      </Card>

      <ServicesModal
        open={servicesOpen}
        categories={categories}
        disabled={disabledCategories}
        busy={servicesBusy}
        onChange={(next) => void updateDisabledCategories(next)}
        onClose={() => setServicesOpen(false)}
      />
    </div>
  );
}
