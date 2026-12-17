import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastTone = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastApi {
  push: (tone: ToastTone, title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TONE_STYLE: Record<ToastTone, { icon: typeof Info; color: string }> = {
  success: { icon: CheckCircle2, color: "text-emerald-400" },
  error: { icon: XCircle, color: "text-rose-400" },
  warning: { icon: AlertTriangle, color: "text-amber-300" },
  info: { icon: Info, color: "text-sky-300" },
};

const MAX_TOASTS = 4;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastTone, title: string, description?: string) => {
      const id = nextId.current;
      nextId.current += 1;
      setItems((current) => [...current, { id, tone, title, description }].slice(-MAX_TOASTS));
      const ttl = tone === "error" ? 9000 : 4500;
      window.setTimeout(() => dismiss(id), ttl);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[340px] flex-col gap-2">
        {items.map((item) => {
          const style = TONE_STYLE[item.tone];
          const Icon = style.icon;
          return (
            <div
              key={item.id}
              role="status"
              className="toast-enter pointer-events-auto flex items-start gap-3 rounded-xl border border-white/[0.08] bg-[#11151c]/95 px-3.5 py-3 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.8)] backdrop-blur"
            >
              <Icon className={`mt-0.5 size-4 shrink-0 ${style.color}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-slate-100">{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-[12px] leading-relaxed break-words text-slate-400">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Закрыть уведомление"
                className="rounded-md p-0.5 text-slate-500 transition-colors hover:text-slate-200"
                onClick={() => dismiss(item.id)}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (context === null) throw new Error("useToast используется вне ToastProvider");
  return context;
}
