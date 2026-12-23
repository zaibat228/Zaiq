import { execFile } from "node:child_process";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { resolveConfigFile } from "../config";
import { resolveViaDoh } from "./dohResolver";
import {
  collectDisabledRoots,
  filterDnsEntries,
  loadServiceDomainMap,
  matchesAnyRoot,
  type FilteredDnsEntries,
} from "./serviceRouting";
import type { LogLevel } from "../../src/types/zaiq";

const execFileAsync = promisify(execFile);

const BLOCK_START = "# >>> Zaiq DNS bypass (DoH) >>>";
const BLOCK_END = "# <<< Zaiq DNS bypass (DoH) <<<";
const MAX_IPS_PER_DOMAIN = 2;

interface DnsBypassOptions {
  projectRoot: string;
  isEnabled: () => boolean;
  /** Категории сервисов, выключенные пользователем: их DNS-записи не применяются. */
  getDisabledCategories?: () => readonly string[];
  onLog: (level: LogLevel, message: string) => void;
  /** Для тестов: подменить путь к hosts. */
  hostsPath?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultHostsPath(): string {
  if (process.platform === "win32") {
    const root = process.env["SystemRoot"] ?? "C:\\Windows";
    return path.join(root, "System32", "drivers", "etc", "hosts");
  }
  return "/etc/hosts";
}

function detectEol(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function stripManagedBlock(text: string): string {
  const eol = detectEol(text);
  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  let inBlock = false;
  let changed = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === BLOCK_START) {
      inBlock = true;
      changed = true;
      continue;
    }
    if (inBlock) {
      if (trimmed === BLOCK_END) inBlock = false;
      continue;
    }
    kept.push(line);
  }
  if (!changed) return text;
  const joined = kept.join(eol).replace(/(?:\r?\n)+$/, "");
  return `${joined}${eol}`;
}

/**
 * Временный обход DNS-подмены: на время работы движка дописывает в hosts
 * реальные IP доменов из Cloudflare DoH и убирает этот блок при остановке.
 */
export class DnsBypass {
  private readonly projectRoot: string;
  private readonly hostsPath: string;
  private configPath: string;
  private readonly isEnabled: () => boolean;
  private readonly getDisabledCategories: () => readonly string[];
  private readonly onLog: DnsBypassOptions["onLog"];
  private serviceDomains: ReadonlyMap<string, readonly string[]> = new Map();
  private domains: string[] = [];
  private overrides = new Map<string, string[]>();
  private nrptServers: string[] = [];
  private nrptSuffixes: string[] = [];
  private applied = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(options: DnsBypassOptions) {
    this.projectRoot = options.projectRoot;
    this.hostsPath = options.hostsPath ?? defaultHostsPath();
    this.configPath = path.join(options.projectRoot, "config", "dns-bypass.json");
    this.isEnabled = options.isEnabled;
    this.getDisabledCategories = options.getDisabledCategories ?? (() => []);
    this.onLog = options.onLog;
  }

  async load(): Promise<void> {
    this.serviceDomains = loadServiceDomainMap(this.projectRoot);
    try {
      this.configPath = resolveConfigFile(this.projectRoot, "dns-bypass.json");
      const raw: unknown = JSON.parse(await readFile(this.configPath, "utf8"));
      const record = isRecord(raw) ? raw : null;
      if (record !== null && Array.isArray(record["domains"])) {
        const domains = record["domains"]
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim().toLowerCase())
          .filter((item) => item.length > 0 && /^[a-z0-9.-]+$/.test(item));
        this.domains = [...new Set(domains)];
      } else {
        this.domains = [];
      }
      this.overrides = new Map();
      const overrides = record?.["overrides"];
      if (isRecord(overrides)) {
        for (const [name, value] of Object.entries(overrides)) {
          const domain = name.trim().toLowerCase();
          if (domain.length === 0 || !/^[a-z0-9.-]+$/.test(domain)) continue;
          if (!Array.isArray(value)) continue;
          const ips = value
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter((item) => net.isIPv4(item));
          if (ips.length > 0) this.overrides.set(domain, [...new Set(ips)]);
        }
      }
      const nrptServers = record?.["nrptServers"];
      this.nrptServers = Array.isArray(nrptServers)
        ? [...new Set(
            nrptServers
              .filter((item): item is string => typeof item === "string")
              .map((item) => item.trim())
              .filter((item) => net.isIPv4(item)),
          )]
        : [];
      const nrptSuffixes = record?.["nrptSuffixes"];
      const parsedSuffixes = Array.isArray(nrptSuffixes)
        ? nrptSuffixes
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim().toLowerCase())
            .filter((item) => /^\.[a-z0-9.-]+$/.test(item))
        : [];
      this.nrptSuffixes = [...new Set(parsedSuffixes)];
    } catch {
      this.domains = [];
      this.overrides = new Map();
      this.nrptServers = [];
      this.nrptSuffixes = [];
    }
  }

  isApplied(): boolean {
    return this.applied;
  }

  /** Статический рабочий IP для домена (если задан в overrides). */
  getOverrideAddress(hostname: string): string | null {
    const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
    const roots = collectDisabledRoots(this.serviceDomains, this.getDisabledCategories());
    if (matchesAnyRoot(clean, roots)) return null;
    const ips = this.overrides.get(clean);
    return ips && ips.length > 0 ? (ips[0] ?? null) : null;
  }

  /** Действующие domains/overrides/nrptSuffixes с учётом выключенных сервисов. */
  private effectiveEntries(): FilteredDnsEntries {
    const roots = collectDisabledRoots(this.serviceDomains, this.getDisabledCategories());
    return filterDnsEntries(this.domains, this.overrides, this.nrptSuffixes, roots);
  }

  apply(): Promise<void> {
    return this.enqueue(() => this.applyNow());
  }

  restore(): Promise<void> {
    return this.enqueue(() => this.restoreNow());
  }

  /** Перечитать IP и перезаписать блок, если обход уже применён. */
  refresh(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.applied) return;
      await this.applyNow();
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task).catch((error: unknown) => {
      this.onLog(
        "warn",
        `DNS-обход: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    this.queue = next;
    return next;
  }

  private async applyNow(): Promise<void> {
    if (process.platform !== "win32") return;
    if (!this.isEnabled()) {
      await this.restoreNow();
      return;
    }
    const active = this.effectiveEntries();
    if (
      active.domains.length === 0 &&
      active.overrides.size === 0 &&
      active.nrptSuffixes.length === 0
    ) {
      await this.restoreNow();
      return;
    }

    let nrptApplied = false;
    try {
      nrptApplied = await this.applyNrpt(active.nrptSuffixes);
    } catch (error) {
      this.onLog(
        "warn",
        `DNS-обход: не удалось применить правила NRPT — ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    const entries: string[] = [];
    for (const [domain, ips] of active.overrides) {
      for (const ip of ips.slice(0, MAX_IPS_PER_DOMAIN)) entries.push(`${ip} ${domain}`);
    }
    const dohDomains = active.domains.filter((domain) => !active.overrides.has(domain));
    const resolved: { domain: string; addresses: string[] }[] = [];
    let dohCursor = 0;
    const dohWorkers = Array.from({ length: Math.min(12, dohDomains.length) }, async () => {
      while (dohCursor < dohDomains.length) {
        const index = dohCursor;
        dohCursor += 1;
        const domain = dohDomains[index];
        if (domain === undefined) break;
        resolved.push({
          domain,
          addresses: await resolveViaDoh(domain),
        });
      }
    });
    await Promise.all(dohWorkers);
    for (const item of resolved) {
      const ipv4 = item.addresses.filter((address) => net.isIPv4(address)).slice(0, MAX_IPS_PER_DOMAIN);
      for (const ip of ipv4) entries.push(`${ip} ${item.domain}`);
    }

    let hostsApplied = false;
    if (entries.length === 0) {
      this.onLog("warn", "DNS-обход: DoH не вернул ни одного адреса, hosts не изменён");
    } else {
      try {
        const original = await readFile(this.hostsPath, "latin1");
        const eol = detectEol(original);
        const base = stripManagedBlock(original).replace(/(?:\r?\n)+$/, "");
        const block = [
          BLOCK_START,
          "# Temporary Zaiq DNS entries. Removed automatically when engine stops.",
          ...entries,
          BLOCK_END,
        ].join(eol);
        const next = `${base}${eol}${eol}${block}${eol}`;
        await this.writeHosts(next);
        hostsApplied = true;
      } catch (error) {
        this.onLog(
          "warn",
          `DNS-обход: не удалось обновить hosts — ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    this.applied = hostsApplied || nrptApplied;
    if (hostsApplied || nrptApplied) {
      await this.flushDns();
      const parts: string[] = [];
      if (hostsApplied) parts.push(`${entries.length} записей hosts (${active.overrides.size} статических доменов)`);
      if (nrptApplied) parts.push(`${active.nrptSuffixes.length} правил NRPT → ${this.nrptServers.join(", ")}`);
      this.onLog("info", `DNS-обход: применено — ${parts.join("; ")}`);
    }
  }

  private async applyNrpt(suffixes: readonly string[]): Promise<boolean> {
    if (suffixes.length === 0 || this.nrptServers.length === 0) return false;
    const servers = this.nrptServers.map((server) => `'${server}'`).join(",");
    // Список правил передаём через временный JSON-файл, чтобы не упираться
    // в ограничение длины командной строки Windows при большом числе доменов.
    const rulesFile = path.join(tmpdir(), `zaiq-nrpt-${String(process.pid)}.json`);
    await writeFile(rulesFile, JSON.stringify(suffixes), "utf8");
    const escapedRulesFile = rulesFile.replace(/'/g, "''");
    const script = [
      `$rules = Get-Content -LiteralPath '${escapedRulesFile}' -Raw -Encoding UTF8 | ConvertFrom-Json`,
      "Get-DnsClientNrptRule | Where-Object { $_.Comment -eq 'Zaiq DNS bypass' } | Remove-DnsClientNrptRule -Force -ErrorAction SilentlyContinue",
      `foreach ($ns in @($rules)) { Add-DnsClientNrptRule -Namespace ([string]$ns) -NameServers @(${servers}) -Comment 'Zaiq DNS bypass' -ErrorAction SilentlyContinue | Out-Null }`,
      "exit 0",
    ].join("; ");
    try {
      await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { windowsHide: true, timeout: 60000 },
      );
    } finally {
      try {
        await unlink(rulesFile);
      } catch {
        // Временный файл уже удалён.
      }
    }
    return true;
  }

  private async removeNrpt(): Promise<void> {
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "Get-DnsClientNrptRule | Where-Object { $_.Comment -eq 'Zaiq DNS bypass' } | Remove-DnsClientNrptRule -Force -ErrorAction SilentlyContinue; exit 0",
      ],
      { windowsHide: true, timeout: 15000 },
    );
  }

  private async restoreNow(): Promise<void> {
    if (process.platform !== "win32") return;
    let changed = false;
    try {
      await this.removeNrpt();
    } catch (error) {
      this.onLog(
        "warn",
        `DNS-обход: не удалось удалить правила NRPT — ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    try {
      const original = await readFile(this.hostsPath, "latin1");
      if (original.includes(BLOCK_START)) {
        const cleaned = stripManagedBlock(original);
        if (cleaned !== original) await this.writeHosts(cleaned);
        changed = true;
      }
    } catch (error) {
      this.onLog(
        "warn",
        `DNS-обход: не удалось очистить hosts — ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    this.applied = false;
    if (changed) {
      await this.flushDns();
      this.onLog("info", "DNS-обход: временные записи hosts и правила NRPT удалены");
    }
  }

  private async writeHosts(content: string): Promise<void> {
    const temp = `${this.hostsPath}.zaiq.tmp`;
    await writeFile(temp, content, "latin1");
    try {
      await rename(temp, this.hostsPath);
    } catch {
      // Если файл занят — пишем напрямую (приложение запущено от администратора).
      await writeFile(this.hostsPath, content, "latin1");
    }
  }

  private async flushDns(): Promise<void> {
    try {
      await execFileAsync("ipconfig", ["/flushdns"], { windowsHide: true, timeout: 5000 });
    } catch {
      // Сброс кеша DNS не критичен.
    }
  }
}
