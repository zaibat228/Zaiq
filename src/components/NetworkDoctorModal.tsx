import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Loader2,
  RefreshCw,
  Sparkles,
  Stethoscope,
  X,
  XCircle,
} from "lucide-react";
import type { DoctorCheck, DoctorReport } from "../types/zaiq";
import { useToast } from "./Toast";

interface NetworkDoctorModalProps {
  open: boolean;
  onClose: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const STATUS_META: Record<
  DoctorCheck["status"],
  { label: string; icon: typeof CheckCircle2; tone: string; row: string }
> = {
  ok: {
    label: "ОК",
    icon: CheckCircle2,
    tone: "text-accent",
    row: "border-line bg-surface2",
  },
  warn: {
    label: "Внимание",
    icon: AlertTriangle,
    tone: "text-warn",
    row: "border-warn/60 bg-warn-soft/60",
  },
  fail: {
    label: "Ошибка",
    icon: XCircle,
    tone: "text-danger",
    row: "border-danger/60 bg-danger-soft/60",
  },
  pending: {
    label: "Ожидание",
    icon: Clock3,
    tone: "text-muted",
    row: "border-line bg-bg-deep",
  },
  running: {
    label: "Проверка",
    icon: Loader2,
    tone: "text-info",
    row: "border-info/60 bg-info-soft/60",
  },
};

const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

/** Модальное окно Network Doctor: чек-лист проверок и автоисправление. */
export function NetworkDoctorModal({ open, onClose }: NetworkDoctorModalProps) {
  const api = window.zaiqAPI;
  const toast = useToast();
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [running, setRunning] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [actions, setActions] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runCheck = useCallback(async (): Promise<void> => {
    setRunning(true);
    setError(null);
    setActions(null);
    try {
      const next = await api.doctor.run();
      setReport(next);
    } catch (runError) {
      setError(errorMessage(runError));
    } finally {
      setRunning(false);
    }
  }, [api]);

  useEffect(() => {
    if (!open) return;
    setReport(null);
    setActions(null);
    setError(null);
    void runCheck();
  }, [open, runCheck]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !fixing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, fixing, onClose]);

  async function runFix(): Promise<void> {
    if (fixing || running) return;
    setFixing(true);
    setError(null);
    try {
      const result = await api.doctor.fix();
      setReport(result.report);
      setActions(result.actions);
      toast.push(
        result.report.ok ? "success" : "warning",
        result.report.ok ? "Автоисправление помогло" : "Автоисправление выполнено",
        result.report.summary,
      );
    } catch (fixError) {
      const message = errorMessage(fixError);
      setError(message);
      toast.push("error", "Не удалось выполнить автоисправление", message);
    } finally {
      setFixing(false);
    }
  }

  if (!open) return null;

  const fixableCount = report?.checks.filter((check) => check.fixable && check.status !== "ok").length ?? 0;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !fixing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="doctor-modal-title"
        data-testid="doctor-modal"
        className="palette-enter relative flex max-h-[90vh] w-[760px] max-w-[95vw] flex-col overflow-hidden rounded-[4px] border-[1.5px] border-strong bg-surface shadow-[8px_8px_0_0_var(--shadow)]"
      >
        <div className="flex items-start justify-between gap-4 border-b-[1.5px] border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-strong bg-accent text-accent-ink shadow-[3px_3px_0_0_var(--shadow)]">
              <Stethoscope className="size-4.5" strokeWidth={2.2} aria-hidden />
            </span>
            <div>
              <h2
                id="doctor-modal-title"
                className="font-display text-[16px] font-bold tracking-tight text-ink"
              >
                Network Doctor
              </h2>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Чек-лист состояния сети, драйвера и обхода DPI — с автоисправлением типовых проблем.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Закрыть Network Doctor"
            disabled={fixing}
            onClick={onClose}
            className="rounded-[2px] border-[1.5px] border-line p-1 text-muted transition-colors hover:border-strong hover:bg-surface2 hover:text-ink disabled:opacity-40"
          >
            <X className="size-4" strokeWidth={2.2} aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error && (
            <div className="mb-3 flex items-start gap-2.5 rounded-[3px] border-[1.5px] border-danger bg-danger-soft px-3 py-2.5 text-[12.5px] text-danger">
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          {report !== null && (
            <div
              className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border-[1.5px] px-3.5 py-3 ${
                report.ok
                  ? "border-accent bg-accent-soft"
                  : "border-warn bg-warn-soft"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex size-7 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-strong ${
                    report.ok ? "bg-accent text-accent-ink" : "bg-warn text-line-strong"
                  }`}
                >
                  {report.ok ? (
                    <CheckCircle2 className="size-4" strokeWidth={2.4} aria-hidden />
                  ) : (
                    <AlertTriangle className="size-4" strokeWidth={2.4} aria-hidden />
                  )}
                </span>
                <p className={`text-[13px] font-bold ${report.ok ? "text-ink" : "text-warn"}`}>
                  {report.summary}
                </p>
              </div>
              <span className="font-mono text-[10px] text-muted">
                {new Date(report.finishedAt).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            </div>
          )}

          {fixing && (
            <div className="mb-3 flex items-center gap-2.5 rounded-[3px] border-[1.5px] border-info bg-info-soft px-3 py-2.5 text-[12.5px] text-info">
              <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
              Автоисправление: останавливаем движок, сбрасываем DNS-обход и перезапускаем сервисы…
            </div>
          )}

          {running && report === null ? (
            <div className="flex flex-col gap-2" aria-label="Идёт проверка">
              {SKELETON_ROWS.map((index) => (
                <div
                  key={index}
                  className="doctor-skeleton flex items-center gap-3 rounded-[3px] border-[1.5px] border-line bg-bg-deep px-3 py-2.5"
                  style={{ animationDelay: `${index * 90}ms` }}
                >
                  <span className="size-6 shrink-0 rounded-[2px] border-[1.5px] border-line bg-surface2" />
                  <div className="flex-1 space-y-1.5">
                    <span className="block h-2.5 w-40 rounded-[2px] bg-surface3" />
                    <span className="block h-2 w-64 max-w-full rounded-[2px] bg-surface2" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <ol className="flex flex-col gap-2">
              {(report?.checks ?? []).map((check, index) => {
                const meta = STATUS_META[check.status];
                const Icon = meta.icon;
                const spinning = check.status === "running" || running || fixing;
                return (
                  <li
                    key={check.id}
                    data-check-id={check.id}
                    data-check-status={check.status}
                    className={`doctor-row flex items-start gap-3 rounded-[3px] border-[1.5px] px-3 py-2.5 ${meta.row} ${
                      running || fixing ? "opacity-60" : ""
                    }`}
                    style={{ animationDelay: `${index * 45}ms` }}
                  >
                    <span
                      className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-strong bg-bg-deep ${meta.tone}`}
                    >
                      <Icon
                        className={`size-3.5 ${spinning ? "animate-spin" : ""}`}
                        strokeWidth={2.2}
                        aria-hidden
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-[13px] font-bold text-ink">{check.title}</p>
                        <span
                          className={`brutal-badge ${
                            check.status === "ok"
                              ? "brutal-badge-accent"
                              : check.status === "fail"
                                ? "brutal-badge-danger"
                                : check.status === "warn"
                                  ? "brutal-badge-warn"
                                  : ""
                          }`}
                        >
                          {meta.label}
                        </span>
                        {check.fixable && check.status !== "ok" && (
                          <span className="brutal-badge brutal-badge-info">исправимо</span>
                        )}
                      </div>
                      <p className="mt-1 text-[12px] leading-relaxed break-words text-muted">
                        {check.detail}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          {actions !== null && actions.length > 0 && (
            <div className="mt-4 rounded-[3px] border-[1.5px] border-accent bg-accent-soft px-3.5 py-3">
              <p className="flex items-center gap-2 text-[12.5px] font-bold text-ink">
                <Sparkles className="size-3.5 text-accent" aria-hidden />
                Что сделало автоисправление
              </p>
              <ul className="mt-2 flex flex-col gap-1">
                {actions.map((action, index) => (
                  <li key={`${index}-${action}`} className="flex items-start gap-2 text-[12px] text-soft">
                    <span className="mt-[7px] size-1.5 shrink-0 bg-accent" aria-hidden />
                    <span className="break-words">{action}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t-[1.5px] border-line bg-surface2 px-5 py-3">
          <button
            type="button"
            onClick={() => void runCheck()}
            disabled={running || fixing}
            className="btn-brutal h-9 px-3.5 text-[12.5px]"
          >
            {running ? (
              <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
            ) : (
              <RefreshCw className="size-3.5 text-accent" aria-hidden />
            )}
            {running ? "Проверка…" : "Повторить проверку"}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runFix()}
              disabled={fixing || running || report === null || fixableCount === 0}
              title={
                report === null
                  ? "Сначала дождитесь окончания проверки"
                  : fixableCount === 0
                    ? "Типовых проблем для автоисправления не найдено"
                    : `Исправить автоматически (${fixableCount})`
              }
              className="btn-brutal btn-accent h-9 px-4 text-[12.5px]"
            >
              {fixing ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="size-3.5" aria-hidden />
              )}
              {fixing ? "Исправляем…" : fixableCount > 0 ? `Автоисправление · ${fixableCount}` : "Автоисправление"}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={fixing}
              className="btn-brutal h-9 px-4 text-[12.5px] disabled:opacity-45"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
