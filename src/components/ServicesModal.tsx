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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="services-modal-title"
        className="palette-enter relative flex max-h-[90vh] w-[740px] max-w-[94vw] flex-col overflow-hidden rounded-[24px] border border-white/[0.09] bg-[#101014] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_28px_80px_-20px_rgba(0,0,0,0.9)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-300">
              <SlidersHorizontal className="size-4" strokeWidth={1.9} aria-hidden />
            </span>
            <div>
              <h2
                id="services-modal-title"
                className="font-display text-[16px] font-semibold tracking-tight text-white"
              >
                Сервисы на главной
              </h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-slate-400">
                Включено {enabledCount} из {categories.length}. Выключенные плитки скрыты и не
                проверяются в диагностике, истории и авто-реакции.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Закрыть окно сервисов"
            onClick={onClose}
            className="rounded-md p-1 text-slate-500 transition-colors hover:text-slate-200"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          <ServiceVisibilityGrid
            categories={categories}
            disabled={disabled}
            onChange={onChange}
            busy={busy}
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3">
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={busy || disabled.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[12.5px] font-medium text-slate-300 transition hover:border-emerald-400/35 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Включить все
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#34d399] px-4 py-2 text-[12.5px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7]"
          >
            <Check className="size-3.5" aria-hidden />
            Готово
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
