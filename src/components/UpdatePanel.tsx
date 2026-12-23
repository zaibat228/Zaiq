import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Rocket,
  X,
} from "lucide-react";
import type { UpdateState } from "../types/zaiq";
import { useToast } from "./Toast";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return "";
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} МБ`;
  if (value >= 1024) return `${Math.round(value / 1024)} КБ`;
  return `${value} Б`;
}

function formatDate(iso: string | null): string {
  if (iso === null) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

const PHASE_HINTS: Record<UpdateState["phase"], string> = {
  idle: "",
  checking: "Проверяем…",
  "up-to-date": "Актуально",
  available: "Есть обновление",
  downloading: "Скачивание…",
  ready: "Готово к установке",
  installing: "Установка…",
  error: "Ошибка",
};

/** Версия приложения, кнопка проверки обновлений и плашка доступного обновления. */
export function UpdatePanel() {
  const api = window.zaiqAPI;
  const toast = useToast();
  const [version, setVersion] = useState<string>("—");
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState<"check" | "download" | "install" | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const off = api.updates.onState((next) => {
      if (mounted) setUpdate(next);
    });
    void Promise.all([api.updates.state(), api.app.info()])
      .then(([next, info]) => {
        if (!mounted) return;
        setUpdate(next);
        setVersion(info.version);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      off();
    };
  }, [api]);

  const phase: UpdateState["phase"] = update?.phase ?? "idle";
  const info = update?.info ?? null;
  const hasUpdate = info !== null && phase !== "idle" && phase !== "up-to-date" && phase !== "checking";
  const percent = Math.max(0, Math.min(100, Math.round(update?.percent ?? 0)));
  const error = localError ?? (phase === "error" ? update?.error : null);

  const check = useCallback(
    async (fromManual = true): Promise<void> => {
      if (busy !== null) return;
      setBusy("check");
      setLocalError(null);
      try {
        const next = await api.updates.check();
        setUpdate(next);
        if (!fromManual) return;
        if (next.phase === "up-to-date") {
          toast.push("success", "Установлена последняя версия", `Zaiq v${next.info?.currentVersion ?? version}`);
          setModalOpen(false);
        } else if (next.phase === "available") {
          toast.push("info", `Доступно обновление v${next.info?.latestVersion ?? ""}`, "Откройте окно обновления, чтобы скачать");
          setModalOpen(true);
        } else if (next.phase === "error") {
          toast.push("error", "Не удалось проверить обновления", next.error ?? undefined);
        }
      } catch (checkError) {
        const message = errorMessage(checkError);
        setLocalError(message);
        if (fromManual) toast.push("error", "Не удалось проверить обновления", message);
      } finally {
        setBusy(null);
      }
    },
    [api, busy, toast, version],
  );

  const download = useCallback(async (): Promise<void> => {
    if (busy !== null) return;
    setBusy("download");
    setLocalError(null);
    try {
      const next = await api.updates.download();
      setUpdate(next);
      if (next.phase === "error") {
        toast.push("error", "Не удалось скачать обновление", next.error ?? undefined);
      } else if (next.phase === "ready") {
        toast.push("success", "Обновление скачано", "Нажмите «Установить», чтобы завершить");
      }
    } catch (downloadError) {
      const message = errorMessage(downloadError);
      setLocalError(message);
      toast.push("error", "Не удалось скачать обновление", message);
    } finally {
      setBusy(null);
    }
  }, [api, busy, toast]);

  const install = useCallback(async (): Promise<void> => {
    if (busy !== null) return;
    setBusy("install");
    setLocalError(null);
    try {
      await api.updates.install();
    } catch (installError) {
      const message = errorMessage(installError);
      setLocalError(message);
      setBusy(null);
      toast.push("error", "Не удалось запустить установку", message);
    }
  }, [api, busy, toast]);

  function confirmInstall(): void {
    if (
      window.confirm(
        "Установить обновление? Zaiq остановит обход DPI, выгрузит службу WinDivert и закроется, чтобы запустить установщик.",
      )
    ) {
      void install();
    }
  }

  function openExternal(url: string): void {
    void api.app.openExternal(url).catch((openError: unknown) => {
      toast.push("error", "Не удалось открыть ссылку", errorMessage(openError));
    });
  }

  const modal = modalOpen && info !== null
    ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && busy !== "install") setModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="update-modal-title"
            className="palette-enter relative flex max-h-[90vh] w-[640px] max-w-[94vw] flex-col overflow-hidden rounded-[4px] border-[1.5px] border-strong bg-surface shadow-[8px_8px_0_0_var(--shadow)]"
          >
            <div className="flex items-start justify-between gap-4 border-b-[1.5px] border-line px-5 py-4">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-strong bg-accent text-accent-ink shadow-[3px_3px_0_0_var(--shadow)]">
                  <Rocket className="size-4.5" strokeWidth={2.2} aria-hidden />
                </span>
                <div>
                  <h2
                    id="update-modal-title"
                    className="font-display text-[16px] font-bold tracking-tight text-ink"
                  >
                    Обновление Zaiq
                  </h2>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                    <span className="font-mono">v{info.currentVersion}</span>
                    <span className="text-faint">→</span>
                    <span className="brutal-badge brutal-badge-accent">v{info.latestVersion}</span>
                    {info.publishedAt !== null && (
                      <span className="text-faint">· {formatDate(info.publishedAt)}</span>
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Закрыть окно обновления"
                disabled={busy === "install"}
                onClick={() => setModalOpen(false)}
                className="rounded-[2px] border-[1.5px] border-line p-1 text-muted transition-colors hover:border-strong hover:bg-surface2 hover:text-ink disabled:opacity-40"
              >
                <X className="size-4" strokeWidth={2.2} aria-hidden />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {info.releaseName.length > 0 && info.releaseName !== info.tagName && (
                <p className="mb-2 font-display text-[13px] font-bold text-ink">{info.releaseName}</p>
              )}
              <p className="mb-1.5 font-mono text-[10px] font-bold tracking-[0.14em] text-muted uppercase">
                Что нового
              </p>
              <div className="brutal-inset max-h-[240px] overflow-y-auto px-3.5 py-3">
                <pre className="font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap break-words text-soft">
                  {info.body.trim().length > 0 ? info.body.trim() : "Описание релиза не заполнено."}
                </pre>
              </div>

              {(info.assetName !== null || info.assetSize !== null) && (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                  <Download className="size-3.5 shrink-0 text-accent" aria-hidden />
                  <span className="font-mono text-[11.5px] text-soft">{info.assetName ?? "архив"}</span>
                  {info.assetSize !== null && <span>· {formatBytes(info.assetSize)}</span>}
                </p>
              )}

              {(phase === "downloading" || phase === "ready" || phase === "installing") && (
                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[10.5px]">
                    <span className="text-soft">
                      {phase === "ready"
                        ? "Загрузка завершена"
                        : phase === "installing"
                          ? "Запуск установщика…"
                          : "Скачивание обновления…"}
                    </span>
                    <span className="font-bold text-accent tabular-nums">{percent}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    className="update-progress"
                  >
                    <span style={{ width: `${percent}%` }} />
                  </div>
                  {phase === "downloading" && update !== null && update.totalBytes > 0 && (
                    <p className="mt-1.5 font-mono text-[10px] text-faint">
                      {formatBytes(update.transferredBytes)} из {formatBytes(update.totalBytes)}
                    </p>
                  )}
                </div>
              )}

              {error !== null && (
                <div className="mt-3 flex items-start gap-2.5 rounded-[3px] border-[1.5px] border-danger bg-danger-soft px-3 py-2.5 text-[12.5px] text-danger">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="break-words">{error}</span>
                </div>
              )}

              {phase === "up-to-date" && (
                <div className="mt-3 flex items-center gap-2.5 rounded-[3px] border-[1.5px] border-accent bg-accent-soft px-3 py-2.5 text-[12.5px] text-soft">
                  <CheckCircle2 className="size-4 shrink-0 text-accent" aria-hidden />
                  Установлена последняя версия Zaiq.
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t-[1.5px] border-line bg-surface2 px-5 py-3">
              {info.releaseUrl.length > 0 ? (
                <button
                  type="button"
                  onClick={() => openExternal(info.releaseUrl)}
                  className="btn-brutal h-9 px-3.5 text-[12.5px]"
                >
                  <ExternalLink className="size-3.5 text-accent" aria-hidden />
                  Открыть релиз на GitHub
                </button>
              ) : (
                <span />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void check(true)}
                  disabled={busy !== null || phase === "downloading" || phase === "installing"}
                  className="btn-brutal h-9 px-3.5 text-[12.5px]"
                >
                  {busy === "check" || phase === "checking" ? (
                    <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
                  ) : (
                    <RefreshCw className="size-3.5 text-accent" aria-hidden />
                  )}
                  Проверить
                </button>
                {phase === "ready" || phase === "installing" ? (
                  <button
                    type="button"
                    onClick={confirmInstall}
                    disabled={busy !== null || phase === "installing"}
                    className="btn-brutal btn-accent h-9 px-4 text-[12.5px]"
                  >
                    {phase === "installing" || busy === "install" ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Rocket className="size-3.5" aria-hidden />
                    )}
                    {phase === "installing" || busy === "install"
                      ? "Установка…"
                      : "Установить и перезапустить"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void download()}
                    disabled={
                      busy !== null ||
                      phase === "downloading" ||
                      phase === "checking" ||
                      info.assetUrl === null
                    }
                    className="btn-brutal btn-accent h-9 px-4 text-[12.5px]"
                  >
                    {busy === "download" || phase === "downloading" ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Download className="size-3.5" aria-hidden />
                    )}
                    {busy === "download" || phase === "downloading"
                      ? `Скачивание ${percent}%`
                      : phase === "error"
                        ? "Повторить скачивание"
                        : "Скачать обновление"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="flex flex-col gap-2">
      {hasUpdate && info !== null && (
        <div
          data-testid="update-plaque"
          data-phase={phase}
          className="update-plaque rounded-[3px] border-[1.5px] border-accent bg-accent-soft px-2.5 py-2"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
            <ArrowUpCircle className="size-3.5 shrink-0 text-accent" aria-hidden />
            <span className="truncate">Доступно v{info.latestVersion}</span>
          </div>
          {phase === "downloading" ? (
            <div className="mt-2">
              <div className="update-progress">
                <span style={{ width: `${percent}%` }} />
              </div>
              <div className="mt-1 flex items-center justify-between font-mono text-[9.5px] text-muted">
                <span>Скачивание…</span>
                <span className="font-bold text-accent tabular-nums">{percent}%</span>
              </div>
            </div>
          ) : phase === "ready" || phase === "installing" ? (
            <button
              type="button"
              onClick={confirmInstall}
              disabled={busy !== null || phase === "installing"}
              className="btn-brutal btn-accent mt-2 h-8 w-full text-[11px]"
            >
              {phase === "installing" || busy === "install" ? (
                <Loader2 className="size-3 animate-spin" aria-hidden />
              ) : (
                <Rocket className="size-3" aria-hidden />
              )}
              {phase === "installing" || busy === "install" ? "Установка…" : "Установить"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void download()}
              disabled={busy !== null || info.assetUrl === null}
              className="btn-brutal btn-accent mt-2 h-8 w-full text-[11px]"
            >
              {busy === "download" ? (
                <Loader2 className="size-3 animate-spin" aria-hidden />
              ) : (
                <Download className="size-3" aria-hidden />
              )}
              {phase === "error" ? "Повторить" : "Скачать"}
              {info.assetSize !== null && phase !== "error" ? ` · ${formatBytes(info.assetSize)}` : ""}
            </button>
          )}
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="mt-1.5 block w-full text-center text-[10px] font-bold text-accent underline underline-offset-2 hover:text-ink"
          >
            Что нового
          </button>
          {error !== null && (
            <p className="mt-1.5 text-[10px] leading-snug text-danger" title={error}>
              {error}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5 border-t-[1.5px] border-line pt-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="font-mono text-[10px] font-bold tracking-wide text-muted">
            Zaiq v{version}
          </span>
          {phase !== "idle" && PHASE_HINTS[phase].length > 0 && (
            <span
              className={`font-mono text-[9px] font-bold tracking-wide uppercase ${
                phase === "error"
                  ? "text-danger"
                  : phase === "available" || phase === "ready"
                    ? "text-accent"
                    : "text-faint"
              }`}
            >
              {PHASE_HINTS[phase]}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label="Проверить обновления"
          onClick={() => void check(true)}
          disabled={busy !== null || phase === "downloading" || phase === "installing"}
          className="btn-brutal h-8 w-full text-[11.5px]"
        >
          {busy === "check" || phase === "checking" ? (
            <Loader2 className="size-3 animate-spin text-accent" aria-hidden />
          ) : phase === "up-to-date" ? (
            <CheckCircle2 className="size-3 text-accent" aria-hidden />
          ) : (
            <RefreshCw className="size-3 text-accent" aria-hidden />
          )}
          {busy === "check" || phase === "checking"
            ? "Проверка…"
            : phase === "up-to-date"
              ? "Актуальная версия"
              : "Проверить обновления"}
        </button>
        {phase === "error" && error !== null && !hasUpdate && (
          <p className="px-0.5 text-[10px] leading-snug text-danger" title={error}>
            {error}
          </p>
        )}
      </div>

      {modal}
    </div>
  );
}
