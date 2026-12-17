import { useMemo, useState } from "react";
import {
  Activity,
  ChevronDown,
  HelpCircle,
  Loader2,
  Search,
  Send,
  Settings,
  ShieldQuestion,
} from "lucide-react";
import { Card } from "../components/Card";
import { TELEGRAM_URL } from "../lib/license";
import type { NavTarget } from "../lib/navigation";

interface FaqItem {
  id: string;
  tag: string;
  question: string;
  answer: string;
  steps?: readonly string[];
}

const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: "admin-rights",
    tag: "Запуск",
    question: "Движок не запускается, приложение сообщает об отсутствии прав администратора",
    answer:
      "Для работы драйвера перехвата нужны права администратора. Без них профиль может включиться, но маршрутизация не заработает.",
    steps: [
      "Полностью закройте Zaiq, включая значок в трее.",
      "Нажмите правой кнопкой по ярлыку Zaiq и выберите «Запуск от имени администратора».",
      "Откройте «Диагностику» и убедитесь, что пункт «Права администратора» отмечен зелёным.",
    ],
  },
  {
    id: "profile-on-no-internet",
    tag: "Сеть",
    question: "Профиль включён, но сайты и приложения не открываются",
    answer:
      "Сначала проверьте, работает ли обычное подключение без Zaiq, затем последовательно смените профиль. Разные профили по-разному обходят ограничения.",
    steps: [
      "Остановите движок и проверьте доступность сайтов напрямую.",
      "Включите профиль Origin, затем Nova или Pulse — они подходят большинству провайдеров.",
      "Запустите «Проверку целей» на Главной или в Диагностике.",
      "Убедитесь, что параллельно не работают другие VPN, прокси или туннели.",
    ],
  },
  {
    id: "driver-missing",
    tag: "Запуск",
    question: "Драйвер перехвата не найден или служба остановлена",
    answer:
      "Компоненты драйвера входят в комплект приложения. Если они повреждены или удалены антивирусом, маршрутизация не запустится.",
    steps: [
      "Откройте «Диагностику» и нажмите «Обновить» в чеклисте.",
      "Проверьте пункты «Файлы драйвера перехвата» и «Служба драйвера перехвата».",
      "Перезапустите компьютер и повторите проверку.",
      "Если файлы отсутствуют — переустановите приложение поверх текущей версии.",
    ],
  },
  {
    id: "antivirus",
    tag: "Безопасность",
    question: "Антивирус или Windows Defender блокирует запуск",
    answer:
      "Драйвер перехвата пакетов может восприниматься защитой как подозрительная активность. Это ожидаемая реакция эвристики, а не вирус.",
    steps: [
      "Добавьте папку приложения в исключения антивируса.",
      "Проверьте карантин: при необходимости восстановите файлы движка.",
      "Перезапустите Zaiq от имени администратора.",
      "Если организация управляет устройством, уточните политику у администратора.",
    ],
  },
  {
    id: "vpn-conflict",
    tag: "Сеть",
    question: "Конфликт с другим VPN, прокси или файрволом",
    answer:
      "Одновременная работа двух перехватчиков трафика почти всегда приводит к потере соединения. Оставьте только один активный инструмент.",
    steps: [
      "Отключите или закройте другие VPN-клиенты и прокси.",
      "Проверьте системные настройки прокси в Windows.",
      "В стороннем файрволе разрешите приложению сетевой доступ.",
      "Перезапустите профиль в Zaiq.",
    ],
  },
  {
    id: "windows-update",
    tag: "Запуск",
    question: "После обновления Windows перестала работать маршрутизация",
    answer:
      "Крупные обновления Windows иногда заменяют сетевые драйверы и службы. Компоненты нужно зарегистрировать заново.",
    steps: [
      "Перезагрузите компьютер.",
      "Запустите Zaiq от имени администратора и включите профиль.",
      "Откройте «Диагностику», обновите чеклист и при необходимости выполните аварийную очистку.",
      "Если проблема сохраняется — переустановите приложение.",
    ],
  },
  {
    id: "emergency-stop",
    tag: "Настройки",
    question: "Как экстренно остановить движок",
    answer:
      "Остановить маршрутизацию можно тремя способами: кнопкой на Главной, через меню в трее или глобальной горячей клавишей.",
    steps: [
      "Нажмите «Выключить» на Главной.",
      "Или откройте меню значка Zaiq в трее и выберите «Остановить».",
      "Или используйте горячую клавишу — актуальное сочетание показано в «Настройках».",
    ],
  },
  {
    id: "logs-report",
    tag: "Поддержка",
    question: "Где найти журналы и как сообщить об ошибке",
    answer:
      "Все события и предупреждения собраны в разделе «Диагностика». Отчёт можно скопировать одной кнопкой и приложить к сообщению.",
    steps: [
      "Откройте «Диагностику».",
      "Нажмите «Копировать отчёт» — в буфер попадут версия, окружение, чеклист и последние события.",
      "Опишите проблему и пришлите отчёт в Telegram-канал автора.",
    ],
  },
  {
    id: "settings-not-applied",
    tag: "Настройки",
    question: "Изменения профиля не применяются к текущему подключению",
    answer:
      "Настройки профиля вступают в силу при следующем запуске движка. Это сделано, чтобы не разрывать соединение в момент правки.",
    steps: [
      "Сохраните изменения профиля.",
      "Остановите движок.",
      "Включите профиль заново — новые параметры будут применены.",
    ],
  },
  {
    id: "shortcut",
    tag: "Настройки",
    question: "Как создать ярлык на рабочем столе",
    answer:
      "В приложении есть встроенное создание ярлыка с фирменной иконкой. Повторный запуск просто обновит существующий ярлык.",
    steps: [
      "Откройте «Настройки».",
      "В блоке «Быстрый доступ» нажмите «Создать ярлык».",
      "Проверьте рабочий стол — ярлык Zaiq появится или обновится.",
    ],
  },
  {
    id: "profiles-vs-snapshots",
    tag: "Настройки",
    question: "Чем отличаются профили, шаблоны и снапшоты",
    answer:
      "Профиль — это сохранённый набор стратегий маршрутизации. Шаблон — встроенная основа, из которой создаётся профиль. Снапшот — резервная копия настроек и списков на определённый момент.",
    steps: [
      "Профили и снапшоты создаются на странице «Профили и снапшоты».",
      "Для экспериментов сделайте копию встроенного профиля.",
      "Перед крупными изменениями создайте снапшот, чтобы вернуться к рабочему состоянию.",
    ],
  },
  {
    id: "own-domains",
    tag: "Сеть",
    question: "Куда добавлять свои домены и IP-адреса",
    answer:
      "Пользовательские записи хранятся в отдельных файлах списков и не затрагивают базовые наборы. Изменения применяются после перезапуска профиля.",
    steps: [
      "Откройте раздел «Списки».",
      "Выберите нужный список и добавьте домены или IP — по одному в строке.",
      "Сохраните изменения и перезапустите профиль.",
    ],
  },
  {
    id: "tray-behavior",
    tag: "Настройки",
    question: "Приложение не закрывается или прячется в трей",
    answer:
      "Так работает выбранный режим окна. Поведение кнопок сворачивания и закрытия настраивается отдельно.",
    steps: [
      "Откройте «Настройки» → «Поведение окна».",
      "Отключите «Сворачивать в трей» или «Закрывать в трей», если это неудобно.",
      "Сохраните настройки.",
    ],
  },
  {
    id: "uninstall",
    tag: "Поддержка",
    question: "Как полностью удалить приложение и настройки",
    answer:
      "Установленная версия удаляется через параметры Windows. Портативная версия удаляется вместе с папкой приложения.",
    steps: [
      "Создайте снапшот, если настройки могут понадобиться позже.",
      "Закройте Zaiq и остановите движок.",
      "Удалите приложение через «Параметры → Приложения» или удалите папку портативной сборки.",
      "Пользовательские данные хранятся в папке core — удалите её, если они больше не нужны.",
    ],
  },
];

const TAGS = ["Все", ...Array.from(new Set(FAQ_ITEMS.map((item) => item.tag)))];

const tagTone: Record<string, string> = {
  Запуск: "border-[#34d399]/25 bg-[#34d399]/[0.08] text-[#34d399]",
  Сеть: "border-sky-400/25 bg-sky-400/[0.08] text-sky-300",
  Настройки: "border-white/10 bg-white/[0.04] text-slate-300",
  Безопасность: "border-amber-400/25 bg-amber-400/[0.08] text-amber-300",
  Поддержка: "border-violet-400/25 bg-violet-400/[0.08] text-violet-300",
};

function matches(item: FaqItem, query: string): boolean {
  if (query.length === 0) return true;
  const haystack = [item.question, item.answer, item.tag, ...(item.steps ?? [])]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

interface HelpPageProps {
  onNavigate: (target: NavTarget) => void;
}

export function HelpPage({ onNavigate }: HelpPageProps) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("Все");
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const normalized = query.trim().toLowerCase();
  const items = useMemo(
    () =>
      FAQ_ITEMS.filter(
        (item) => (tag === "Все" || item.tag === tag) && matches(item, normalized),
      ),
    [normalized, tag],
  );

  const openTelegram = async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await window.zaiqAPI.app.openExternal(TELEGRAM_URL);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Card
        title="Вопросы и решения"
        subtitle="Частые проблемы при запуске, настройке и работе с профилями"
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-400">
            <HelpCircle className="size-3.5" aria-hidden />
            {FAQ_ITEMS.length} тем
          </span>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500"
              aria-hidden
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти проблему: права, драйвер, VPN, ярлык…"
              className="w-full rounded-lg border border-white/10 bg-[#0b0f15] py-2.5 pl-9 pr-3 text-[13px] text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-[#34d399]/40"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TAGS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setTag(item)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  tag === item
                    ? "border-[#34d399]/40 bg-[#34d399]/[0.12] text-[#34d399]"
                    : "border-white/10 bg-white/[0.02] text-slate-400 hover:border-white/20 hover:text-slate-200"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          {items.length === 0 && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-8 text-center">
              <ShieldQuestion className="size-6 text-slate-600" aria-hidden />
              <p className="text-[13px] text-slate-400">Ничего не найдено</p>
              <p className="text-[12px] text-slate-600">
                Попробуйте другой запрос или выберите категорию «Все».
              </p>
            </div>
          )}

          {items.map((item) => {
            const open = item.id === openId;
            return (
              <div
                key={item.id}
                className={`overflow-hidden rounded-xl border transition-colors ${
                  open
                    ? "border-[#34d399]/20 bg-white/[0.03]"
                    : "border-white/[0.06] bg-white/[0.015] hover:border-white/[0.12]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : item.id)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                      tagTone[item.tag] ?? "border-white/10 bg-white/[0.04] text-slate-300"
                    }`}
                  >
                    {item.tag}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-slate-200">
                    {item.question}
                  </span>
                  <ChevronDown
                    className={`size-4 shrink-0 text-slate-500 transition-transform duration-200 ${
                      open ? "rotate-180 text-[#34d399]" : ""
                    }`}
                    aria-hidden
                  />
                </button>
                {open && (
                  <div className="border-t border-white/[0.06] px-4 py-3">
                    <p className="text-[13px] leading-relaxed text-slate-400">{item.answer}</p>
                    {item.steps && (
                      <ol className="mt-2.5 space-y-1.5">
                        {item.steps.map((step, index) => (
                          <li key={step} className="flex gap-2.5 text-[12px] leading-relaxed text-slate-400">
                            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-[#34d399]/25 bg-[#34d399]/[0.08] text-[10px] font-semibold text-[#34d399]">
                              {index + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="Не нашли ответ?" subtitle="Проверьте окружение или напишите автору">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-xl text-[12px] leading-relaxed text-slate-500">
            Откройте «Диагностику», скопируйте отчёт и приложите его к сообщению. Так автор быстрее
            поймёт причину проблемы.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate("diagnostics")}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-[12px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399]"
            >
              <Activity className="size-3.5" aria-hidden />
              Диагностика
            </button>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-[12px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399]"
            >
              <Settings className="size-3.5" aria-hidden />
              Настройки
            </button>
            <button
              type="button"
              onClick={() => void openTelegram()}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-[#34d399] px-3 py-2 text-[12px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Send className="size-3.5" aria-hidden />
              )}
              Telegram
            </button>
          </div>
        </div>
        {notice && (
          <p className="mt-3 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">
            {notice}
          </p>
        )}
      </Card>
    </div>
  );
}
