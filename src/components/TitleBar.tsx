import { Minus, Square, X } from "lucide-react";
import logoMark from "../assets/logo-mark.png";

interface TitleBarProps {
  subtitle?: string;
}

async function callWindow(action: "minimize" | "maximize" | "hide"): Promise<void> {
  const api = window.zaiqAPI;
  if (action === "minimize") await api.app.window.minimize();
  else if (action === "maximize") await api.app.window.toggleMaximize();
  else await api.app.window.hide();
}

const BUTTON =
  "flex w-11 items-center justify-center text-slate-500 transition-all duration-200 hover:bg-white/[0.06] hover:text-slate-100";

export function TitleBar({ subtitle }: TitleBarProps) {
  return (
    <header className="drag-region relative z-30 flex h-11 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#08080b]/90 pl-4">
      <div className="flex items-center gap-2.5">
        <img
          src={logoMark}
          alt=""
          className="size-[20px] object-contain drop-shadow-[0_0_10px_rgba(16,185,129,0.35)]"
        />
        <span className="font-display text-[13px] font-bold tracking-[0.2em] text-slate-100">ZAIQ</span>
        {subtitle && (
          <span className="flex items-center gap-2 text-[12px] font-medium text-slate-500">
            <span className="size-1 rounded-full bg-emerald-400/70" />
            {subtitle}
          </span>
        )}
      </div>
      <div className="no-drag flex h-full items-stretch">
        <button type="button" aria-label="Свернуть" className={BUTTON} onClick={() => void callWindow("minimize")}>
          <Minus className="size-4" aria-hidden />
        </button>
        <button type="button" aria-label="Развернуть" className={BUTTON} onClick={() => void callWindow("maximize")}>
          <Square className="size-3" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Закрыть"
          className="flex w-11 items-center justify-center text-slate-500 transition-all duration-200 hover:bg-rose-500/85 hover:text-white"
          onClick={() => void callWindow("hide")}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </header>
  );
}
