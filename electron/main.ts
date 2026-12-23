import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  shell,
  Tray,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type NativeImage,
} from "electron";
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { IpcChannels } from "./ipcChannels";
import { loadPresets, loadTargets } from "./config";
import { AutoHealService } from "./services/autoHeal";
import { AutoReaction } from "./services/autoReaction";
import { DnsBypass } from "./services/dnsBypass";
import { HealthCheck } from "./services/healthCheck";
import { HealthHistory } from "./services/healthHistory";
import { ListManager } from "./services/listManager";
import { NetworkDoctor } from "./services/networkDoctor";
import { ProcessManager } from "./services/processManager";
import { ProfileStore } from "./services/profileStore";
import { RemoteConfigService } from "./services/remoteConfig";
import { SettingsStore } from "./services/settingsStore";
import { writeActiveLists } from "./services/serviceRouting";
import { SnapshotManager } from "./services/snapshotManager";
import { StrategyTester } from "./services/strategyTester";
import { StrategyTestStore } from "./services/strategyTestStore";
import { TGzaiqfix } from "./services/tgzaiqfix";
import { TikTokBypass } from "./services/tiktokBypass";
import { UpdaterService } from "./services/updater";
import type {
  AppFolder,
  AppInfo,
  AppShortcut,
  AutoHealState,
  AutoReactionSettings,
  DoctorFixResult,
  DoctorReport,
  HealthCheckOptions,
  ListId,
  LogEntry,
  ProfilePatch,
  ProcessStatus,
  RemoteConfigState,
  SettingsPatch,
  StrategyTestOptions,
  TargetsConfig,
  TGzaiqfixStats,
  TikTokState,
  TrayCommand,
  UpdateState,
  ZaiqProfile,
  ZaiqSettings,
} from "../src/types/zaiq";

const execFileAsync = promisify(execFile);

interface Services {
  projectRoot: string;
  store: SettingsStore;
  profiles: ProfileStore;
  profileList: ZaiqProfile[];
  processManager: ProcessManager;
  listManager: ListManager;
  healthCheck: HealthCheck;
  snapshotManager: SnapshotManager;
  autoReaction: AutoReaction;
  strategyTester: StrategyTester;
  strategyTestStore: StrategyTestStore;
  healthHistory: HealthHistory;
  dnsBypass: DnsBypass;
  tgzaiqfix: TGzaiqfix;
  tiktok: TikTokBypass;
  autoHeal: AutoHealService;
  updater: UpdaterService;
  remoteConfig: RemoteConfigService;
  doctor: NetworkDoctor;
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let servicesRef: Services | null = null;
let emergencyHotkeyLabel = "не зарегистрирована";
let quitting = false;
let shutdownStarted = false;
let adminCache: boolean | null = null;
let lastEngineState: ProcessStatus["state"] = "stopped";
let trayIconActive: boolean | null = null;
let trayBusy = false;
/** Окно уничтожено намеренно (трей-режим экономии RAM) — приложение не завершается. */
let destroyedToTray = false;

function resolveProjectRoot(): string {
  if (app.isPackaged) return process.resourcesPath;
  // dist/electron/electron/main.js -> корень проекта
  return path.resolve(__dirname, "..", "..", "..");
}

function resolveAppVersion(projectRoot: string): string {
  try {
    const raw = readFileSync(path.join(projectRoot, "package.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "version" in parsed &&
      typeof parsed.version === "string" &&
      parsed.version.length > 0
    ) {
      return parsed.version;
    }
  } catch {
    // В упакованной сборке package.json лежит внутри asar — используем версию Electron.
  }
  return app.getVersion();
}

function iconPath(projectRoot: string): string {
  return path.join(projectRoot, "assets", "icon.png");
}

function trayIconPath(projectRoot: string, active = true): string {
  if (!active) {
    const off = path.join(projectRoot, "assets", "tray-off.png");
    if (existsSync(off)) return off;
  }
  const png = path.join(projectRoot, "assets", "tray.png");
  return existsSync(png) ? png : path.join(projectRoot, "assets", "icon.png");
}

function loadTrayImage(projectRoot: string, active: boolean): NativeImage {
  const file = trayIconPath(projectRoot, active);
  return existsSync(file)
    ? nativeImage.createFromPath(file).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();
}

function formatClock(iso: string | null): string {
  if (iso === null) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

function applyAutoStart(enabled: boolean): void {
  if (process.platform !== "win32" && process.platform !== "darwin") return;
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: enabled });
    return;
  }
  const script = path.resolve(process.argv[1] ?? path.join("dist", "electron", "electron", "main.js"));
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: [script],
  });
}

function sendToWindows(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload);
  }
}

function showNotification(projectRoot: string, title: string, body: string): void {
  if (!Notification.isSupported()) return;
  const icon = iconPath(projectRoot);
  const notification = new Notification({
    title,
    body,
    icon: existsSync(icon) ? icon : undefined,
  });
  notification.show();
}

function statusLabel(status: ProcessStatus): string {
  switch (status.state) {
    case "running":
      return `Работает${status.profileName ? `: ${status.profileName}` : ""}`;
    case "starting":
      return "Запуск…";
    case "stopping":
      return "Остановка…";
    case "error":
      return "Ошибка";
    case "stopped":
    default:
      return "Остановлен";
  }
}

function createMainWindow(services: Services): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 1000,
    minHeight: 680,
    frame: false,
    show: false,
    title: "Zaiq",
    backgroundColor: "#0E0E10",
    icon: existsSync(iconPath(services.projectRoot)) ? iconPath(services.projectRoot) : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  window.once("ready-to-show", () => {
    window.show();
  });

  // Tray-only memory mode: при закрытии или сворачивании в трей окно
  // уничтожается полностью (BrowserWindow.destroy), чтобы освободить RAM
  // рендерера и GPU-процессов; в памяти остаётся только лёгкий main-процесс.
  window.on("close", (event) => {
    if (!quitting && services.store.get().closeToTray) {
      event.preventDefault();
      destroyedToTray = true;
      window.destroy();
    }
  });

  window.on("minimize", () => {
    if (services.store.get().minimizeToTray) {
      destroyedToTray = true;
      window.destroy();
    }
  });

  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  const devServerUrl = process.env["VITE_DEV_SERVER_URL"];
  if (devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(path.join(__dirname, "..", "..", "renderer", "index.html"));
  }

  mainWindow = window;
  return window;
}

function showMainWindow(services: Services): void {
  destroyedToTray = false;
  if (mainWindow === null || mainWindow.isDestroyed()) {
    createMainWindow(services);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function refreshTray(services: Services): void {
  if (tray === null) return;
  const status = services.processManager.currentStatus();
  const active = status.state === "running";
  if (trayIconActive !== active) {
    trayIconActive = active;
    try {
      tray.setImage(loadTrayImage(services.projectRoot, active));
    } catch {
      // Значок не критичен — оставляем прежний.
    }
  }
  tray.setToolTip(`Zaiq — ${statusLabel(status)}`);
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu(services, status)));
}

function filterTargetsByDisabled(
  config: TargetsConfig,
  disabledCategories: readonly string[],
): TargetsConfig {
  if (disabledCategories.length === 0) return config;
  const disabled = new Set(disabledCategories.map((category) => category.toLowerCase()));
  const targets = config.targets.filter((target) => !disabled.has(target.category.toLowerCase()));
  return targets.length === config.targets.length ? config : { ...config, targets };
}

function activeTargets(services: Services): TargetsConfig {
  return filterTargetsByDisabled(loadTargets(services.projectRoot), services.store.get().disabledCategories);
}

async function persistSettings(
  services: Services,
  patch: SettingsPatch,
): Promise<ZaiqSettings> {
  const saved = await services.store.save(patch);
  if (patch.autoReaction !== undefined) services.autoReaction.configure(saved.autoReaction);
  if (patch.autoStart !== undefined) applyAutoStart(saved.autoStart);
  if (patch.autoHeal !== undefined) services.autoHeal.configure(saved.autoHeal);

  if (patch.disabledCategories !== undefined) {
    try {
      const info = writeActiveLists(services.projectRoot, saved.disabledCategories);
      services.processManager.log(
        "info",
        `Активные списки обновлены: ${info.mainEntries} доменов в main, ${info.googleEntries} в google`,
      );
    } catch (error) {
      services.processManager.log(
        "warn",
        `Не удалось обновить активные списки: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  const status = services.processManager.currentStatus();
  const restartForServices =
    patch.disabledCategories !== undefined &&
    status.state === "running" &&
    !services.strategyTester.isRunning();

  if (restartForServices) {
    // Движок читает hostlist-файлы при запуске, поэтому для применения
    // выключенных сервисов перезапускаем текущий профиль.
    const profileId = status.profileId ?? saved.presetId;
    try {
      await services.processManager.start(profileId);
      services.processManager.log("info", "Движок перезапущен для применения выбранных сервисов");
    } catch (error) {
      services.processManager.log(
        "warn",
        `Не удалось перезапустить движок после смены сервисов: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  } else if (patch.dnsBypass !== undefined) {
    if (status.state === "running") {
      if (saved.dnsBypass) await services.dnsBypass.apply();
      else await services.dnsBypass.restore();
    }
  }

  sendToWindows(IpcChannels.settingsChangedEvent, saved);
  refreshTray(services);
  return saved;
}

async function refreshProfileCache(services: Services): Promise<void> {
  services.profileList = await services.profiles.list();
  refreshTray(services);
}

async function switchProfileFromTray(services: Services, profileId: string): Promise<void> {
  try {
    await persistSettings(services, { presetId: profileId });
    const state = services.processManager.currentStatus().state;
    if (state === "running" || state === "starting") {
      await services.processManager.start(profileId);
    }
    const profile = services.profileList.find((item) => item.id === profileId);
    showNotification(
      services.projectRoot,
      "Zaiq",
      `Профиль маршрутизации: ${profile?.name ?? profileId}`,
    );
  } catch (error) {
    services.processManager.log(
      "error",
      `Не удалось переключить профиль: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    refreshTray(services);
  }
}

function sendTrayCommand(services: Services, command: TrayCommand): void {
  const existed = mainWindow !== null && !mainWindow.isDestroyed();
  showMainWindow(services);
  const window = mainWindow;
  if (window === null || window.isDestroyed()) return;
  if (existed && !window.webContents.isLoading()) {
    window.webContents.send(IpcChannels.trayCommandEvent, command);
  } else {
    window.webContents.once("did-finish-load", () => {
      window.webContents.send(IpcChannels.trayCommandEvent, command);
    });
  }
}

async function runTrayAction(services: Services, action: () => Promise<void>): Promise<void> {
  if (trayBusy) return;
  trayBusy = true;
  try {
    await action();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    services.processManager.log("error", message);
    showNotification(services.projectRoot, "Zaiq", message);
  } finally {
    trayBusy = false;
    refreshTray(services);
  }
}

async function checkFromTray(services: Services): Promise<void> {
  const report = await services.healthCheck.check(activeTargets(services), {
    timeoutMs: services.store.get().healthTimeoutMs,
  });
  if (report.total > 0) services.healthHistory.record(report, "manual");
  const failed = report.results
    .filter((result) => result.status !== "ok")
    .map((result) => result.category);
  const uniqueFailed = [...new Set(failed)];
  showNotification(
    services.projectRoot,
    report.total === 0 ? "Сервисы выключены" : `Доступно ${report.passed} из ${report.total}`,
    report.total === 0
      ? "Включите нужные сервисы на главной в блоке «Сервисы»"
      : uniqueFailed.length === 0
        ? "Все сервисы отвечают"
        : `Не отвечают: ${uniqueFailed.slice(0, 5).join(", ")}`,
  );
}

function buildTrayMenu(services: Services, status: ProcessStatus): MenuItemConstructorOptions[] {
  const settings = services.store.get();
  const isRunning = status.state === "running" || status.state === "starting";
  const toProfileItem = (profile: ZaiqProfile): MenuItemConstructorOptions => ({
    label: profile.name,
    type: "radio",
    checked: settings.presetId === profile.id,
    click: () => {
      void switchProfileFromTray(services, profile.id);
    },
  });
  const own = services.profileList.filter((profile) => !profile.builtin);
  const builtin = services.profileList.filter((profile) => profile.builtin);
  const profileItems: MenuItemConstructorOptions[] = [];
  if (own.length > 0) {
    profileItems.push({ label: "Мои профили", enabled: false }, ...own.map(toProfileItem));
    if (builtin.length > 0) profileItems.push({ type: "separator" });
  }
  if (builtin.length > 0) {
    profileItems.push({ label: "Встроенные", enabled: false }, ...builtin.map(toProfileItem));
  }
  if (profileItems.length === 0) profileItems.push({ label: "Профили не найдены", enabled: false });

  const current = services.profileList.find((profile) => profile.id === settings.presetId);
  const since = status.state === "running" ? formatClock(status.startedAt) : "";
  const statusLine = `${statusLabel(status)}${since ? ` · с ${since}` : ""}`;
  const proxy = services.tgzaiqfix.getStatus();
  const autoHeal = services.autoHeal.getState();
  const autoHealLine = !autoHeal.enabled
    ? "Auto-Heal: выключен"
    : autoHeal.checking
      ? "Auto-Heal: проверка…"
      : autoHeal.lastCheckAt !== null
        ? `Auto-Heal: следит · проверка в ${formatClock(autoHeal.nextCheckAt) || "—"}`
        : "Auto-Heal: следит";

  return [
    { label: statusLine, enabled: false },
    { label: `Профиль: ${current?.name ?? settings.presetId}`, enabled: false },
    { label: autoHealLine, enabled: false },
    { type: "separator" },
    {
      label: isRunning ? "Выключить" : "Включить",
      enabled: !trayBusy && status.state !== "stopping",
      click: () => {
        void runTrayAction(services, async () => {
          if (isRunning) await services.processManager.stop();
          else await services.processManager.start(settings.presetId);
        });
      },
    },
    {
      label: "Перезапустить",
      enabled: !trayBusy && status.state === "running",
      click: () => {
        void runTrayAction(services, async () => {
          await services.processManager.start(settings.presetId);
        });
      },
    },
    { label: "Профиль", submenu: profileItems },
    {
      label: "Auto-Heal (самовосстановление)",
      type: "checkbox",
      checked: settings.autoHeal,
      click: (item) => {
        void runTrayAction(services, async () => {
          await persistSettings(services, { autoHeal: item.checked });
        });
      },
    },
    { type: "separator" },
    {
      label: `TGzaiqfix: ${proxy.running ? `${proxy.host}:${proxy.port}` : "не запущен"}`,
      enabled: false,
    },
    {
      label: "Скопировать адрес прокси TGzaiqfix",
      enabled: proxy.running,
      click: () => {
        clipboard.writeText(`${proxy.host}:${proxy.port}`);
        showNotification(
          services.projectRoot,
          "Zaiq",
          `Адрес прокси скопирован: ${proxy.host}:${proxy.port}`,
        );
      },
    },
    { type: "separator" },
    {
      label: "Диагностика (Network Doctor)",
      enabled: !trayBusy,
      click: () => {
        sendTrayCommand(services, "open-page:diagnostics");
      },
    },
    {
      label: "Проверить доступность",
      enabled: !trayBusy,
      click: () => {
        void runTrayAction(services, () => checkFromTray(services));
      },
    },
    {
      label: "Аварийная очистка драйвера",
      enabled: !trayBusy,
      click: () => {
        void runTrayAction(services, async () => {
          const result = await services.processManager.cleanup();
          showNotification(
            services.projectRoot,
            "Zaiq",
            result.actions.length > 0 ? result.actions.join("; ") : "Очистка выполнена",
          );
        });
      },
    },
    { type: "separator" },
    { label: "Открыть Zaiq", click: () => showMainWindow(services) },
    {
      label: "Перейти",
      submenu: [
        { label: "Главная", click: () => sendTrayCommand(services, "open-page:dashboard") },
        { label: "Профили", click: () => sendTrayCommand(services, "open-page:profiles") },
        { label: "Списки", click: () => sendTrayCommand(services, "open-page:lists") },
        { label: "Диагностика", click: () => sendTrayCommand(services, "open-page:diagnostics") },
        { label: "Настройки", click: () => sendTrayCommand(services, "open-page:settings") },
        { label: "Помощь", click: () => sendTrayCommand(services, "open-page:help") },
        { label: "О приложении", click: () => sendTrayCommand(services, "open-page:about") },
      ],
    },
    { type: "separator" },
    {
      label: "Полный выход",
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ];
}

function createTray(services: Services): void {
  try {
    const active = services.processManager.currentStatus().state === "running";
    trayIconActive = active;
    tray = new Tray(loadTrayImage(services.projectRoot, active));
  } catch (error) {
    services.processManager.log(
      "warn",
      `Не удалось создать значок трея: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }

  tray.on("click", () => showMainWindow(services));
  tray.on("double-click", () => showMainWindow(services));
  refreshTray(services);
}

function createDesktopShortcut(services: Services): AppShortcut {
  const shortcutPath = path.join(app.getPath("desktop"), "Zaiq.lnk");
  const ico = path.join(services.projectRoot, "assets", "icon.ico");
  const icon = existsSync(ico) ? ico : iconPath(services.projectRoot);
  if (!existsSync(icon)) throw new Error("Не найдена иконка приложения");

  const script = path.resolve(process.argv[1] ?? path.join("dist", "electron", "electron", "main.js"));
  const target = process.execPath;
  const args = app.isPackaged ? "" : `"${script}"`;
  const cwd = app.isPackaged ? path.dirname(process.execPath) : services.projectRoot;

  const created = shell.writeShortcutLink(shortcutPath, "create", {
    target,
    args,
    cwd,
    description: "Zaiq — менеджер сетевых профилей",
    icon,
    iconIndex: 0,
    appUserModelId: "com.zaiq.app",
  });
  if (!created) throw new Error("Не удалось создать ярлык на рабочем столе");
  return { path: shortcutPath, exists: existsSync(shortcutPath) };
}

function registerEmergencyHotkey(services: Services): void {
  const candidates: readonly { accelerator: string; label: string }[] = [
    { accelerator: "Control+Alt+Z", label: "Ctrl + Alt + Z" },
    { accelerator: "Control+Shift+Z", label: "Ctrl + Shift + Z" },
    { accelerator: "Control+Alt+Shift+Z", label: "Ctrl + Alt + Shift + Z" },
  ];

  const action = (): void => {
    const status = services.processManager.currentStatus();
    const active = status.state === "running" || status.state === "starting";
    if (!active) {
      showNotification(services.projectRoot, "Zaiq", "Сетевой движок уже остановлен");
      return;
    }
    void services.processManager.stop().then(() => {
      showNotification(
        services.projectRoot,
        "Zaiq",
        "Аварийная остановка: сетевой движок остановлен",
      );
      refreshTray(services);
    });
  };

  for (const candidate of candidates) {
    if (globalShortcut.register(candidate.accelerator, action)) {
      emergencyHotkeyLabel = candidate.label;
      return;
    }
  }

  emergencyHotkeyLabel = "не зарегистрирована";
  services.processManager.log(
    "warn",
    "Аварийная горячая клавиша недоступна: все варианты заняты другими приложениями",
  );
}

async function isAdmin(): Promise<boolean> {
  if (adminCache !== null) return adminCache;
  if (process.platform !== "win32") {
    adminCache = false;
    return adminCache;
  }
  try {
    await execFileAsync("net", ["session"], { windowsHide: true });
    adminCache = true;
  } catch {
    adminCache = false;
  }
  return adminCache;
}

function resolveLocalIp(): string | null {
  const candidates: { address: string; score: number }[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const info of list ?? []) {
      if (String(info.family) !== "IPv4" || info.internal) continue;
      const address = info.address;
      if (address.startsWith("169.254.")) continue;
      const score = address.startsWith("192.168.")
        ? 3
        : address.startsWith("10.") || /^172\.(1[6-9]|2\d|3[01])\./.test(address)
          ? 2
          : 1;
      candidates.push({ address, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${what} должен быть непустой строкой`);
  }
  return value;
}

function parseAutoReactionPatch(value: unknown): Partial<AutoReactionSettings> {
  if (!isRecord(value)) throw new Error("Некорректные настройки авто-реакции");
  const patch: Partial<AutoReactionSettings> = {};
  if (typeof value["enabled"] === "boolean") patch.enabled = value["enabled"];
  if (typeof value["intervalMs"] === "number") patch.intervalMs = value["intervalMs"];
  if (typeof value["failureThreshold"] === "number") {
    patch.failureThreshold = value["failureThreshold"];
  }
  if (
    value["action"] === "notify" ||
    value["action"] === "restart" ||
    value["action"] === "restart-and-notify"
  ) {
    patch.action = value["action"];
  }
  if (typeof value["cooldownMs"] === "number") patch.cooldownMs = value["cooldownMs"];
  return patch;
}

function parseSettingsPatch(value: unknown): SettingsPatch {
  if (!isRecord(value)) throw new Error("Некорректные настройки");
  const patch: SettingsPatch = {};
  if (typeof value["presetId"] === "string" && value["presetId"].length > 0) {
    patch.presetId = value["presetId"];
  }
  if (typeof value["minimizeToTray"] === "boolean") {
    patch.minimizeToTray = value["minimizeToTray"];
  }
  if (typeof value["closeToTray"] === "boolean") patch.closeToTray = value["closeToTray"];
  if (typeof value["autoStart"] === "boolean") patch.autoStart = value["autoStart"];
  if (typeof value["autoStartEngine"] === "boolean") {
    patch.autoStartEngine = value["autoStartEngine"];
  }
  if (typeof value["healthTimeoutMs"] === "number") {
    patch.healthTimeoutMs = value["healthTimeoutMs"];
  }
  if (typeof value["dnsBypass"] === "boolean") patch.dnsBypass = value["dnsBypass"];
  if (typeof value["autoHeal"] === "boolean") patch.autoHeal = value["autoHeal"];
  if (typeof value["reduceMotion"] === "boolean") patch.reduceMotion = value["reduceMotion"];
  if (Array.isArray(value["disabledCategories"])) {
    patch.disabledCategories = value["disabledCategories"].filter(
      (category): category is string => typeof category === "string",
    );
  }
  if (value["autoReaction"] !== undefined) {
    patch.autoReaction = parseAutoReactionPatch(value["autoReaction"]);
  }
  return patch;
}

function parseHealthOptions(value: unknown): HealthCheckOptions {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error("Некорректные параметры проверки");
  const options: HealthCheckOptions = {};
  if (typeof value["timeoutMs"] === "number") options.timeoutMs = value["timeoutMs"];
  if (typeof value["concurrency"] === "number") options.concurrency = value["concurrency"];
  if (Array.isArray(value["targetKeys"])) {
    options.targetKeys = value["targetKeys"].filter(
      (key): key is string => typeof key === "string",
    );
  }
  return options;
}

function assertListId(value: unknown, listManager: ListManager): ListId {
  const id = requireString(value, "Идентификатор списка");
  if (!listManager.isListId(id)) throw new Error(`Неизвестный список: ${id}`);
  return id;
}

function parseAppFolder(value: unknown): AppFolder {
  if (value === "project" || value === "engine" || value === "lists" || value === "core") {
    return value;
  }
  throw new Error("Неизвестная папка");
}

function parseProfilePatch(value: unknown): ProfilePatch {
  if (!isRecord(value)) throw new Error("Некорректные данные профиля");
  const patch: ProfilePatch = {};
  if (typeof value["name"] === "string") patch.name = value["name"];
  if (typeof value["description"] === "string") patch.description = value["description"];
  if (typeof value["basePresetId"] === "string") patch.basePresetId = value["basePresetId"];
  if (Array.isArray(value["enabledProfiles"])) {
    patch.enabledProfiles = value["enabledProfiles"].filter(
      (name): name is string => typeof name === "string",
    );
  }
  return patch;
}

function parseStrategyOptions(value: unknown): StrategyTestOptions {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error("Некорректные параметры автоподбора");
  const options: StrategyTestOptions = {};
  if (typeof value["timeoutMs"] === "number") options.timeoutMs = value["timeoutMs"];
  if (typeof value["settleMs"] === "number") options.settleMs = value["settleMs"];
  if (Array.isArray(value["targetKeys"])) {
    options.targetKeys = value["targetKeys"].filter(
      (key): key is string => typeof key === "string",
    );
  }
  return options;
}

function getSenderWindow(event: IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

function registerIpc(services: Services): void {
  ipcMain.handle(IpcChannels.appInfo, async (): Promise<AppInfo> => {
    const executable = path.join(services.projectRoot, "runtime", "bin", "zaiq-engine.exe");
    const presetsFile = path.join(services.projectRoot, "config", "presets.json");
    const targetsFile = path.join(services.projectRoot, "config", "targets.json");
    return {
      name: "Zaiq",
      version: resolveAppVersion(services.projectRoot),
      platform: process.platform,
      isAdmin: await isAdmin(),
      projectRoot: services.projectRoot,
      engineDir: path.join(services.projectRoot, "runtime"),
      isPackaged: app.isPackaged,
      engineReady: existsSync(executable) && existsSync(presetsFile) && existsSync(targetsFile),
      emergencyHotkey: emergencyHotkeyLabel,
      localIp: resolveLocalIp(),
    };
  });

  ipcMain.handle(IpcChannels.appOpenFolder, async (_event, rawFolder: unknown): Promise<void> => {
    const folder = parseAppFolder(rawFolder);
    const target =
      folder === "project"
        ? services.projectRoot
        : folder === "engine"
          ? path.join(services.projectRoot, "runtime")
          : folder === "lists"
            ? path.join(services.projectRoot, "runtime", "lists")
            : path.join(services.projectRoot, "core");
    const problem = await shell.openPath(target);
    if (problem) throw new Error(problem);
  });

  ipcMain.handle(IpcChannels.appOpenExternal, async (_event, rawUrl: unknown): Promise<void> => {
    if (typeof rawUrl !== "string" || rawUrl.length > 2048) {
      throw new Error("Некорректная ссылка");
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error("Некорректная ссылка");
    }
    const allowedHosts = new Set(["t.me", "telegram.me", "telegram.org", "github.com"]);
    if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname)) {
      throw new Error("Ссылка недоступна для открытия");
    }
    await shell.openExternal(parsed.toString());
  });

  ipcMain.handle(IpcChannels.tgzaiqfixStatus, (): TGzaiqfixStats => {
    return services.tgzaiqfix.getStatus();
  });

  ipcMain.handle(IpcChannels.tgzaiqfixOpen, async (): Promise<void> => {
    const stats = services.tgzaiqfix.getStatus();
    const link = `tg://proxy?server=${encodeURIComponent(stats.host)}&port=${stats.port}&secret=dd${encodeURIComponent(stats.secret)}`;
    await shell.openExternal(link);
  });

  ipcMain.handle(IpcChannels.tiktokState, (): TikTokState => {
    return services.tiktok.getState();
  });

  ipcMain.handle(IpcChannels.tiktokEnable, (): Promise<TikTokState> => {
    return services.tiktok.enable();
  });

  ipcMain.handle(IpcChannels.tiktokDisable, (): Promise<TikTokState> => {
    return services.tiktok.disable();
  });

  ipcMain.handle(IpcChannels.tiktokOpen, async (): Promise<TikTokState> => {
    const state = await services.tiktok.enable();
    if (state.phase === "connected") {
      await shell.openExternal("https://www.tiktok.com/explore");
    }
    return state;
  });

  ipcMain.handle(IpcChannels.appCreateShortcut, (): AppShortcut => {
    const shortcut = createDesktopShortcut(services);
    services.processManager.log("info", `Ярлык создан: ${shortcut.path}`);
    return shortcut;
  });

  ipcMain.handle(IpcChannels.windowMinimize, (event) => {
    const window = getSenderWindow(event);
    if (window === null) return;
    if (services.store.get().minimizeToTray) {
      destroyedToTray = true;
      window.destroy();
    } else {
      window.minimize();
    }
  });

  ipcMain.handle(IpcChannels.windowToggleMaximize, (event): boolean => {
    const window = getSenderWindow(event);
    if (window === null) return false;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
    return window.isMaximized();
  });

  ipcMain.handle(IpcChannels.windowHide, (event) => {
    const window = getSenderWindow(event);
    if (window === null) return;
    if (services.store.get().closeToTray) {
      destroyedToTray = true;
      window.destroy();
    } else {
      window.close();
    }
  });

  ipcMain.handle(IpcChannels.presetsList, () => loadPresets(services.projectRoot));
  ipcMain.handle(IpcChannels.targetsList, () => loadTargets(services.projectRoot));

  ipcMain.handle(IpcChannels.settingsGet, (): ZaiqSettings => services.store.get());

  ipcMain.handle(IpcChannels.settingsSave, async (_event, rawPatch: unknown): Promise<ZaiqSettings> => {
    const patch = parseSettingsPatch(rawPatch);
    if (patch.presetId !== undefined && !(await services.profiles.has(patch.presetId))) {
      throw new Error(`Профиль не найден: ${patch.presetId}`);
    }
    if (patch.disabledCategories !== undefined) {
      const known = new Set(loadTargets(services.projectRoot).targets.map((target) => target.category));
      patch.disabledCategories = patch.disabledCategories.map((category) => category.trim().toLowerCase());
      const kept = patch.disabledCategories.filter((category) => known.has(category));
      patch.disabledCategories = [...new Set(kept)];
    }
    const saved = await persistSettings(services, patch);
    if (patch.disabledCategories !== undefined) {
      services.processManager.log(
        "info",
        saved.disabledCategories.length === 0
          ? "Все сервисы включены"
          : `Выключены сервисы: ${saved.disabledCategories.join(", ")}`,
      );
    }
    return saved;
  });

  ipcMain.handle(IpcChannels.processStart, async (_event, rawProfileId: unknown): Promise<ProcessStatus> => {
    const profileId = requireString(rawProfileId, "Идентификатор профиля");
    await services.profiles.resolve(profileId);
    await persistSettings(services, { presetId: profileId });
    return services.processManager.start(profileId);
  });

  ipcMain.handle(IpcChannels.processStop, (): Promise<ProcessStatus> => {
    return services.processManager.stop();
  });

  ipcMain.handle(IpcChannels.processStatus, (): Promise<ProcessStatus> => {
    return services.processManager.getStatus();
  });

  ipcMain.handle(IpcChannels.processCleanup, () => services.processManager.cleanup());

  ipcMain.handle(IpcChannels.logsList, (_event, rawLimit: unknown) => {
    const limit = typeof rawLimit === "number" ? rawLimit : undefined;
    return services.processManager.getLogs(limit);
  });

  ipcMain.handle(IpcChannels.logsClear, (): void => {
    services.processManager.clearLogs();
  });

  ipcMain.handle(IpcChannels.profilesList, () => services.profiles.list());

  ipcMain.handle(IpcChannels.profilesClone, async (_event, rawId: unknown, rawName: unknown) => {
    const id = requireString(rawId, "Идентификатор профиля");
    const name = requireString(rawName, "Название профиля");
    const created = await services.profiles.clone(id, name);
    await refreshProfileCache(services);
    return created;
  });

  ipcMain.handle(
    IpcChannels.profilesUpdate,
    async (_event, rawId: unknown, rawPatch: unknown) => {
      const id = requireString(rawId, "Идентификатор профиля");
      const updated = await services.profiles.update(id, parseProfilePatch(rawPatch));
      await refreshProfileCache(services);
      return updated;
    },
  );

  ipcMain.handle(IpcChannels.profilesRemove, async (_event, rawId: unknown): Promise<void> => {
    const id = requireString(rawId, "Идентификатор профиля");
    if (services.store.get().presetId === id) {
      throw new Error("Нельзя удалить профиль, выбранный для запуска");
    }
    await services.profiles.remove(id);
    await refreshProfileCache(services);
  });

  ipcMain.handle(
    IpcChannels.profilesTest,
    async (_event, rawIds: unknown, rawOptions: unknown) => {
      const ids = Array.isArray(rawIds)
        ? rawIds.filter((id): id is string => typeof id === "string")
        : undefined;
      const report = await services.strategyTester.run(ids, parseStrategyOptions(rawOptions));
      await services.strategyTestStore.save(report);
      sendToWindows(IpcChannels.profilesTestFinished, report);
      return report;
    },
  );

  ipcMain.handle(IpcChannels.profilesTestCancel, (): void => {
    services.strategyTester.cancel();
  });

  ipcMain.handle(IpcChannels.profilesTestLast, () => services.strategyTestStore.latest());

  ipcMain.handle(IpcChannels.profilesTestActive, (): boolean =>
    services.strategyTester.isRunning(),
  );

  ipcMain.handle(IpcChannels.listsList, () => services.listManager.list());

  ipcMain.handle(IpcChannels.listsRead, (_event, rawId: unknown) => {
    return services.listManager.read(assertListId(rawId, services.listManager));
  });

  ipcMain.handle(
    IpcChannels.listsSaveUser,
    async (_event, rawId: unknown, rawContent: unknown) => {
      const id = assertListId(rawId, services.listManager);
      const content = typeof rawContent === "string" ? rawContent : "";
      const result = await services.listManager.saveUser(id, content);
      services.processManager.log(
        "info",
        `Список «${result.info.title}» сохранён (${result.info.userEntries} записей)`,
      );
      return result;
    },
  );

  ipcMain.handle(
    IpcChannels.listsAdd,
    async (_event, rawId: unknown, rawContent: unknown, rawOptions: unknown) => {
      const id = assertListId(rawId, services.listManager);
      const content = typeof rawContent === "string" ? rawContent : "";
      const clear = isRecord(rawOptions) && rawOptions["clear"] === true;
      const result = await services.listManager.add(id, content, { clear });
      services.processManager.log(
        "info",
        `Список «${result.info.title}»: добавлено ${result.added}, дублей ${result.duplicates}, отклонено ${result.invalid}`,
      );
      return result;
    },
  );

  ipcMain.handle(IpcChannels.healthCheck, (_event, rawOptions: unknown) => {
    const options = parseHealthOptions(rawOptions);
    return services.healthCheck
      .check(activeTargets(services), options)
      .then((report) => {
        // В историю пишем только полные проверки, а не точечные.
        if (
          (options.targetKeys === undefined || options.targetKeys.length === 0) &&
          report.total > 0
        ) {
          services.healthHistory.record(report, "manual");
        }
        return report;
      });
  });

  ipcMain.handle(IpcChannels.historyList, () => services.healthHistory.list());

  ipcMain.handle(IpcChannels.historyClear, async (): Promise<void> => {
    await services.healthHistory.clear();
  });

  ipcMain.handle(
    IpcChannels.healthCheckSite,
    (_event, rawHost: unknown, rawTimeout: unknown) => {
      const host = requireString(rawHost, "Адрес для проверки");
      const timeoutMs = typeof rawTimeout === "number" ? rawTimeout : undefined;
      return services.healthCheck.checkSite(host, timeoutMs);
    },
  );

  ipcMain.handle(IpcChannels.snapshotsList, () => services.snapshotManager.list());

  ipcMain.handle(IpcChannels.snapshotsCreate, (_event, rawLabel: unknown) => {
    const label = typeof rawLabel === "string" ? rawLabel : undefined;
    return services.snapshotManager.create(label, services.store.get().presetId);
  });

  ipcMain.handle(IpcChannels.snapshotsApply, async (_event, rawId: unknown) => {
    const id = requireString(rawId, "Идентификатор снапшота");
    const result = await services.snapshotManager.apply(id);
    services.processManager.log(
      "info",
      `Снапшот ${id} восстановлен (${result.restored.length} файлов)`,
    );
    return result;
  });

  ipcMain.handle(IpcChannels.snapshotsRemove, async (_event, rawId: unknown): Promise<void> => {
    const id = requireString(rawId, "Идентификатор снапшота");
    await services.snapshotManager.remove(id);
  });

  ipcMain.handle(IpcChannels.autoReactionState, () => services.autoReaction.getState());

  ipcMain.handle(
    IpcChannels.autoReactionConfigure,
    async (_event, rawPatch: unknown) => {
      const patch = parseAutoReactionPatch(rawPatch);
      const state = services.autoReaction.configure(patch);
      await services.store.saveAutoReaction(state.settings);
      return state;
    },
  );

  ipcMain.handle(IpcChannels.autoReactionCheckNow, () => services.autoReaction.checkNow());

  ipcMain.handle(IpcChannels.autoHealState, (): AutoHealState => services.autoHeal.getState());

  ipcMain.handle(IpcChannels.updatesState, (): UpdateState => services.updater.getState());

  ipcMain.handle(IpcChannels.updatesCheck, (): Promise<UpdateState> => services.updater.check());

  ipcMain.handle(IpcChannels.updatesDownload, (): Promise<UpdateState> => services.updater.download());

  ipcMain.handle(IpcChannels.updatesInstall, (): Promise<void> => services.updater.install());

  ipcMain.handle(IpcChannels.doctorRun, (): Promise<DoctorReport> => services.doctor.run());

  ipcMain.handle(IpcChannels.doctorFix, (): Promise<DoctorFixResult> => services.doctor.fix());

  ipcMain.handle(IpcChannels.remoteConfigState, (): RemoteConfigState =>
    services.remoteConfig.getState(),
  );

  ipcMain.handle(IpcChannels.remoteConfigRefresh, (): Promise<RemoteConfigState> =>
    services.remoteConfig.refresh(),
  );
}

async function bootstrap(): Promise<void> {
  const projectRoot = resolveProjectRoot();

  const store = new SettingsStore({ projectRoot });
  const settings = await store.load();
  applyAutoStart(settings.autoStart);
  const profiles = new ProfileStore({ projectRoot });
  const listManager = new ListManager({ projectRoot });

  const dnsBypass = new DnsBypass({
    projectRoot,
    isEnabled: () => store.get().dnsBypass,
    getDisabledCategories: () => store.get().disabledCategories,
    onLog: (level, message) => processManager.log(level, message),
  });
  await dnsBypass.load();

  const processManager = new ProcessManager({
    projectRoot,
    profiles,
    prepare: () => {
      const repaired = listManager.ensureUserFiles();
      writeActiveLists(projectRoot, store.get().disabledCategories);
      return repaired;
    },
    getDisabledCategories: () => store.get().disabledCategories,
    onBeforeStart: () => (dnsBypass.isApplied() ? Promise.resolve() : dnsBypass.apply()),
    onAfterStop: () => dnsBypass.restore(),
    onStatus: (status) => {
      // Во время автоподбора не дёргаем окно и трей на каждый перезапуск профиля:
      // прогресс идёт отдельным каналом, а итоговый статус придёт после теста.
      if (servicesRef?.strategyTester.isRunning() === true) {
        lastEngineState = status.state;
        return;
      }
      sendToWindows(IpcChannels.processStatusEvent, status);
      if (
        status.state === "running" &&
        lastEngineState !== "running" &&
        !servicesRef?.strategyTester.isRunning()
      ) {
        servicesRef?.healthHistory.scheduleSoon();
      }
      lastEngineState = status.state;
      if (servicesRef) refreshTray(servicesRef);
    },
    onLog: (entry: LogEntry) => {
      sendToWindows(IpcChannels.logsEntryEvent, entry);
    },
  });

  const tgzaiqfix = new TGzaiqfix({
    projectRoot,
    onLog: (level, message) => processManager.log(level, message),
  });

  const tiktok = new TikTokBypass({
    projectRoot,
    onLog: (level, message) => processManager.log(level, message),
    onState: (state) => sendToWindows(IpcChannels.tiktokStateEvent, state),
  });
  await tiktok.init();

  const healthCheck = new HealthCheck({
    getStaticHost: (hostname) =>
      dnsBypass.isApplied() && store.get().dnsBypass
        ? dnsBypass.getOverrideAddress(hostname)
        : null,
  });
  const snapshotManager = new SnapshotManager({ projectRoot });

  const loadEnabledTargets = (): TargetsConfig =>
    filterTargetsByDisabled(loadTargets(projectRoot), store.get().disabledCategories);

  const autoReaction = new AutoReaction({
    healthCheck,
    processManager,
    loadTargets: loadEnabledTargets,
    getFallbackPresetId: () => store.get().presetId,
    initialSettings: settings.autoReaction,
    isPaused: () => servicesRef?.strategyTester.isRunning() === true,
    onAction: (message: string) => sendToWindows(IpcChannels.autoReactionEvent, message),
    notify: (title: string, body: string) => showNotification(projectRoot, title, body),
    onLog: (level, message) => processManager.log(level, message),
  });

  const strategyTester = new StrategyTester({
    processManager,
    healthCheck,
    profiles,
    loadTargets: loadEnabledTargets,
    onProgress: (progress) => sendToWindows(IpcChannels.profilesTestProgress, progress),
    onLog: (level, message) => processManager.log(level, message),
  });

  const strategyTestStore = new StrategyTestStore({
    projectRoot,
    onLog: (level, message) => processManager.log(level, message),
  });
  await strategyTestStore.load();

  const healthHistory = new HealthHistory({
    projectRoot,
    runCheck: () =>
      healthCheck.check(loadEnabledTargets(), { timeoutMs: store.get().healthTimeoutMs }),
    getContext: () => {
      const status = processManager.currentStatus();
      return {
        // Во время автоподбора движок перезапускается — такие замеры не пишем.
        engineRunning: status.state === "running" && !strategyTester.isRunning(),
        profileName: status.profileName,
      };
    },
    onPoint: (point) => sendToWindows(IpcChannels.historyPointEvent, point),
    onLog: (level, message) => processManager.log(level, message),
  });
  await healthHistory.load();
  healthHistory.start();

  const remoteConfig = new RemoteConfigService({
    projectRoot,
    onLog: (level, message) => processManager.log(level, message),
    onState: (state) => sendToWindows(IpcChannels.remoteConfigEvent, state),
    onApplied: async () => {
      await dnsBypass.load();
      await dnsBypass.refresh();
      if (servicesRef !== null) {
        servicesRef.profileList = await servicesRef.profiles.list();
        refreshTray(servicesRef);
      }
      const status = processManager.currentStatus();
      if (status.state === "running" && !strategyTester.isRunning()) {
        const profileId = status.profileId ?? store.get().presetId;
        await processManager.start(profileId);
      }
    },
  });

  const autoHeal = new AutoHealService({
    processManager,
    strategyTestStore,
    getFallbackProfileId: () => store.get().presetId,
    resolveProfileName: (profileId) =>
      servicesRef?.profileList.find((profile) => profile.id === profileId)?.name ?? profileId,
    initialEnabled: settings.autoHeal,
    isPaused: () => servicesRef?.strategyTester.isRunning() === true,
    switchProfile: async (profileId) => {
      if (servicesRef === null) throw new Error("Приложение ещё не готово");
      await persistSettings(servicesRef, { presetId: profileId });
      await processManager.start(profileId);
    },
    notify: (title, body) => showNotification(projectRoot, title, body),
    onState: (state) => sendToWindows(IpcChannels.autoHealStateEvent, state),
    onLog: (level, message) => processManager.log(level, message),
  });

  const updater = new UpdaterService({
    currentVersion: resolveAppVersion(projectRoot),
    tempRoot: app.getPath("temp"),
    beforeInstall: async () => {
      await processManager.cleanup();
      await dnsBypass.restore();
      await tgzaiqfix.stop();
      tiktok.shutdownSync();
    },
    onQuit: () => {
      quitting = true;
      app.quit();
    },
    onState: (state) => sendToWindows(IpcChannels.updatesStateEvent, state),
    onLog: (level, message) => processManager.log(level, message),
  });

  const doctor = new NetworkDoctor({
    projectRoot,
    isAdmin,
    processManager,
    dnsBypass,
    healthCheck,
    tgzaiqfix,
    tiktok,
    store,
    loadTargets: () => loadTargets(projectRoot),
    onLog: (level, message) => processManager.log(level, message),
  });

  const services: Services = {
    projectRoot,
    store,
    profiles,
    profileList: [],
    processManager,
    listManager,
    healthCheck,
    snapshotManager,
    autoReaction,
    strategyTester,
    strategyTestStore,
    healthHistory,
    dnsBypass,
    tgzaiqfix,
    tiktok,
    autoHeal,
    updater,
    remoteConfig,
    doctor,
  };
  // Убираем временные записи hosts, оставшиеся после аварийного завершения.
  await dnsBypass.restore();
  // Встроенный прокси Telegram живёт ровно столько, сколько запущен Zaiq.
  void tgzaiqfix.start().catch(() => {
    // Причина уже записана в лог внутри TGzaiqfix.
  });
  servicesRef = services;
  services.profileList = await profiles.list();

  registerIpc(services);
  createMainWindow(services);
  createTray(services);
  registerEmergencyHotkey(services);

  // Удалённая конфигурация: фоновая загрузка манифеста и проверенных файлов.
  void remoteConfig.refresh();
  // Проверка обновлений на GitHub — с задержкой, чтобы не тормозить запуск.
  updater.scheduleStartupCheck(6000);

  // TikTok-обход: если он был включён при прошлом выходе, поднимаем автоматически.
  if (tiktok.shouldAutoStart()) {
    void tiktok.startIfEnabled();
  }

  if (settings.autoStartEngine) {
    void processManager.start(settings.presetId).catch((error: unknown) => {
      processManager.log(
        "error",
        `Автозапуск профиля не удался: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(services);
    else showMainWindow(services);
  });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  // Меньше ресурсов на GPU-процесс и фоновые сервисы Chromium: интерфейс Zaiq простой.
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-features", "MediaRouter,HardwareMediaKeyHandling,OptimizationHints");
  app.setAppUserModelId("com.zaiq.app");

  app.on("second-instance", () => {
    if (servicesRef) showMainWindow(servicesRef);
  });

  app.on("window-all-closed", () => {
    // В трей-режиме окно уничтожено намеренно — приложение продолжает жить в трее.
    if (process.platform !== "darwin" && !destroyedToTray) app.quit();
  });

  app.on("before-quit", (event) => {
    quitting = true;
    servicesRef?.autoReaction.stop();
    servicesRef?.autoHeal.shutdown();
    servicesRef?.healthHistory.stop();
    void servicesRef?.tgzaiqfix.stop();
    servicesRef?.tiktok.shutdownSync();
    void servicesRef?.dnsBypass.restore();
    const manager = servicesRef?.processManager;
    if (manager === undefined) return;
    const status = manager.currentStatus();
    const active = status.state === "running" || status.state === "starting";
    if (active && !shutdownStarted) {
      shutdownStarted = true;
      event.preventDefault();
      void manager.stop().finally(() => {
        app.quit();
      });
    }
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    void servicesRef?.tgzaiqfix.stop();
    servicesRef?.tiktok.shutdownSync();
    tray?.destroy();
    tray = null;
  });

  void app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      console.error("Zaiq: критическая ошибка запуска", error);
      app.quit();
    });
}
