import { useCallback, useEffect, useRef, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { NetworkDoctorModal } from "./components/NetworkDoctorModal";
import { Onboarding, ONBOARDING_KEY } from "./components/Onboarding";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { ToastProvider, useToast } from "./components/Toast";
import { EngineProvider, useEngine } from "./lib/engine";
import { isSystemTab, type NavTarget, type PageId, type SystemTab } from "./lib/navigation";
import { HomePage } from "./pages/HomePage";
import { ListsPage } from "./pages/ListsPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { SystemPage } from "./pages/SystemPage";
import type { ProcessState } from "./types/zaiq";

const PAGE_META: Record<PageId, { title: string; description?: string }> = {
  dashboard: { title: "Главная" },
  profiles: {
    title: "Профили",
    description: "Встроенные и свои профили, автоподбор стратегий и резервные копии.",
  },
  lists: {
    title: "Списки",
    description: "Домены и IP-адреса, которые обрабатывает движок.",
  },
  system: {
    title: "Система",
    description: "Диагностика, настройки, ответы на вопросы и сведения о приложении.",
  },
};

const HOTKEY_PAGES: Record<string, PageId> = { "1": "dashboard", "2": "profiles", "3": "lists", "4": "system" };

function Shell() {
  const api = window.zaiqAPI;
  const engine = useEngine();
  const toast = useToast();
  const [page, setPage] = useState<PageId>("dashboard");
  const [systemTab, setSystemTab] = useState<SystemTab>("diagnostics");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(
    () => window.localStorage.getItem(ONBOARDING_KEY) === null,
  );
  const previousState = useRef<ProcessState | null>(null);
  // Во время автоподбора движок перезапускается десятки раз — не засыпаем тостами.
  const lastTestAt = useRef(0);

  const navigate = useCallback((target: NavTarget) => {
    if (isSystemTab(target)) {
      setSystemTab(target);
      setPage("system");
    } else {
      setPage(target);
    }
  }, []);

  // Горячие клавиши: Ctrl+K — палитра, Ctrl+1…4 — вкладки.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "k" || key === "л") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      const target = HOTKEY_PAGES[event.key];
      if (target !== undefined) {
        event.preventDefault();
        setPage(target);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Команды из меню трея и сообщения авто-реакции.
  useEffect(() => {
    const offTray = api.app.onTrayCommand((command) => {
      if (command === "open-doctor") {
        setDoctorOpen(true);
        return;
      }
      const target = command.replace("open-page:", "");
      if (target === "dashboard" || target === "profiles" || target === "lists" || target === "system") {
        setPage(target);
      }
    });
    const offReaction = api.autoReaction.onAction((message) => toast.push("warning", "Авто-реакция", message));
    const offTest = api.profiles.onTestProgress(() => {
      lastTestAt.current = Date.now();
    });
    return () => {
      offTray();
      offReaction();
      offTest();
    };
  }, [api, toast]);

  // Уведомления о смене состояния движка.
  const status = engine.status;
  useEffect(() => {
    if (status === null) return;
    const previous = previousState.current;
    previousState.current = status.state;
    if (previous === null || previous === status.state) return;
    if (Date.now() - lastTestAt.current < 30000) return;
    if (status.state === "running" && previous === "starting") {
      toast.push("success", "Защита включена", status.profileName ?? undefined);
    } else if (status.state === "stopped" && (previous === "stopping" || previous === "running")) {
      toast.push("info", "Защита выключена");
    } else if (status.state === "error") {
      toast.push("error", "Движок остановился", status.error ?? undefined);
    }
  }, [status, toast]);

  const meta = PAGE_META[page];

  return (
    <div className="app-bg flex h-full flex-col overflow-hidden text-ink">
      <TitleBar subtitle={meta.title} />
      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar
          page={page}
          onChange={setPage}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenDoctor={() => setDoctorOpen(true)}
        />
        <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[1060px] flex-col gap-5 px-7 pt-6 pb-28">
            {page !== "dashboard" && (
              <header key={`head-${page}`} className="page-enter-fast">
                <div className="flex items-center gap-2.5">
                  <span className="h-2.5 w-7 border-[1.5px] border-strong bg-accent" aria-hidden />
                  <span className="font-mono text-[10px] font-bold tracking-[0.16em] text-muted uppercase">
                    Zaiq / {meta.title}
                  </span>
                </div>
                <h1 className="mt-2 font-display text-[26px] leading-tight font-extrabold tracking-[-0.02em] text-ink">
                  {meta.title}
                </h1>
                {meta.description && (
                  <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-muted">{meta.description}</p>
                )}
              </header>
            )}
            <div key={page} className="page-enter flex flex-col gap-4">
              {page === "dashboard" && <HomePage onNavigate={navigate} />}
              {page === "profiles" && <ProfilesPage />}
              {page === "lists" && <ListsPage />}
              {page === "system" && (
                <SystemPage
                  tab={systemTab}
                  onTabChange={setSystemTab}
                  onNavigate={navigate}
                  onOpenDoctor={() => setDoctorOpen(true)}
                />
              )}
            </div>
          </div>
        </main>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigate}
        onOpenOnboarding={() => setOnboardingOpen(true)}
      />
      <Onboarding open={onboardingOpen} onClose={() => setOnboardingOpen(false)} />
      <NetworkDoctorModal open={doctorOpen} onClose={() => setDoctorOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <EngineProvider>
        <Shell />
      </EngineProvider>
    </ToastProvider>
  );
}
