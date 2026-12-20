import { useMemo, useState } from "react";
import { isKnownServiceCategory, serviceCategoryOrder, serviceVisual } from "../lib/services";
import type { HealthHistoryPoint } from "../types/zaiq";

type RangeId = "6h" | "24h" | "all";

const RANGES: readonly { id: RangeId; label: string; ms: number | null }[] = [
  { id: "6h", label: "6 ч", ms: 6 * 3600 * 1000 },
  { id: "24h", label: "24 ч", ms: 24 * 3600 * 1000 },
  { id: "all", label: "Всё", ms: null },
];

/** Сколько столбиков максимум рисуем — старые точки сжимаются. */
const MAX_BARS = 72;

function ratio(passed: number, total: number): number {
  return total > 0 ? passed / total : 0;
}

function barTone(point: HealthHistoryPoint): { fill: string; glow: string } {
  if (!point.engineRunning) {
    return {
      fill: "bg-gradient-to-t from-zinc-900 via-zinc-800 to-zinc-700",
      glow: "",
    };
  }
  const value = ratio(point.passed, point.total);
  if (value >= 0.9) {
    return {
      fill: "bg-gradient-to-t from-emerald-600 via-emerald-500 to-emerald-300",
      glow: "shadow-[0_0_12px_rgba(16,185,129,0.28)]",
    };
  }
  if (value >= 0.6) {
    return {
      fill: "bg-gradient-to-t from-amber-600 via-amber-500 to-amber-300",
      glow: "shadow-[0_0_12px_rgba(245,158,11,0.24)]",
    };
  }
  return {
    fill: "bg-gradient-to-t from-rose-700 via-rose-500 to-rose-400",
    glow: "shadow-[0_0_12px_rgba(244,63,94,0.24)]",
  };
}

function cellTone(passed: number, total: number, running: boolean): string {
  if (total === 0) return "bg-white/[0.04]";
  if (!running) return "bg-gradient-to-b from-zinc-800 to-zinc-900";
  if (passed === total) return "bg-gradient-to-b from-emerald-300 to-emerald-500";
  if (passed > 0) return "bg-gradient-to-b from-amber-300 to-amber-500";
  return "bg-gradient-to-b from-rose-400 to-rose-600";
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

interface AvailabilityHistoryProps {
  points: HealthHistoryPoint[];
  onClear?: () => void;
  /** Категории, скрытые пользователем: их строки не показываем. */
  hiddenCategories?: readonly string[];
}

export function AvailabilityHistory({ points, onClear, hiddenCategories = [] }: AvailabilityHistoryProps) {
  const [range, setRange] = useState<RangeId>("24h");

  const visible = useMemo(() => {
    const limit = RANGES.find((item) => item.id === range)?.ms ?? null;
    const from = limit === null ? 0 : Date.now() - limit;
    return points.filter((point) => Date.parse(point.at) >= from).slice(-MAX_BARS);
  }, [points, range]);

  const running = visible.filter((point) => point.engineRunning);
  const uptime =
    running.length > 0
      ? Math.round(
          (running.reduce((sum, point) => sum + ratio(point.passed, point.total), 0) / running.length) * 100,
        )
      : null;
  const latencies = running
    .map((point) => point.avgLatencyMs)
    .filter((value): value is number => value !== null);
  const avgLatency =
    latencies.length > 0 ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null;

  const serviceNames = useMemo(() => {
    const names = new Set<string>();
    const hidden = new Set(hiddenCategories);
    for (const point of visible) {
      for (const category of point.categories) {
        if (!hidden.has(category.name) && isKnownServiceCategory(category.name)) {
          names.add(category.name);
        }
      }
    }
    return [...names].sort(
      (a, b) => serviceCategoryOrder(a) - serviceCategoryOrder(b) || a.localeCompare(b),
    );
  }, [visible, hiddenCategories]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <Stat label="Доступность" value={uptime === null ? "—" : `${uptime}%`} />
          <Stat label="Средняя задержка" value={avgLatency === null ? "—" : `${avgLatency} мс`} />
          <Stat label="Замеров" value={String(visible.length)} />
        </div>
        <div className="flex items-center gap-2">
          <div className="glass-panel flex rounded-xl p-0.5">
            {RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-medium transition-all duration-200 ${
                  range === item.id
                    ? "bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          {onClear && points.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="rounded-lg px-2.5 py-1 text-[11.5px] text-slate-500 transition-colors hover:bg-white/[0.04] hover:text-slate-300"
            >
              Очистить
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/[0.08] bg-white/[0.015] px-4 py-8 text-center text-[13px] text-slate-500">
          Пока нет замеров. Пока движок включён, Zaiq проверяет сервисы каждые 10 минут — или нажмите
          «Проверить».
        </p>
      ) : (
        <>
          <div className="rounded-2xl border border-white/[0.05] bg-white/[0.015] p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[12px] font-medium text-slate-300">Общая доступность</p>
                <p className="text-[11px] text-slate-600">Доля доступных целей в каждом замере</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-400" />≥ 90%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-amber-400" />60–89%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-rose-400" />&lt; 60%
                </span>
              </div>
            </div>

            <div className="relative h-32">
              {[25, 50, 75].map((percent) => (
                <div
                  key={percent}
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed border-white/[0.045]"
                  style={{ bottom: `${percent}%` }}
                />
              ))}
              <div className="absolute inset-0 flex items-end gap-[3px]">
                {visible.map((point, index) => {
                  const height = point.total > 0 ? Math.max(5, ratio(point.passed, point.total) * 100) : 5;
                  const tone = barTone(point);
                  const align =
                    index < 4
                      ? "left-0"
                      : index > visible.length - 5
                        ? "right-0"
                        : "left-1/2 -translate-x-1/2";
                  return (
                    <div
                      key={point.at}
                      className="group relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center"
                      aria-label={`${timeLabel(point.at)} · ${point.passed}/${point.total}`}
                    >
                      <div className="pointer-events-none absolute inset-y-0 w-full max-w-[8px] rounded-full bg-white/[0.03]" />
                      <div
                        className={`relative w-full max-w-[8px] rounded-full transition-all duration-300 group-hover:brightness-125 ${tone.fill} ${tone.glow}`}
                        style={{ height: `${height}%` }}
                      />
                      <div
                        className={`glass-card pointer-events-none absolute bottom-[calc(100%+10px)] z-30 hidden w-max min-w-[168px] rounded-xl px-3 py-2 text-left opacity-0 shadow-2xl transition-all duration-150 group-hover:block group-hover:opacity-100 ${align}`}
                      >
                        <p className="font-mono text-[10.5px] text-slate-500">{timeLabel(point.at)}</p>
                        <p className="mt-1 font-mono text-[12px] font-semibold text-slate-100">
                          {point.passed}/{point.total}
                          <span className="ml-2 font-sans text-[11px] font-normal text-slate-400">
                            {point.engineRunning ? "доступно" : "движок выключен"}
                          </span>
                        </p>
                        {(point.profileName || point.avgLatencyMs !== null) && (
                          <p className="mt-0.5 text-[10.5px] text-slate-500">
                            {point.profileName ? `${point.profileName}` : ""}
                            {point.profileName && point.avgLatencyMs !== null ? " · " : ""}
                            {point.avgLatencyMs !== null ? (
                              <span className="font-mono">{point.avgLatencyMs} мс</span>
                            ) : null}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-2 flex justify-between font-mono text-[10.5px] text-slate-600">
              <span>{timeLabel(visible[0]?.at ?? "")}</span>
              <span>{timeLabel(visible[visible.length - 1]?.at ?? "")}</span>
            </div>
          </div>

          {serviceNames.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium text-slate-300">По сервисам</p>
                  <p className="text-[11px] text-slate-600">
                    Иконка и средняя доступность за период; наведите на столбик для деталей
                  </p>
                </div>
                <span className="shrink-0 rounded-full border border-white/[0.06] bg-white/[0.02] px-2 py-0.5 font-mono text-[10.5px] text-slate-500">
                  {serviceNames.length}
                </span>
              </div>

              <div className="rounded-2xl border border-white/[0.05] bg-white/[0.015] p-1.5">
                <div className="flex max-h-[430px] flex-col gap-0.5 overflow-y-auto pr-1">
                  {serviceNames.map((name) => {
                    const visual = serviceVisual(name);
                    const Icon = visual.icon;
                    let passedSum = 0;
                    let totalSum = 0;
                    for (const point of visible) {
                      if (!point.engineRunning) continue;
                      const category = point.categories.find((item) => item.name === name);
                      if (!category) continue;
                      passedSum += category.passed;
                      totalSum += category.total;
                    }
                    const percent = totalSum > 0 ? Math.round((passedSum / totalSum) * 100) : null;
                    const percentTone =
                      percent === null
                        ? "text-slate-600"
                        : percent >= 90
                          ? "text-emerald-300/90"
                          : percent >= 60
                            ? "text-amber-300/90"
                            : "text-rose-300/90";
                    return (
                      <div
                        key={name}
                        className="flex items-center gap-3 rounded-xl border border-transparent px-2 py-1.5 transition-colors duration-150 hover:border-white/[0.06] hover:bg-white/[0.025]"
                      >
                        <div className="flex w-44 shrink-0 items-center gap-2.5 sm:w-48">
                          <span
                            className={`flex size-7 shrink-0 items-center justify-center rounded-lg border ${visual.badge}`}
                          >
                            <Icon className="size-3.5" strokeWidth={1.9} aria-hidden />
                          </span>
                          <span
                            className="truncate text-[12px] font-medium text-slate-200"
                            title={visual.label}
                          >
                            {visual.label}
                          </span>
                        </div>
                        <div className="flex h-3 flex-1 items-stretch gap-[3px]">
                          {visible.map((point) => {
                            const category = point.categories.find((item) => item.name === name);
                            const passed = category?.passed ?? 0;
                            const total = category?.total ?? 0;
                            return (
                              <span
                                key={`${name}-${point.at}`}
                                className={`block min-w-0 flex-1 rounded-full transition-all duration-200 hover:scale-y-125 hover:brightness-125 ${cellTone(passed, total, point.engineRunning)}`}
                                title={`${visual.label} · ${timeLabel(point.at)} · ${
                                  category ? `${passed}/${total}` : "нет данных"
                                }${point.engineRunning ? "" : " · движок выключен"}`}
                              />
                            );
                          })}
                        </div>
                        <span
                          className={`w-10 shrink-0 text-right font-mono text-[11px] tabular-nums ${percentTone}`}
                          title="Средняя доступность за период"
                        >
                          {percent === null ? "—" : `${percent}%`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-4 text-[11px] text-slate-500">
            <Legend tone="bg-gradient-to-b from-emerald-300 to-emerald-500" label="всё доступно" />
            <Legend tone="bg-gradient-to-b from-amber-300 to-amber-500" label="частично" />
            <Legend tone="bg-gradient-to-b from-rose-400 to-rose-600" label="недоступно" />
            <Legend tone="bg-gradient-to-b from-zinc-700 to-zinc-900" label="движок выключен" />
            <Legend tone="bg-white/[0.06]" label="нет данных" />
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold tracking-[0.14em] text-slate-500 uppercase">{label}</p>
      <p className="mt-1 font-mono text-[21px] leading-none font-semibold tracking-tight text-slate-50 tabular-nums">
        {value}
      </p>
    </div>
  );
}

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`size-2 rounded-full ${tone}`} />
      {label}
    </span>
  );
}
