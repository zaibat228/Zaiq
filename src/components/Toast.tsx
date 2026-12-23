import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastTone = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
  ttl: number;
}

interface ToastApi {
  push: (tone: ToastTone, title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TONE_STYLE: Record<ToastTone, { icon: typeof Info; color: string; edge: string; bar: string }> = {
  success: { icon: CheckCircle2, color: "text-accent", edge: "border-l-accent", bar: "bg-accent" },
  error: { icon: XCircle, color: "text-danger", edge: "border-l-danger", bar: "bg-danger" },
  warning: { icon: AlertTriangle, color: "text-warn", edge: "border-l-warn", bar: "bg-warn" },
  info: { icon: Info, color: "text-info", edge: "border-l-info", bar: "bg-info" },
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
      const ttl = tone === "error" ? 9000 : 4500;
      setItems((current) => [...current, { id, tone, title, description, ttl }].slice(-MAX_TOASTS));
      window.setTimeout(() => dismiss(id), ttl);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2">
        {items.map((item) => {
          const style = TONE_STYLE[item.tone];
          const Icon = style.icon;
          return (
            <div
              key={item.id}
              role="status"
              className={`toast-spring brutal-card pointer-events-auto relative flex items-start gap-3 overflow-hidden border-l-[6px] bg-surface px-3.5 pt-3 pb-3.5 ${style.edge}`}
            >
              <Icon className={`mt-0.5 size-4 shrink-0 ${style.color}`} strokeWidth={2.2} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-ink">{item.title}</p>
                {item.description && (
                  <p className="mt-0.5 text-[12px] leading-relaxed break-words text-muted">
                    {item.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Закрыть уведомление"
                className="rounded-[2px] p-0.5 text-muted transition-colors hover:text-ink"
                onClick={() => dismiss(item.id)}
              >
                <X className="size-3.5" strokeWidth={2.2} aria-hidden />
              </button>
              <span
                className={`toast-timer pointer-events-none absolute inset-x-0 bottom-0 h-[3px] ${style.bar}`}
                style={{ animationDuration: `${item.ttl}ms` }}
                aria-hidden
              />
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
