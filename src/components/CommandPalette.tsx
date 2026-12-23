import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  Activity,
  CornerDownLeft,
  FolderOpen,
  HelpCircle,
  Info,
  LayoutDashboard,
  List,
  Power,
  RotateCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { useEngine } from "../lib/engine";
import { errorMessage, type NavTarget } from "../lib/navigation";
import { useToast } from "./Toast";

interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords: string;
  icon: LucideIcon;
  run: () => Promise<void> | void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (target: NavTarget) => void;
  onOpenOnboarding: () => void;
  onOpenServices: () => void;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е").trim();
}

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onOpenOnboarding,
  onOpenServices,
}: CommandPaletteProps) {
  const api = window.zaiqAPI;
  const engine = useEngine();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    void engine.reloadProfiles().catch(() => undefined);
    window.setTimeout(() => inputRef.current?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const running = engine.status?.state === "running";
    const list: PaletteCommand[] = [
      {
        id: "toggle",
        group: "Движок",
        label: engine.active ? "Выключить" : "Включить",
        hint: engine.selectedProfile?.name,
        keywords: "включить выключить старт стоп запуск power",
        icon: Power,
        run: async () => {
          await engine.toggle();
        },
      },
    ];
    if (running) {
      list.push({
        id: "restart",
        group: "Движок",
        label: "Перезапустить",
        keywords: "перезапуск рестарт restart",
        icon: RotateCw,
        run: async () => {
          await engine.restart();
        },
      });
    }
    list.push(
      {
        id: "check",
        group: "Движок",
        label: "Проверить доступность сервисов",
        keywords: "проверка доступность health youtube discord instagram telegram",
        icon: Activity,
        run: async () => {
          const report = await api.health.check({ timeoutMs: engine.settings?.healthTimeoutMs ?? 4000 });
          toast.push(report.failed === 0 ? "success" : "warning", `Доступно ${report.passed} из ${report.total}`);
        },
      },
      {
        id: "cleanup",
        group: "Движок",
        label: "Аварийная очистка драйвера",
        keywords: "очистка драйвер авария сброс cleanup windivert",
        icon: ShieldAlert,
        run: async () => {
          if (!window.confirm("Остановить движок и службу драйвера перехвата?")) return;
          const result = await api.process.cleanup();
          toast.push("success", "Очистка выполнена", result.actions.join("; ") || undefined);
        },
      },
    );

    for (const profile of engine.profiles) {
      list.push({
        id: `profile:${profile.id}`,
        group: "Профили",
        label: profile.name,
        hint: profile.id === engine.settings?.presetId ? "выбран" : profile.builtin ? "встроенный" : "мой",
        keywords: `профиль стратегия ${profile.id} ${profile.description}`,
        icon: SlidersHorizontal,
        run: async () => {
          await engine.selectProfile(profile.id);
          toast.push("info", `Профиль: ${profile.name}`);
        },
      });
    }

    const pages: readonly { target: NavTarget; label: string; icon: LucideIcon; keywords: string }[] = [
      { target: "dashboard", label: "Главная", icon: LayoutDashboard, keywords: "главная дом статус" },
      { target: "profiles", label: "Профили и автоподбор", icon: SlidersHorizontal, keywords: "профили снапшоты автоподбор" },
      { target: "lists", label: "Списки доменов и IP", icon: List, keywords: "списки домены ip hostlist" },
      {
        target: "diagnostics",
        label: "Диагностика — Network Doctor",
        icon: Stethoscope,
        keywords: "диагностика network doctor логи журнал доступность проверка",
      },
      { target: "settings", label: "Настройки", icon: Settings, keywords: "настройки трей автозапуск анимации" },
      { target: "help", label: "Помощь и решения", icon: HelpCircle, keywords: "помощь вопросы faq" },
      { target: "about", label: "О приложении", icon: Info, keywords: "о программе версия лицензия" },
    ];
    for (const page of pages) {
      list.push({
        id: `nav:${page.target}`,
        group: "Перейти",
        label: page.label,
        keywords: `перейти открыть ${page.keywords}`,
        icon: page.icon,
        run: () => onNavigate(page.target),
      });
    }

    list.push(
      {
        id: "services",
        group: "Сервисы",
        label: "Настроить сервисы на главной",
        keywords: "сервисы плитки включить выключить настроить скрыть",
        icon: SlidersHorizontal,
        run: () => onOpenServices(),
      },
      {
        id: "folder:lists",
        group: "Прочее",
        label: "Открыть папку списков",
        keywords: "папка списки проводник",
        icon: FolderOpen,
        run: async () => {
          await api.app.openFolder("lists");
        },
      },
      {
        id: "onboarding",
        group: "Прочее",
        label: "Мастер первого запуска",
        keywords: "мастер настройка помощник начать",
        icon: Sparkles,
        run: () => onOpenOnboarding(),
      },
    );
    return list;
  }, [api, engine, toast, onNavigate, onOpenOnboarding, onOpenServices]);

  const filtered = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter((word) => word.length > 0);
    if (words.length === 0) return commands;
    return commands.filter((command) => {
      const haystack = normalize(`${command.label} ${command.group} ${command.hint ?? ""} ${command.keywords}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [commands, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  if (!open) return null;

  async function execute(command: PaletteCommand | undefined): Promise<void> {
    if (command === undefined) return;
    onClose();
    try {
      await command.run();
    } catch (error) {
      toast.push("error", command.label, errorMessage(error));
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor((value) => (filtered.length === 0 ? 0 : (value + 1) % filtered.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((value) => (filtered.length === 0 ? 0 : (value - 1 + filtered.length) % filtered.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      void execute(filtered[cursor]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  let lastGroup = "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Палитра команд"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 pt-[14vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="palette-enter w-[560px] max-w-[92vw] overflow-hidden rounded-[4px] border-[1.5px] border-strong bg-surface shadow-[8px_8px_0_0_var(--shadow)]">
        <div className="flex items-center gap-3 border-b-[1.5px] border-line bg-surface2 px-4">
          <Search className="size-4 text-accent" strokeWidth={2.2} aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Команда, профиль или раздел…"
            className="h-12 flex-1 bg-transparent text-[14px] font-medium text-ink outline-none placeholder:text-faint"
          />
          <kbd className="rounded-[2px] border-[1.5px] border-line bg-bg-deep px-1.5 py-0.5 font-mono text-[10px] font-bold text-muted">
            Esc
          </kbd>
        </div>
        <div ref={listRef} className="max-h-[360px] overflow-y-auto p-1.5">
          {filtered.length === 0 && (
            <p className="px-3 py-6 text-center text-[13px] text-muted">Ничего не найдено</p>
          )}
          {filtered.map((command, index) => {
            const Icon = command.icon;
            const showGroup = command.group !== lastGroup;
            lastGroup = command.group;
            const selected = index === cursor;
            return (
              <div key={command.id}>
                {showGroup && (
                  <p className="px-3 pt-2.5 pb-1 font-mono text-[9.5px] font-bold tracking-[0.14em] text-faint uppercase">
                    {command.group}
                  </p>
                )}
                <button
                  type="button"
                  data-index={index}
                  onMouseMove={() => setCursor(index)}
                  onClick={() => void execute(command)}
                  className={`flex w-full items-center gap-3 rounded-[3px] border-[1.5px] px-3 py-2 text-left text-[13px] transition-colors ${
                    selected
                      ? "border-strong bg-accent font-bold text-accent-ink"
                      : "border-transparent text-soft hover:border-line hover:bg-surface2"
                  }`}
                >
                  <Icon
                    className={`size-4 ${selected ? "text-accent-ink" : "text-faint"}`}
                    strokeWidth={2.1}
                    aria-hidden
                  />
                  <span className="flex-1 truncate">{command.label}</span>
                  {command.hint && (
                    <span className={`font-mono text-[10px] ${selected ? "text-accent-ink/70" : "text-faint"}`}>
                      {command.hint}
                    </span>
                  )}
                  {selected && <CornerDownLeft className="size-3.5 text-accent-ink" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
