import { useEffect, useState } from "react";
import {
  Check,
  ClipboardCopy,
  Cpu,
  FolderOpen,
  Info,
  Loader2,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Card } from "../components/Card";
import logoMark from "../assets/logo-mark.png";
import {
  AUTHOR_HANDLE,
  AUTHOR_NAME,
  COPYRIGHT,
  LICENSE_SECTIONS,
  LICENSE_VERSION,
  TELEGRAM_URL,
} from "../lib/license";
import type { AppInfo } from "../types/zaiq";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const LICENSE_TEXT = [
  "ЛИЦЕНЗИЯ ZAIQ",
  LICENSE_VERSION,
  `Автор: ${AUTHOR_NAME} (${AUTHOR_HANDLE})`,
  COPYRIGHT,
  "",
  ...LICENSE_SECTIONS.flatMap((section) => [
    section.title,
    ...section.paragraphs,
    ...(section.bullets ?? []).map((bullet) => `— ${bullet}`),
    "",
  ]),
].join("\n");

interface InfoRowProps {
  label: string;
  value: string;
  title?: string;
}

function InfoRow({ label, value, title }: InfoRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/[0.05] py-2.5 last:border-b-0">
      <span className="shrink-0 text-[12px] text-slate-500">{label}</span>
      <span className="min-w-0 truncate text-right text-[13px] text-slate-300" title={title ?? value}>
        {value}
      </span>
    </div>
  );
}

export function AboutPage() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [busy, setBusy] = useState<"telegram" | "folder" | "copy" | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    window.zaiqAPI.app
      .info()
      .then((value) => {
        if (active) setInfo(value);
      })
      .catch((error: unknown) => {
        if (active) setNotice(errorMessage(error));
      });
    return () => {
      active = false;
    };
  }, []);

  const openTelegram = async (): Promise<void> => {
    setBusy("telegram");
    setNotice(null);
    try {
      await window.zaiqAPI.app.openExternal(TELEGRAM_URL);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const openFolder = async (): Promise<void> => {
    setBusy("folder");
    setNotice(null);
    try {
      await window.zaiqAPI.app.openFolder("project");
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const copyLicense = async (): Promise<void> => {
    setBusy("copy");
    setNotice(null);
    try {
      await navigator.clipboard.writeText(LICENSE_TEXT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch (error) {
      setNotice(`Не удалось скопировать лицензию: ${errorMessage(error)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="relative overflow-hidden rounded-xl border border-[#34d399]/15 bg-[#0B1017] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_24px_60px_-40px_rgba(0,0,0,0.9)]">
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(95deg,rgba(11,16,23,0.99)_0%,rgba(11,16,23,0.96)_55%,rgba(11,16,23,0.84)_100%)]"
          aria-hidden
        />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex size-[72px] shrink-0 items-center justify-center rounded-2xl border border-[#34d399]/25 bg-[#34d399]/[0.06]">
            <img
              src={logoMark}
              alt="Логотип Zaiq"
              className="size-12 object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium tracking-[0.18em] text-[#34d399]/75">
              by andmz
            </p>
            <h2 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-[-0.02em] text-slate-50">
              Zaiq
              {info && (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium tracking-normal text-slate-400">
                  v{info.version}
                </span>
              )}
            </h2>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-slate-400">
              Сетевой менеджер профилей маршрутизации для Windows: быстрый запуск, гибкие
              настройки и понятная диагностика.
            </p>
            <p className="mt-2 text-[12px] text-slate-500">
              Автор: <span className="text-slate-300">{AUTHOR_NAME}</span> ·{" "}
              <span className="text-slate-400">@{AUTHOR_HANDLE}</span>
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:min-w-[190px]">
            <button
              type="button"
              onClick={() => void openTelegram()}
              disabled={busy !== null}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#34d399] px-3.5 py-2.5 text-[13px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-50"
            >
              {busy === "telegram" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
              Написать в Telegram
            </button>
            <button
              type="button"
              onClick={() => void openFolder()}
              disabled={busy !== null}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-[12px] font-medium text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-50"
            >
              {busy === "folder" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <FolderOpen className="size-3.5" aria-hidden />
              )}
              Папка приложения
            </button>
          </div>
        </div>
        {notice && (
          <p className="relative mt-4 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">
            {notice}
          </p>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Card
          title="Лицензия"
          subtitle={`Условия использования Zaiq · версия ${LICENSE_VERSION}`}
          actions={
            <button
              type="button"
              onClick={() => void copyLicense()}
              disabled={busy !== null}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-50"
            >
              {copied ? (
                <Check className="size-3.5 text-[#34d399]" aria-hidden />
              ) : (
                <ClipboardCopy className="size-3.5" aria-hidden />
              )}
              {copied ? "Скопировано" : "Копировать"}
            </button>
          }
        >
          <div className="space-y-5">
            {LICENSE_SECTIONS.map((section) => (
              <section key={section.title}>
                <h3 className="text-[13px] font-semibold text-slate-200">{section.title}</h3>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="mt-1.5 text-[13px] leading-relaxed text-slate-400">
                    {paragraph}
                  </p>
                ))}
                {section.bullets && (
                  <ul className="mt-2 space-y-1.5">
                    {section.bullets.map((bullet) => (
                      <li
                        key={bullet}
                        className="flex gap-2 text-[13px] leading-relaxed text-slate-400"
                      >
                        <span
                          className="mt-[7px] size-1 shrink-0 rounded-full bg-[#34d399]/70"
                          aria-hidden
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
            <p className="border-t border-white/[0.06] pt-4 text-[12px] text-slate-500">
              {COPYRIGHT}
            </p>
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          <Card title="Сведения о сборке" subtitle="Версия, окружение и статус компонентов">
            <div className="flex flex-col">
              <InfoRow label="Приложение" value={`Zaiq ${info ? `v${info.version}` : ""}`.trim()} />
              <InfoRow label="Платформа" value={info?.platform === "win32" ? "Windows" : "—"} />
              <InfoRow
                label="Режим"
                value={info === null ? "—" : info.isPackaged ? "Установленная сборка" : "Режим разработки"}
              />
              <InfoRow
                label="Права"
                value={
                  info === null
                    ? "—"
                    : info.isAdmin
                      ? "Администратор"
                      : "Обычный пользователь"
                }
              />
              <InfoRow
                label="Движок"
                value={info === null ? "—" : info.engineReady ? "Готов к работе" : "Файлы не найдены"}
              />
              <InfoRow
                label="Горячая клавиша"
                value={
                  info === null
                    ? "—"
                    : info.emergencyHotkey === "не зарегистрирована"
                      ? "Недоступна"
                      : info.emergencyHotkey
                }
              />
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-white/[0.05] bg-white/[0.015] p-3 text-[12px] leading-relaxed text-slate-500">
              <Cpu className="mt-0.5 size-3.5 shrink-0 text-slate-500" aria-hidden />
              <span className="min-w-0 break-all">
                {info?.engineDir ?? "Папка движка определяется при запуске"}
              </span>
            </div>
          </Card>

          <Card title="Поддержка" subtitle="Связь с автором и полезные ссылки">
            <div className="flex flex-col gap-3 text-[12px] leading-relaxed text-slate-400">
              <p className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[#34d399]/80" aria-hidden />
                <span>
                  Лицензия распространяется вместе с приложением. При распространении сборки
                  сохраняйте файл <span className="text-slate-300">LICENSE.md</span>.
                </span>
              </p>
              <p className="flex items-start gap-2">
                <Info className="mt-0.5 size-3.5 shrink-0 text-slate-500" aria-hidden />
                <span>
                  Сообщения об ошибках и предложения принимаются в Telegram. Приложите отчёт из
                  раздела «Диагностика» — так проблема решится быстрее.
                </span>
              </p>
              <button
                type="button"
                onClick={() => void openTelegram()}
                disabled={busy !== null}
                className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg border border-[#34d399]/25 bg-[#34d399]/[0.07] px-3 py-2 text-[12px] font-medium text-[#34d399] transition hover:bg-[#34d399]/[0.12] disabled:opacity-50"
              >
                <Send className="size-3.5" aria-hidden />
                Telegram-канал Zaiq
              </button>
              <p className="break-all text-[11px] text-slate-600">{TELEGRAM_URL}</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
