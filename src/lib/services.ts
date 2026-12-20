import {
  AtSign,
  Briefcase,
  Camera,
  Cloud,
  Gamepad,
  Gamepad2,
  Globe,
  Hash,
  Joystick,
  MessageCircle,
  MonitorPlay,
  Music2,
  Play,
  Radio,
  Search,
  Send,
  Swords,
  Tv,
  Users,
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
    description: "LoL, Valorant и CDN",
    icon: Swords,
    badge: "border-red-400/25 bg-red-500/12 text-red-300",
  },
  {
    id: "games",
    label: "Игры",
    description: "GOG, Battle.net, EA, Ubisoft, Rockstar",
    icon: MonitorPlay,
    badge: "border-indigo-400/25 bg-indigo-500/15 text-indigo-200",
  },
  {
    id: "messengers",
    label: "Чаты",
    description: "WhatsApp, Signal, Element / Matrix",
    icon: MessageCircle,
    badge: "border-teal-400/25 bg-teal-500/12 text-teal-200",
  },
  {
    id: "social",
    label: "Соцсети",
    description: "Reddit, Bluesky, Pinterest, Tumblr, SoundCloud",
    icon: Users,
    badge: "border-pink-400/25 bg-pink-500/12 text-pink-200",
  },
  {
    id: "work",
    label: "Работа",
    description: "GitHub, Notion, Figma, Canva",
    icon: Briefcase,
    badge: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  },
];

const VISUALS_BY_ID = new Map<string, ServiceCategoryVisual>(
  SERVICE_CATEGORIES.map((item) => [item.id, item]),
);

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
