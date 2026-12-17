import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  ListBulkAddOptions,
  ListBulkAddResult,
  ListContent,
  ListId,
  ListInfo,
  ListKind,
  ListSaveResult,
} from "../../src/types/zaiq";

interface ListDefinition {
  id: ListId;
  title: string;
  description: string;
  kind: ListKind;
  fileName: string;
  userFileName: string | null;
}

const LIST_DEFINITIONS: readonly ListDefinition[] = [
  {
    id: "main",
    title: "Общий список доменов",
    description: "Домены, трафик которых обрабатывается стратегией.",
    kind: "domains",
    fileName: "list-main.txt",
    userFileName: "list-main-user.txt",
  },
  {
    id: "google",
    title: "Google / YouTube",
    description: "Домены YouTube и сервисов Google.",
    kind: "domains",
    fileName: "list-google.txt",
    userFileName: null,
  },
  {
    id: "exclude",
    title: "Исключения доменов",
    description: "Домены, которые не нужно обрабатывать.",
    kind: "domains",
    fileName: "list-exclude.txt",
    userFileName: "list-exclude-user.txt",
  },
  {
    id: "ipset-all",
    title: "IP-подсети",
    description: "IP-адреса и подсети для обработки.",
    kind: "ipset",
    fileName: "ipset-all.txt",
    userFileName: null,
  },
  {
    id: "ipset-exclude",
    title: "Исключения IP",
    description: "IP-адреса и подсети, исключённые из обработки.",
    kind: "ipset",
    fileName: "ipset-exclude.txt",
    userFileName: "ipset-exclude-user.txt",
  },
];

const DOMAIN_PATTERN = /^(\^)?[a-z0-9*_](?:[a-z0-9*_.-]*[a-z0-9*_])?$/i;
const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?$/;
const IPV6_PATTERN = /^[0-9a-f:]+(?:\/\d{1,3})?$/i;

/**
 * Движок не принимает пустые файлы списков: при пустом ipset-exclude-user.txt
 * запуск падает с «cannot access ipset file … / failed to register ipset» (код 1).
 * Поэтому в пользовательский файл без записей пишется безопасная заглушка
 * (как в оригинальной сборке): 203.0.113.0/24 — TEST-NET-3, домен .abc не существует.
 */
const USER_PLACEHOLDERS: Record<ListKind, string> = {
  domains: "domain.example.abc",
  ipset: "203.0.113.113/32",
};
const PLACEHOLDER_VALUES: ReadonlySet<string> = new Set(Object.values(USER_PLACEHOLDERS));

function rawEntries(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

function normalizeLines(text: string): string[] {
  return rawEntries(text).filter((line) => !PLACEHOLDER_VALUES.has(line));
}

/** Текст пользовательского файла без служебной заглушки — для показа в редакторе. */
function visibleUserText(text: string): string {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => !PLACEHOLDER_VALUES.has(line.trim()))
    .join("\n");
}

function userFileContent(definition: ListDefinition, lines: string[]): string {
  const header =
    definition.kind === "domains"
      ? `# Zaiq: пользовательский список «${definition.title}»\n`
      : "";
  const body = lines.length > 0 ? lines : [USER_PLACEHOLDERS[definition.kind]];
  return `${header}${body.join("\n")}\n`;
}

function countEntries(text: string): number {
  return normalizeLines(text).length;
}

function isDefinitionId(value: string): value is ListId {
  return LIST_DEFINITIONS.some((definition) => definition.id === value);
}

function definitionById(id: ListId): ListDefinition {
  const definition = LIST_DEFINITIONS.find((item) => item.id === id);
  if (!definition) throw new Error(`Неизвестный список: ${id}`);
  return definition;
}

function validateIp(entry: string): string | null {
  if (IPV4_PATTERN.test(entry)) {
    const [address, mask] = entry.split("/");
    if (mask !== undefined) {
      const bits = Number.parseInt(mask, 10);
      if (!Number.isInteger(bits) || bits < 0 || bits > 32) return "маска IPv4 вне диапазона 0-32";
    }
    if (address !== undefined) {
      for (const part of address.split(".")) {
        const octet = Number.parseInt(part, 10);
        if (octet < 0 || octet > 255) return "октет IPv4 вне диапазона 0-255";
      }
    }
    return null;
  }
  if (IPV6_PATTERN.test(entry)) return null;
  return "не похоже на IP-адрес или подсеть";
}

function validateDomain(entry: string): string | null {
  if (entry.length > 253) return "домен длиннее 253 символов";
  if (!DOMAIN_PATTERN.test(entry)) return "недопустимые символы в домене";
  return null;
}

interface ListManagerOptions {
  projectRoot: string;
}

export class ListManager {
  private readonly listsDir: string;

  constructor(options: ListManagerOptions) {
    this.listsDir = path.join(options.projectRoot, "runtime", "lists");
    this.ensureUserFiles();
  }

  /**
   * Движок требует, чтобы пользовательские файлы списков существовали и были
   * непустыми. Отсутствующие или пустые файлы восстанавливаются с заглушкой.
   * Вызывается при старте приложения и перед каждым запуском движка.
   * @returns имена восстановленных файлов
   */
  ensureUserFiles(): string[] {
    const repaired: string[] = [];
    try {
      mkdirSync(this.listsDir, { recursive: true });
      migrateLegacyListFiles(this.listsDir);
      for (const definition of LIST_DEFINITIONS) {
        if (definition.userFileName === null) continue;
        const userPath = path.join(this.listsDir, definition.userFileName);
        if (existsSync(userPath) && rawEntries(readFileSync(userPath, "utf8")).length > 0) continue;
        writeFileSync(userPath, userFileContent(definition, []), "utf8");
        repaired.push(definition.userFileName);
      }
    } catch {
      // Ошибка доступа к папке проявится при сохранении или запуске профиля.
    }
    return repaired;
  }

  isListId(value: string): value is ListId {
    return isDefinitionId(value);
  }

  async list(): Promise<ListInfo[]> {
    const infos: ListInfo[] = [];
    for (const definition of LIST_DEFINITIONS) {
      infos.push(await this.buildInfo(definition));
    }
    return infos;
  }

  async read(id: ListId): Promise<ListContent> {
    const definition = definitionById(id);
    const info = await this.buildInfo(definition);
    const text = await this.readText(info.path);
    const userText =
      info.userPath === null ? "" : visibleUserText(await this.readText(info.userPath));
    return { info, text, userText };
  }

  async saveUser(id: ListId, content: string): Promise<ListSaveResult> {
    const definition = definitionById(id);
    if (definition.userFileName === null) {
      throw new Error(`Список «${definition.title}» нельзя редактировать`);
    }

    const result = this.validateEntries(definition.kind, content);
    await this.writeUser(definition, result.lines);
    const info = await this.buildInfo(definition);
    return { info, warnings: result.warnings, restartRequired: result.lines.length > 0 };
  }

  async add(
    id: ListId,
    rawContent: string,
    options: ListBulkAddOptions = {},
  ): Promise<ListBulkAddResult> {
    const definition = definitionById(id);
    if (definition.userFileName === null) {
      throw new Error(`Список «${definition.title}» нельзя редактировать`);
    }

    const userPath = path.join(this.listsDir, definition.userFileName);
    const existing = normalizeLines(await this.readText(userPath));
    const keyOf = (entry: string): string =>
      definition.kind === "domains" ? entry.toLowerCase() : entry;
    const existingKeys =
      options.clear === true ? new Set<string>() : new Set(existing.map(keyOf));
    const seen = new Set<string>();

    const accepted: string[] = [];
    const invalidExamples: string[] = [];
    let invalid = 0;
    let duplicates = 0;

    for (const entry of normalizeLines(rawContent)) {
      const problem = definition.kind === "ipset" ? validateIp(entry) : validateDomain(entry);
      if (problem !== null) {
        invalid += 1;
        if (invalidExamples.length < 20) invalidExamples.push(`${entry}: ${problem}`);
        continue;
      }
      const key = keyOf(entry);
      if (existingKeys.has(key) || seen.has(key)) {
        duplicates += 1;
        continue;
      }
      seen.add(key);
      accepted.push(entry);
    }

    const lines = options.clear === true ? accepted : [...existing, ...accepted];
    await this.writeUser(definition, lines);
    const info = await this.buildInfo(definition);
    return {
      added: accepted.length,
      duplicates,
      invalid,
      cleared: options.clear === true ? existing.length : 0,
      invalidEntries: invalidExamples,
      info,
      userText: lines.length > 0 ? `${lines.join("\n")}\n` : "",
      restartRequired: true,
    };
  }

  private async writeUser(definition: ListDefinition, lines: string[]): Promise<void> {
    if (definition.userFileName === null) {
      throw new Error(`Список «${definition.title}» нельзя редактировать`);
    }
    const userPath = path.join(this.listsDir, definition.userFileName);

    await mkdir(this.listsDir, { recursive: true });
    const tempPath = `${userPath}.tmp`;
    await writeFile(tempPath, userFileContent(definition, lines), "utf8");
    await rename(tempPath, userPath);
  }

  private validateEntries(
    kind: ListKind,
    content: string,
  ): { lines: string[]; warnings: string[] } {
    const lines: string[] = [];
    const warnings: string[] = [];
    for (const entry of normalizeLines(content)) {
      const problem = kind === "ipset" ? validateIp(entry) : validateDomain(entry);
      if (problem === null) lines.push(entry);
      else warnings.push(`${entry}: ${problem}`);
    }
    return { lines, warnings };
  }

  private async buildInfo(definition: ListDefinition): Promise<ListInfo> {
    const filePath = path.join(this.listsDir, definition.fileName);
    const userPath =
      definition.userFileName === null ? null : path.join(this.listsDir, definition.userFileName);
    const exists = existsSync(filePath);
    const userExists = userPath !== null && existsSync(userPath);
    const text = exists ? await this.readText(filePath) : "";
    const userText = userExists && userPath !== null ? await this.readText(userPath) : "";
    return {
      id: definition.id,
      title: definition.title,
      description: definition.description,
      kind: definition.kind,
      fileName: definition.fileName,
      path: filePath,
      exists,
      entries: countEntries(text),
      userFileName: definition.userFileName,
      userPath,
      userExists,
      userEntries: countEntries(userText),
      editable: definition.userFileName !== null,
    };
  }

  private async readText(filePath: string): Promise<string> {
    try {
      return await readFile(filePath, "utf8");
    } catch {
      return "";
    }
  }
}

/** Старые имена файлов списков (до 0.3.0) → новые. Переносит пользовательские правки. */
const LEGACY_LIST_FILES: readonly [string, string][] = [
  ["list-general-user.txt", "list-main-user.txt"],
];

function migrateLegacyListFiles(listsDir: string): void {
  for (const [oldName, newName] of LEGACY_LIST_FILES) {
    const oldPath = path.join(listsDir, oldName);
    const newPath = path.join(listsDir, newName);
    if (existsSync(oldPath) && !existsSync(newPath)) renameSync(oldPath, newPath);
  }
}
