import type { NavTarget, SystemTab } from "../lib/navigation";
import { AboutPage } from "./AboutPage";
import { DiagnosticsPage } from "./DiagnosticsPage";
import { HelpPage } from "./HelpPage";
import { SettingsPage } from "./SettingsPage";

const TABS: readonly { id: SystemTab; label: string }[] = [
  { id: "diagnostics", label: "Диагностика" },
  { id: "settings", label: "Настройки" },
  { id: "help", label: "Вопросы" },
  { id: "about", label: "О приложении" },
];

interface SystemPageProps {
  tab: SystemTab;
  onTabChange: (tab: SystemTab) => void;
  onNavigate: (target: NavTarget) => void;
  onOpenDoctor?: () => void;
}

/** Вкладка «Система»: диагностика, настройки, помощь и сведения о приложении. */
export function SystemPage({ tab, onTabChange, onNavigate, onOpenDoctor }: SystemPageProps) {
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="brutal-panel-strong flex w-fit gap-1 bg-surface p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            data-active={tab === item.id ? "true" : "false"}
            onClick={() => onTabChange(item.id)}
            className="brutal-tab px-3.5 py-1.5 text-[13px] font-semibold"
          >
            {item.label}
          </button>
        ))}
      </div>
      <div key={tab} className="page-enter flex flex-col gap-4">
        {tab === "diagnostics" && <DiagnosticsPage onOpenDoctor={onOpenDoctor} />}
        {tab === "settings" && <SettingsPage />}
        {tab === "help" && <HelpPage onNavigate={onNavigate} />}
        {tab === "about" && <AboutPage />}
      </div>
    </div>
  );
}
