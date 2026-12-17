import { Command, LayoutDashboard, List, Settings2, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useEngine } from "../lib/engine";
import type { PageId } from "../lib/navigation";

export type { PageId, SystemTab } from "../lib/navigation";

interface NavItem {
  id: PageId;
  label: string;
  icon: LucideIcon;
  hotkey: string;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: "dashboard", label: "Главная", icon: LayoutDashboard, hotkey: "1" },
  { id: "profiles", label: "Профили", icon: SlidersHorizontal, hotkey: "2" },
  { id: "lists", label: "Списки", icon: List, hotkey: "3" },
  { id: "system", label: "Система", icon: Settings2, hotkey: "4" },
];

interface SidebarProps {
  page: PageId;
  onChange: (page: PageId) => void;
  onOpenPalette: () => void;
}

export function Sidebar({ page, onChange, onOpenPalette }: SidebarProps) {
  const { status, selectedProfile } = useEngine();
  const state = status?.state ?? "stopped";
  const dot =
    state === "running"
      ? "bg-emerald-400"
      : state === "error"
        ? "bg-rose-400"
        : state === "starting" || state === "stopping"
          ? "bg-amber-300"
          : "bg-slate-600";
  const dotGlow =
    state === "running"
      ? "shadow-[0_0_10px_rgba(52,211,153,0.85)]"
      : state === "error"
        ? "shadow-[0_0_10px_rgba(251,113,133,0.75)]"
        : state === "starting" || state === "stopping"
          ? "shadow-[0_0_10px_rgba(252,211,77,0.7)]"
          : "";
  const label =
    state === "running" ? "Включено" : state === "error" ? "Ошибка" : state === "stopped" ? "Выключено" : "…";

  return (
    <aside className="relative z-10 flex w-[214px] shrink-0 flex-col border-r border-white/[0.06] bg-[#09090c]/75 px-3.5 py-4">
      <button
        type="button"
        onClick={onOpenPalette}
        className="glass-panel mb-4 flex h-9 items-center gap-2 rounded-xl px-3 text-[12px] font-medium text-slate-400 transition-all duration-200 hover:border-white/[0.12] hover:bg-white/[0.05] hover:text-slate-200"
      >
        <Command className="size-3.5 text-emerald-400/80" aria-hidden />
        <span className="flex-1 text-left">Команды</span>
        <kbd className="rounded-md border border-white/[0.07] bg-white/[0.045] px-1.5 py-0.5 font-mono text-[10px] tracking-tight text-slate-400">
          Ctrl K
        </kbd>
      </button>

      <nav className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const selected = item.id === page;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={selected ? "page" : undefined}
              title={`${item.label} (Ctrl+${item.hotkey})`}
              className={`group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-all duration-200 ${
                selected
                  ? "border border-emerald-300/[0.12] bg-gradient-to-r from-emerald-400/[0.13] via-white/[0.05] to-transparent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "border border-transparent text-slate-400 hover:bg-white/[0.035] hover:text-slate-100"
              }`}
            >
              {selected && (
                <span className="absolute top-1/2 left-0 h-4 w-[2px] -translate-y-1/2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
              )}
              <Icon
                className={`size-4 transition-colors ${selected ? "text-emerald-300" : "text-slate-500 group-hover:text-slate-300"}`}
                strokeWidth={1.8}
                aria-hidden
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="glass-panel mt-auto flex items-center gap-3 rounded-xl px-3 py-2.5">
        <span
          className={`size-2 shrink-0 rounded-full ${dot} ${dotGlow} ${state === "running" ? "running-pulse" : ""}`}
        />
        <div className="min-w-0">
          <p className="text-[12px] font-medium text-slate-200">{label}</p>
          <p className="truncate font-mono text-[10.5px] text-slate-500">
            {status?.profileName ?? selectedProfile?.name ?? "—"}
          </p>
        </div>
      </div>
    </aside>
  );
}
