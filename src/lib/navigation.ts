/** Основные вкладки приложения. */
export type PageId = "dashboard" | "profiles" | "lists" | "system";

/** Разделы внутри вкладки «Система». */
export type SystemTab = "diagnostics" | "settings" | "help" | "about";

/** Любая точка навигации: вкладка или раздел «Системы». */
export type NavTarget = PageId | SystemTab;

export const SYSTEM_TABS: readonly SystemTab[] = ["diagnostics", "settings", "help", "about"];

export function isSystemTab(target: NavTarget): target is SystemTab {
  return (SYSTEM_TABS as readonly string[]).includes(target);
}

export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Electron добавляет к ошибкам IPC служебный префикс — убираем его.
  return raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
}
