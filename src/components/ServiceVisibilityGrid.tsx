import type { ServiceCategoryVisual } from "../lib/services";

interface ServiceVisibilityGridProps {
  categories: readonly ServiceCategoryVisual[];
  disabled: readonly string[];
  onChange: (next: string[]) => void;
  busy?: boolean;
  columns?: "two" | "three";
}

/**
 * Сетка переключателей сервисов. Последний включённый сервис выключить нельзя,
 * чтобы диагностике всегда было что проверять.
 */
export function ServiceVisibilityGrid({
  categories,
  disabled,
  onChange,
  busy = false,
  columns = "two",
}: ServiceVisibilityGridProps) {
  const disabledSet = new Set(disabled);
  const enabledCount = categories.reduce(
    (count, item) => count + (disabledSet.has(item.id) ? 0 : 1),
    0,
  );

  function toggle(id: string): void {
    const enabled = !disabledSet.has(id);
    if (enabled && enabledCount <= 1) return;
    const nextSet = new Set(disabledSet);
    if (enabled) nextSet.add(id);
    else nextSet.delete(id);
    // Храним в порядке категорий, чтобы settings.json не «прыгал» при переключениях.
    onChange(categories.filter((item) => nextSet.has(item.id)).map((item) => item.id));
  }

  return (
    <div className={`grid gap-2 ${columns === "three" ? "sm:grid-cols-2 xl:grid-cols-3" : "sm:grid-cols-2"}`}>
      {categories.map((service) => {
        const enabled = !disabledSet.has(service.id);
        const lastEnabled = enabled && enabledCount <= 1;
        const Icon = service.icon;
        return (
          <div
            key={service.id}
            className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors duration-200 ${
              enabled
                ? "border-white/[0.07] bg-white/[0.025] hover:border-white/[0.12]"
                : "border-white/[0.04] bg-transparent"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex size-8 shrink-0 items-center justify-center rounded-lg border transition-opacity duration-200 ${service.badge} ${
                  enabled ? "" : "opacity-35"
                }`}
              >
                <Icon className="size-[15px]" strokeWidth={1.9} aria-hidden />
              </span>
              <div className="min-w-0">
                <p
                  className={`truncate text-[13px] font-medium transition-colors ${
                    enabled ? "text-slate-100" : "text-slate-500"
                  }`}
                >
                  {service.label}
                </p>
                <p className="truncate text-[11px] text-slate-500" title={service.description}>
                  {service.description}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={`${service.label}: ${enabled ? "включён" : "выключен"}`}
              title={
                lastEnabled
                  ? "Должен остаться хотя бы один включённый сервис"
                  : enabled
                    ? "Выключить сервис"
                    : "Включить сервис"
              }
              disabled={busy || lastEnabled}
              onClick={() => toggle(service.id)}
              className={`relative h-6 w-11 shrink-0 rounded-full border transition duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${
                enabled
                  ? "border-[#34d399]/50 bg-[#34d399]/25"
                  : "border-white/15 bg-white/[0.04]"
              }`}
            >
              <span
                className={`absolute top-0.5 size-4 rounded-full transition-all duration-200 ${
                  enabled ? "left-[22px] bg-[#34d399]" : "left-0.5 bg-slate-400"
                }`}
              />
            </button>
          </div>
        );
      })}
    </div>
  );
}
