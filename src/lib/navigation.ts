/** Разделы приложения. */
export type PageId =
  | "dashboard"
  | "profiles"
  | "lists"
  | "diagnostics"
  | "settings"
  | "help"
  | "about";

/** Любая точка навигации. */
export type NavTarget = PageId;

export const PAGE_IDS: readonly PageId[] = [
  "dashboard",
  "profiles",
  "lists",
  "diagnostics",
  "settings",
  "help",
  "about",
];

export function isPageId(value: string): value is PageId {
  return (PAGE_IDS as readonly string[]).includes(value);
}

export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Electron добавляет к ошибкам IPC служебный префикс — убираем его.
  return raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
}
