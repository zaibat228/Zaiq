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
}

/** Вкладка «Система»: диагностика, настройки, помощь и сведения о приложении. */
export function SystemPage({ tab, onTabChange, onNavigate }: SystemPageProps) {
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" className="glass-panel flex w-fit gap-1 rounded-xl p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => onTabChange(item.id)}
            className={`rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-all duration-200 ${
              tab === item.id
                ? "bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
                : "text-slate-500 hover:text-slate-200"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div key={tab} className="page-enter flex flex-col gap-4">
        {tab === "diagnostics" && <DiagnosticsPage />}
        {tab === "settings" && <SettingsPage />}
        {tab === "help" && <HelpPage onNavigate={onNavigate} />}
        {tab === "about" && <AboutPage />}
      </div>
    </div>
  );
}
