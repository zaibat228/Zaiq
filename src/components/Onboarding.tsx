import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Loader2, TriangleAlert, Wand2, X } from "lucide-react";
import logoMark from "../assets/logo-mark.png";
import { useEngine } from "../lib/engine";
import { errorMessage } from "../lib/navigation";
import type { AppInfo, StrategyTestProgress, StrategyTestResult } from "../types/zaiq";
import { useToast } from "./Toast";

export const ONBOARDING_KEY = "zaiq.onboarding.done.v1";

type Step = 0 | 1 | 2 | 3;

interface OnboardingProps {
  open: boolean;
  onClose: () => void;
}

export function Onboarding({ open, onClose }: OnboardingProps) {
  const api = window.zaiqAPI;
  const engine = useEngine();
  const toast = useToast();
  const [step, setStep] = useState<Step>(0);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [testing, setTesting] = useState(false);
  const [progress, setProgress] = useState<StrategyTestProgress | null>(null);
  const [best, setBest] = useState<StrategyTestResult | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setBest(null);
    setProgress(null);
    void api.app.info().then(setInfo).catch(() => undefined);
    const off = api.profiles.onTestProgress((next) => setProgress(next));
    return () => off();
  }, [api, open]);

  if (!open) return null;

  function finish(): void {
    window.localStorage.setItem(ONBOARDING_KEY, "1");
    onClose();
  }

  async function autoPick(): Promise<void> {
    setTesting(true);
    setBest(null);
    try {
      const report = await api.profiles.test(undefined, { timeoutMs: engine.settings?.healthTimeoutMs ?? 4000 });
      const ranked = [...report.results]
        .filter((result) => result.error === null)
        .sort((a, b) => b.score - a.score || a.durationMs - b.durationMs);
      const top = ranked[0];
      if (top === undefined) {
        toast.push("warning", "Не удалось подобрать профиль", "Выберите профиль вручную");
        return;
      }
      setBest(top);
      await engine.selectProfile(top.profileId);
      toast.push("success", `Выбран профиль «${top.profileName}»`, `Доступно ${top.passed} из ${top.total}`);
    } catch (error) {
      toast.push("error", "Автоподбор прерван", errorMessage(error));
    } finally {
      setTesting(false);
    }
  }

  async function cancelPick(): Promise<void> {
    try {
      await api.profiles.cancelTest();
    } catch (error) {
      toast.push("error", "Не удалось отменить", errorMessage(error));
    }
  }

  async function startNow(): Promise<void> {
    setStarting(true);
    try {
      if (engine.status?.state !== "running") await engine.start();
      toast.push("success", "Защита включена");
      finish();
    } catch (error) {
      toast.push("error", "Не удалось включить", errorMessage(error));
    } finally {
      setStarting(false);
    }
  }

  const driverOk = engine.status?.driver.filePresent ?? false;
  const checks: { label: string; ok: boolean; hint: string }[] = [
    {
      label: "Права администратора",
      ok: info?.isAdmin ?? false,
      hint: "Запускайте Zaiq через «Запустить Zaiq.cmd» или «Запуск от имени администратора».",
    },
    {
      label: "Файлы сетевого движка",
      ok: info?.engineReady ?? false,
      hint: "Распакуйте архив целиком — папка runtime должна лежать рядом.",
    },
    {
      label: "Драйвер перехвата",
      ok: driverOk,
      hint: "В runtime/bin должны быть файлы драйвера. Антивирус мог их удалить.",
    },
  ];
  const builtinCount = engine.profiles.filter((profile) => profile.builtin).length;
  const percent =
    progress !== null && progress.totalProfiles > 0
      ? Math.round(((progress.index + (progress.state === "running" ? 0 : 1)) / progress.totalProfiles) * 100)
      : 0;

  let body: ReactNode = null;
  if (step === 0) {
    body = (
      <div className="flex flex-col items-center gap-4 py-4 text-center">
        <span className="flex size-20 items-center justify-center rounded-[4px] border-[1.5px] border-strong bg-accent shadow-[5px_5px_0_0_var(--shadow)]">
          <img src={logoMark} alt="" className="size-12 object-contain brightness-0" />
        </span>
        <div>
          <h2 className="font-display text-[22px] font-extrabold tracking-tight text-ink">Добро пожаловать в Zaiq</h2>
          <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted">
            Три коротких шага: проверим окружение, подберём рабочий профиль и включим защиту.
          </p>
        </div>
      </div>
    );
  } else if (step === 1) {
    body = (
      <div className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-bold tracking-tight text-ink">Проверка окружения</h2>
        {checks.map((check) => (
          <div key={check.label} className="brutal-panel flex items-start gap-3 rounded-[3px] px-4 py-3">
            {check.ok ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-accent" strokeWidth={2.2} aria-hidden />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" strokeWidth={2.2} aria-hidden />
            )}
            <div>
              <p className="text-[13px] font-semibold text-ink">{check.label}</p>
              {!check.ok && <p className="mt-0.5 text-[12px] text-muted">{check.hint}</p>}
            </div>
          </div>
        ))}
      </div>
    );
  } else if (step === 2) {
    body = (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-ink">Профиль</h2>
          <p className="mt-1 text-[13px] text-muted">
            Автоподбор по очереди включит {builtinCount} встроенных профилей и проверит сервисы. Это займёт
            несколько минут — интернет может кратковременно пропадать.
          </p>
        </div>
        {testing ? (
          <div className="brutal-panel flex flex-col gap-2 rounded-[3px] px-4 py-3">
            <div className="flex items-center justify-between text-[12px] text-muted">
              <span className="truncate">{progress?.profileName ?? "Подготовка…"}</span>
              <span className="font-mono font-bold tabular-nums text-ink">{percent}%</span>
            </div>
            <div className="brutal-inset h-2 overflow-hidden p-0">
              <div className="h-full bg-accent transition-all" style={{ width: `${percent}%` }} />
            </div>
            <button
              type="button"
              onClick={() => void cancelPick()}
              className="self-end text-[12px] text-muted transition-colors hover:text-ink"
            >
              Отменить
            </button>
          </div>
        ) : best !== null ? (
          <div className="brutal-panel-strong flex items-center gap-3 rounded-[3px] border-accent bg-accent-soft px-4 py-3">
            <Check className="size-4 text-accent" strokeWidth={2.4} aria-hidden />
            <p className="text-[13px] text-soft">
              Лучший результат: <b className="font-bold text-ink">{best.profileName}</b> — {best.score}% ({best.passed}/{best.total})
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void autoPick()}
            className="brutal-panel-strong brutal-hover flex items-center justify-center gap-2 rounded-[3px] px-4 py-3 text-[13px] font-bold text-ink hover:border-accent"
          >
            <Wand2 className="size-4 text-accent" strokeWidth={2.2} aria-hidden />
            Подобрать автоматически
          </button>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">или выберите вручную</span>
          <select
            value={engine.settings?.presetId ?? ""}
            disabled={testing}
            onChange={(event) => void engine.selectProfile(event.target.value).catch(() => undefined)}
            className="brutal-input h-9 px-3 text-[13px] text-ink outline-none"
          >
            {engine.profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex size-14 items-center justify-center rounded-[4px] border-[1.5px] border-strong bg-accent shadow-[4px_4px_0_0_var(--shadow)]">
          <CircleCheck className="size-8 text-accent-ink" strokeWidth={2.2} aria-hidden />
        </span>
        <h2 className="font-display text-[22px] font-extrabold tracking-tight text-ink">Всё готово</h2>
        <p className="max-w-sm text-[13px] leading-relaxed text-muted">
          Профиль «{engine.selectedProfile?.name ?? "—"}». Управлять Zaiq можно из трея, а все команды доступны по{" "}
          <kbd className="rounded-[2px] border border-line bg-bg-deep px-1 font-mono text-[11px] font-bold text-soft">
            Ctrl K
          </kbd>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75">
      <div className="palette-enter brutal-card relative w-[480px] max-w-[92vw] rounded-[4px] bg-surface p-6">
        <button
          type="button"
          aria-label="Закрыть мастер"
          onClick={finish}
          disabled={testing}
          className="absolute top-4 right-4 rounded-[2px] border-[1.5px] border-line p-1 text-muted transition-colors hover:border-strong hover:bg-surface2 hover:text-ink disabled:opacity-40"
        >
          <X className="size-4" strokeWidth={2.2} aria-hidden />
        </button>

        <div className="mb-5 flex gap-1.5">
          {[0, 1, 2, 3].map((index) => (
            <span
              key={index}
              className={`h-1.5 flex-1 border-[1.5px] border-strong transition-colors ${
                index <= step ? "bg-accent" : "bg-surface2"
              }`}
            />
          ))}
        </div>

        <div className="min-h-[220px]">{body}</div>

        <div className="mt-6 flex items-center justify-between">
          {step > 0 ? (
            <button
              type="button"
              disabled={testing}
              onClick={() => setStep((step - 1) as Step)}
              className="inline-flex items-center gap-1.5 rounded-[3px] px-3 py-2 text-[13px] font-semibold text-muted transition-colors hover:text-ink disabled:opacity-40"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              Назад
            </button>
          ) : (
            <button
              type="button"
              onClick={finish}
              className="px-3 py-2 text-[13px] text-muted transition-colors hover:text-ink"
            >
              Пропустить
            </button>
          )}
          {step < 3 ? (
            <button
              type="button"
              disabled={testing}
              onClick={() => setStep((step + 1) as Step)}
              className="btn-brutal btn-accent h-9 px-4 text-[13px]"
            >
              Далее
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={finish}
                className="btn-brutal btn-ghost h-9 px-3 text-[13px]"
              >
                Позже
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={() => void startNow()}
                className="btn-brutal btn-accent h-9 px-4 text-[13px]"
              >
                {starting && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                Включить
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
