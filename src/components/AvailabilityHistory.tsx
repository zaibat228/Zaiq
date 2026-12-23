import { useMemo, useState } from "react";
import type { MouseEvent } from "react";
import { isKnownServiceCategory, serviceCategoryOrder, serviceVisual } from "../lib/services";
import type { HealthHistoryPoint } from "../types/zaiq";
import { ServiceIcon } from "./ServiceIcon";

/** Максимум точек на графике — вся сохранённая история без переключателей периода. */
const MAX_POINTS = 288;

const VIEW_W = 1000;
const VIEW_H = 220;
const PAD_TOP = 18;
const PAD_BOTTOM = 12;

const SPARK_W = 120;
const SPARK_H = 28;
const SPARK_PAD = 4;

function ratio(passed: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(1, passed / total));
}

function pointValue(point: HealthHistoryPoint): number {
  return point.engineRunning ? ratio(point.passed, point.total) : 0;
}

interface WavePoint {
  x: number;
  y: number;
}

/** Плавная кривая через точки (Catmull-Rom → кубические Безье). */
function smoothPath(points: readonly WavePoint[], width: number, minY: number, maxY: number): string {
  const first = points[0];
  if (first === undefined) return "";
  if (points.length === 1) {
    return `M 0 ${first.y.toFixed(2)} L ${width.toFixed(2)} ${first.y.toFixed(2)}`;
  }
  const clamp = (value: number): number => Math.max(minY, Math.min(maxY, value));
  let d = `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p1 = points[index];
    const p2 = points[index + 1];
    if (p1 === undefined || p2 === undefined) continue;
    const p0 = points[index - 1] ?? p1;
    const p3 = points[index + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = clamp(p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = clamp(p2.y - (p3.y - p1.y) / 6);
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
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
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const visible = useMemo(() => points.slice(-MAX_POINTS), [points]);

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

  const chartPoints = useMemo<WavePoint[]>(
    () =>
      visible.map((point, index) => {
        const value = pointValue(point);
        const x = visible.length <= 1 ? VIEW_W / 2 : (index / (visible.length - 1)) * VIEW_W;
        const y = PAD_TOP + (1 - value) * (VIEW_H - PAD_TOP - PAD_BOTTOM);
        return { x, y };
      }),
    [visible],
  );

  const linePath = useMemo(
    () => smoothPath(chartPoints, VIEW_W, PAD_TOP, VIEW_H - PAD_BOTTOM),
    [chartPoints],
  );

  const areaPath = useMemo(() => {
    const first = chartPoints[0];
    const last = chartPoints[chartPoints.length - 1];
    if (first === undefined || last === undefined) return "";
    if (chartPoints.length === 1) {
      return `M 0 ${first.y.toFixed(2)} L ${VIEW_W} ${first.y.toFixed(2)} L ${VIEW_W} ${VIEW_H} L 0 ${VIEW_H} Z`;
    }
    return `${linePath} L ${last.x.toFixed(2)} ${VIEW_H} L ${first.x.toFixed(2)} ${VIEW_H} Z`;
  }, [chartPoints, linePath]);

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

  const hoveredPoint = hoverIndex !== null ? visible[hoverIndex] : undefined;
  const hoveredChartPoint = hoverIndex !== null ? chartPoints[hoverIndex] : undefined;
  const hoverX = hoveredChartPoint ? (hoveredChartPoint.x / VIEW_W) * 100 : 0;
  const hoverY = hoveredChartPoint ? (hoveredChartPoint.y / VIEW_H) * 100 : 0;

  function handleMove(event: MouseEvent<HTMLDivElement>): void {
    if (visible.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relative = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const index = visible.length === 1 ? 0 : Math.round(relative * (visible.length - 1));
    setHoverIndex(index);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <Stat label="Доступность" value={uptime === null ? "—" : `${uptime}%`} />
          <Stat label="Средняя задержка" value={avgLatency === null ? "—" : `${avgLatency} мс`} />
          <Stat label="Замеров" value={String(visible.length)} />
        </div>
        {onClear && points.length > 0 && (
          <button type="button" onClick={onClear} className="btn-brutal h-8 px-3 text-[11.5px]">
            Очистить
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="brutal-inset rounded-[3px] px-4 py-8 text-center text-[13px] text-muted">
          Пока нет замеров. Пока движок включён, Zaiq проверяет сервисы каждые 10 минут — или нажмите
          «Проверить».
        </p>
      ) : (
        <>
          <div className="brutal-panel rounded-[3px] p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[12px] font-bold text-ink">Общая доступность</p>
                <p className="text-[11px] text-muted">Доля доступных целей в каждом замере</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 border-[1.5px] border-strong bg-accent" />≥ 90%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 border-[1.5px] border-strong bg-warn" />60–89%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 border-[1.5px] border-strong bg-danger" />&lt; 60%
                </span>
              </div>
            </div>

            <div
              className="relative h-48 cursor-crosshair select-none"
              onMouseMove={handleMove}
              onMouseLeave={() => setHoverIndex(null)}
              aria-label="График общей доступности"
            >
              {[25, 50, 75].map((percent) => (
                <div
                  key={percent}
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line"
                  style={{ bottom: `${percent}%` }}
                />
              ))}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 border-t border-line" />

              <svg
                viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full overflow-visible"
                aria-hidden
              >
                <defs>
                  <linearGradient id="zaiq-wave-stroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="var(--grad-from)" />
                    <stop offset="52%" stopColor="var(--accent)" />
                    <stop offset="100%" stopColor="var(--grad-to)" />
                  </linearGradient>
                  <linearGradient id="zaiq-wave-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path key={`area-${visible.length}`} d={areaPath} fill="url(#zaiq-wave-area)" />
                <path
                  key={`line-${visible.length}`}
                  d={linePath}
                  fill="none"
                  stroke="url(#zaiq-wave-stroke)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  pathLength={1}
                  className="wave-draw"
                />
              </svg>

              {hoveredChartPoint && hoveredPoint && (
                <>
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] -translate-x-1/2 bg-accent"
                    style={{ left: `${hoverX}%` }}
                  />
                  <span
                    className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 border-[1.5px] border-strong bg-accent"
                    style={{ left: `${hoverX}%`, top: `${hoverY}%` }}
                  />
                  <div
                    className="brutal-panel-strong pointer-events-none absolute z-30 w-max min-w-[184px] max-w-[260px] rounded-[3px] bg-surface px-3 py-2 text-left"
                    style={{
                      left: `${Math.max(24, Math.min(76, hoverX))}%`,
                      top: `${hoverY}%`,
                      transform: `translate(-50%, ${hoverY < 40 ? "18px" : "calc(-100% - 18px)"})`,
                    }}
                  >
                    <p className="font-mono text-[10px] text-muted">{timeLabel(hoveredPoint.at)}</p>
                    <p className="mt-1 font-mono text-[12px] font-bold text-ink">
                      {hoveredPoint.passed}/{hoveredPoint.total}
                      <span className="ml-2 font-sans text-[11px] font-normal text-soft">
                        {hoveredPoint.engineRunning ? "доступно" : "движок выключен"}
                      </span>
                    </p>
                    {(hoveredPoint.profileName || hoveredPoint.avgLatencyMs !== null) && (
                      <p className="mt-0.5 text-[10.5px] text-muted">
                        {hoveredPoint.profileName ? `${hoveredPoint.profileName}` : ""}
                        {hoveredPoint.profileName && hoveredPoint.avgLatencyMs !== null ? " · " : ""}
                        {hoveredPoint.avgLatencyMs !== null ? (
                          <span className="font-mono">{hoveredPoint.avgLatencyMs} мс</span>
                        ) : null}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
            <div className="mt-2 flex justify-between font-mono text-[10px] text-faint">
              <span>{timeLabel(visible[0]?.at ?? "")}</span>
              <span>{timeLabel(visible[visible.length - 1]?.at ?? "")}</span>
            </div>
          </div>

          {serviceNames.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[12px] font-bold text-ink">По сервисам</p>
                  <p className="text-[11px] text-muted">
                    Иконка и средняя доступность за период; наведите на график для деталей
                  </p>
                </div>
                <span className="brutal-badge">{serviceNames.length}</span>
              </div>

              <div className="brutal-panel rounded-[3px] p-1.5">
                <div className="flex max-h-[430px] flex-col gap-0.5 overflow-y-auto pr-1">
                  {serviceNames.map((name) => {
                    const visual = serviceVisual(name);
                    let passedSum = 0;
                    let totalSum = 0;
                    const sparkValues: number[] = [];
                    for (const point of visible) {
                      if (!point.engineRunning) {
                        sparkValues.push(0);
                        continue;
                      }
                      const category = point.categories.find((item) => item.name === name);
                      if (!category) {
                        sparkValues.push(0);
                        continue;
                      }
                      passedSum += category.passed;
                      totalSum += category.total;
                      sparkValues.push(ratio(category.passed, category.total));
                    }
                    const percent = totalSum > 0 ? Math.round((passedSum / totalSum) * 100) : null;
                    const percentTone =
                      percent === null
                        ? "text-faint"
                        : percent >= 90
                          ? "text-accent"
                          : percent >= 60
                            ? "text-warn"
                            : "text-danger";
                    const sparkPoints: WavePoint[] = sparkValues.map((value, index) => ({
                      x: sparkValues.length <= 1 ? SPARK_W / 2 : (index / (sparkValues.length - 1)) * SPARK_W,
                      y: SPARK_PAD + (1 - value) * (SPARK_H - SPARK_PAD * 2),
                    }));
                    const sparkLine = smoothPath(sparkPoints, SPARK_W, SPARK_PAD, SPARK_H - SPARK_PAD);
                    const summary = `${visual.label}: ${percent === null ? "нет данных" : `${percent}%`} за период`;
                    return (
                      <div
                        key={name}
                        className="flex items-center gap-3 rounded-[3px] border-[1.5px] border-transparent px-2 py-1.5 transition-colors duration-150 hover:border-line hover:bg-surface2"
                      >
                        <div className="flex w-44 shrink-0 items-center gap-2.5 sm:w-48">
                          <ServiceIcon icon={visual.icon} className="size-7" />
                          <span
                            className="truncate text-[12px] font-semibold text-soft"
                            title={visual.label}
                          >
                            {visual.label}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1" title={summary}>
                          <svg
                            viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
                            preserveAspectRatio="none"
                            className={`h-7 w-full ${percentTone}`}
                            aria-hidden
                          >
                            <path
                              d={sparkLine}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                        </div>
                        <span
                          className={`w-10 shrink-0 text-right font-mono text-[11px] font-bold tabular-nums ${percentTone}`}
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

          <div className="flex flex-wrap gap-4 text-[11px] text-muted">
            <Legend tone="bg-accent" label="всё доступно" />
            <Legend tone="bg-warn" label="частично" />
            <Legend tone="bg-danger" label="недоступно" />
            <Legend tone="bg-surface3" label="движок выключен" />
            <Legend tone="bg-deep" label="нет данных" />
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[9.5px] font-bold tracking-[0.14em] text-muted uppercase">{label}</p>
      <p className="mt-1 font-mono text-[21px] leading-none font-bold tracking-tight text-ink tabular-nums">
        {value}
      </p>
    </div>
  );
}

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`size-2.5 border-[1.5px] border-strong ${tone}`} />
      {label}
    </span>
  );
}
