import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import type { ServiceCategoryVisual } from "../lib/services";
import { ServiceVisibilityGrid } from "./ServiceVisibilityGrid";

interface ServicesModalProps {
  open: boolean;
  categories: readonly ServiceCategoryVisual[];
  disabled: readonly string[];
  busy: boolean;
  onChange: (next: string[]) => void;
  onClose: () => void;
}

export function ServicesModal({
  open,
  categories,
  disabled,
  busy,
  onChange,
  onClose,
}: ServicesModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const disabledSet = new Set(disabled);
  const enabledCount = categories.filter((item) => !disabledSet.has(item.id)).length;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="services-modal-title"
        className="palette-enter relative flex max-h-[90vh] w-[740px] max-w-[94vw] flex-col overflow-hidden rounded-[4px] border-[1.5px] border-strong bg-surface shadow-[8px_8px_0_0_var(--shadow)]"
      >
        <div className="flex items-start justify-between gap-4 border-b-[1.5px] border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-strong bg-accent text-accent-ink">
              <SlidersHorizontal className="size-4" strokeWidth={2.2} aria-hidden />
            </span>
            <div>
              <h2
                id="services-modal-title"
                className="font-display text-[16px] font-bold tracking-tight text-ink"
              >
                Сервисы на главной
              </h2>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Включено {enabledCount} из {categories.length}. Выключенные скрыты из проверок, а их
                трафик идёт напрямую — без Zaiq.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Закрыть окно сервисов"
            onClick={onClose}
            className="rounded-[2px] border-[1.5px] border-line p-1 text-muted transition-colors hover:border-strong hover:bg-surface2 hover:text-ink"
          >
            <X className="size-4" strokeWidth={2.2} aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3.5">
          <ServiceVisibilityGrid
            categories={categories}
            disabled={disabled}
            onChange={onChange}
            busy={busy}
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t-[1.5px] border-line bg-surface2 px-5 py-3">
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={busy || disabled.length === 0}
            className="btn-brutal h-9 px-3 text-[12.5px]"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Включить все
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-brutal btn-accent h-9 px-4 text-[12.5px]"
          >
            <Check className="size-3.5" strokeWidth={2.4} aria-hidden />
            Готово
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
