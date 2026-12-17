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
  const label =
    state === "running" ? "Включено" : state === "error" ? "Ошибка" : state === "stopped" ? "Выключено" : "…";

  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-white/[0.05] px-3 py-4">
      <button
        type="button"
        onClick={onOpenPalette}
        className="mb-4 flex h-8 items-center gap-2 rounded-lg border border-white/[0.06] px-2.5 text-[12px] text-slate-500 transition-colors hover:border-white/12 hover:text-slate-300"
      >
        <Command className="size-3.5" aria-hidden />
        <span className="flex-1 text-left">Команды</span>
        <kbd className="rounded bg-white/[0.05] px-1.5 py-px font-sans text-[10px] text-slate-500">Ctrl K</kbd>
      </button>

      <nav className="flex flex-col gap-0.5">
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
              className={`flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13px] transition-colors ${
                selected
                  ? "bg-white/[0.06] text-slate-50"
                  : "text-slate-400 hover:bg-white/[0.03] hover:text-slate-200"
              }`}
            >
              <Icon className={`size-4 ${selected ? "text-emerald-400" : ""}`} strokeWidth={1.8} aria-hidden />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto flex items-center gap-2.5 rounded-lg px-2.5 py-2">
        <span className={`size-2 shrink-0 rounded-full ${dot} ${state === "running" ? "running-pulse" : ""}`} />
        <div className="min-w-0">
          <p className="text-[12px] text-slate-300">{label}</p>
          <p className="truncate text-[11px] text-slate-600">{status?.profileName ?? selectedProfile?.name ?? "—"}</p>
        </div>
      </div>
    </aside>
  );
}
