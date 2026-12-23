import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  Loader2,
  Network,
  Power,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { AvailabilityHistory } from "../components/AvailabilityHistory";
import { Card } from "../components/Card";
import { BrandGlyph, ServiceIcon } from "../components/ServiceIcon";
import { ServicesModal } from "../components/ServicesModal";
import { useToast } from "../components/Toast";
import { useEngine } from "../lib/engine";
import { formatUptime } from "../lib/format";
import { errorMessage, type NavTarget } from "../lib/navigation";
import { categoriesFromTargets, serviceVisual } from "../lib/services";
import type {
  AppInfo,
  AutoHealState,
  HealthHistoryPoint,
  HealthReport,
  TargetsConfig,
  TikTokState,
} from "../types/zaiq";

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
const TIKTOK_VISUAL = serviceVisual("tiktok");
const MAX_PING_SAMPLES = 24;
const PING_SPARK_W = 84;
const PING_SPARK_H = 18;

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
  return <span className="font-mono font-bold tracking-tight text-ink tabular-nums">{formatUptime(uptime)}</span>;
}

function prefersReducedMotion(): boolean {
  return (
    document.documentElement.dataset.reduceMotion === "true" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Плавно «докручивает» число до нового значения; при экономии ресурсов — мгновенно. */
function AnimatedNumber({ value, duration = 460 }: { value: number; duration?: number }) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    const from = fromRef.current;
    if (from === value || prefersReducedMotion()) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (progress < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
        setDisplay(value);
      }
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      fromRef.current = value;
    };
  }, [value, duration]);

  return <span className="tabular-nums">{display}</span>;
}

/** Живой SVG-sparkline последних замеров задержки. */
function PingSparkline({ samples }: { samples: readonly (number | null)[] }) {
  if (samples.length === 0) {
    return (
      <span className="inline-flex h-[18px] w-[84px] shrink-0 items-center justify-end font-mono text-[9px] text-faint">
        ожидание…
      </span>
    );
  }
  const numeric = samples.filter((value): value is number => value !== null);
  const min = numeric.length > 0 ? Math.min(...numeric) : 0;
  const max = numeric.length > 0 ? Math.max(...numeric) : 1;
  const span = Math.max(1, max - min);
  const coords = samples.map((value, index) => {
    const x = samples.length <= 1 ? PING_SPARK_W : (index / (samples.length - 1)) * PING_SPARK_W;
    const y =
      value === null
        ? PING_SPARK_H - 1.5
        : PING_SPARK_H - 3 - ((value - min) / span) * (PING_SPARK_H - 6);
    return { x, y };
  });
  const line = coords
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
  const last = coords[coords.length - 1];
  const lastValue = samples[samples.length - 1];
  const tone = lastValue === null ? "text-warn" : "text-accent";
  const summary = samples.map((value) => (value === null ? "сбой" : `${value} мс`)).join(", ");

  return (
    <svg
      viewBox={`0 0 ${PING_SPARK_W} ${PING_SPARK_H}`}
      preserveAspectRatio="none"
      className={`ping-sparkline h-[18px] w-[84px] shrink-0 ${tone}`}
      role="img"
      aria-label={`Последние замеры задержки: ${summary}`}
    >
      <path
        key={`${samples.length}-${samples.join("-")}`}
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        pathLength={1}
        className="ping-spark-path"
      />
      {last !== undefined && lastValue !== null && (
        <circle cx={last.x} cy={last.y} r="1.7" fill="currentColor" />
      )}
    </svg>
  );
}

function MiniCard({
  icon: Icon,
  label,
  value,
  sub,
  badge,
  valueClass = "text-ink",
  mono = true,
  extra,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  sub: string;
  badge?: ReactNode;
  valueClass?: string;
  mono?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="brutal-panel-strong group relative overflow-hidden bg-surface p-3 transition-colors duration-150 hover:border-accent">
      <div className="flex items-start gap-3">
        <span className="service-icon size-9 transition-transform duration-150 group-hover:-translate-y-0.5">
          <Icon className="size-4" strokeWidth={2.1} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate font-mono text-[9.5px] font-bold tracking-[0.14em] text-muted uppercase">{label}</p>
            {badge}
          </div>
          <p
            className={`mt-0.5 truncate text-[15px] font-bold tracking-tight ${
              mono ? "font-mono" : "font-display text-[13px]"
            } ${valueClass}`}
          >
            {value}
          </p>
          <div className="mt-0.5 flex items-end justify-between gap-2">
            <p className="truncate text-[11px] text-muted">{sub}</p>
            {extra}
          </div>
        </div>
      </div>
    </div>
  );
}

function ServiceTile({
  chip,
  index,
  scanWave,
}: {
  chip: ServiceChip;
  index: number;
  scanWave: boolean;
}) {
  const visual = serviceVisual(chip.name);
  const tested = chip.total > 0;
  const full = tested && chip.passed === chip.total;
  const partial = tested && chip.passed > 0 && !full;
  const failed = tested && chip.passed === 0;

  const ping = !tested
    ? "— ms"
    : chip.latencyMs !== null
      ? `${chip.latencyMs} ms`
      : failed
        ? "таймаут"
        : "— ms";
  const pingTone = !tested
    ? "text-faint"
    : full
      ? "text-ink"
      : partial
        ? "text-warn"
        : "text-danger";
  const label = !tested ? "нет данных" : full ? "доступно" : partial ? "частично" : "недоступно";
  const labelTone = !tested
    ? "brutal-badge border-line text-faint"
    : full
      ? "brutal-badge-accent"
      : partial
        ? "brutal-badge"
        : "brutal-badge-danger";

  function handleSpot(event: MouseEvent<HTMLDivElement>): void {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
  }

  return (
    <div
      className={`service-tile group relative overflow-hidden p-3 ${scanWave ? "service-tile-scan" : ""}`}
      style={scanWave ? { animationDelay: `${index * 45}ms` } : undefined}
      onMouseMove={handleSpot}
      data-scan={scanWave ? "true" : "false"}
      title={`${chip.passed} из ${chip.total}${chip.latencyMs !== null ? ` · ${chip.latencyMs} ms` : ""}`}
    >
      <div className="relative z-10 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <ServiceIcon
            icon={visual.icon}
            className="size-8 transition-transform duration-150 group-hover:-translate-y-0.5"
          />
          <span className="truncate text-[12.5px] font-bold text-ink">{visual.label}</span>
        </div>
      </div>
      <div className="relative z-10 mt-3 flex items-center justify-between gap-2">
        <span className={`font-mono text-[11px] font-semibold tabular-nums ${pingTone}`}>{ping}</span>
        <span className={labelTone}>
          {full && <span className="live-dot" aria-hidden />}
          {label}
        </span>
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
  const [autoHeal, setAutoHeal] = useState<AutoHealState | null>(null);
  const [autoHealBusy, setAutoHealBusy] = useState(false);
  const [scanWave, setScanWave] = useState(false);
  const [pingSamples, setPingSamples] = useState<(number | null)[]>([]);
  const [quickPing, setQuickPing] = useState<{
    state: "idle" | "loading" | "ok" | "timeout" | "fail";
    latencyMs: number | null;
  }>({
    state: "idle",
    latencyMs: null,
  });
  const scanTimer = useRef<number | null>(null);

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
    const offAutoHeal = api.autoHeal.onState((next) => {
      if (mounted) setAutoHeal(next);
    });
    void api.autoHeal
      .state()
      .then((next) => {
        if (mounted) setAutoHeal(next);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      offAutoHeal();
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

  useEffect(
    () => () => {
      if (scanTimer.current !== null) window.clearTimeout(scanTimer.current);
    },
    [],
  );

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
        const sample = result.status === "ok" ? result.latencyMs : null;
        setPingSamples((current) => [...current, sample].slice(-MAX_PING_SAMPLES));
      } catch {
        if (!alive) return;
        setQuickPing({ state: "fail", latencyMs: null });
        setPingSamples((current) => [...current, null].slice(-MAX_PING_SAMPLES));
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

  const autoHealEnabled = settings?.autoHeal ?? autoHeal?.enabled ?? false;
  const autoHealNext =
    autoHeal?.nextCheckAt != null
      ? new Date(autoHeal.nextCheckAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
      : null;
  const powerState: "idle" | "connecting" | "active" =
    busy || restarting || state === "starting" || state === "stopping"
      ? "connecting"
      : state === "running"
        ? "active"
        : "idle";
  const powerBusy = powerState === "connecting";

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

  async function toggleAutoHeal(): Promise<void> {
    if (autoHealBusy || settings === null) return;
    const next = !autoHealEnabled;
    setAutoHealBusy(true);
    try {
      await api.settings.save({ autoHeal: next });
      toast.push(
        next ? "success" : "info",
        next ? "Auto-Heal включён" : "Auto-Heal выключен",
        next ? "Zaiq сам восстановит обход при сбое контрольных URL" : undefined,
      );
    } catch (error) {
      toast.push("error", "Не удалось переключить Auto-Heal", errorMessage(error));
    } finally {
      setAutoHealBusy(false);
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
    if (scanTimer.current !== null) window.clearTimeout(scanTimer.current);
    setScanWave(true);
    scanTimer.current = window.setTimeout(() => {
      setScanWave(false);
      scanTimer.current = null;
    }, enabledCategories.length * 45 + 700);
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
  const pingValue: ReactNode =
    quickPing.state === "ok" && quickPing.latencyMs !== null ? (
      <>
        <AnimatedNumber value={quickPing.latencyMs} /> ms
      </>
    ) : quickPing.state === "timeout" ? (
      "таймаут"
    ) : quickPing.state === "fail" ? (
      "ошибка"
    ) : (
      "…"
    );
  const pingTone =
    quickPing.state === "ok"
      ? "text-ink"
      : quickPing.state === "timeout"
        ? "text-warn"
        : quickPing.state === "fail"
          ? "text-danger"
          : "text-muted";

  return (
    <div className="flex flex-col gap-4">
      <section className="brutal-card relative overflow-hidden p-5 sm:p-6">
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1.12fr)_minmax(300px,0.88fr)] lg:items-center">
          <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:text-left">
            <div className="power-frame shrink-0" data-state={powerState} data-active={active ? "true" : "false"}>
              {powerState === "active" && (
                <span className="power-radar-layer" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
              )}
              <button
                type="button"
                onClick={() => void toggle()}
                disabled={busy || transitioning || settings === null}
                aria-label={active ? "Выключить" : "Включить"}
                className="power-button size-32 disabled:cursor-wait sm:size-36"
                data-state={powerState}
                data-active={active ? "true" : "false"}
              >
                {powerBusy ? (
                  <Loader2 className="size-10 animate-spin" strokeWidth={2} aria-hidden />
                ) : (
                  <Power className="size-10" strokeWidth={2.2} aria-hidden />
                )}
              </button>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center gap-3 sm:items-start">
              <span
                className={`brutal-badge ${
                  active
                    ? "brutal-badge-accent"
                    : state === "error"
                      ? "brutal-badge-danger"
                      : state === "starting" || state === "stopping"
                        ? "brutal-badge-warn"
                        : ""
                }`}
              >
                <span
                  className={`size-2 border-[1.5px] border-strong ${
                    active
                      ? "bg-accent-ink running-pulse"
                      : state === "error"
                        ? "bg-danger"
                        : transitioning
                          ? "bg-warn"
                          : "bg-surface3"
                  }`}
                  aria-hidden
                />
                {active ? "DPI активен" : state === "error" ? "Ошибка движка" : transitioning ? "Переход…" : "Ожидание"}
              </span>

              <div>
                <h1 className="font-display text-[26px] leading-[1.06] font-extrabold tracking-[-0.03em] text-ink sm:text-[30px]">
                  {headline}
                </h1>
                <p className="mt-2 text-[13px] text-muted">
                  {state === "running" ? (
                    <span className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
                      <span className="font-semibold text-soft">{profileName}</span>
                      <span className="text-faint">·</span>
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
                    className="brutal-input h-9 min-w-[160px] appearance-none pr-8 pl-3 text-[13px] font-semibold"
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
                    className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted"
                    aria-hidden
                  />
                </label>
                {state === "running" && (
                  <button
                    type="button"
                    onClick={() => void restart()}
                    disabled={busy || restarting}
                    className="btn-brutal h-9 px-3 text-[12.5px]"
                  >
                    <RotateCw className={`size-3.5 ${restarting ? "animate-spin text-accent" : ""}`} aria-hidden />
                    {restarting ? "Перезапуск…" : "Перезапустить"}
                  </button>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoHealEnabled}
                  disabled={settings === null || autoHealBusy}
                  onClick={() => void toggleAutoHeal()}
                  data-on={autoHealEnabled ? "true" : "false"}
                  data-testid="autoheal-toggle"
                  className="autoheal-toggle h-9 px-3 text-[12px]"
                  title={
                    autoHealEnabled
                      ? `Auto-Heal следит за обходом${autoHealNext !== null ? ` · следующая проверка в ${autoHealNext}` : ""}`
                      : "Включить Auto-Heal: самовосстановление обхода при сбое"
                  }
                >
                  <ShieldCheck className="size-3.5" aria-hidden />
                  <span>Auto-Heal</span>
                  <span className="autoheal-track" aria-hidden>
                    <span />
                  </span>
                </button>
              </div>

              {state === "error" && status?.error && (
                <p className="flex max-w-xl items-start gap-2 text-left text-[12px] text-danger">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span>
                    {status.error}{" "}
                    <button
                      type="button"
                      className="font-semibold underline underline-offset-2 hover:text-ink"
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
              badge={
                <span className={`brutal-badge ${active ? "brutal-badge-accent" : ""}`}>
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
                  className={`size-2.5 border-[1.5px] border-strong ${
                    active ? "bg-accent running-pulse" : state === "error" ? "bg-danger" : "bg-surface3"
                  }`}
                  aria-hidden
                />
              }
            />
            <MiniCard
              icon={Activity}
              label="Быстрый пинг"
              value={pingValue}
              sub="Google · 15 с"
              valueClass={pingTone}
              badge={
                pingBusy ? (
                  <Loader2 className="size-3 animate-spin text-accent" aria-hidden />
                ) : (
                  <span
                    className={`size-2.5 border-[1.5px] border-strong ${
                      quickPing.state === "ok"
                        ? "bg-accent"
                        : quickPing.state === "timeout"
                          ? "bg-warn"
                          : "bg-danger"
                    }`}
                    aria-hidden
                  />
                )
              }
              extra={<PingSparkline samples={pingSamples} />}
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
          ? "brutal-badge-accent"
          : starting
            ? "brutal-badge-warn"
            : failed
              ? "brutal-badge-danger"
              : "";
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
          <section className="tiktok-banner brutal-card relative overflow-hidden border-l-[6px] border-l-accent p-4 sm:px-5">
            <div className="relative z-10 flex flex-wrap items-center gap-x-4 gap-y-3">
              <ServiceIcon
                icon={TIKTOK_VISUAL.icon}
                className="tiktok-icon size-11 shadow-[3px_3px_0_0_var(--shadow)]"
              />
              <div className="min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[15px] font-extrabold tracking-[-0.01em] text-ink">TikTok</h2>
                  <span className={`brutal-badge ${badgeTone}`}>
                    {starting ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden />
                    ) : (
                      <span
                        className={`size-2 border-[1.5px] border-strong ${
                          connected
                            ? "bg-accent-ink"
                            : starting
                              ? "bg-warn"
                              : failed
                                ? "bg-danger"
                                : "bg-surface3"
                        }`}
                        aria-hidden
                      />
                    )}
                    {badgeLabel}
                  </span>
                </div>
                <p className={`mt-1 text-[12.5px] leading-relaxed ${failed ? "text-danger" : "text-muted"}`}>
                  {statusText}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {connected && (
                  <button
                    type="button"
                    onClick={() => void disableTikTok()}
                    disabled={tiktokBusy}
                    className="btn-brutal h-9 px-3 text-[12.5px]"
                  >
                    Выключить
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void openTikTok()}
                  disabled={tiktokBusy || starting}
                  className="btn-brutal btn-accent tiktok-enable h-9 px-4 text-[12.5px]"
                >
                  {starting || (tiktokBusy && !connected) ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <BrandGlyph icon={TIKTOK_VISUAL.icon} className="size-3.5" />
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
                  <ArrowRight className="size-3.5" strokeWidth={2.6} aria-hidden />
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {issues.length > 0 && (
        <div className="brutal-panel flex flex-col gap-1 border-warn bg-warn-soft px-4 py-3">
          {issues.map((issue) => (
            <p key={issue} className="flex items-start gap-2 text-[12px] text-warn">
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
              className="btn-brutal h-8 px-3 text-[12px]"
            >
              <SlidersHorizontal className="size-3.5 text-accent" aria-hidden />
              Настроить
            </button>
            <button
              type="button"
              onClick={() => void check()}
              disabled={checking || enabledCategories.length === 0}
              title={enabledCategories.length === 0 ? "Все сервисы выключены" : undefined}
              className="btn-brutal h-8 px-3 text-[12px]"
            >
              {checking ? (
                <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
              ) : (
                <RefreshCw className="size-3.5 text-accent" aria-hidden />
              )}
              {checking ? "Проверка…" : "Проверить"}
            </button>
          </div>
        }
      >
        {enabledCategories.length === 0 ? (
          <p className="brutal-inset px-4 py-6 text-center text-[13px] text-muted">
            Все сервисы выключены. Нажмите «Настроить», чтобы включить нужные.
          </p>
        ) : chips.length === 0 ? (
          <p className="brutal-inset px-4 py-6 text-center text-[13px] text-muted">
            Нажмите «Проверить», чтобы узнать, какие сервисы доступны.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {enabledCategories.map((category, index) => (
              <ServiceTile
                key={category.id}
                index={index}
                scanWave={scanWave}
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
          <p className="mt-3 font-mono text-[10.5px] text-faint">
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
