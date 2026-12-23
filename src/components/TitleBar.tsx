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

export function TitleBar({ subtitle }: TitleBarProps) {
  return (
    <header className="drag-region relative z-30 flex h-11 shrink-0 items-center justify-between border-b-[1.5px] border-strong bg-titlebar pl-4 text-titlebar-ink">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-[26px] shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-strong bg-titlebar-ink">
          <img src={logoMark} alt="" className="size-[17px] object-contain brightness-0 invert" />
        </span>
        <span className="font-display text-[13px] font-extrabold tracking-[0.16em]">ZAIQ</span>
        {subtitle && (
          <span className="flex min-w-0 items-center gap-2 font-mono text-[10px] font-bold tracking-[0.12em] uppercase">
            <span className="size-1.5 shrink-0 bg-titlebar-ink" aria-hidden />
            <span className="truncate">{subtitle}</span>
          </span>
        )}
      </div>
      <div className="no-drag flex h-full items-stretch">
        <button
          type="button"
          aria-label="Свернуть"
          className="titlebar-btn"
          onClick={() => void callWindow("minimize")}
        >
          <Minus className="size-4" strokeWidth={2.4} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Развернуть"
          className="titlebar-btn"
          onClick={() => void callWindow("maximize")}
        >
          <Square className="size-3" strokeWidth={2.4} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Закрыть"
          data-close="true"
          className="titlebar-btn"
          onClick={() => void callWindow("hide")}
        >
          <X className="size-4" strokeWidth={2.4} aria-hidden />
        </button>
      </div>
    </header>
  );
}
