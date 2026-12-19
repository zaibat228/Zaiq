import { useEffect, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Copy,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Trophy,
  XCircle,
} from "lucide-react";
import { Card } from "../components/Card";
import { formatBytes, formatDate } from "../lib/format";
import type {
  PresetsConfig,
  ProfilePatch,
  SnapshotMeta,
  StrategyTestProgress,
  StrategyTestReport,
  StrategyTestResult,
  ZaiqProfile,
  ZaiqSettings,
} from "../types/zaiq";

interface ProfileDraft {
  name: string;
  description: string;
  basePresetId: string;
  enabledProfiles: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sortedResults(results: StrategyTestResult[]): StrategyTestResult[] {
  return [...results].sort((a, b) => b.score - a.score || a.durationMs - b.durationMs);
}

export function ProfilesPage() {
  const api = window.zaiqAPI;
  const [profiles, setProfiles] = useState<ZaiqProfile[]>([]);
  const [presets, setPresets] = useState<PresetsConfig | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [settings, setSettings] = useState<ZaiqSettings | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [cloneName, setCloneName] = useState<string | null>(null);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testRunning, setTestRunning] = useState(false);
  const [testProgress, setTestProgress] = useState<StrategyTestProgress | null>(null);
  const [testRows, setTestRows] = useState<StrategyTestProgress[]>([]);
  const [testReport, setTestReport] = useState<StrategyTestReport | null>(null);

  async function reloadProfiles(preferredId?: string): Promise<void> {
    const next = await api.profiles.list();
    setProfiles(next);
    const targetId =
      preferredId ??
      selectedId ??
      settings?.presetId ??
      next[0]?.id ??
      null;
    setSelectedId(targetId);
    const profile = next.find((item) => item.id === targetId) ?? next[0] ?? null;
    if (profile) selectProfile(profile);
    else setDraft(null);
  }

  useEffect(() => {
    let mounted = true;
    const unsubscribe = api.profiles.onTestProgress((next) => {
      if (!mounted) return;
      setTestProgress(next);
      setTestRows((rows) => {
        const index = rows.findIndex((row) => row.profileId === next.profileId);
        if (index === -1) return [...rows, next];
        const copy = [...rows];
        copy[index] = next;
        return copy;
      });
    });
    const unsubscribeFinished = api.profiles.onTestFinished((report) => {
      if (!mounted) return;
      setTestReport(report);
      setTestRunning(false);
      setTestProgress(null);
      setBusy(null);
      setNotice(
        report.cancelled
          ? "Автоподбор отменён, исходное состояние восстановлено"
          : `Автоподбор завершён: ${report.results.length} профилей`,
      );
    });

    void Promise.all([
      api.profiles.list(),
      api.presets.list(),
      api.snapshots.list(),
      api.settings.get(),
      api.profiles.lastTest(),
      api.profiles.isTesting(),
    ])
      .then(([nextProfiles, nextPresets, nextSnapshots, nextSettings, lastTest, running]) => {
        if (!mounted) return;
        setProfiles(nextProfiles);
        setPresets(nextPresets);
        setSnapshots(nextSnapshots);
        setSettings(nextSettings);
        if (lastTest !== null) setTestReport(lastTest);
        if (running) {
          setTestRunning(true);
          setBusy("test");
        }
        const selected =
          nextProfiles.find((profile) => profile.id === nextSettings.presetId) ??
          nextProfiles[0] ??
          null;
        if (selected) selectProfile(selected);
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(errorMessage(loadError));
      });

    return () => {
      mounted = false;
      unsubscribe();
      unsubscribeFinished();
    };
  }, [api]);

  function selectProfile(profile: ZaiqProfile): void {
    setSelectedId(profile.id);
    setDraft(
      profile.builtin
        ? null
        : {
            name: profile.name,
            description: profile.description,
            basePresetId: profile.basePresetId,
            enabledProfiles: [...profile.enabledProfiles],
          },
    );
    setCloneName(null);
  }

  async function cloneSelected(): Promise<void> {
    if (!selectedId || cloneName === null || busy !== null) return;
    setBusy("clone");
    setError(null);
    setNotice(null);
    try {
      const created = await api.profiles.clone(selectedId, cloneName);
      await reloadProfiles(created.id);
      setNotice(`Создан профиль «${created.name}»`);
    } catch (cloneError) {
      setError(errorMessage(cloneError));
    } finally {
      setBusy(null);
    }
  }

  async function saveDraft(): Promise<void> {
    if (!selectedId || !draft || busy !== null) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    const patch: ProfilePatch = {
      name: draft.name,
      description: draft.description,
      basePresetId: draft.basePresetId,
      enabledProfiles: draft.enabledProfiles,
    };
    try {
      const updated = await api.profiles.update(selectedId, patch);
      await reloadProfiles(updated.id);
      setNotice("Профиль сохранён");
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(null);
    }
  }

  async function removeSelected(): Promise<void> {
    if (!selectedId || busy !== null) return;
    if (!window.confirm("Удалить выбранный профиль?")) return;
    setBusy("remove");
    setError(null);
    setNotice(null);
    try {
      await api.profiles.remove(selectedId);
      await reloadProfiles();
      setNotice("Профиль удалён");
    } catch (removeError) {
      setError(errorMessage(removeError));
    } finally {
      setBusy(null);
    }
  }

  async function startTest(): Promise<void> {
    if (busy !== null) return;
    setBusy("test");
    setTestRunning(true);
    setTestRows([]);
    setTestProgress(null);
    setError(null);
    setNotice(null);
    try {
      const report = await api.profiles.test(
        profiles.map((profile) => profile.id),
        { timeoutMs: 1500, settleMs: 300 },
      );
      setTestReport(report);
      setNotice(
        report.cancelled
          ? "Автоподбор отменён, исходное состояние восстановлено"
          : `Автоподбор завершён: ${report.results.length} профилей`,
      );
    } catch (testError) {
      setError(errorMessage(testError));
    } finally {
      setBusy(null);
      setTestRunning(false);
      setTestProgress(null);
    }
  }

  async function cancelTest(): Promise<void> {
    try {
      await api.profiles.cancelTest();
    } catch (cancelError) {
      setError(errorMessage(cancelError));
    }
  }

  async function createSnapshot(): Promise<void> {
    if (busy !== null) return;
    setBusy("snapshot");
    setError(null);
    setNotice(null);
    try {
      const snapshot = await api.snapshots.create(snapshotLabel.trim() || undefined);
      setSnapshotLabel("");
      setSnapshots(await api.snapshots.list());
      setNotice(`Создан снапшот «${snapshot.label}»`);
    } catch (snapshotError) {
      setError(errorMessage(snapshotError));
    } finally {
      setBusy(null);
    }
  }

  async function applySnapshot(id: string): Promise<void> {
    if (busy !== null || !window.confirm("Откатить файлы к этому снапшоту?")) return;
    setBusy(`apply-${id}`);
    setError(null);
    setNotice(null);
    try {
      const result = await api.snapshots.apply(id);
      setNotice(
        `Восстановлено файлов: ${result.restored.length}${
          result.missing.length > 0 ? `, пропущено: ${result.missing.length}` : ""
        }`,
      );
      setSnapshots(await api.snapshots.list());
      await reloadProfiles();
      setPresets(await api.presets.list());
    } catch (applyError) {
      setError(errorMessage(applyError));
    } finally {
      setBusy(null);
    }
  }

  async function removeSnapshot(id: string): Promise<void> {
    if (busy !== null || !window.confirm("Удалить снапшот?")) return;
    setBusy(`remove-${id}`);
    setError(null);
    try {
      await api.snapshots.remove(id);
      setSnapshots(await api.snapshots.list());
    } catch (snapshotError) {
      setError(errorMessage(snapshotError));
    } finally {
      setBusy(null);
    }
  }

  function patchDraft(patch: Partial<ProfileDraft>): void {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function changeBasePreset(presetId: string): void {
    const preset = presets?.presets.find((item) => item.id === presetId);
    patchDraft({
      basePresetId: presetId,
      enabledProfiles: preset ? preset.profiles.map((profile) => profile.name) : [],
    });
  }

  function toggleStrategy(name: string): void {
    if (!draft) return;
    const enabled = draft.enabledProfiles.includes(name)
      ? draft.enabledProfiles.filter((item) => item !== name)
      : [...draft.enabledProfiles, name];
    patchDraft({ enabledProfiles: enabled });
  }

  const selected = profiles.find((profile) => profile.id === selectedId) ?? null;
  const activePreset = presets?.presets.find((preset) => preset.id === draft?.basePresetId) ?? null;
  const builtinProfiles = profiles.filter((profile) => profile.builtin);
  const customProfiles = profiles.filter((profile) => !profile.builtin);
  const isActiveProfile = selected !== null && settings?.presetId === selected.id;
  const completedResults = testReport ? sortedResults(testReport.results) : [];
  const bestScore = completedResults[0]?.score ?? 0;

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

      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card title="Профили" subtitle={`${builtinProfiles.length} встроенных · ${customProfiles.length} моих`}>
          <div className="max-h-[460px] space-y-4 overflow-y-auto pr-1">
            <ProfileGroup
              title="Встроенные"
              profiles={builtinProfiles}
              selectedId={selectedId}
              activeId={settings?.presetId ?? null}
              onSelect={selectProfile}
            />
            {customProfiles.length > 0 && (
              <ProfileGroup
                title="Мои профили"
                profiles={customProfiles}
                selectedId={selectedId}
                activeId={settings?.presetId ?? null}
                onSelect={selectProfile}
              />
            )}
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          {selected === null ? (
            <Card title="Профиль">
              <p className="py-8 text-center text-[15px] text-slate-500">Выберите профиль слева.</p>
            </Card>
          ) : selected.builtin ? (
            <Card
              title={selected.name}
              subtitle="Встроенный шаблон маршрутизации"
              actions={
                <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[12px] text-slate-400">
                  только чтение
                </span>
              }
            >
              <p className="text-[15px] text-slate-400">{selected.description}</p>
              <div className="mt-4">
                <p className="mb-2 text-[12px] uppercase tracking-wide text-slate-500">
                  Стратегии ({selected.enabledProfiles.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selected.enabledProfiles.map((name) => (
                    <span
                      key={name}
                      className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[12px] text-slate-300"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-white/5 bg-white/[0.02] p-4">
                {cloneName === null ? (
                  <button
                    type="button"
                    onClick={() => setCloneName(`${selected.name} — копия`)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#34d399]/30 bg-[#34d399]/10 px-3 py-2 text-[13px] font-medium text-[#34d399] transition hover:bg-[#34d399]/15"
                  >
                    <Copy className="size-3.5" aria-hidden />
                    Клонировать и редактировать
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={cloneName}
                      onChange={(event) => setCloneName(event.target.value)}
                      className="min-w-56 flex-1 rounded-lg border border-white/10 bg-[#0b0f15] px-3 py-2 text-[15px] text-slate-200 outline-none focus:border-[#34d399]/40"
                      placeholder="Название нового профиля"
                    />
                    <button
                      type="button"
                      onClick={() => void cloneSelected()}
                      disabled={busy !== null || cloneName.trim().length === 0}
                      className="rounded-lg bg-[#34d399] px-3 py-2 text-[13px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-60"
                    >
                      Создать копию
                    </button>
                    <button
                      type="button"
                      onClick={() => setCloneName(null)}
                      className="rounded-lg border border-white/10 px-3 py-2 text-[13px] text-slate-300 transition hover:bg-white/5"
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>
            </Card>
          ) : (
            <Card
              title="Мой профиль"
              subtitle="Название, базовый шаблон и набор стратегий"
              actions={
                isActiveProfile ? (
                  <span className="rounded-full border border-[#34d399]/30 bg-[#34d399]/10 px-2.5 py-1 text-[12px] text-[#34d399]">
                    выбран для запуска
                  </span>
                ) : undefined
              }
            >
              {draft === null ? (
                <p className="text-[15px] text-slate-500">Загрузка…</p>
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                        Название
                      </span>
                      <input
                        value={draft.name}
                        onChange={(event) => patchDraft({ name: event.target.value })}
                        className="w-full rounded-lg border border-white/10 bg-[#0b0f15] px-3 py-2 text-[15px] text-slate-200 outline-none focus:border-[#34d399]/40"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                        Базовый шаблон
                      </span>
                      <select
                        value={draft.basePresetId}
                        onChange={(event) => changeBasePreset(event.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#0b0f15] px-3 py-2 text-[15px] text-slate-200 outline-none focus:border-[#34d399]/40"
                      >
                        {presets?.presets.map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block">
                    <span className="mb-1.5 block text-[12px] uppercase tracking-wide text-slate-500">
                      Описание
                    </span>
                    <input
                      value={draft.description}
                      onChange={(event) => patchDraft({ description: event.target.value })}
                      className="w-full rounded-lg border border-white/10 bg-[#0b0f15] px-3 py-2 text-[15px] text-slate-200 outline-none focus:border-[#34d399]/40"
                    />
                  </label>

                  <div>
                    <p className="mb-2 text-[12px] uppercase tracking-wide text-slate-500">
                      Стратегии ({draft.enabledProfiles.length})
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {activePreset?.profiles.map((profile) => {
                        const enabled = draft.enabledProfiles.includes(profile.name);
                        return (
                          <label
                            key={profile.name}
                            className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-[13px] transition ${
                              enabled
                                ? "border-[#34d399]/30 bg-[#34d399]/5 text-slate-200"
                                : "border-white/10 bg-white/[0.02] text-slate-400"
                            }`}
                          >
                            <span>{profile.name}</span>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleStrategy(profile.name)}
                              className="size-3.5 accent-[#34d399]"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-white/5 pt-4">
                    <button
                      type="button"
                      onClick={() => void saveDraft()}
                      disabled={busy !== null}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#34d399] px-4 py-2 text-[13px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-60"
                    >
                      {busy === "save" ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      Сохранить
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeSelected()}
                      disabled={busy !== null || isActiveProfile}
                      className="inline-flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-4 py-2 text-[13px] font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                      title={isActiveProfile ? "Сначала выберите другой профиль для запуска" : undefined}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      Удалить
                    </button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>

      <Card
        title="Автоподбор стратегий"
        subtitle="Быстрый двухэтапный запуск профилей с проверкой ключевых целей"
        actions={
          testRunning ? (
            <button
              type="button"
              onClick={() => void cancelTest()}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[13px] font-medium text-rose-200 transition hover:bg-rose-500/20"
            >
              <Square className="size-3" aria-hidden />
              Остановить
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startTest()}
              disabled={busy !== null || profiles.length === 0}
              className="inline-flex items-center gap-2 rounded-lg border border-[#34d399]/30 bg-[#34d399]/10 px-3 py-1.5 text-[13px] font-medium text-[#34d399] transition hover:bg-[#34d399]/15 disabled:opacity-60"
            >
              {busy === "test" || testRunning ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : testReport !== null ? (
                <RotateCcw className="size-3.5" aria-hidden />
              ) : (
                <Play className="size-3.5" aria-hidden />
              )}
              {testReport !== null || testRunning ? "Обновить" : "Запустить тест"}
            </button>
          )
        }
      >
        {testRunning ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[13px] text-slate-400">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin text-[#34d399]" aria-hidden />
                {testProgress ? testProgress.profileName : "Подготовка автоподбора…"}
              </span>
              {testProgress !== null && (
                <span>
                  {testProgress.index + 1} / {testProgress.totalProfiles}
                </span>
              )}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-[#34d399] transition-all"
                style={{
                  width: `${
                    testProgress
                      ? Math.round(
                          ((testProgress.index + 1) /
                            Math.max(1, testProgress.totalProfiles)) *
                            100,
                        )
                      : 4
                  }%`,
                }}
              />
            </div>
            <p className="text-[12px] text-slate-500">
              Процесс будет остановлен, а исходный профиль восстановлен после завершения.
            </p>
          </div>
        ) : completedResults.length > 0 ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#34d399]/30 bg-[#34d399]/10 px-2.5 py-1 text-[#34d399]">
                <Trophy className="size-3.5" aria-hidden />
                Лучший результат: {completedResults[0]?.profileName} — {bestScore}%
              </span>
              {testReport?.cancelled && (
                <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-amber-200">
                  тест отменён
                </span>
              )}
              {testReport !== null && (
                <span className="text-[12px] text-slate-500">
                  Обновлено: {formatDate(testReport.finishedAt)}
                </span>
              )}
            </div>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-white/5">
              <table className="w-full text-left text-[13px]">
                <thead className="sticky top-0 bg-[#0e131b] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Профиль</th>
                    <th className="px-3 py-2 font-medium">Успешно</th>
                    <th className="px-3 py-2 font-medium">Ошибки</th>
                    <th className="px-3 py-2 font-medium">Время</th>
                    <th className="px-3 py-2 font-medium">Результат</th>
                  </tr>
                </thead>
                <tbody>
                  {completedResults.map((result, index) => (
                    <tr
                      key={result.profileId}
                      className={`border-t border-white/5 ${
                        index === 0 && result.score > 0 ? "bg-[#34d399]/5" : ""
                      }`}
                    >
                      <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                      <td className="px-3 py-2 text-slate-200">{result.profileName}</td>
                      <td className="px-3 py-2 text-slate-300">{result.passed}</td>
                      <td className="px-3 py-2 text-slate-300">{result.failed}</td>
                      <td className="px-3 py-2 text-slate-400">
                        {(result.durationMs / 1000).toFixed(1)} с
                      </td>
                      <td className="px-3 py-2">
                        {result.error ? (
                          <span className="text-rose-300" title={result.error}>
                            ошибка
                          </span>
                        ) : (
                          <ResultBar score={result.score} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : testRows.length > 0 ? (
          <p className="text-[13px] text-slate-500">Ожидание результатов…</p>
        ) : (
          <p className="text-[13px] text-slate-500">
            Тест по очереди запускает все профили и проверяет Discord, YouTube, Instagram, Telegram, Steam, Twitch, Epic Games, Riot Games, игровые платформы, мессенджеры, соцсети, рабочие сервисы, Google, Cloudflare и TikTok.
            Это может занять несколько минут и временно прервёт текущее подключение.
          </p>
        )}
      </Card>

      <Card
        title="Снапшоты"
        subtitle="Резервные копии конфигурации и списков"
        actions={
          <div className="flex items-center gap-2">
            <input
              value={snapshotLabel}
              onChange={(event) => setSnapshotLabel(event.target.value)}
              placeholder="Название снапшота"
              className="w-44 rounded-lg border border-white/10 bg-[#0b0f15] px-3 py-1.5 text-[13px] text-slate-200 outline-none focus:border-[#34d399]/40"
            />
            <button
              type="button"
              onClick={() => void createSnapshot()}
              disabled={busy !== null}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[13px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-60"
            >
              <Camera className="size-3.5" aria-hidden />
              Создать
            </button>
          </div>
        }
      >
        {snapshots.length === 0 ? (
          <p className="text-[13px] text-slate-500">
            Снапшотов пока нет. Создайте копию перед экспериментами со стратегиями.
          </p>
        ) : (
          <ul className="divide-y divide-white/5">
            {snapshots.map((snapshot) => (
              <li key={snapshot.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] text-slate-200">{snapshot.label}</p>
                  <p className="text-[12px] text-slate-500">
                    {formatDate(snapshot.createdAt)} · {snapshot.files.length} файлов ·{" "}
                    {formatBytes(snapshot.totalBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void applySnapshot(snapshot.id)}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[12px] text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  Откатить
                </button>
                <button
                  type="button"
                  onClick={() => void removeSnapshot(snapshot.id)}
                  disabled={busy !== null}
                  aria-label="Удалить снапшот"
                  className="rounded-lg border border-white/10 px-2 py-1.5 text-slate-400 transition hover:border-rose-400/40 hover:text-rose-300 disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function ProfileGroup({
  title,
  profiles,
  selectedId,
  activeId,
  onSelect,
}: {
  title: string;
  profiles: ZaiqProfile[];
  selectedId: string | null;
  activeId: string | null;
  onSelect: (profile: ZaiqProfile) => void;
}) {
  if (profiles.length === 0) return null;
  return (
    <div>
      <p className="mb-1.5 px-1 text-[11px] uppercase tracking-[0.16em] text-slate-600">{title}</p>
      <div className="space-y-1">
        {profiles.map((profile) => {
          const selected = profile.id === selectedId;
          return (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelect(profile)}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition ${
                selected
                  ? "bg-[#34d399]/10 text-[#b5ffd4]"
                  : "text-slate-300 hover:bg-white/[0.04]"
              }`}
            >
              <Layers
                className={`size-3.5 shrink-0 ${selected ? "text-[#34d399]" : "text-slate-500"}`}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{profile.name}</span>
              {activeId === profile.id && (
                <span className="size-1.5 rounded-full bg-[#34d399]" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ResultBar({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/5">
        <div
          className={`h-full rounded-full ${score >= 75 ? "bg-[#34d399]" : score >= 40 ? "bg-amber-400" : "bg-rose-400"}`}
          style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
        />
      </div>
      <span className="w-9 text-right text-slate-300">{score}%</span>
    </div>
  );
}
