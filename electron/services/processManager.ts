import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type {
  CleanupResult,
  DriverServiceState,
  DriverStatus,
  LogEntry,
  LogLevel,
  LogSnapshot,
  ProcessState,
  ProcessStatus,
} from "../../src/types/zaiq";
import type { ProfileStore } from "./profileStore";
import { filterDisabledStrategyBlocks, rewriteActiveListArg } from "./serviceRouting";

const execFileAsync = promisify(execFile);

const LOG_LIMIT = 2000;
const STOP_TIMEOUT_MS = 3000;
const ENGINE_IMAGES = ["zaiq-engine.exe"];
const ENGINE_LABEL = "сетевой движок";
const DRIVER_LABEL = "драйвер перехвата";

const MASK_RULES: readonly [RegExp, string][] = [
  [/zaiq-engine\.exe/gi, ENGINE_LABEL],
  [/winws2?(?:\.exe)?/gi, ENGINE_LABEL],
  [/windivert(?:64)?\.(?:dll|sys)/gi, DRIVER_LABEL],
  [/windivert/gi, DRIVER_LABEL],
];

function sanitizeLogMessage(message: string): string {
  return MASK_RULES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), message);
}

const LIST_ARG_PATTERN = /^--(?:hostlist|hostlist-exclude|ipset|ipset-exclude)=(.+)$/;

/** Файлы списков, которые движок не сможет зарегистрировать (нет файла или он пустой). */
function findBrokenListFiles(args: readonly string[]): string[] {
  const broken = new Set<string>();
  for (const arg of args) {
    const file = LIST_ARG_PATTERN.exec(arg)?.[1];
    if (!file) continue;
    try {
      if (!existsSync(file) || statSync(file).size === 0) broken.add(path.basename(file));
    } catch {
      broken.add(path.basename(file));
    }
  }
  return [...broken];
}

interface ExecError {
  stdout?: string;
  stderr?: string;
  message?: string;
  code?: number | string;
}

function asExecError(error: unknown): ExecError {
  if (typeof error === "object" && error !== null) return error as ExecError;
  return { message: String(error) };
}

async function queryService(name: string): Promise<{ found: boolean; running: boolean }> {
  try {
    const { stdout } = await execFileAsync("sc", ["query", name], { windowsHide: true });
    return { found: true, running: /RUNNING/i.test(stdout) };
  } catch {
    return { found: false, running: false };
  }
}

interface ProcessManagerOptions {
  projectRoot: string;
  profiles: ProfileStore;
  onStatus: (status: ProcessStatus) => void;
  onLog: (entry: LogEntry) => void;
  /** Подготовка файлов перед запуском; возвращает имена восстановленных файлов. */
  prepare?: () => string[];
  /** Выключенные категории сервисов: их специальные стратегии убираются из запуска. */
  getDisabledCategories?: () => readonly string[];
  /** Вызывается перед запуском движка (например, применить DNS-обход). */
  onBeforeStart?: () => Promise<void>;
  /** Вызывается после остановки или падения движка (например, вернуть hosts). */
  onAfterStop?: () => Promise<void>;
}

export class ProcessManager {
  private readonly projectRoot: string;
  private readonly engineDir: string;
  private readonly binDir: string;
  private readonly executable: string;
  private readonly profiles: ProfileStore;
  private readonly onStatus: (status: ProcessStatus) => void;
  private readonly onLog: (entry: LogEntry) => void;
  private readonly prepare: (() => string[]) | null;
  private readonly getDisabledCategories: (() => readonly string[]) | null;
  private readonly onBeforeStart: (() => Promise<void>) | null;
  private readonly onAfterStop: (() => Promise<void>) | null;

  private state: ProcessState = "stopped";
  private child: ChildProcess | null = null;
  private presetId: string | null = null;
  private presetName: string | null = null;
  private profileId: string | null = null;
  private profileName: string | null = null;
  private startedAt: number | null = null;
  private lastExitCode: number | null = null;
  private lastError: string | null = null;
  private duplicatePids: number[] = [];
  private driver: DriverStatus = { filePresent: false, serviceState: "unknown" };

  private logs: LogEntry[] = [];
  private logSequence = 0;
  private stdoutBuffer = "";
  private stderrBuffer = "";
  private holdCleanup = false;

  constructor(options: ProcessManagerOptions) {
    this.projectRoot = options.projectRoot;
    this.engineDir = path.join(this.projectRoot, "runtime");
    this.binDir = path.join(this.engineDir, "bin");
    this.executable = path.join(this.binDir, "zaiq-engine.exe");
    this.profiles = options.profiles;
    this.onStatus = options.onStatus;
    this.onLog = options.onLog;
    this.prepare = options.prepare ?? null;
    this.getDisabledCategories = options.getDisabledCategories ?? null;
    this.onBeforeStart = options.onBeforeStart ?? null;
    this.onAfterStop = options.onAfterStop ?? null;

    void this.refreshDriver();
  }

  hasProcess(): boolean {
    return this.child !== null;
  }

  getProfileId(): string | null {
    return this.profileId;
  }

  getLogs(limit = 300): LogSnapshot {
    const safeLimit = Math.max(1, Math.min(limit, LOG_LIMIT));
    return {
      entries: this.logs.slice(-safeLimit).map((entry) => ({ ...entry })),
      total: this.logs.length,
    };
  }

  clearLogs(): void {
    this.logs = [];
  }

  /** Публичная запись служебного сообщения в общий буфер логов. */
  log(level: LogLevel, message: string): void {
    this.appendLog(level, "system", message);
  }

  /** Принудительно отправить подписчикам актуальный статус процесса. */
  emitStatus(): void {
    this.onStatus(this.snapshot());
  }

  /**
   * Не выполнять очистку после остановки процесса (например, на время автоподбора,
   * чтобы не переприменять DNS-обход при каждом переключении профиля).
   */
  setHoldCleanup(hold: boolean): void {
    this.holdCleanup = hold;
  }

  currentStatus(): ProcessStatus {
    return this.snapshot();
  }

  async getStatus(): Promise<ProcessStatus> {
    await this.refreshDriver();
    return this.snapshot();
  }

  async start(profileId: string): Promise<ProcessStatus> {
    if (this.state === "starting" || this.state === "stopping") {
      throw new Error("Процесс находится в переходном состоянии, повторите попытку");
    }

    // Останавливаем предыдущий экземпляр, чтобы не было дублей.
    if (this.child) await this.stop();

    const plan = await this.profiles.resolve(profileId);

    if (!existsSync(this.executable)) {
      this.lastError = "Не найден модуль сетевого движка. Проверьте установку Zaiq.";
      this.setState("error");
      this.appendLog("error", "system", this.lastError);
      return this.snapshot();
    }

    if (!this.holdCleanup) {
      const leftovers = await this.findEnginePids();
      this.duplicatePids = leftovers;
      for (const pid of leftovers) {
        this.appendLog("warn", "system", `${ENGINE_LABEL} уже запущен (PID ${pid}), останавливаю`);
        await this.killPid(pid);
      }
      if (leftovers.length > 0) this.duplicatePids = [];
    } else {
      // Во время автоподбора каждый профиль перезапускается под нашим контролем —
      // лишний вызов tasklist на каждый профиль только замедляет тест.
      this.duplicatePids = [];
    }

    let repairedLists: string[] = [];
    try {
      repairedLists = this.prepare?.() ?? [];
    } catch (error) {
      this.appendLog(
        "warn",
        "system",
        `Не удалось подготовить файлы списков: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    for (const name of repairedLists) {
      this.appendLog("warn", "system", `Пользовательский список ${name} был пустым — добавлена заглушка`);
    }

    const args = this.buildArgs(plan.args);
    const broken = findBrokenListFiles(args);
    if (broken.length > 0) {
      this.lastError = `Отсутствуют или пусты файлы списков: ${broken.join(", ")}. Восстановите папку runtime\\lists или переустановите Zaiq.`;
      this.setState("error");
      this.appendLog("error", "system", this.lastError);
      return this.snapshot();
    }
    await this.runBeforeStart();
    this.appendLog(
      "info",
      "system",
      `Запуск: ${plan.profile.name} (${plan.preset.id}), аргументов: ${args.length}`,
    );

    this.presetId = plan.preset.id;
    this.presetName = plan.preset.name;
    this.profileId = plan.profile.id;
    this.profileName = plan.profile.name;
    this.lastError = null;
    this.setState("starting");

    const child = spawn(this.executable, args, {
      cwd: this.binDir,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    this.child = child;
    this.attachStreams(child);

    child.on("error", (error: Error) => {
      const errno = error as Error & { code?: string };
      const message =
        errno.code === "EACCES"
          ? "Недостаточно прав для запуска сетевого движка. Перезапустите Zaiq от имени администратора."
          : sanitizeLogMessage(error.message);
      this.lastError = message;
      this.appendLog("error", "system", `Ошибка запуска сетевого движка: ${message}`);
      this.setState("error");
      void this.runAfterStop();
    });

    child.on("exit", (code, signal) => {
      this.flushStreams();
      this.lastExitCode = code;
      const wasStopping = this.state === "stopping";
      if (this.child === child) this.child = null;
      this.startedAt = null;
      if (wasStopping) {
        this.appendLog("info", "system", "Процесс остановлен");
        this.setState("stopped");
        return;
      }
      if (code === 0) {
        this.appendLog("warn", "system", `${ENGINE_LABEL} завершился (код 0)`);
        this.setState("stopped");
        void this.runAfterStop();
        return;
      }
      const reason = signal ? `сигнал ${signal}` : `код ${code ?? "неизвестен"}`;
      this.lastError = `${ENGINE_LABEL} неожиданно завершился: ${reason}`;
      this.appendLog("error", "system", this.lastError);
      this.setState("error");
      void this.runAfterStop();
    });

    this.startedAt = Date.now();
    this.setState("running");
    if (!this.holdCleanup) await this.refreshDriver();
    return this.snapshot();
  }

  async stop(): Promise<ProcessStatus> {
    const child = this.child;
    if (!child) {
      await this.killLeftovers();
      this.startedAt = null;
      this.lastError = null;
      this.setState("stopped");
      await this.runAfterStop();
      return this.snapshot();
    }

    this.setState("stopping");
    const exited = this.waitForExit(child);
    try {
      child.kill();
    } catch (error) {
      this.appendLog("warn", "system", `Не удалось мягко остановить ${ENGINE_LABEL}: ${asExecError(error).message ?? "неизвестно"}`);
    }

    const finished = await this.raceWithTimeout(exited, STOP_TIMEOUT_MS);
    if (!finished && child.pid !== undefined) {
      this.appendLog("warn", "system", `${ENGINE_LABEL} не завершился за ${STOP_TIMEOUT_MS} мс, принудительная остановка`);
      await this.killPid(child.pid);
    }

    if (this.child === child) this.child = null;
    this.startedAt = null;
    this.lastError = null;
    this.setState("stopped");
    await this.runAfterStop();
    return this.snapshot();
  }

  private async runBeforeStart(): Promise<void> {
    if (!this.onBeforeStart) return;
    try {
      await this.onBeforeStart();
    } catch (error) {
      this.appendLog(
        "warn",
        "system",
        `Не удалось выполнить подготовку перед запуском: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async runAfterStop(): Promise<void> {
    if (this.holdCleanup) return;
    if (!this.onAfterStop) return;
    try {
      await this.onAfterStop();
    } catch (error) {
      this.appendLog(
        "warn",
        "system",
        `Не удалось выполнить очистку после остановки: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Аварийная очистка: останавливает процесс сетевого движка
   * и пытается остановить службу драйвера перехвата.
   */
  async cleanup(): Promise<CleanupResult> {
    const actions: string[] = [];
    await this.stop();
    actions.push("Текущий процесс остановлен");

    const pids = await this.findEnginePids();
    const killedPids: number[] = [];
    for (const pid of pids) {
      if (await this.killPid(pid)) {
        killedPids.push(pid);
        actions.push(`Удалён зависший процесс сетевого движка (PID ${pid})`);
      }
    }

    const before = await queryService("WinDivert");
    let serviceStopped = false;
    if (before.found) {
      actions.push(`${DRIVER_LABEL} найден`);
      if (before.running) {
        await this.stopService("WinDivert", actions, DRIVER_LABEL);
        serviceStopped = true;
      } else {
        actions.push(`Служба ${DRIVER_LABEL} уже остановлена`);
      }
    } else {
      actions.push(`Служба ${DRIVER_LABEL} не зарегистрирована`);
    }

    const after = await queryService("WinDivert");
    if (before.running && !after.running) serviceStopped = true;

    await this.refreshDriver();
    return {
      killedPids,
      serviceFound: before.found,
      serviceStopped,
      actions,
      status: this.snapshot(),
    };
  }

  private async stopService(name: string, actions: string[], label: string): Promise<void> {
    try {
      await execFileAsync("sc", ["stop", name], { windowsHide: true });
      actions.push(`Служба ${label} остановлена`);
    } catch (error) {
      actions.push(`Не удалось остановить службу ${label}: ${asExecError(error).message ?? "неизвестно"}`);
    }
  }

  private buildArgs(args: string[]): string[] {
    const disabled = this.getDisabledCategories?.() ?? [];
    return filterDisabledStrategyBlocks(args, disabled).map((arg) =>
      this.absolutize(rewriteActiveListArg(arg)),
    );
  }

  /** Преобразует относительные пути runtime/... в абсолютные (cwd = runtime/bin). */
  private absolutize(arg: string): string {
    return arg.replace(
      /(^|[=@,])(runtime[\\/][^:,]*)/g,
      (_match: string, prefix: string, relative: string) =>
        `${prefix}${path.join(this.projectRoot, relative)}`,
    );
  }

  private attachStreams(child: ChildProcess): void {
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      this.stdoutBuffer = this.consumeLines(this.stdoutBuffer + chunk, "stdout", "info");
    });
    child.stderr?.on("data", (chunk: string) => {
      this.stderrBuffer = this.consumeLines(this.stderrBuffer + chunk, "stderr", "error");
    });
  }

  private consumeLines(buffer: string, stream: "stdout" | "stderr", level: LogLevel): string {
    const lines = buffer.split(/\r?\n/);
    const rest = lines.pop() ?? "";
    for (const line of lines) {
      const message = line.trim();
      if (message) this.appendLog(level, stream, message);
    }
    return rest;
  }

  private flushStreams(): void {
    if (this.stdoutBuffer.trim()) {
      this.appendLog("info", "stdout", this.stdoutBuffer.trim());
    }
    if (this.stderrBuffer.trim()) {
      this.appendLog("error", "stderr", this.stderrBuffer.trim());
    }
    this.stdoutBuffer = "";
    this.stderrBuffer = "";
  }

  private appendLog(level: LogLevel, stream: LogEntry["stream"], message: string): void {
    this.logSequence += 1;
    const entry: LogEntry = {
      id: this.logSequence,
      timestamp: new Date().toISOString(),
      level,
      stream,
      message: sanitizeLogMessage(message),
    };
    this.logs.push(entry);
    if (this.logs.length > LOG_LIMIT) this.logs.splice(0, this.logs.length - LOG_LIMIT);
    this.onLog({ ...entry });
  }

  private snapshot(): ProcessStatus {
    return {
      state: this.state,
      pid: pidOfCurrent(this.child),
      presetId: this.presetId,
      presetName: this.presetName,
      profileId: this.profileId,
      profileName: this.profileName,
      startedAt: this.startedAt === null ? null : new Date(this.startedAt).toISOString(),
      uptimeMs: this.startedAt === null ? 0 : Math.max(0, Date.now() - this.startedAt),
      lastExitCode: this.lastExitCode,
      error: this.lastError,
      driver: { ...this.driver },
      duplicatePids: [...this.duplicatePids],
    };
  }

  private setState(state: ProcessState): void {
    if (this.state === state) return;
    this.state = state;
    this.onStatus(this.snapshot());
  }

  private async refreshDriver(): Promise<void> {
    const filePresent = existsSync(path.join(this.binDir, "WinDivert64.sys"))
      && existsSync(path.join(this.binDir, "WinDivert.dll"));
    const service = await queryService("WinDivert");
    let serviceState: DriverServiceState;
    if (!service.found) serviceState = "absent";
    else if (service.running) serviceState = "running";
    else serviceState = "stopped";
    const next: DriverStatus = { filePresent, serviceState };
    if (next.filePresent !== this.driver.filePresent || next.serviceState !== this.driver.serviceState) {
      this.driver = next;
      this.onStatus(this.snapshot());
    } else {
      this.driver = next;
    }
  }

  private async findEnginePids(): Promise<number[]> {
    if (process.platform !== "win32") return [];
    const pids = new Set<number>();
    for (const image of ENGINE_IMAGES) {
      try {
        const { stdout } = await execFileAsync(
          "tasklist",
          ["/FI", `IMAGENAME eq ${image}`, "/FO", "CSV", "/NH"],
          { windowsHide: true },
        );
        for (const line of stdout.split(/\r?\n/)) {
          const match = line.match(/^"[^"]+","(\d+)"/);
          if (match?.[1]) {
            const pid = Number.parseInt(match[1], 10);
            if (Number.isInteger(pid) && pid > 0) pids.add(pid);
          }
        }
      } catch {
        // tasklist недоступен — считаем, что процессов нет.
      }
    }
    return [...pids];
  }

  private async killLeftovers(): Promise<void> {
    const pids = await this.findEnginePids();
    this.duplicatePids = pids;
    for (const pid of pids) await this.killPid(pid);
  }

  private async killPid(pid: number): Promise<boolean> {
    if (process.platform !== "win32" || pid <= 0) return false;
    try {
      await execFileAsync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
      return true;
    } catch {
      return false;
    }
  }

  private waitForExit(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      child.once("exit", () => resolve());
    });
  }

  private async raceWithTimeout(promise: Promise<void>, timeoutMs: number): Promise<boolean> {
    let timer: NodeJS.Timeout | null = null;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref();
    });
    const result = await Promise.race([promise.then(() => true), timeout]);
    if (timer) clearTimeout(timer);
    return result;
  }
}

function pidOfCurrent(child: ChildProcess | null): number | null {
  if (child === null) return null;
  const pid = child.pid;
  return typeof pid === "number" && pid > 0 ? pid : null;
}
