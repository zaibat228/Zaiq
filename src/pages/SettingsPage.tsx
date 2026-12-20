import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Link2,
  Loader2,
  Play,
  Power,
  Save,
  Settings2,
  Timer,
  XCircle,
} from "lucide-react";
import { Card } from "../components/Card";
import { ServiceVisibilityGrid } from "../components/ServiceVisibilityGrid";
import { formatDate } from "../lib/format";
import { categoriesFromTargets } from "../lib/services";
import type {
  AppInfo,
  AutoReactionAction,
  AutoReactionSettings,
  AutoReactionState,
  HealthReport,
  TargetsConfig,
  ZaiqProfile,
  ZaiqSettings,
} from "../types/zaiq";

interface BaseDraft {
  presetId: string;
  minimizeToTray: boolean;
  closeToTray: boolean;
  autoStart: boolean;
  autoStartEngine: boolean;
  healthTimeoutSec: number;
  dnsBypass: boolean;
  disabledCategories: string[];
}

interface AutoDraft {
  enabled: boolean;
  intervalSec: number;
  failureThreshold: number;
  action: AutoReactionAction;
  cooldownMin: number;
}

const inputClass =
  "w-full rounded-lg border border-white/10 bg-[#0b0f15] px-3 py-2 text-[15px] text-slate-200 outline-none transition focus:border-[#34d399]/40";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toBaseDraft(settings: ZaiqSettings): BaseDraft {
  return {
    presetId: settings.presetId,
    minimizeToTray: settings.minimizeToTray,
    closeToTray: settings.closeToTray,
    autoStart: settings.autoStart,
    autoStartEngine: settings.autoStartEngine,
    healthTimeoutSec: Math.round(settings.healthTimeoutMs / 1000),
    dnsBypass: settings.dnsBypass,
    disabledCategories: [...settings.disabledCategories],
  };
}

function sameStringSet(first: readonly string[], second: readonly string[]): boolean {
  if (first.length !== second.length) return false;
  const lookup = new Set(second);
  return first.every((item) => lookup.has(item));
}

function toAutoDraft(settings: AutoReactionSettings): AutoDraft {
  return {
    enabled: settings.enabled,
    intervalSec: Math.round(settings.intervalMs / 1000),
    failureThreshold: settings.failureThreshold,
    action: settings.action,
    cooldownMin: Math.round(settings.cooldownMs / 60000),
  };
}

function Toggle({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition disabled:opacity-50 ${
        checked
          ? "border-[#34d399]/50 bg-[#34d399]/25"
          : "border-white/15 bg-white/[0.04]"
      }`}
    >
      <span
        className={`absolute top-0.5 size-4 rounded-full transition-all ${
          checked
            ? "left-[22px] bg-[#34d399]"
            : "left-0.5 bg-slate-400"
        }`}
      />
    </button>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/5 py-3 last:border-0 last:pb-0">
      <div>
        <p className="text-[15px] text-slate-200">{label}</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{description}</p>
      </div>
      <Toggle checked={checked} onChange={onChange} />
    </div>
  );
}

export function SettingsPage() {
  const api = window.zaiqAPI;
  const [settings, setSettings] = useState<ZaiqSettings | null>(null);
  const [draft, setDraft] = useState<BaseDraft | null>(null);
  const [profiles, setProfiles] = useState<ZaiqProfile[]>([]);
  const [targets, setTargets] = useState<TargetsConfig | null>(null);
  const [autoState, setAutoState] = useState<AutoReactionState | null>(null);
  const [autoDraft, setAutoDraft] = useState<AutoDraft | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [autoReport, setAutoReport] = useState<HealthReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = api.autoReaction.onAction((message) => {
      if (!mounted) return;
      setNotice(`Авто-реакция: ${message}`);
      void api.autoReaction.state().then((state) => {
        if (mounted) setAutoState(state);
      });
    });
    const unsubscribeSettings = api.settings.onChange((next) => {
      if (!mounted) return;
      setSettings(next);
      setDraft((current) => (current === null ? toBaseDraft(next) : current));
    });

    void Promise.all([
      api.settings.get(),
      api.profiles.list(),
      api.autoReaction.state(),
      api.app.info(),
      api.targets.list(),
    ])
      .then(([nextSettings, nextProfiles, state, info, nextTargets]) => {
        if (!mounted) return;
        setSettings(nextSettings);
        setDraft(toBaseDraft(nextSettings));
        setProfiles(nextProfiles);
        setAutoState(state);
        setAutoDraft(toAutoDraft(state.settings));
        setAppInfo(info);
        setTargets(nextTargets);
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(errorMessage(loadError));
      });

    return () => {
      mounted = false;
      unsubscribe();
      unsubscribeSettings();
    };
  }, [api]);

  async function saveBase(): Promise<void> {
    if (draft === null || busy !== null) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const saved = await api.settings.save({
        presetId: draft.presetId,
        minimizeToTray: draft.minimizeToTray,
        closeToTray: draft.closeToTray,
        autoStart: draft.autoStart,
        autoStartEngine: draft.autoStartEngine,
        healthTimeoutMs: Math.min(30000, Math.max(1000, Math.round(draft.healthTimeoutSec * 1000))),
        dnsBypass: draft.dnsBypass,
        disabledCategories: draft.disabledCategories,
      });
      setSettings(saved);
      setDraft(toBaseDraft(saved));
      setNotice("Настройки сохранены");
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(null);
    }
  }

  async function applyAuto(): Promise<void> {
    if (autoDraft === null || busy !== null) return;
    setBusy("auto");
    setError(null);
    setNotice(null);
    try {
      const state = await api.autoReaction.configure({
        enabled: autoDraft.enabled,
        intervalMs: Math.min(15 * 60 * 1000, Math.max(5000, Math.round(autoDraft.intervalSec * 1000))),
        failureThreshold: Math.min(10, Math.max(1, Math.round(autoDraft.failureThreshold))),
        action: autoDraft.action,
        cooldownMs: Math.min(60 * 60 * 1000, Math.max(30000, Math.round(autoDraft.cooldownMin * 60000))),
      });
      setAutoState(state);
      setAutoDraft(toAutoDraft(state.settings));
      if (settings !== null) {
        setSettings({ ...settings, autoReaction: state.settings });
      }
      setNotice(
        state.settings.enabled
          ? "Авто-реакция включена и применена"
          : "Авто-реакция выключена",
      );
    } catch (applyError) {
      setError(errorMessage(applyError));
    } finally {
      setBusy(null);
    }
  }

  async function checkAutoNow(): Promise<void> {
    if (busy !== null) return;
    setBusy("check");
    setError(null);
    setNotice(null);
    try {
      const report = await api.autoReaction.checkNow();
      setAutoReport(report);
      setAutoState(await api.autoReaction.state());
      setNotice(
        report.failed === 0
          ? `Авто-реакция: все ${report.total} целей доступны`
          : `Авто-реакция: проблем ${report.failed} из ${report.total}`,
      );
    } catch (checkError) {
      setError(errorMessage(checkError));
    } finally {
      setBusy(null);
    }
  }

  async function createShortcut(): Promise<void> {
    if (busy !== null) return;
    setBusy("shortcut");
    setError(null);
    setNotice(null);
    try {
      const shortcut = await api.app.createShortcut();
      setNotice(
        shortcut.exists
          ? `Ярлык создан на рабочем столе: ${shortcut.path}`
          : "Ярлык не найден после создания",
      );
    } catch (shortcutError) {
      setError(errorMessage(shortcutError));
    } finally {
      setBusy(null);
    }
  }

  const dirty =
    settings !== null &&
    draft !== null &&
    (draft.presetId !== settings.presetId ||
      draft.minimizeToTray !== settings.minimizeToTray ||
      draft.closeToTray !== settings.closeToTray ||
      draft.autoStart !== settings.autoStart ||
      draft.autoStartEngine !== settings.autoStartEngine ||
      draft.healthTimeoutSec !== Math.round(settings.healthTimeoutMs / 1000) ||
      draft.dnsBypass !== settings.dnsBypass ||
      !sameStringSet(draft.disabledCategories, settings.disabledCategories));

  const autoDirty =
    autoState !== null &&
    autoDraft !== null &&
    (autoDraft.enabled !== autoState.settings.enabled ||
      autoDraft.intervalSec !== Math.round(autoState.settings.intervalMs / 1000) ||
      autoDraft.failureThreshold !== autoState.settings.failureThreshold ||
      autoDraft.action !== autoState.settings.action ||
      autoDraft.cooldownMin !== Math.round(autoState.settings.cooldownMs / 60000));

  const builtinProfiles = profiles.filter((profile) => profile.builtin);
  const customProfiles = profiles.filter((profile) => !profile.builtin);
  const categories = useMemo(() => categoriesFromTargets(targets?.targets), [targets]);
  const disabledLookup = useMemo(
    () => new Set(draft?.disabledCategories ?? []),
    [draft?.disabledCategories],
  );
  const enabledServicesCount = categories.filter((item) => !disabledLookup.has(item.id)).length;

  return (
    <div className="flex flex-col gap-5">
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-[15px] text-rose-200">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-3 rounded-xl border border-[#34d399]/30 bg-[#34d399]/10 px-4 py-3 text-[15px] text-[#b5ffd4]">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#34d399]" aria-hidden />
          <span>{notice}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#11161F] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Settings2 className="size-4 text-[#34d399]" aria-hidden />
          <div>
            <p className="text-[15px] font-medium text-slate-100">Настройки приложения</p>
            <p className="text-[12px] text-slate-500">
              {dirty ? "Есть несохранённые изменения" : "Все изменения сохранены"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void saveBase()}
          disabled={busy !== null || !dirty}
          className="inline-flex items-center gap-2 rounded-lg bg-[#34d399] px-4 py-2 text-[13px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-40"
        >
          {busy === "save" ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
          ) : (
            <Save className="size-3.5" aria-hidden />
          )}
          Сохранить
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Поведение окна" subtitle="Трей, закрытие и автозапуск">
          {draft === null ? (
            <p className="text-[15px] text-slate-500">Загрузка…</p>
          ) : (
            <div>
              <ToggleRow
                label="Сворачивать в трей"
                description="Кнопка сворачивания прячет окно в системный трей."
                checked={draft.minimizeToTray}
                onChange={(value) =>
                  setDraft((current) => (current ? { ...current, minimizeToTray: value } : current))
                }
              />
              <ToggleRow
                label="Закрывать в трей"
                description="Крестик в заголовке скрывает окно, не завершая работу Zaiq."
                checked={draft.closeToTray}
                onChange={(value) =>
                  setDraft((current) => (current ? { ...current, closeToTray: value } : current))
                }
              />
              <ToggleRow
                label="Автозапуск при входе в Windows"
                description="Zaiq будет запускаться автоматически после входа в систему."
                checked={draft.autoStart}
                onChange={(value) =>
                  setDraft((current) => (current ? { ...current, autoStart: value } : current))
                }
              />
              <ToggleRow
                label="Запускать профиль при старте Zaiq"
                description="Сразу после открытия приложения выбранный профиль маршрутизации будет включён."
                checked={draft.autoStartEngine}
                onChange={(value) =>
                  setDraft((current) => (current ? { ...current, autoStartEngine: value } : current))
                }
              />
              <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-relaxed text-slate-500">
                <Power className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Если окно скрыто, приложение остаётся в трее и продолжает управлять профилем.
              </p>
            </div>
          )}
        </Card>

        <Card title="Движок и таймауты" subtitle="Профиль по умолчанию и проверка сети">
          {draft === null ? (
            <p className="text-[15px] text-slate-500">Загрузка…</p>
          ) : (
            <div className="space-y-4">
              <label className="block">
                <span className="mb-1.5 flex items-center gap-1.5 text-[12px] uppercase tracking-wide text-slate-500">
                  <Cpu className="size-3.5" aria-hidden />
                  Движок по умолчанию
                </span>
                <select
                  value={draft.presetId}
                  onChange={(event) =>
                    setDraft((current) =>
                      current ? { ...current, presetId: event.target.value } : current,
                    )
                  }
                  className={inputClass}
                >
                  {builtinProfiles.length > 0 && (
                    <optgroup label="Встроенные шаблоны">
                      {builtinProfiles.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {customProfiles.length > 0 && (
                    <optgroup label="Мои профили">
                      {customProfiles.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 flex items-center gap-1.5 text-[12px] uppercase tracking-wide text-slate-500">
                  <Timer className="size-3.5" aria-hidden />
                  Таймаут проверки целей, сек
                </span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={draft.healthTimeoutSec}
                  onChange={(event) =>
                    setDraft((current) =>
                      current
                        ? { ...current, healthTimeoutSec: Number(event.target.value) || 1 }
                        : current,
                    )
                  }
                  className={inputClass}
                />
                <span className="mt-1 block text-[12px] text-slate-500">
                  Применяется к проверке целей и тесту «что отвалилось».
                </span>
              </label>

              <ToggleRow
                label="Обходить DNS-подмену через DoH"
                description="Пока движок запущен, для доменов из config/dns-bypass.json (Instagram, Facebook, Telegram, TikTok, Steam, Twitch, Epic, Riot, мессенджеры, соцсети и рабочие сервисы) в hosts временно подставляются рабочие IP. При остановке движка записи удаляются."
                checked={draft.dnsBypass}
                onChange={(value) =>
                  setDraft((current) => (current ? { ...current, dnsBypass: value } : current))
                }
              />

              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3 text-[12px] leading-relaxed text-slate-500">
                Выбранный профиль запускается с Главной и из трея. Смена профиля не перезапускает
                текущий процесс до следующего включения.
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card
        title="Сервисы на главной"
        subtitle="Какие плитки показывать и проверять"
        actions={
          draft === null ? undefined : (
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[12px] text-slate-300">
              Включено {enabledServicesCount} из {categories.length}
            </span>
          )
        }
      >
        {draft === null ? (
          <p className="text-[15px] text-slate-500">Загрузка…</p>
        ) : (
          <div className="space-y-3">
            <ServiceVisibilityGrid
              categories={categories}
              disabled={draft.disabledCategories}
              onChange={(next) =>
                setDraft((current) => (current ? { ...current, disabledCategories: next } : current))
              }
              busy={busy !== null}
              columns="three"
            />
            <p className="text-[12px] leading-relaxed text-slate-500">
              Выключенные сервисы не показываются на главной и не проверяются в диагностике, истории и
              авто-реакции. Их домены исключаются из активных списков движка и DNS-обхода — трафик
              идёт напрямую, мимо Zaiq; при запущенном движке он перезапустится. Нажмите «Сохранить»
              вверху, чтобы применить изменения.
            </p>
          </div>
        )}
      </Card>

      <Card
        title="Авто-реакция"
        subtitle="Опционально: следить за сетью и реагировать на падения"
        actions={
          <span
            className={`rounded-full border px-2.5 py-1 text-[12px] ${
              autoState?.running
                ? "border-[#34d399]/30 bg-[#34d399]/10 text-[#34d399]"
                : "border-white/10 bg-white/[0.03] text-slate-400"
            }`}
          >
            {autoState?.running ? "активна" : "выключена"}
          </span>
        }
      >
        {autoDraft === null || autoState === null ? (
          <p className="text-[15px] text-slate-500">Загрузка…</p>
        ) : (
          <div className="space-y-4">
            <ToggleRow
              label="Включить авто-реакцию"
              description="Периодически проверяет доступность целей и выполняет выбранное действие при сбоях."
              checked={autoDraft.enabled}
              onChange={(value) =>
                setAutoDraft((current) => (current ? { ...current, enabled: value } : current))
              }
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                  Интервал проверки, сек
                </span>
                <input
                  type="number"
                  min={5}
                  max={900}
                  value={autoDraft.intervalSec}
                  onChange={(event) =>
                    setAutoDraft((current) =>
                      current ? { ...current, intervalSec: Number(event.target.value) || 5 } : current,
                    )
                  }
                  className={inputClass}
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                  Порог неудач подряд
                </span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={autoDraft.failureThreshold}
                  onChange={(event) =>
                    setAutoDraft((current) =>
                      current
                        ? { ...current, failureThreshold: Number(event.target.value) || 1 }
                        : current,
                    )
                  }
                  className={inputClass}
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                  Действие
                </span>
                <select
                  value={autoDraft.action}
                  onChange={(event) =>
                    setAutoDraft((current) =>
                      current
                        ? { ...current, action: event.target.value as AutoReactionAction }
                        : current,
                    )
                  }
                  className={inputClass}
                >
                  <option value="notify">Только уведомление</option>
                  <option value="restart">Перезапустить профиль</option>
                  <option value="restart-and-notify">Перезапуск и уведомление</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                  Пауза между реакциями, мин
                </span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={autoDraft.cooldownMin}
                  onChange={(event) =>
                    setAutoDraft((current) =>
                      current ? { ...current, cooldownMin: Number(event.target.value) || 1 } : current,
                    )
                  }
                  className={inputClass}
                />
              </label>
            </div>

            <div className="grid gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-[12px] text-slate-400 sm:grid-cols-2">
              <p>
                Последняя проверка:{" "}
                <span className="text-slate-300">{formatDate(autoState.lastCheckAt ?? "")}</span>
              </p>
              <p>
                Неудач подряд:{" "}
                <span className="text-slate-300">{autoState.consecutiveFailures}</span>
              </p>
              <p className="sm:col-span-2">
                Последнее действие:{" "}
                <span className="text-slate-300">
                  {autoState.lastActionAt === null
                    ? "не выполнялось"
                    : `${formatDate(autoState.lastActionAt)}${autoState.lastAction ? ` — ${autoState.lastAction}` : ""}`}
                </span>
              </p>
            </div>

            {autoReport && (
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-slate-300">
                  <Activity className="size-3.5" aria-hidden />
                  Проверено: {autoReport.total}
                </span>
                <span className="rounded-full border border-[#34d399]/30 bg-[#34d399]/10 px-2.5 py-1 text-[#34d399]">
                  Доступно: {autoReport.passed}
                </span>
                <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-rose-200">
                  Проблем: {autoReport.failed}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-3">
              <button
                type="button"
                onClick={() => void applyAuto()}
                disabled={busy !== null || !autoDirty}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#34d399] px-3 py-2 text-[13px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-40"
              >
                {busy === "auto" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Save className="size-3.5" aria-hidden />
                )}
                Применить авто-реакцию
              </button>
              <button
                type="button"
                onClick={() => void checkAutoNow()}
                disabled={busy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-[13px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-60"
              >
                {busy === "check" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Play className="size-3.5" aria-hidden />
                )}
                Проверить сейчас
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Быстрый доступ" subtitle="Ярлык на рабочем столе и аварийная горячая клавиша">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5 text-[12px] leading-relaxed text-slate-500">
            <p>
              Ярлык <span className="text-slate-300">Zaiq</span> создаётся на рабочем столе с
              фирменной иконкой. Если ярлык уже существует, он будет обновлён.
            </p>
            <p>
              {appInfo?.emergencyHotkey && appInfo.emergencyHotkey !== "не зарегистрирована" ? (
                <>
                  <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                    {appInfo.emergencyHotkey}
                  </span>{" "}
                  — мгновенная остановка сетевого движка из любого приложения.
                </>
              ) : (
                "Аварийная горячая клавиша недоступна: сочетания заняты другими приложениями. Используйте кнопку остановки или меню трея."
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void createShortcut()}
            disabled={busy !== null}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3.5 py-2 text-[13px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-50"
          >
            {busy === "shortcut" ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Link2 className="size-3.5" aria-hidden />
            )}
            Создать ярлык
          </button>
        </div>
      </Card>
    </div>
  );
}
