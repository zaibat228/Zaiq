import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { ProcessStatus, ZaiqProfile, ZaiqSettings } from "../types/zaiq";

/** Общее состояние движка, профилей и настроек для всего интерфейса. */
export interface EngineState {
  status: ProcessStatus | null;
  settings: ZaiqSettings | null;
  profiles: ZaiqProfile[];
  busy: boolean;
  /** Включён или включается. */
  active: boolean;
  selectedProfile: ZaiqProfile | null;
  start: (profileId?: string) => Promise<void>;
  stop: () => Promise<void>;
  toggle: () => Promise<void>;
  restart: () => Promise<void>;
  selectProfile: (profileId: string) => Promise<void>;
  reloadProfiles: () => Promise<void>;
}

const EngineContext = createContext<EngineState | null>(null);

export function EngineProvider({ children }: { children: ReactNode }) {
  const api = window.zaiqAPI;
  const [status, setStatus] = useState<ProcessStatus | null>(null);
  const [settings, setSettings] = useState<ZaiqSettings | null>(null);
  const [profiles, setProfiles] = useState<ZaiqProfile[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    const offStatus = api.process.onStatus((next) => {
      if (mounted) setStatus(next);
    });
    const offSettings = api.settings.onChange((next) => {
      if (mounted) setSettings(next);
    });
    void Promise.all([api.process.status(), api.settings.get(), api.profiles.list()])
      .then(([nextStatus, nextSettings, nextProfiles]) => {
        if (!mounted) return;
        setStatus(nextStatus);
        setSettings(nextSettings);
        setProfiles(nextProfiles);
      })
      .catch(() => {
        // Ошибки загрузки покажут сами страницы при следующем действии.
      });
    return () => {
      mounted = false;
      offStatus();
      offSettings();
    };
  }, [api]);

  // Режим экономии ресурсов: отключает фоновые пульсации и тяжёлые анимации.
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = settings?.reduceMotion === true ? "true" : "false";
  }, [settings?.reduceMotion]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }, []);

  const start = useCallback(
    (profileId?: string) =>
      run(async () => {
        const id = profileId ?? settings?.presetId;
        if (id === undefined) throw new Error("Профиль не выбран");
        setStatus(await api.process.start(id));
      }),
    [api, run, settings],
  );

  const stop = useCallback(
    () =>
      run(async () => {
        setStatus(await api.process.stop());
      }),
    [api, run],
  );

  const active = status?.state === "running" || status?.state === "starting";

  const toggle = useCallback(() => (active ? stop() : start()), [active, start, stop]);

  const restart = useCallback(() => start(), [start]);

  const selectProfile = useCallback(
    (profileId: string) =>
      run(async () => {
        const saved = await api.settings.save({ presetId: profileId });
        setSettings(saved);
        if (status?.state === "running") setStatus(await api.process.start(profileId));
      }),
    [api, run, status],
  );

  const reloadProfiles = useCallback(async () => {
    setProfiles(await api.profiles.list());
  }, [api]);

  const selectedProfile = profiles.find((profile) => profile.id === settings?.presetId) ?? null;

  const value = useMemo<EngineState>(
    () => ({
      status,
      settings,
      profiles,
      busy,
      active,
      selectedProfile,
      start,
      stop,
      toggle,
      restart,
      selectProfile,
      reloadProfiles,
    }),
    [status, settings, profiles, busy, active, selectedProfile, start, stop, toggle, restart, selectProfile, reloadProfiles],
  );

  return <EngineContext.Provider value={value}>{children}</EngineContext.Provider>;
}

export function useEngine(): EngineState {
  const context = useContext(EngineContext);
  if (context === null) throw new Error("useEngine используется вне EngineProvider");
  return context;
}
