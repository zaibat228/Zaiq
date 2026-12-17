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
        <img src={logoMark} alt="" className="size-16 object-contain drop-shadow-[0_0_22px_rgba(16,185,129,0.35)]" />
        <div>
          <h2 className="font-display text-[22px] font-semibold tracking-tight text-white">Добро пожаловать в Zaiq</h2>
          <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-slate-400">
            Три коротких шага: проверим окружение, подберём рабочий профиль и включим защиту.
          </p>
        </div>
      </div>
    );
  } else if (step === 1) {
    body = (
      <div className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold tracking-tight text-white">Проверка окружения</h2>
        {checks.map((check) => (
          <div key={check.label} className="glass-panel flex items-start gap-3 rounded-xl px-4 py-3">
            {check.ok ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-400" aria-hidden />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
            )}
            <div>
              <p className="text-[13px] text-slate-200">{check.label}</p>
              {!check.ok && <p className="mt-0.5 text-[12px] text-slate-500">{check.hint}</p>}
            </div>
          </div>
        ))}
      </div>
    );
  } else if (step === 2) {
    body = (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight text-white">Профиль</h2>
          <p className="mt-1 text-[13px] text-slate-400">
            Автоподбор по очереди включит {builtinCount} встроенных профилей и проверит сервисы. Это займёт
            несколько минут — интернет может кратковременно пропадать.
          </p>
        </div>
        {testing ? (
          <div className="glass-panel flex flex-col gap-2 rounded-xl px-4 py-3">
            <div className="flex items-center justify-between text-[12px] text-slate-400">
              <span className="truncate">{progress?.profileName ?? "Подготовка…"}</span>
              <span className="tabular-nums">{percent}%</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
              <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${percent}%` }} />
            </div>
            <button type="button" onClick={() => void cancelPick()} className="self-end text-[12px] text-slate-500 hover:text-slate-300">
              Отменить
            </button>
          </div>
        ) : best !== null ? (
          <div className="glass-panel flex items-center gap-3 rounded-xl border-emerald-400/20 bg-emerald-400/[0.05] px-4 py-3">
            <Check className="size-4 text-emerald-400" aria-hidden />
            <p className="text-[13px] text-slate-200">
              Лучший результат: <b className="font-medium">{best.profileName}</b> — {best.score}% ({best.passed}/{best.total})
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void autoPick()}
            className="glass-panel flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[13px] font-medium text-slate-200 transition-all duration-200 hover:border-emerald-400/30 hover:bg-emerald-400/[0.06] hover:text-emerald-200"
          >
            <Wand2 className="size-4" aria-hidden />
            Подобрать автоматически
          </button>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-slate-500">или выберите вручную</span>
          <select
            value={engine.settings?.presetId ?? ""}
            disabled={testing}
            onChange={(event) => void engine.selectProfile(event.target.value).catch(() => undefined)}
            className="h-9 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-[13px] text-slate-200 outline-none"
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
        <CircleCheck className="size-12 text-emerald-400" strokeWidth={1.5} aria-hidden />
        <h2 className="font-display text-[22px] font-semibold tracking-tight text-white">Всё готово</h2>
        <p className="max-w-sm text-[13px] leading-relaxed text-slate-400">
          Профиль «{engine.selectedProfile?.name ?? "—"}». Управлять Zaiq можно из трея, а все команды доступны по{" "}
          <kbd className="rounded bg-white/[0.06] px-1 text-[11px]">Ctrl K</kbd>.
        </p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
      <div className="palette-enter glass-card relative w-[480px] max-w-[92vw] rounded-[24px] bg-[#101014]/95 p-6 shadow-[0_28px_80px_-20px_rgba(0,0,0,0.9)]">
        <button
          type="button"
          aria-label="Закрыть мастер"
          onClick={finish}
          disabled={testing}
          className="absolute top-4 right-4 rounded-md p-1 text-slate-500 transition-colors hover:text-slate-200 disabled:opacity-40"
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="mb-5 flex gap-1.5">
          {[0, 1, 2, 3].map((index) => (
            <span
              key={index}
              className={`h-1 flex-1 rounded-full transition-colors ${index <= step ? "bg-emerald-400/80" : "bg-white/[0.07]"}`}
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
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] text-slate-400 transition-colors hover:text-slate-100 disabled:opacity-40"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              Назад
            </button>
          ) : (
            <button type="button" onClick={finish} className="px-3 py-2 text-[13px] text-slate-500 hover:text-slate-300">
              Пропустить
            </button>
          )}
          {step < 3 ? (
            <button
              type="button"
              disabled={testing}
              onClick={() => setStep((step + 1) as Step)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-4 py-2 text-[13px] font-semibold text-emerald-950 transition-all duration-200 hover:bg-emerald-300 hover:shadow-[0_0_24px_-4px_rgba(16,185,129,0.6)] disabled:opacity-40"
            >
              Далее
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={finish} className="rounded-lg px-3 py-2 text-[13px] text-slate-400 hover:text-slate-100">
                Позже
              </button>
              <button
                type="button"
                disabled={starting}
                onClick={() => void startNow()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-4 py-2 text-[13px] font-semibold text-emerald-950 transition-all duration-200 hover:bg-emerald-300 hover:shadow-[0_0_24px_-4px_rgba(16,185,129,0.6)] disabled:opacity-60"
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
