import type { ServiceCategoryVisual } from "../lib/services";
import { ServiceIcon } from "./ServiceIcon";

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
        return (
          <div
            key={service.id}
            className={`flex items-center justify-between gap-3 rounded-[3px] border-[1.5px] px-3 py-2 transition-colors duration-150 ${
              enabled
                ? "border-line bg-surface2 hover:border-accent"
                : "border-line bg-bg-deep"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <ServiceIcon
                icon={service.icon}
                className={`size-8 transition-opacity duration-150 ${enabled ? "" : "opacity-35"}`}
              />
              <div className="min-w-0">
                <p
                  className={`truncate text-[13px] font-semibold transition-colors ${
                    enabled ? "text-ink" : "text-faint"
                  }`}
                >
                  {service.label}
                </p>
                <p className="truncate text-[11px] text-muted" title={service.description}>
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
              data-on={enabled ? "true" : "false"}
              disabled={busy || lastEnabled}
              onClick={() => toggle(service.id)}
              className="brutal-switch"
            >
              <span aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
