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

const BUTTON = "flex w-11 items-center justify-center text-slate-500 transition-colors hover:bg-white/[0.05] hover:text-slate-100";

export function TitleBar({ subtitle }: TitleBarProps) {
  return (
    <header className="drag-region flex h-10 shrink-0 items-center justify-between border-b border-white/[0.05] pl-3.5">
      <div className="flex items-center gap-2">
        <img src={logoMark} alt="" className="size-[18px] object-contain" />
        <span className="text-[12px] font-semibold tracking-[0.18em] text-slate-200">ZAIQ</span>
        {subtitle && <span className="text-[12px] text-slate-600">· {subtitle}</span>}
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
          className="flex w-11 items-center justify-center text-slate-500 transition-colors hover:bg-rose-500/80 hover:text-white"
          onClick={() => void callWindow("hide")}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </header>
  );
}
