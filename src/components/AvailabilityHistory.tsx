import { useMemo, useState } from "react";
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

function toneFor(point: HealthHistoryPoint): string {
  if (!point.engineRunning) return "bg-slate-600/60";
  const value = ratio(point.passed, point.total);
  if (value >= 0.9) return "bg-emerald-400/85";
  if (value >= 0.6) return "bg-amber-300/85";
  return "bg-rose-400/85";
}

function cellTone(passed: number, total: number, running: boolean): string {
  if (total === 0) return "bg-white/[0.04]";
  if (!running) return "bg-slate-600/50";
  if (passed === total) return "bg-emerald-400/75";
  if (passed > 0) return "bg-amber-300/75";
  return "bg-rose-400/75";
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

interface AvailabilityHistoryProps {
  points: HealthHistoryPoint[];
  onClear?: () => void;
}

export function AvailabilityHistory({ points, onClear }: AvailabilityHistoryProps) {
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

  const categories = useMemo(() => {
    const names = new Set<string>();
    for (const point of visible) for (const category of point.categories) names.add(category.name);
    return [...names].sort((a, b) => a.localeCompare(b, "ru"));
  }, [visible]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex gap-8">
          <Stat label="Доступность" value={uptime === null ? "—" : `${uptime}%`} />
          <Stat label="Средняя задержка" value={avgLatency === null ? "—" : `${avgLatency} мс`} />
          <Stat label="Замеров" value={String(visible.length)} />
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg bg-white/[0.04] p-0.5">
            {RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${
                  range === item.id ? "bg-white/[0.09] text-slate-100" : "text-slate-500 hover:text-slate-300"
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
              className="rounded-md px-2 py-1 text-[12px] text-slate-500 transition-colors hover:text-slate-300"
            >
              Очистить
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-white/[0.08] px-4 py-8 text-center text-[13px] text-slate-500">
          Пока нет замеров. Пока движок включён, Zaiq проверяет сервисы каждые 10 минут — или нажмите
          «Проверить».
        </p>
      ) : (
        <>
          <div className="flex h-24 items-end gap-[3px]">
            {visible.map((point) => {
              const height = point.total > 0 ? Math.max(6, ratio(point.passed, point.total) * 100) : 6;
              return (
                <div
                  key={point.at}
                  className="group relative flex h-full min-w-[3px] flex-1 items-end"
                  title={`${timeLabel(point.at)} · ${point.passed}/${point.total}${
                    point.engineRunning ? "" : " · движок выключен"
                  }${point.profileName ? ` · ${point.profileName}` : ""}${
                    point.avgLatencyMs !== null ? ` · ${point.avgLatencyMs} мс` : ""
                  }`}
                >
                  <div
                    className={`w-full rounded-[3px] transition-opacity group-hover:opacity-70 ${toneFor(point)}`}
                    style={{ height: `${height}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="-mt-3 flex justify-between text-[11px] text-slate-600">
            <span>{timeLabel(visible[0]?.at ?? "")}</span>
            <span>{timeLabel(visible[visible.length - 1]?.at ?? "")}</span>
          </div>

          {categories.length > 0 && (
            <div className="flex flex-col gap-2">
              {categories.map((name) => (
                <div key={name} className="flex items-center gap-3">
                  <span className="w-28 shrink-0 truncate text-[12px] text-slate-400">{name}</span>
                  <div className="flex h-3 flex-1 gap-[2px]">
                    {visible.map((point) => {
                      const category = point.categories.find((item) => item.name === name);
                      return (
                        <span
                          key={point.at}
                          className={`flex-1 rounded-[2px] ${cellTone(
                            category?.passed ?? 0,
                            category?.total ?? 0,
                            point.engineRunning,
                          )}`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-4 text-[11px] text-slate-500">
            <Legend tone="bg-emerald-400/80" label="всё доступно" />
            <Legend tone="bg-amber-300/80" label="частично" />
            <Legend tone="bg-rose-400/80" label="недоступно" />
            <Legend tone="bg-slate-600/60" label="движок выключен" />
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums text-slate-100">{value}</p>
    </div>
  );
}

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`size-2 rounded-[2px] ${tone}`} />
      {label}
    </span>
  );
}
