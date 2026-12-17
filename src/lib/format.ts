import type { ProcessState } from "../types/zaiq";

export function formatUptime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const clock = [minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  return hours > 0 ? `${hours}:${clock}` : clock;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 Б";
  const units = ["Б", "КБ", "МБ", "ГБ"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit] ?? "Б"}`;
}

export function formatDate(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function processStateLabel(state: ProcessState): string {
  switch (state) {
    case "running":
      return "Работает";
    case "starting":
      return "Запуск";
    case "stopping":
      return "Остановка";
    case "error":
      return "Ошибка";
    case "stopped":
    default:
      return "Остановлен";
  }
}

export function processStateTone(state: ProcessState): string {
  switch (state) {
    case "running":
      return "text-[#34d399] bg-[#34d399]/10 border-[#34d399]/30";
    case "starting":
    case "stopping":
      return "text-amber-300 bg-amber-400/10 border-amber-400/30";
    case "error":
      return "text-rose-300 bg-rose-400/10 border-rose-400/30";
    case "stopped":
    default:
      return "text-slate-300 bg-white/5 border-white/10";
  }
}
