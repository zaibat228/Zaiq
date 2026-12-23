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

const FIELD_LABEL =
  "mb-1.5 block font-mono text-[10px] font-bold tracking-[0.12em] text-muted uppercase";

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
        <div className="brutal-panel flex items-start gap-3 border-danger bg-danger-soft px-4 py-3 text-[13.5px] text-danger">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="brutal-panel flex items-start gap-3 border-accent bg-accent-soft px-4 py-3 text-[13.5px] text-soft">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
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
              <p className="py-8 text-center text-[14px] text-muted">Выберите профиль слева.</p>
            </Card>
          ) : selected.builtin ? (
            <Card
              title={selected.name}
              subtitle="Встроенный шаблон маршрутизации"
              actions={<span className="brutal-badge">только чтение</span>}
            >
              <p className="text-[14px] leading-relaxed text-soft">{selected.description}</p>
              <div className="mt-4">
                <p className="mb-2 font-mono text-[10px] font-bold tracking-[0.12em] text-muted uppercase">
                  Стратегии ({selected.enabledProfiles.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selected.enabledProfiles.map((name) => (
                    <span
                      key={name}
                      className="rounded-[3px] border-[1.5px] border-line bg-surface2 px-2 py-1 font-mono text-[11px] font-semibold text-soft"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="brutal-inset mt-5 p-4">
                {cloneName === null ? (
                  <button
                    type="button"
                    onClick={() => setCloneName(`${selected.name} — копия`)}
                    className="btn-brutal h-9 px-3 text-[13px]"
                  >
                    <Copy className="size-3.5 text-accent" aria-hidden />
                    Клонировать и редактировать
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={cloneName}
                      onChange={(event) => setCloneName(event.target.value)}
                      className="brutal-input min-w-56 flex-1 px-3 py-2 text-[14px]"
                      placeholder="Название нового профиля"
                    />
                    <button
                      type="button"
                      onClick={() => void cloneSelected()}
                      disabled={busy !== null || cloneName.trim().length === 0}
                      className="btn-brutal btn-accent h-9 px-3 text-[13px]"
                    >
                      Создать копию
                    </button>
                    <button
                      type="button"
                      onClick={() => setCloneName(null)}
                      className="btn-brutal btn-ghost h-9 px-3 text-[13px]"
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
                  <span className="brutal-badge brutal-badge-accent">выбран для запуска</span>
                ) : undefined
              }
            >
              {draft === null ? (
                <p className="text-[14px] text-muted">Загрузка…</p>
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className={FIELD_LABEL}>Название</span>
                      <input
                        value={draft.name}
                        onChange={(event) => patchDraft({ name: event.target.value })}
                        className="w-full px-3 py-2 text-[14px]"
                      />
                    </label>
                    <label className="block">
                      <span className={FIELD_LABEL}>Базовый шаблон</span>
                      <select
                        value={draft.basePresetId}
                        onChange={(event) => changeBasePreset(event.target.value)}
                        className="w-full px-3 py-2 text-[14px]"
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
                    <span className={FIELD_LABEL}>Описание</span>
                    <input
                      value={draft.description}
                      onChange={(event) => patchDraft({ description: event.target.value })}
                      className="w-full px-3 py-2 text-[14px]"
                    />
                  </label>

                  <div>
                    <p className={FIELD_LABEL}>Стратегии ({draft.enabledProfiles.length})</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {activePreset?.profiles.map((profile) => {
                        const enabled = draft.enabledProfiles.includes(profile.name);
                        return (
                          <label
                            key={profile.name}
                            className={`flex cursor-pointer items-center justify-between rounded-[3px] border-[1.5px] px-3 py-2 text-[13px] transition-colors ${
                              enabled
                                ? "border-accent bg-accent-soft text-ink"
                                : "border-line bg-bg-deep text-muted"
                            }`}
                          >
                            <span className="font-medium">{profile.name}</span>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleStrategy(profile.name)}
                              className="size-3.5"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t-[1.5px] border-line pt-4">
                    <button
                      type="button"
                      onClick={() => void saveDraft()}
                      disabled={busy !== null}
                      className="btn-brutal btn-accent h-9 px-4 text-[13px]"
                    >
                      {busy === "save" ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      Сохранить
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeSelected()}
                      disabled={busy !== null || isActiveProfile}
                      className="btn-brutal btn-danger h-9 px-4 text-[13px]"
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
              className="btn-brutal btn-danger h-8 px-3 text-[12.5px]"
            >
              <Square className="size-3" aria-hidden />
              Остановить
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startTest()}
              disabled={busy !== null || profiles.length === 0}
              className="btn-brutal btn-accent h-8 px-3 text-[12.5px]"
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
            <div className="flex items-center justify-between text-[13px] text-soft">
              <span className="inline-flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
                {testProgress ? testProgress.profileName : "Подготовка автоподбора…"}
              </span>
              {testProgress !== null && (
                <span className="font-mono font-bold text-ink tabular-nums">
                  {testProgress.index + 1} / {testProgress.totalProfiles}
                </span>
              )}
            </div>
            <div className="brutal-inset h-2.5 overflow-hidden p-0">
              <div
                className="h-full bg-accent transition-all"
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
            <p className="text-[12px] text-muted">
              Процесс будет остановлен, а исходный профиль восстановлен после завершения.
            </p>
          </div>
        ) : completedResults.length > 0 ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="brutal-badge brutal-badge-accent">
                <Trophy className="size-3.5" aria-hidden />
                Лучший результат: {completedResults[0]?.profileName} — {bestScore}%
              </span>
              {testReport?.cancelled && <span className="brutal-badge brutal-badge-warn">тест отменён</span>}
              {testReport !== null && (
                <span className="font-mono text-[11px] text-muted">
                  Обновлено: {formatDate(testReport.finishedAt)}
                </span>
              )}
            </div>
            <div className="brutal-inset max-h-72 overflow-y-auto">
              <table className="brutal-table text-[13px]">
                <thead className="sticky top-0 z-10 bg-surface2 text-muted">
                  <tr>
                    <th>#</th>
                    <th>Профиль</th>
                    <th>Успешно</th>
                    <th>Ошибки</th>
                    <th>Время</th>
                    <th>Результат</th>
                  </tr>
                </thead>
                <tbody>
                  {completedResults.map((result, index) => (
                    <tr
                      key={result.profileId}
                      className={index === 0 && result.score > 0 ? "bg-accent-soft" : ""}
                    >
                      <td className="px-3 py-2 font-mono text-muted">{index + 1}</td>
                      <td className="px-3 py-2 font-semibold text-ink">{result.profileName}</td>
                      <td className="px-3 py-2 font-mono text-soft">{result.passed}</td>
                      <td className="px-3 py-2 font-mono text-soft">{result.failed}</td>
                      <td className="px-3 py-2 font-mono text-muted">
                        {(result.durationMs / 1000).toFixed(1)} с
                      </td>
                      <td className="px-3 py-2">
                        {result.error ? (
                          <span className="text-danger" title={result.error}>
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
          <p className="text-[13px] text-muted">Ожидание результатов…</p>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted">
            Тест по очереди запускает все профили и проверяет включённые сервисы из блока «Сервисы»
            на главной; сервисы, выключенные в «Настроить», не учитываются.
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
              className="w-48 px-3 py-1.5 text-[13px]"
            />
            <button
              type="button"
              onClick={() => void createSnapshot()}
              disabled={busy !== null}
              className="btn-brutal h-8 px-3 text-[12px]"
            >
              <Camera className="size-3.5 text-accent" aria-hidden />
              Создать
            </button>
          </div>
        }
      >
        {snapshots.length === 0 ? (
          <p className="text-[13px] text-muted">
            Снапшотов пока нет. Создайте копию перед экспериментами со стратегиями.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {snapshots.map((snapshot) => (
              <li key={snapshot.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-ink">{snapshot.label}</p>
                  <p className="font-mono text-[11px] text-muted">
                    {formatDate(snapshot.createdAt)} · {snapshot.files.length} файлов ·{" "}
                    {formatBytes(snapshot.totalBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void applySnapshot(snapshot.id)}
                  disabled={busy !== null}
                  className="btn-brutal h-8 px-2.5 text-[12px]"
                >
                  <RotateCcw className="size-3.5 text-accent" aria-hidden />
                  Откатить
                </button>
                <button
                  type="button"
                  onClick={() => void removeSnapshot(snapshot.id)}
                  disabled={busy !== null}
                  aria-label="Удалить снапшот"
                  className="btn-brutal btn-danger h-8 px-2"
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
      <p className="mb-1.5 px-1 font-mono text-[10px] font-bold tracking-[0.14em] text-faint uppercase">
        {title}
      </p>
      <div className="space-y-1">
        {profiles.map((profile) => {
          const selected = profile.id === selectedId;
          return (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelect(profile)}
              className={`flex w-full items-center gap-2 rounded-[3px] border-[1.5px] px-2.5 py-2 text-left text-[13px] transition-colors ${
                selected
                  ? "border-strong bg-accent font-bold text-accent-ink"
                  : "border-transparent text-soft hover:border-line hover:bg-surface2 hover:text-ink"
              }`}
            >
              <Layers
                className={`size-3.5 shrink-0 ${selected ? "text-accent-ink" : "text-faint"}`}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{profile.name}</span>
              {activeId === profile.id && (
                <span
                  className={`size-2 border-[1.5px] border-strong ${
                    selected ? "bg-accent-ink" : "bg-accent"
                  }`}
                />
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
      <div className="h-2 w-24 overflow-hidden border-[1.5px] border-strong bg-bg-deep">
        <div
          className={`h-full ${score >= 75 ? "bg-accent" : score >= 40 ? "bg-warn" : "bg-danger"}`}
          style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
        />
      </div>
      <span className="w-9 text-right font-mono text-[12px] font-bold text-soft tabular-nums">
        {score}%
      </span>
    </div>
  );
}
