import { useState } from "react";
import {
  CircleHelp,
  Command,
  Info,
  LayoutDashboard,
  List,
  Settings2,
  SlidersHorizontal,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { useEngine } from "../lib/engine";
import type { PageId } from "../lib/navigation";
import { THEMES, readStoredTheme, saveTheme, type ThemeId } from "../lib/theme";
import { UpdatePanel } from "./UpdatePanel";

export type { PageId } from "../lib/navigation";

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
  { id: "diagnostics", label: "Диагностика", icon: Stethoscope, hotkey: "4" },
  { id: "settings", label: "Настройки", icon: Settings2, hotkey: "5" },
];

const UTILITY_ITEMS: readonly { id: PageId; label: string; icon: LucideIcon; hint: string }[] = [
  { id: "help", label: "Помощь", icon: CircleHelp, hint: "Частые вопросы и решения" },
  { id: "about", label: "О приложении", icon: Info, hint: "Версия, лицензия и поддержка" },
];

interface SidebarProps {
  page: PageId;
  onChange: (page: PageId) => void;
  onOpenPalette: () => void;
}

export function Sidebar({ page, onChange, onOpenPalette }: SidebarProps) {
  const { status, selectedProfile } = useEngine();
  const [theme, setTheme] = useState<ThemeId>(() => readStoredTheme());
  const state = status?.state ?? "stopped";
  const dot =
    state === "running"
      ? "bg-accent"
      : state === "error"
        ? "bg-danger"
        : state === "starting" || state === "stopping"
          ? "bg-warn"
          : "bg-surface3";
  const label =
    state === "running" ? "Включено" : state === "error" ? "Ошибка" : state === "stopped" ? "Выключено" : "…";
  const activeIndex = NAV_ITEMS.findIndex((item) => item.id === page);

  function pickTheme(next: ThemeId): void {
    saveTheme(next);
    setTheme(next);
  }

  return (
    <aside className="relative z-10 flex w-[214px] shrink-0 flex-col overflow-y-auto border-r-[1.5px] border-strong bg-sidebar px-3.5 py-4">
      <button
        type="button"
        onClick={onOpenPalette}
        className="brutal-panel mb-4 flex h-9 items-center gap-2 rounded-[3px] px-3 text-[12px] font-semibold text-soft transition-all duration-150 hover:border-accent hover:bg-surface2 hover:text-ink"
      >
        <Command className="size-3.5 text-accent" strokeWidth={2.1} aria-hidden />
        <span className="flex-1 text-left">Команды</span>
        <kbd className="rounded-[2px] border border-line bg-bg-deep px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-muted">
          Ctrl K
        </kbd>
      </button>

      <p className="mb-1.5 px-1 font-mono text-[9px] font-bold tracking-[0.16em] text-faint uppercase">
        Разделы
      </p>
      <nav className="relative flex flex-col gap-1" aria-label="Разделы">
        {activeIndex >= 0 && (
          <span
            aria-hidden
            data-testid="nav-indicator"
            className="nav-indicator pointer-events-none absolute inset-x-0 top-0 h-10 rounded-[3px] border-[1.5px] border-strong bg-accent shadow-[3px_3px_0_0_var(--shadow)]"
            style={{ transform: `translateY(${activeIndex * 44}px)` }}
          />
        )}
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
              className={`group relative z-10 flex h-10 items-center gap-3 rounded-[3px] border-[1.5px] border-transparent px-3 text-[12.5px] font-semibold transition-colors duration-150 ${
                selected
                  ? "text-accent-ink"
                  : "text-muted hover:border-line hover:bg-surface2 hover:text-ink"
              }`}
            >
              <Icon
                className={`size-4 transition-colors ${
                  selected ? "text-accent-ink" : "text-faint group-hover:text-accent"
                }`}
                strokeWidth={2.1}
                aria-hidden
              />
              <span className="flex-1 text-left">{item.label}</span>
              <span
                className={`font-mono text-[9px] font-bold ${
                  selected ? "text-accent-ink/70" : "text-faint"
                }`}
              >
                {item.hotkey}
              </span>
            </button>
          );
        })}
      </nav>

      <p className="mt-4 mb-1.5 px-1 font-mono text-[9px] font-bold tracking-[0.16em] text-faint uppercase">
        Справка
      </p>
      <nav className="flex flex-col gap-1" aria-label="Справка">
        {UTILITY_ITEMS.map((item) => {
          const Icon = item.icon;
          const selected = item.id === page;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={selected ? "page" : undefined}
              title={item.hint}
              data-testid={`nav-${item.id}`}
              className={`group flex h-9 items-center gap-3 rounded-[3px] border-[1.5px] px-3 text-[12px] font-semibold transition-colors duration-150 ${
                selected
                  ? "border-accent bg-accent-soft text-ink"
                  : "border-transparent text-muted hover:border-line hover:bg-surface2 hover:text-ink"
              }`}
            >
              <Icon
                className={`size-4 transition-colors ${
                  selected ? "text-accent" : "text-faint group-hover:text-accent"
                }`}
                strokeWidth={2.1}
                aria-hidden
              />
              <span className="flex-1 text-left">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-3 pt-4">
        <div>
          <p className="mb-1.5 px-1 font-mono text-[9px] font-bold tracking-[0.16em] text-faint uppercase">
            Тема
          </p>
          <div className="flex gap-1.5">
            {THEMES.map((item) => (
              <button
                key={item.id}
                type="button"
                title={`${item.label} — ${item.hint}`}
                aria-label={`Тема: ${item.label}`}
                aria-pressed={theme === item.id}
                data-active={theme === item.id ? "true" : "false"}
                className="theme-swatch"
                onClick={() => pickTheme(item.id)}
              >
                <i style={{ background: item.swatch }} aria-hidden />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="brutal-panel flex items-center gap-3 rounded-[3px] px-3 py-2.5">
          <span
            className={`size-2.5 shrink-0 border-[1.5px] border-strong ${dot} ${state === "running" ? "running-pulse" : ""}`}
            aria-hidden
          />
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-ink">{label}</p>
            <p className="truncate font-mono text-[10px] text-muted">
              {status?.profileName ?? selectedProfile?.name ?? "—"}
            </p>
          </div>
        </div>

        <UpdatePanel />
      </div>
    </aside>
  );
}
