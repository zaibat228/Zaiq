import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Clock3,
  FolderOpen,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  XCircle,
} from "lucide-react";
import type { DoctorCheck, DoctorReport } from "../types/zaiq";
import { ActionMenu } from "./ActionMenu";
import { useToast } from "./Toast";

interface NetworkDoctorPanelProps {
  onReportChange?: (report: DoctorReport | null) => void;
  onCopyReport?: () => void;
  onCleanupDriver?: () => void | Promise<void>;
  cleanupBusy?: boolean;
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

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5] as const;

/** Встроенный Network Doctor: чек-лист проверок и автоисправление типовых проблем. */
export function NetworkDoctorPanel({
  onReportChange,
  onCopyReport,
  onCleanupDriver,
  cleanupBusy = false,
}: NetworkDoctorPanelProps) {
  const api = window.zaiqAPI;
  const toast = useToast();
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [running, setRunning] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [actions, setActions] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runningRef = useRef(false);

  const applyReport = useCallback(
    (next: DoctorReport | null): void => {
      setReport(next);
      onReportChange?.(next);
    },
    [onReportChange],
  );

  const runCheck = useCallback(async (): Promise<void> => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setError(null);
    setActions(null);
    try {
      const next = await api.doctor.run();
      applyReport(next);
    } catch (runError) {
      setError(errorMessage(runError));
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [api, applyReport]);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  async function runFix(): Promise<void> {
    if (fixing || running) return;
    setFixing(true);
    setError(null);
    try {
      const result = await api.doctor.fix();
      applyReport(result.report);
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

  const fixableCount = report?.checks.filter((check) => check.fixable && check.status !== "ok").length ?? 0;

  const menuItems = [
    {
      id: "copy-report",
      label: "Скопировать отчёт",
      icon: ClipboardCopy,
      disabled: onCopyReport === undefined || report === null || running || fixing,
      onSelect: () => onCopyReport?.(),
    },
    {
      id: "open-runtime",
      label: "Открыть папку runtime",
      icon: FolderOpen,
      disabled: running || fixing,
      onSelect: () => api.app.openFolder("engine"),
    },
    ...(onCleanupDriver !== undefined
      ? [
          {
            id: "cleanup-driver",
            label: "Аварийная очистка драйвера",
            hint: "Остановит движок и службу WinDivert",
            icon: ShieldAlert,
            danger: true,
            separatorBefore: true,
            disabled: running || fixing || cleanupBusy,
            onSelect: () => onCleanupDriver(),
          },
        ]
      : []),
  ];

  return (
    <section
      data-testid="doctor-panel"
      className="brutal-card relative rounded-[4px] border-accent p-5"
    >
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-3 border-b-[1.5px] border-line pb-3">
        <div className="flex min-w-0 flex-1 basis-[260px] items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] border-strong bg-accent text-accent-ink shadow-[3px_3px_0_0_var(--shadow)]">
            <Stethoscope className="size-4.5" strokeWidth={2.2} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-[16px] leading-tight font-bold tracking-tight text-ink">
              Network Doctor
              {report !== null && (
                <span
                  className={`brutal-badge ${
                    report.ok ? "brutal-badge-accent" : "brutal-badge-warn"
                  }`}
                >
                  {report.ok ? "всё в порядке" : "есть замечания"}
                </span>
              )}
            </h2>
            <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-muted">
              Чек-лист состояния сети, драйвера и обхода DPI — с автоисправлением типовых проблем.
            </p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void runCheck()}
            disabled={running || fixing}
            className="btn-brutal h-9 px-3 text-[12.5px]"
          >
            {running ? (
              <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
            ) : (
              <RefreshCw className="size-3.5 text-accent" aria-hidden />
            )}
            {running ? "Проверка…" : "Повторить"}
          </button>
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
            className="btn-brutal btn-accent h-9 px-3.5 text-[12.5px]"
          >
            {fixing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Sparkles className="size-3.5" aria-hidden />
            )}
            {fixing ? "Исправляем…" : fixableCount > 0 ? `Автоисправление · ${fixableCount}` : "Автоисправление"}
          </button>
          <ActionMenu
            label="Действия"
            icon={MoreHorizontal}
            ariaLabel="Действия Network Doctor"
            items={menuItems}
          />
        </div>
      </header>

      {error !== null && (
        <div className="mb-3 flex items-start gap-2.5 rounded-[3px] border-[1.5px] border-danger bg-danger-soft px-3 py-2.5 text-[12.5px] text-danger">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {report !== null && (
        <div
          className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border-[1.5px] px-3.5 py-2.5 ${
            report.ok ? "border-accent bg-accent-soft" : "border-warn bg-warn-soft"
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
        <div className="grid gap-2 lg:grid-cols-2" aria-label="Идёт проверка">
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
        <ol className="grid gap-2 lg:grid-cols-2">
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
    </section>
  );
}
