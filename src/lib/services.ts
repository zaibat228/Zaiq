import type { CheckTarget } from "../types/zaiq";
import { BRAND_GLYPHS } from "./serviceBrands";

/** Кастомные (не из simple-icons) глифы сервисов. */
export type ServiceIconCustom = "canva" | "figma" | "dns" | "web";

/** Визуал иконки категории: фирменная плитка + глиф. */
export interface ServiceIconSpec {
  /** Цвет плитки (hex). */
  bg: string;
  /** Градиент плитки — если задан, используется вместо bg. */
  gradient?: string;
  /** Цвет глифа. */
  ink: string;
  /** SVG path в viewBox 0 0 24 24 (для кастомных глифов может быть пустым). */
  path: string;
  custom?: ServiceIconCustom;
}

/** Описание категории сервисов для плиток, переключателей и модального окна. */
export interface ServiceCategoryVisual {
  id: string;
  label: string;
  description: string;
  icon: ServiceIconSpec;
}

const FALLBACK_ICON: ServiceIconSpec = {
  bg: "#64748b",
  ink: "#ffffff",
  path: "",
  custom: "web",
};

/** Тёмные плитки для брендов с чёрным/почти чёрным логотипом. */
const DARK_TILES: Readonly<Record<string, string>> = {
  steam: "#1b2838",
  tiktok: "#101014",
  x: "#101014",
  threads: "#101014",
  matrix: "#1b1b21",
  ea: "#1b1b21",
  ubisoft: "#1b1b21",
  notion: "#1b1b21",
  github: "#181717",
  epic: "#313131",
};

const DARK_INK: Readonly<Record<string, string>> = {
  rockstar: "#1a1300",
  leagueoflegends: "#140f02",
};

function brand(key: string): ServiceIconSpec {
  const glyph = BRAND_GLYPHS[key];
  if (glyph === undefined) return FALLBACK_ICON;
  return {
    bg: DARK_TILES[key] ?? `#${glyph.hex.toLowerCase()}`,
    ink: DARK_INK[key] ?? "#ffffff",
    path: glyph.path,
  };
}

const FIGMA_ICON: ServiceIconSpec = {
  bg: "#1e1e1e",
  ink: "#ffffff",
  path: "",
  custom: "figma",
};

const CANVA_ICON: ServiceIconSpec = {
  bg: "#00c4cc",
  gradient: "linear-gradient(135deg, #00c4cc 0%, #7d2ae8 100%)",
  ink: "#ffffff",
  path: "",
  custom: "canva",
};

const DNS_ICON: ServiceIconSpec = {
  bg: "#0ea5e9",
  ink: "#ffffff",
  path: "",
  custom: "dns",
};

export const SERVICE_CATEGORIES: readonly ServiceCategoryVisual[] = [
  {
    id: "discord",
    label: "Discord",
    description: "Чат, голос и медиа-серверы",
    icon: brand("discord"),
  },
  {
    id: "youtube",
    label: "YouTube",
    description: "Видео, Shorts и превью",
    icon: brand("youtube"),
  },
  {
    id: "google",
    label: "Google",
    description: "Поиск и статика",
    icon: brand("google"),
  },
  {
    id: "cloudflare",
    label: "Cloudflare",
    description: "Сайт и CDN",
    icon: brand("cloudflare"),
  },
  {
    id: "public dns (ping-only)",
    label: "DNS",
    description: "Публичные DNS-серверы (ping)",
    icon: DNS_ICON,
  },
  {
    id: "instagram",
    label: "Instagram",
    description: "Лента, API, CDN и капча",
    icon: brand("instagram"),
  },
  {
    id: "telegram",
    label: "Telegram",
    description: "Веб-версия и статика",
    icon: brand("telegram"),
  },
  {
    id: "threads",
    label: "Threads",
    description: "Веб-версия и CDN",
    icon: brand("threads"),
  },
  {
    id: "x",
    label: "X",
    description: "Веб-версия, API и CDN",
    icon: brand("x"),
  },
  {
    id: "tiktok",
    label: "TikTok",
    description: "Веб-версия, API и CDN",
    icon: brand("tiktok"),
  },
  {
    id: "steam",
    label: "Steam",
    description: "Магазин, сообщество и CDN",
    icon: brand("steam"),
  },
  {
    id: "twitch",
    label: "Twitch",
    description: "Стримы, плеер и CDN",
    icon: brand("twitch"),
  },
  {
    id: "epic",
    label: "Epic Games",
    description: "Магазин, Fortnite и Unreal Engine",
    icon: brand("epic"),
  },
  {
    id: "riot",
    label: "Riot Games",
    description: "Сайт Riot и лаунчер",
    icon: brand("riot"),
  },
  {
    id: "leagueoflegends",
    label: "League of Legends",
    description: "Сайт и CDN игры",
    icon: brand("leagueoflegends"),
  },
  {
    id: "valorant",
    label: "Valorant",
    description: "Сайт и CDN игры",
    icon: brand("valorant"),
  },
  {
    id: "gog",
    label: "GOG",
    description: "Магазин игр GOG",
    icon: brand("gog"),
  },
  {
    id: "blizzard",
    label: "Battle.net",
    description: "Battle.net и Blizzard",
    icon: brand("blizzard"),
  },
  {
    id: "ea",
    label: "EA App",
    description: "EA App / Origin",
    icon: brand("ea"),
  },
  {
    id: "ubisoft",
    label: "Ubisoft Connect",
    description: "Ubisoft Connect и CDN",
    icon: brand("ubisoft"),
  },
  {
    id: "rockstar",
    label: "Rockstar Games",
    description: "Rockstar Games и Social Club",
    icon: brand("rockstar"),
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    description: "WhatsApp Web",
    icon: brand("whatsapp"),
  },
  {
    id: "signal",
    label: "Signal",
    description: "Signal Messenger",
    icon: brand("signal"),
  },
  {
    id: "element",
    label: "Element",
    description: "Element / Matrix-клиент",
    icon: brand("element"),
  },
  {
    id: "matrix",
    label: "Matrix",
    description: "Matrix.org и matrix.to",
    icon: brand("matrix"),
  },
  {
    id: "reddit",
    label: "Reddit",
    description: "Reddit и media CDN",
    icon: brand("reddit"),
  },
  {
    id: "bluesky",
    label: "Bluesky",
    description: "Bluesky и AT Protocol",
    icon: brand("bluesky"),
  },
  {
    id: "pinterest",
    label: "Pinterest",
    description: "Pinterest и Pinimg CDN",
    icon: brand("pinterest"),
  },
  {
    id: "tumblr",
    label: "Tumblr",
    description: "Tumblr и CDN",
    icon: brand("tumblr"),
  },
  {
    id: "soundcloud",
    label: "SoundCloud",
    description: "SoundCloud и аудио-CDN",
    icon: brand("soundcloud"),
  },
  {
    id: "github",
    label: "GitHub",
    description: "GitHub, API и CDN",
    icon: brand("github"),
  },
  {
    id: "notion",
    label: "Notion",
    description: "Notion, сайты и CDN",
    icon: brand("notion"),
  },
  {
    id: "figma",
    label: "Figma",
    description: "Figma и CDN",
    icon: FIGMA_ICON,
  },
  {
    id: "canva",
    label: "Canva",
    description: "Canva и статика",
    icon: CANVA_ICON,
  },
];

const VISUALS_BY_ID = new Map<string, ServiceCategoryVisual>(
  SERVICE_CATEGORIES.map((item) => [item.id, item]),
);
const ORDER_BY_ID = new Map<string, number>(
  SERVICE_CATEGORIES.map((item, index) => [item.id, index]),
);

export function isKnownServiceCategory(id: string): boolean {
  return VISUALS_BY_ID.has(id);
}

export function serviceCategoryOrder(id: string): number {
  return ORDER_BY_ID.get(id) ?? Number.MAX_SAFE_INTEGER;
}

export function serviceVisual(id: string): ServiceCategoryVisual {
  return (
    VISUALS_BY_ID.get(id) ?? {
      id,
      label: id,
      description: "",
      icon: FALLBACK_ICON,
    }
  );
}

/** Категории в порядке targets.json; при отсутствии конфига — полный каталог. */
export function categoriesFromTargets(
  targets: readonly CheckTarget[] | null | undefined,
): ServiceCategoryVisual[] {
  if (!targets || targets.length === 0) return [...SERVICE_CATEGORIES];
  const result: ServiceCategoryVisual[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    if (seen.has(target.category)) continue;
    seen.add(target.category);
    result.push(serviceVisual(target.category));
  }
  return result.length > 0 ? result : [...SERVICE_CATEGORIES];
}

/** Убирает выключенные пользователем категории из набора. */
export function withoutDisabled<T extends { id: string }>(
  items: readonly T[],
  disabled: readonly string[],
): T[] {
  if (disabled.length === 0) return [...items];
  const hidden = new Set(disabled);
  return items.filter((item) => !hidden.has(item.id));
}
