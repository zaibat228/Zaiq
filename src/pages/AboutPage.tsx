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
import type { AppInfo, RemoteConfigState } from "../types/zaiq";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function remoteConfigLabel(state: RemoteConfigState | null): string {
  if (state === null) return "—";
  switch (state.status) {
    case "updated":
      return `Удалённая · обновлено файлов: ${state.applied.length}`;
    case "up-to-date":
      return "Удалённая · актуально";
    case "error":
      return "Локальные · удалённая не прошла проверку";
    case "local":
    default:
      return "Локальные файлы config/";
  }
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
    <div className="flex items-start justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
      <span className="shrink-0 text-[12px] text-muted">{label}</span>
      <span
        className="min-w-0 truncate text-right text-[13px] font-medium text-soft"
        title={title ?? value}
      >
        {value}
      </span>
    </div>
  );
}

export function AboutPage() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [remote, setRemote] = useState<RemoteConfigState | null>(null);
  const [busy, setBusy] = useState<"telegram" | "folder" | "copy" | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const api = window.zaiqAPI;
    const unsubscribe = api.remoteConfig.onState((next) => {
      if (active) setRemote(next);
    });
    api.app
      .info()
      .then((value) => {
        if (active) setInfo(value);
      })
      .catch((error: unknown) => {
        if (active) setNotice(errorMessage(error));
      });
    api.remoteConfig
      .state()
      .then((value) => {
        if (active) setRemote(value);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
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
      <section className="brutal-card relative overflow-hidden rounded-[4px] p-6">
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-1.5 border-t-[1.5px] border-strong bg-[linear-gradient(90deg,var(--grad-from),var(--accent),var(--grad-to))]"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute top-0 right-0 hidden h-full w-3 border-l-[1.5px] border-strong bg-accent sm:block"
          aria-hidden
        />
        <div className="relative flex flex-col gap-5 pr-0 sm:flex-row sm:items-center sm:pr-5">
          <div className="flex size-[72px] shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-strong bg-surface2 shadow-[4px_4px_0_0_var(--shadow)]">
            <img src={logoMark} alt="Логотип Zaiq" className="size-12 object-contain" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] font-bold tracking-[0.18em] text-accent uppercase">
              by andmz
            </p>
            <h2 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-extrabold tracking-[-0.02em] text-ink">
              Zaiq
              {info && <span className="brutal-badge">v{info.version}</span>}
            </h2>
            <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-soft">
              Сетевой менеджер профилей маршрутизации для Windows: обход DPI, DNS-обход, встроенный
              прокси TGzaiqfix, Auto-Heal, Network Doctor и автообновления.
            </p>
            <p className="mt-2 text-[12px] text-muted">
              Автор: <span className="font-semibold text-soft">{AUTHOR_NAME}</span> ·{" "}
              <span className="text-soft">@{AUTHOR_HANDLE}</span>
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:min-w-[190px]">
            <button
              type="button"
              onClick={() => void openTelegram()}
              disabled={busy !== null}
              className="btn-brutal btn-accent h-10 px-3.5 text-[13px]"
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
              className="btn-brutal h-9 px-3.5 text-[12px]"
            >
              {busy === "folder" ? (
                <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
              ) : (
                <FolderOpen className="size-3.5 text-accent" aria-hidden />
              )}
              Папка приложения
            </button>
          </div>
        </div>
        {notice && (
          <p className="brutal-panel relative mt-4 border-danger bg-danger-soft px-3 py-2 text-[12px] text-danger">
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
              className="btn-brutal h-8 px-2.5 text-[12px]"
            >
              {copied ? (
                <Check className="size-3.5 text-accent" aria-hidden />
              ) : (
                <ClipboardCopy className="size-3.5 text-accent" aria-hidden />
              )}
              {copied ? "Скопировано" : "Копировать"}
            </button>
          }
        >
          <div className="space-y-5">
            {LICENSE_SECTIONS.map((section) => (
              <section key={section.title}>
                <h3 className="text-[13px] font-bold text-ink">{section.title}</h3>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="mt-1.5 text-[13px] leading-relaxed text-soft">
                    {paragraph}
                  </p>
                ))}
                {section.bullets && (
                  <ul className="mt-2 space-y-1.5">
                    {section.bullets.map((bullet) => (
                      <li
                        key={bullet}
                        className="flex gap-2.5 text-[13px] leading-relaxed text-soft"
                      >
                        <span
                          className="mt-[7px] size-1.5 shrink-0 border-[1.5px] border-strong bg-accent"
                          aria-hidden
                        />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
            <p className="border-t-[1.5px] border-line pt-4 font-mono text-[11.5px] text-muted">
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
              <InfoRow
                label="Конфигурация"
                value={remoteConfigLabel(remote)}
                title={remote?.error ?? remote?.skipped.join("\n") ?? undefined}
              />
            </div>
            <div className="brutal-inset mt-4 flex items-start gap-2 p-3 text-[12px] leading-relaxed text-muted">
              <Cpu className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 font-mono text-[11.5px] break-all">
                {info?.engineDir ?? "Папка движка определяется при запуске"}
              </span>
            </div>
          </Card>

          <Card title="Поддержка" subtitle="Связь с автором и полезные ссылки">
            <div className="flex flex-col gap-3 text-[12px] leading-relaxed text-soft">
              <p className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                <span>
                  Лицензия распространяется вместе с приложением. При распространении сборки
                  сохраняйте файл <span className="font-semibold text-ink">LICENSE.md</span>.
                </span>
              </p>
              <p className="flex items-start gap-2">
                <Info className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden />
                <span>
                  Сообщения об ошибках и предложения принимаются в Telegram. Приложите отчёт из
                  раздела «Диагностика» — так проблема решится быстрее.
                </span>
              </p>
              <button
                type="button"
                onClick={() => void openTelegram()}
                disabled={busy !== null}
                className="btn-brutal btn-accent mt-1 h-9 px-3 text-[12px]"
              >
                <Send className="size-3.5" aria-hidden />
                Telegram-канал Zaiq
              </button>
              <p className="font-mono text-[11px] break-all text-faint">{TELEGRAM_URL}</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
