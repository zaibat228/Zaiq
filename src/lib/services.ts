import {
  AtSign,
  BookOpen,
  Camera,
  Cloud,
  Crown,
  Crosshair,
  Feather,
  Figma,
  Gamepad,
  Gamepad2,
  Github,
  Globe,
  Hash,
  Headphones,
  Joystick,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  MonitorPlay,
  Music2,
  Network,
  NotebookText,
  Palette,
  Pin,
  Play,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Snowflake,
  Star,
  Store,
  Swords,
  Tv,
  type LucideIcon,
} from "lucide-react";
import type { CheckTarget } from "../types/zaiq";

/** Описание категории сервисов для плиток, переключателей и модального окна. */
export interface ServiceCategoryVisual {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  badge: string;
}

export const SERVICE_CATEGORIES: readonly ServiceCategoryVisual[] = [
  {
    id: "discord",
    label: "Discord",
    description: "Чат, голос и медиа-серверы",
    icon: Gamepad2,
    badge: "border-[#5865F2]/25 bg-[#5865F2]/15 text-[#b7beff]",
  },
  {
    id: "youtube",
    label: "YouTube",
    description: "Видео, Shorts и превью",
    icon: Play,
    badge: "border-rose-500/25 bg-rose-500/12 text-rose-300",
  },
  {
    id: "google",
    label: "Google",
    description: "Поиск и статика",
    icon: Search,
    badge: "border-sky-400/25 bg-sky-400/10 text-sky-300",
  },
  {
    id: "cloudflare",
    label: "Cloudflare",
    description: "Сайт и CDN",
    icon: Cloud,
    badge: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  },
  {
    id: "public dns (ping-only)",
    label: "DNS",
    description: "Публичные DNS-серверы (ping)",
    icon: Radio,
    badge: "border-slate-400/20 bg-slate-400/10 text-slate-300",
  },
  {
    id: "instagram",
    label: "Instagram",
    description: "Лента, API, CDN и капча",
    icon: Camera,
    badge: "border-pink-400/25 bg-pink-500/12 text-pink-300",
  },
  {
    id: "telegram",
    label: "Telegram",
    description: "Веб-версия и статика",
    icon: Send,
    badge: "border-cyan-400/25 bg-cyan-400/10 text-cyan-300",
  },
  {
    id: "threads",
    label: "Threads",
    description: "Веб-версия и CDN",
    icon: AtSign,
    badge: "border-white/15 bg-white/[0.06] text-slate-100",
  },
  {
    id: "x",
    label: "X",
    description: "Веб-версия, API и CDN",
    icon: Hash,
    badge: "border-white/15 bg-white/[0.06] text-slate-100",
  },
  {
    id: "tiktok",
    label: "TikTok",
    description: "Веб-версия, API и CDN",
    icon: Music2,
    badge: "border-white/15 bg-gradient-to-br from-cyan-400/20 via-slate-700/20 to-rose-400/20 text-slate-100",
  },
  {
    id: "steam",
    label: "Steam",
    description: "Магазин, сообщество и CDN",
    icon: Joystick,
    badge: "border-sky-400/25 bg-gradient-to-br from-sky-500/20 to-blue-700/20 text-sky-200",
  },
  {
    id: "twitch",
    label: "Twitch",
    description: "Стримы, плеер и CDN",
    icon: Tv,
    badge: "border-purple-400/25 bg-purple-500/15 text-purple-300",
  },
  {
    id: "epic",
    label: "Epic Games",
    description: "Магазин, Fortnite и Unreal Engine",
    icon: Gamepad,
    badge: "border-white/15 bg-white/[0.07] text-slate-100",
  },
  {
    id: "riot",
    label: "Riot Games",
    description: "Сайт Riot и лаунчер",
    icon: Swords,
    badge: "border-red-400/25 bg-red-500/12 text-red-300",
  },
  {
    id: "leagueoflegends",
    label: "League of Legends",
    description: "Сайт и CDN игры",
    icon: Crown,
    badge: "border-yellow-400/25 bg-yellow-400/10 text-yellow-200",
  },
  {
    id: "valorant",
    label: "Valorant",
    description: "Сайт и CDN игры",
    icon: Crosshair,
    badge: "border-rose-400/25 bg-rose-500/12 text-rose-200",
  },
  {
    id: "gog",
    label: "GOG",
    description: "Магазин игр GOG",
    icon: Store,
    badge: "border-violet-400/25 bg-violet-500/12 text-violet-200",
  },
  {
    id: "blizzard",
    label: "Battle.net",
    description: "Battle.net и Blizzard",
    icon: Snowflake,
    badge: "border-sky-400/25 bg-sky-500/12 text-sky-200",
  },
  {
    id: "ea",
    label: "EA App",
    description: "EA App / Origin",
    icon: Gamepad2,
    badge: "border-orange-400/25 bg-orange-500/12 text-orange-200",
  },
  {
    id: "ubisoft",
    label: "Ubisoft Connect",
    description: "Ubisoft Connect и CDN",
    icon: MonitorPlay,
    badge: "border-indigo-400/25 bg-indigo-500/15 text-indigo-200",
  },
  {
    id: "rockstar",
    label: "Rockstar Games",
    description: "Rockstar Games и Social Club",
    icon: Star,
    badge: "border-amber-400/25 bg-amber-500/12 text-amber-200",
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    description: "WhatsApp Web",
    icon: MessageCircle,
    badge: "border-emerald-400/25 bg-emerald-500/12 text-emerald-200",
  },
  {
    id: "signal",
    label: "Signal",
    description: "Signal Messenger",
    icon: ShieldCheck,
    badge: "border-blue-400/25 bg-blue-500/12 text-blue-200",
  },
  {
    id: "element",
    label: "Element",
    description: "Element / Matrix-клиент",
    icon: MessagesSquare,
    badge: "border-teal-400/25 bg-teal-500/12 text-teal-200",
  },
  {
    id: "matrix",
    label: "Matrix",
    description: "Matrix.org и matrix.to",
    icon: Network,
    badge: "border-lime-400/25 bg-lime-500/10 text-lime-200",
  },
  {
    id: "reddit",
    label: "Reddit",
    description: "Reddit и media CDN",
    icon: MessageSquare,
    badge: "border-orange-400/25 bg-orange-500/12 text-orange-300",
  },
  {
    id: "bluesky",
    label: "Bluesky",
    description: "Bluesky и AT Protocol",
    icon: Feather,
    badge: "border-sky-400/25 bg-sky-500/12 text-sky-200",
  },
  {
    id: "pinterest",
    label: "Pinterest",
    description: "Pinterest и Pinimg CDN",
    icon: Pin,
    badge: "border-red-400/25 bg-red-500/12 text-red-200",
  },
  {
    id: "tumblr",
    label: "Tumblr",
    description: "Tumblr и CDN",
    icon: BookOpen,
    badge: "border-slate-400/25 bg-slate-400/10 text-slate-200",
  },
  {
    id: "soundcloud",
    label: "SoundCloud",
    description: "SoundCloud и аудио-CDN",
    icon: Headphones,
    badge: "border-orange-400/25 bg-orange-500/12 text-orange-200",
  },
  {
    id: "github",
    label: "GitHub",
    description: "GitHub, API и CDN",
    icon: Github,
    badge: "border-white/15 bg-white/[0.08] text-slate-100",
  },
  {
    id: "notion",
    label: "Notion",
    description: "Notion, сайты и CDN",
    icon: NotebookText,
    badge: "border-white/15 bg-white/[0.07] text-slate-100",
  },
  {
    id: "figma",
    label: "Figma",
    description: "Figma и CDN",
    icon: Figma,
    badge: "border-fuchsia-400/25 bg-fuchsia-500/12 text-fuchsia-200",
  },
  {
    id: "canva",
    label: "Canva",
    description: "Canva и статика",
    icon: Palette,
    badge: "border-cyan-400/25 bg-cyan-500/12 text-cyan-200",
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
      icon: Globe,
      badge: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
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
