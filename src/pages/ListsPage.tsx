import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Globe2,
  Loader2,
  Network,
  Plus,
  RotateCw,
  Save,
  Search,
  ShieldOff,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Card } from "../components/Card";
import {
  formatUptime,
  processStateLabel,
  processStateTone,
} from "../lib/format";
import type {
  ListBulkAddResult,
  ListContent,
  ListId,
  ListInfo,
  ListSaveResult,
  ProcessStatus,
  ZaiqSettings,
} from "../types/zaiq";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stripComments(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n")
    .trim();
}

function splitEntries(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function ListsPage() {
  const api = window.zaiqAPI;
  const [lists, setLists] = useState<ListInfo[]>([]);
  const [content, setContent] = useState<ListContent | null>(null);
  const [selectedId, setSelectedId] = useState<ListId | null>(null);
  const [draft, setDraft] = useState("");
  const [bulk, setBulk] = useState("");
  const [clearBefore, setClearBefore] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<ListBulkAddResult | null>(null);
  const [saveResult, setSaveResult] = useState<ListSaveResult | null>(null);
  const [settings, setSettings] = useState<ZaiqSettings | null>(null);
  const [status, setStatus] = useState<ProcessStatus | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = api.process.onStatus((next) => setStatus(next));

    void Promise.all([api.lists.list(), api.settings.get(), api.process.status()])
      .then(([nextLists, nextSettings, nextStatus]) => {
        if (!mounted) return;
        setLists(nextLists);
        setSettings(nextSettings);
        setStatus(nextStatus);
        const initial = nextLists.find((item) => item.editable) ?? nextLists[0] ?? null;
        if (initial) void loadList(initial.id);
      })
      .catch((loadError: unknown) => {
        if (mounted) setError(errorMessage(loadError));
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [api]);

  async function loadList(id: ListId): Promise<void> {
    setSelectedId(id);
    setError(null);
    setNotice(null);
    setBulkResult(null);
    setSaveResult(null);
    setSearch("");
    try {
      const next = await api.lists.read(id);
      setContent(next);
      setDraft(stripComments(next.userText));
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }

  async function refreshList(): Promise<void> {
    if (selectedId === null) return;
    const [nextLists, nextContent] = await Promise.all([
      api.lists.list(),
      api.lists.read(selectedId),
    ]);
    setLists(nextLists);
    setContent(nextContent);
    setDraft(stripComments(nextContent.userText));
  }

  async function createFile(): Promise<void> {
    if (selectedId === null || busy !== null) return;
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      await api.lists.saveUser(selectedId, "");
      await refreshList();
      setNotice("Пользовательский .txt-файл создан");
    } catch (createError) {
      setError(errorMessage(createError));
    } finally {
      setBusy(null);
    }
  }

  async function save(restart: boolean): Promise<void> {
    if (selectedId === null || busy !== null) return;
    setBusy(restart ? "save-restart" : "save");
    setError(null);
    setNotice(null);
    setSaveResult(null);
    try {
      const result = await api.lists.saveUser(selectedId, draft);
      setSaveResult(result);
      await refreshList();
      if (restart) {
        const profileId = status?.profileId ?? settings?.presetId ?? null;
        if (profileId !== null) {
          const next = await api.process.start(profileId);
          setStatus(next);
          setNotice("Список сохранён, профиль перезапущен");
        } else {
          setNotice("Список сохранён. Профиль для перезапуска не выбран");
        }
      } else {
        setNotice("Список сохранён");
      }
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(null);
    }
  }

  async function addBulk(): Promise<void> {
    if (selectedId === null || busy !== null) return;
    if (clearBefore && !window.confirm("Очистить список перед добавлением новых записей?")) {
      return;
    }
    setBusy("add");
    setError(null);
    setNotice(null);
    setBulkResult(null);
    try {
      const result = await api.lists.add(selectedId, bulk, { clear: clearBefore });
      setBulkResult(result);
      setBulk("");
      setClearBefore(false);
      await refreshList();
      setNotice(
        `Добавлено ${result.added}, дублей ${result.duplicates}, отклонено ${result.invalid}`,
      );
    } catch (addError) {
      setError(errorMessage(addError));
    } finally {
      setBusy(null);
    }
  }

  function removeEntry(index: number): void {
    const entries = splitEntries(draft);
    const next = entries.filter((_, position) => position !== index);
    setDraft(next.join("\n"));
  }

  const entries = splitEntries(draft);
  const query = search.trim().toLowerCase();
  const filtered = entries
    .map((value, index) => ({ value, index }))
    .filter((entry) => query.length === 0 || entry.value.toLowerCase().includes(query));

  const editable = content?.info.editable ?? false;
  const currentProfile = status?.profileName ?? settings?.presetId ?? null;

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

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Card
            title="Списки .txt"
            subtitle="Выберите список для просмотра и редактирования"
            actions={
              <button
                type="button"
                onClick={() => void api.app.openFolder("lists")}
                className="btn-brutal h-8 px-2.5 text-[12px]"
              >
                <FolderOpen className="size-3.5 text-accent" aria-hidden />
                Папка
              </button>
            }
          >
            <div className="space-y-1">
              {lists.map((list) => {
                const selected = list.id === selectedId;
                const Icon =
                  list.kind === "ipset" ? Network : list.id === "exclude" ? ShieldOff : Globe2;
                return (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => void loadList(list.id)}
                    className={`flex w-full items-start gap-2.5 rounded-[3px] border-[1.5px] px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? "border-strong bg-accent text-accent-ink"
                        : "border-transparent text-soft hover:border-line hover:bg-surface2 hover:text-ink"
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 size-4 shrink-0 ${
                        selected ? "text-accent-ink" : "text-faint"
                      }`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold">{list.title}</span>
                      <span
                        className={`mt-0.5 block truncate font-mono text-[10.5px] ${
                          selected ? "text-accent-ink/75" : "text-muted"
                        }`}
                      >
                        {list.fileName} · {list.entries} базовых
                        {list.editable
                          ? ` · ${list.userExists ? `${list.userEntries} своих` : "свой файл не создан"}`
                          : " · только чтение"}
                      </span>
                    </span>
                    {list.editable && list.userExists && (
                      <span
                        className={`mt-1 size-2 shrink-0 border-[1.5px] border-strong ${
                          selected ? "bg-accent-ink" : "bg-accent"
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card title="Процесс" subtitle="Перезапуск применяет сохранённые списки">
            <div className="flex items-center justify-between gap-3">
              <span className={`brutal-badge ${processStateTone(status?.state ?? "stopped")}`}>
                <span className="size-2 border-[1.5px] border-current bg-current" aria-hidden />
                {processStateLabel(status?.state ?? "stopped")}
              </span>
              {status?.state === "running" && (
                <span className="font-mono text-[12px] font-bold text-soft tabular-nums">
                  {formatUptime(status.uptimeMs)}
                </span>
              )}
            </div>
            <p className="mt-3 truncate text-[13px] font-semibold text-soft" title={currentProfile ?? undefined}>
              {currentProfile ?? "Профиль не выбран"}
            </p>
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card
            title={content?.info.title ?? "Список"}
            subtitle={
              content
                ? `${content.info.kind === "ipset" ? "IP-адреса и подсети" : "Домены"} · ${entries.length} записей в своём файле`
                : "Загрузка…"
            }
            actions={
              <div className="flex flex-wrap items-center justify-end gap-2">
                {editable && content && !content.info.userExists && (
                  <button
                    type="button"
                    onClick={() => void createFile()}
                    disabled={busy !== null}
                    className="btn-brutal h-8 px-3 text-[12px]"
                  >
                    <Plus className="size-3.5 text-accent" aria-hidden />
                    Создать .txt
                  </button>
                )}
                {editable && (
                  <>
                    <button
                      type="button"
                      onClick={() => void save(false)}
                      disabled={busy !== null}
                      className="btn-brutal h-8 px-3 text-[12px]"
                    >
                      {busy === "save" ? (
                        <Loader2 className="size-3.5 animate-spin text-accent" aria-hidden />
                      ) : (
                        <Save className="size-3.5 text-accent" aria-hidden />
                      )}
                      Сохранить
                    </button>
                    <button
                      type="button"
                      onClick={() => void save(true)}
                      disabled={busy !== null}
                      className="btn-brutal btn-accent h-8 px-3 text-[12px]"
                    >
                      {busy === "save-restart" ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden />
                      ) : (
                        <RotateCw className="size-3.5" aria-hidden />
                      )}
                      Сохранить и перезапустить
                    </button>
                  </>
                )}
              </div>
            }
          >
            {content === null ? (
              <p className="py-10 text-center text-[14px] text-muted">Загрузка списка…</p>
            ) : editable ? (
              <>
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  spellCheck={false}
                  rows={12}
                  placeholder={
                    content.info.kind === "ipset"
                      ? "192.168.0.0/24\n10.0.0.1"
                      : "example.com\nyoutube.com"
                  }
                  className="w-full resize-y px-3 py-2.5 font-mono text-[13px] leading-relaxed"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted">
                  <span>
                    {entries.length} записей · строк: {draft.length === 0 ? 0 : draft.split("\n").length}
                  </span>
                  {content.info.userPath && (
                    <span className="truncate" title={content.info.userPath}>
                      {content.info.userFileName}
                    </span>
                  )}
                </div>
                {saveResult && saveResult.warnings.length > 0 && (
                  <div className="brutal-panel mt-3 border-warn bg-warn-soft px-3 py-2">
                    <p className="flex items-center gap-1.5 text-[12px] font-bold text-warn">
                      <AlertTriangle className="size-3.5" aria-hidden />
                      Пропущено при сохранении: {saveResult.warnings.length}
                    </p>
                    <ul className="mt-1 max-h-24 overflow-y-auto font-mono text-[11.5px] text-soft/85">
                      {saveResult.warnings.slice(0, 30).map((warning) => (
                        <li key={warning} className="truncate" title={warning}>
                          {warning}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <div className="brutal-inset p-4 text-[13px] leading-relaxed text-soft">
                Базовый список только для чтения — приложение не изменяет исходные файлы движка.
                <span className="mt-1 block font-mono text-[12px] text-muted">
                  Записей в файле: {content.info.entries}
                </span>
              </div>
            )}
          </Card>

          {editable && (
            <Card
              title="Массовое добавление"
              subtitle="Вставьте домены или IP — по одному в строке"
              actions={
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted">
                  <input
                    type="checkbox"
                    checked={clearBefore}
                    onChange={(event) => setClearBefore(event.target.checked)}
                    className="size-3.5"
                  />
                  Очистить перед добавлением
                </label>
              }
            >
              <textarea
                value={bulk}
                onChange={(event) => setBulk(event.target.value)}
                spellCheck={false}
                rows={5}
                placeholder={"discord.com\ncloudflare.com\n1.1.1.1"}
                className="w-full resize-y px-3 py-2.5 font-mono text-[13px] leading-relaxed"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-muted">
                  Дубликаты и невалидные строки не добавляются.
                </p>
                <button
                  type="button"
                  onClick={() => void addBulk()}
                  disabled={busy !== null || (bulk.trim().length === 0 && !clearBefore)}
                  className="btn-brutal btn-accent h-8 px-3 text-[12px]"
                >
                  {busy === "add" ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Upload className="size-3.5" aria-hidden />
                  )}
                  Добавить в список
                </button>
              </div>

              {bulkResult && (
                <div className="brutal-inset mt-3 space-y-2 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className="brutal-badge brutal-badge-accent">
                      Добавлено: {bulkResult.added}
                    </span>
                    <span className="brutal-badge">Дубликатов: {bulkResult.duplicates}</span>
                    <span className="brutal-badge brutal-badge-danger">
                      Отклонено: {bulkResult.invalid}
                    </span>
                    {bulkResult.cleared > 0 && (
                      <span className="brutal-badge brutal-badge-warn">
                        Очищено: {bulkResult.cleared}
                      </span>
                    )}
                  </div>
                  {bulkResult.invalidEntries.length > 0 && (
                    <ul className="max-h-24 overflow-y-auto font-mono text-[12px] text-danger/85">
                      {bulkResult.invalidEntries.map((entry) => (
                        <li key={entry} className="truncate" title={entry}>
                          {entry}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Card>
          )}

          {editable && (
            <Card
              title="Записи"
              subtitle={`${filtered.length} из ${entries.length}`}
              actions={
                <label className="relative block">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint"
                    aria-hidden
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Поиск по списку"
                    className="w-56 py-1.5 pr-3 pl-8 text-[13px]"
                  />
                </label>
              }
            >
              {entries.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted">
                  Список пуст. Добавьте записи вручную или через массовое добавление.
                </p>
              ) : (
                <div className="brutal-inset max-h-72 overflow-y-auto">
                  <table className="brutal-table text-[13px]">
                    <thead className="sticky top-0 z-10 bg-surface2 text-muted">
                      <tr>
                        <th className="w-12">#</th>
                        <th>Запись</th>
                        <th className="w-20 text-right">Действие</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-3 py-6 text-center text-muted">
                            Ничего не найдено
                          </td>
                        </tr>
                      ) : (
                        filtered.map((entry) => (
                          <tr key={`${entry.index}-${entry.value}`}>
                            <td className="px-3 py-1.5 font-mono text-faint">{entry.index + 1}</td>
                            <td className="px-3 py-1.5 font-mono text-soft">{entry.value}</td>
                            <td className="px-3 py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() => removeEntry(entry.index)}
                                aria-label={`Удалить ${entry.value}`}
                                className="rounded-[2px] border-[1.5px] border-line p-1 text-muted transition-colors hover:border-danger hover:text-danger"
                              >
                                <Trash2 className="size-3" aria-hidden />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-2 text-[12px] text-muted">
                Удалённые записи исчезнут из файла после сохранения.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
