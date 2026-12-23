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
      "Откройте «Диагностику» и убедитесь, что пункт «Права администратора» отмечен как выполненный.",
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
      "Или откройте меню значка Zaiq в трее и выберите «Выключить».",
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
      "Откройте раздел «Диагностика».",
      "В блоке Network Doctor нажмите «Действия» → «Скопировать отчёт» — в буфер попадут версия, окружение, результаты проверок и последние события.",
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
      "Профили, автоподбор и снапшоты находятся в разделе «Профили».",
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
      "Zaiq работает в режиме Tray-only: при закрытии или сворачивании окно полностью уничтожается и освобождает память, а в трее остаётся лёгкий процесс, который продолжает управлять обходом DPI.",
    steps: [
      "Откройте «Настройки» → «Поведение окна».",
      "Отключите «Сворачивать в трей» или «Закрывать в трей», если это неудобно.",
      "Чтобы вернуть окно, щёлкните по значку Zaiq в трее или выберите «Открыть Zaiq» в его меню.",
    ],
  },
  {
    id: "network-doctor",
    tag: "Сеть",
    question: "Сервис не открывается — как быстро найти причину",
    answer:
      "Network Doctor — главный блок раздела «Диагностика»: 10 проверок прав, движка, драйвера WinDivert, DNS-обхода, прокси TGzaiqfix, TikTok, DNS WhatsApp и доступности сервисов. Он запускается автоматически при открытии раздела.",
    steps: [
      "Откройте «Диагностика» в боковом меню.",
      "Дождитесь завершения проверок и посмотрите, какие пункты требуют внимания.",
      "Нажмите «Автоисправление» — Zaiq выполнит безопасные действия (перезапуск движка, сброс DNS-обхода, очистка драйвера), а затем повторит проверку.",
    ],
  },
  {
    id: "auto-heal",
    tag: "Настройки",
    question: "Что такое Auto-Heal и как его включить",
    answer:
      "Auto-Heal раз в несколько минут проверяет контрольные URL. Если текущий профиль перестал работать, Zaiq сам перезапускает обход или переключается на следующую рабочую стратегию из кэша автоподбора и присылает тихое уведомление в трей.",
    steps: [
      "Включите переключатель «Auto-Heal» на Главной в карточке «Быстрый пинг» или в «Настройках» → «Самовосстановление и анимации».",
      "Там же можно включить пункт в меню трея.",
      "Состояние следующей проверки видно в меню трея и на Главной.",
    ],
  },
  {
    id: "updates-remote",
    tag: "Возможности",
    question: "Как Zaiq проверяет обновления и обновляет списки",
    answer:
      "Версия и кнопка «Проверить обновления» находятся внизу бокового меню. Zaiq запрашивает последний релиз на GitHub, сравнивает версии и показывает плашку с описанием изменений и прогрессом скачивания. Перед запуском установщика обход DPI, дочерние процессы, WinDivert и DNS-обход полностью останавливаются. Списки доменов и пресеты Zaiq при запуске сверяет с удалённым манифестом: SHA-256 и структура JSON проверяются до применения, а при любой ошибке используются локальные файлы config/.",
    steps: [
      "Нажмите «Проверить обновления» внизу бокового меню.",
      "Если доступна новая версия, нажмите «Скачать» на плашке и дождитесь 100%.",
      "Нажмите «Установить» — Zaiq остановит обход, запустит установщик и закроется.",
    ],
  },
  {
    id: "tiktok-whatsapp",
    tag: "Возможности",
    question: "Не открываются TikTok или WhatsApp",
    answer:
      "Для TikTok на Главной есть отдельная карточка: она подбирает зарубежный сервер, поднимает локальный прокси и включает PAC, чтобы TikTok открывался в браузере. Для WhatsApp Zaiq подбирает рабочие IP через DNS-обход (Yandex DNS для доменов Meta), поэтому убедитесь, что профиль запущен и включён пункт «Обходить DNS-подмену через DoH».",
    steps: [
      "Для TikTok нажмите «Включить TikTok» на Главной и дождитесь подключения.",
      "Для WhatsApp проверьте доступность через Network Doctor или «Проверка адреса» → web.whatsapp.com.",
      "Если WhatsApp всё равно не открывается, нажмите «Автоисправление» в Network Doctor.",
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
  Запуск: "brutal-badge-accent",
  Сеть: "brutal-badge-info",
  Настройки: "",
  Безопасность: "brutal-badge-warn",
  Поддержка: "border-accent bg-accent-soft text-accent",
  Возможности: "brutal-badge-accent",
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
          <span className="brutal-badge">
            <HelpCircle className="size-3.5" aria-hidden />
            {FAQ_ITEMS.length} тем
          </span>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
              aria-hidden
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти проблему: права, драйвер, VPN, ярлык…"
              className="brutal-input w-full py-2.5 pr-3 pl-9 text-[13px]"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TAGS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setTag(item)}
                data-active={tag === item ? "true" : "false"}
                className="brutal-tab px-2.5 py-1 font-mono text-[11px] font-bold tracking-wide uppercase"
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          {items.length === 0 && (
            <div className="brutal-inset flex flex-col items-center gap-2 px-4 py-8 text-center">
              <ShieldQuestion className="size-6 text-faint" aria-hidden />
              <p className="text-[13px] font-semibold text-soft">Ничего не найдено</p>
              <p className="text-[12px] text-muted">
                Попробуйте другой запрос или выберите категорию «Все».
              </p>
            </div>
          )}

          {items.map((item) => {
            const open = item.id === openId;
            return (
              <div
                key={item.id}
                className={`overflow-hidden rounded-[3px] border-[1.5px] transition-colors ${
                  open
                    ? "border-accent bg-surface2"
                    : "border-line bg-surface hover:border-strong"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : item.id)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left"
                >
                  <span className={`brutal-badge shrink-0 ${tagTone[item.tag] ?? ""}`}>
                    {item.tag}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-ink">
                    {item.question}
                  </span>
                  <ChevronDown
                    className={`size-4 shrink-0 transition-transform duration-200 ${
                      open ? "rotate-180 text-accent" : "text-faint"
                    }`}
                    aria-hidden
                  />
                </button>
                {open && (
                  <div className="border-t-[1.5px] border-line bg-bg-deep px-4 py-3">
                    <p className="text-[13px] leading-relaxed text-soft">{item.answer}</p>
                    {item.steps && (
                      <ol className="mt-2.5 space-y-2">
                        {item.steps.map((step, index) => (
                          <li
                            key={step}
                            className="flex gap-2.5 text-[12px] leading-relaxed text-soft"
                          >
                            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-strong bg-accent font-mono text-[10px] font-bold text-accent-ink">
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
          <p className="max-w-xl text-[12px] leading-relaxed text-muted">
            Откройте «Диагностика» → «Действия» → «Скопировать отчёт» и приложите его к сообщению.
            Так автор быстрее поймёт причину проблемы.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate("diagnostics")}
              className="btn-brutal h-9 px-3 text-[12.5px]"
            >
              <Activity className="size-3.5 text-accent" aria-hidden />
              Диагностика
            </button>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="btn-brutal h-9 px-3 text-[12.5px]"
            >
              <Settings className="size-3.5 text-accent" aria-hidden />
              Настройки
            </button>
            <button
              type="button"
              onClick={() => void openTelegram()}
              disabled={busy}
              className="btn-brutal btn-accent h-9 px-3 text-[12.5px]"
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
          <p className="brutal-panel mt-3 border-danger bg-danger-soft px-3 py-2 text-[12px] text-danger">
            {notice}
          </p>
        )}
      </Card>
    </div>
  );
}
