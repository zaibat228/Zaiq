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

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Card
            title="Списки .txt"
            subtitle="Выберите список для просмотра и редактирования"
            actions={
              <button
                type="button"
                onClick={() => void api.app.openFolder("lists")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[12px] text-slate-300 transition hover:border-[#34d399]/40 hover:text-[#34d399]"
              >
                <FolderOpen className="size-3.5" aria-hidden />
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
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                      selected
                        ? "bg-[#34d399]/10 text-[#b5ffd4]"
                        : "text-slate-300 hover:bg-white/[0.04]"
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 size-4 shrink-0 ${selected ? "text-[#34d399]" : "text-slate-500"}`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{list.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                        {list.fileName} · {list.entries} базовых
                        {list.editable
                          ? ` · ${list.userExists ? `${list.userEntries} своих` : "свой файл не создан"}`
                          : " · только чтение"}
                      </span>
                    </span>
                    {list.editable && list.userExists && (
                      <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#34d399]/80" />
                    )}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card title="Процесс" subtitle="Перезапуск применяет сохранённые списки">
            <div className="flex items-center justify-between gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] ${processStateTone(status?.state ?? "stopped")}`}
              >
                <span className="size-1.5 rounded-full bg-current" />
                {processStateLabel(status?.state ?? "stopped")}
              </span>
              {status?.state === "running" && (
                <span className="text-[12px] text-slate-500">{formatUptime(status.uptimeMs)}</span>
              )}
            </div>
            <p className="mt-3 truncate text-[13px] text-slate-400" title={currentProfile ?? undefined}>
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-60"
                  >
                    <Plus className="size-3.5" aria-hidden />
                    Создать .txt
                  </button>
                )}
                {editable && (
                  <>
                    <button
                      type="button"
                      onClick={() => void save(false)}
                      disabled={busy !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-slate-200 transition hover:border-[#34d399]/40 hover:text-[#34d399] disabled:opacity-60"
                    >
                      {busy === "save" ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden />
                      ) : (
                        <Save className="size-3.5" aria-hidden />
                      )}
                      Сохранить
                    </button>
                    <button
                      type="button"
                      onClick={() => void save(true)}
                      disabled={busy !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#34d399] px-3 py-1.5 text-[12px] font-semibold text-[#04120a] transition hover:bg-[#6ee7b7] disabled:opacity-60"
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
              <p className="py-10 text-center text-[15px] text-slate-500">Загрузка списка…</p>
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
                  className="w-full resize-y rounded-xl border border-white/10 bg-[#0b0f15] px-3 py-2.5 font-mono text-[13px] leading-relaxed text-slate-200 outline-none transition focus:border-[#34d399]/40"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500">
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
                  <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2">
                    <p className="flex items-center gap-1.5 text-[12px] font-medium text-amber-200">
                      <AlertTriangle className="size-3.5" aria-hidden />
                      Пропущено при сохранении: {saveResult.warnings.length}
                    </p>
                    <ul className="mt-1 max-h-24 overflow-y-auto text-[12px] text-amber-100/80">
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
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-[13px] text-slate-400">
                Базовый список только для чтения — приложение не изменяет исходные файлы движка.
                <span className="mt-1 block text-slate-500">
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
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-slate-400">
                  <input
                    type="checkbox"
                    checked={clearBefore}
                    onChange={(event) => setClearBefore(event.target.checked)}
                    className="size-3.5 accent-[#34d399]"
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
                className="w-full resize-y rounded-xl border border-white/10 bg-[#0b0f15] px-3 py-2.5 font-mono text-[13px] leading-relaxed text-slate-200 outline-none transition focus:border-[#34d399]/40"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-slate-500">
                  Дубликаты и невалидные строки не добавляются.
                </p>
                <button
                  type="button"
                  onClick={() => void addBulk()}
                  disabled={busy !== null || (bulk.trim().length === 0 && !clearBefore)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#34d399]/30 bg-[#34d399]/10 px-3 py-1.5 text-[12px] font-medium text-[#34d399] transition hover:bg-[#34d399]/15 disabled:opacity-50"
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
                <div className="mt-3 space-y-2 rounded-lg border border-white/5 bg-white/[0.02] p-3">
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className="rounded-full border border-[#34d399]/30 bg-[#34d399]/10 px-2.5 py-1 text-[#34d399]">
                      Добавлено: {bulkResult.added}
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-slate-300">
                      Дубликатов: {bulkResult.duplicates}
                    </span>
                    <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-rose-200">
                      Отклонено: {bulkResult.invalid}
                    </span>
                    {bulkResult.cleared > 0 && (
                      <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-amber-200">
                        Очищено: {bulkResult.cleared}
                      </span>
                    )}
                  </div>
                  {bulkResult.invalidEntries.length > 0 && (
                    <ul className="max-h-24 overflow-y-auto font-mono text-[12px] text-rose-200/80">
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
                    className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500"
                    aria-hidden
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Поиск по списку"
                    className="w-56 rounded-lg border border-white/10 bg-[#0b0f15] py-1.5 pl-8 pr-3 text-[13px] text-slate-200 outline-none transition focus:border-[#34d399]/40"
                  />
                </label>
              }
            >
              {entries.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-slate-500">
                  Список пуст. Добавьте записи вручную или через массовое добавление.
                </p>
              ) : (
                <div className="max-h-72 overflow-y-auto rounded-lg border border-white/5">
                  <table className="w-full text-left text-[13px]">
                    <thead className="sticky top-0 bg-[#0e131b] text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">Запись</th>
                        <th className="w-20 px-3 py-2 text-right font-medium">Действие</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-3 py-6 text-center text-slate-500">
                            Ничего не найдено
                          </td>
                        </tr>
                      ) : (
                        filtered.map((entry) => (
                          <tr key={`${entry.index}-${entry.value}`} className="border-t border-white/5">
                            <td className="px-3 py-1.5 text-slate-600">{entry.index + 1}</td>
                            <td className="px-3 py-1.5 font-mono text-slate-300">{entry.value}</td>
                            <td className="px-3 py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() => removeEntry(entry.index)}
                                aria-label={`Удалить ${entry.value}`}
                                className="rounded-md border border-white/10 p-1 text-slate-500 transition hover:border-rose-400/40 hover:text-rose-300"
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
              <p className="mt-2 text-[12px] text-slate-500">
                Удалённые записи исчезнут из файла после сохранения.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
