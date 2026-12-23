/** Темы оформления Zaiq: тёмный нео-брутализм с тремя вайбами. */
export type ThemeId = "violet" | "cyber" | "sunset";

export interface ThemeOption {
  id: ThemeId;
  label: string;
  hint: string;
  /** Пара цветов для миниатюры в переключателе. */
  swatch: string;
}

export const THEME_STORAGE_KEY = "zaiq.theme.v1";

export const THEMES: readonly ThemeOption[] = [
  {
    id: "violet",
    label: "Фиалка",
    hint: "Угольно-чёрный холст и фиолетовый акцент",
    swatch: "linear-gradient(135deg, #9d6bff 0 55%, #16161a 55% 100%)",
  },
  {
    id: "cyber",
    label: "Кибер",
    hint: "Глубокий синий холст и бирюзовый акцент",
    swatch: "linear-gradient(135deg, #3ee6e0 0 55%, #0e1b26 55% 100%)",
  },
  {
    id: "sunset",
    label: "Закат",
    hint: "Тёплый уголь и коралловый акцент",
    swatch: "linear-gradient(135deg, #ff7a59 0 55%, #1c1417 55% 100%)",
  },
];

const THEME_IDS: readonly ThemeId[] = THEMES.map((item) => item.id);

export function isThemeId(value: string | null): value is ThemeId {
  return value !== null && (THEME_IDS as readonly string[]).includes(value);
}

export function readStoredTheme(): ThemeId {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(stored) ? stored : "violet";
  } catch {
    return "violet";
  }
}

export function applyTheme(theme: ThemeId): void {
  document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: ThemeId): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // localStorage может быть недоступен в ограниченном окружении.
  }
  applyTheme(theme);
}
