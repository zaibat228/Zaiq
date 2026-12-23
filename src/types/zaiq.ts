/**
 * Контракты Zaiq.
 *
 * Этот модуль используется и рендерером (src/), и Electron-процессом
 * (electron/), поэтому здесь не должно быть зависимостей от Node.js
 * или DOM API. Только строгие типы без `any`.
 */

// ---------------------------------------------------------------------------
// Конфигурация пресетов (config/presets.json)
// ---------------------------------------------------------------------------

export type PresetGroup =
  | "base"
  | "alt"
  | "fake-tls-auto"
  | "simple-fake"
  | "experimental";

export interface PresetTemplate {
  name: string;
  args: string[];
}

export interface PresetProfile {
  name: string;
  args: string[];
}

export interface Preset {
  id: string;
  name: string;
  group: PresetGroup;
  file: string;
  globalArgs: string[];
  templates: PresetTemplate[];
  profiles: PresetProfile[];
  args: string[];
  placeholders: string[];
}

export interface GameFilterDefaults {
  tcp: string;
  udp: string;
  modes: string[];
}

export interface YoutubeWsDefaults {
  settingsFile: string;
  defaultMode: string;
}

export interface PresetDefaults {
  variables: Record<string, string>;
  gameFilter: GameFilterDefaults;
  youtubeWS: YoutubeWsDefaults;
}

export interface EnginePaths {
  bin: string;
  lists: string;
  lua: string;
  utils: string;
}

export interface PresetsConfig {
  version: number;
  generatedAt: string;
  source: string;
  executable: string;
  paths: EnginePaths;
  defaults: PresetDefaults;
  presets: Preset[];
}

// ---------------------------------------------------------------------------
// Цели проверки сети (config/targets.json)
// ---------------------------------------------------------------------------

export type TargetKind = "https" | "ping";

export interface HttpsTarget {
  key: string;
  category: string;
  kind: "https";
  url: string;
}

export interface PingTarget {
  key: string;
  category: string;
  kind: "ping";
  host: string;
}

export type CheckTarget = HttpsTarget | PingTarget;

export interface TargetListMeta {
  path: string;
  entries: number;
  description: string;
}

export interface TargetsConfig {
  version: number;
  generatedAt: string;
  source: string;
  targets: CheckTarget[];
  lists: Record<string, TargetListMeta>;
  userLists: string[];
}

// ---------------------------------------------------------------------------
// Сетевой процесс и драйвер перехвата
// ---------------------------------------------------------------------------

export type ProcessState =
  | "stopped"
  | "starting"
  | "running"
  | "stopping"
  | "error";

export type DriverServiceState =
  | "running"
  | "stopped"
  | "absent"
  | "unknown";

export interface DriverStatus {
  filePresent: boolean;
  serviceState: DriverServiceState;
}

export interface ProcessStatus {
  state: ProcessState;
  pid: number | null;
  presetId: string | null;
  presetName: string | null;
  profileId: string | null;
  profileName: string | null;
  startedAt: string | null;
  uptimeMs: number;
  lastExitCode: number | null;
  error: string | null;
  driver: DriverStatus;
  duplicatePids: number[];
}

export interface CleanupResult {
  killedPids: number[];
  serviceFound: boolean;
  serviceStopped: boolean;
  actions: string[];
  status: ProcessStatus;
}

// ---------------------------------------------------------------------------
// Логи процесса
// ---------------------------------------------------------------------------

export type LogLevel = "info" | "warn" | "error";
export type LogStream = "system" | "stdout" | "stderr";

export interface LogEntry {
  id: number;
  timestamp: string;
  level: LogLevel;
  stream: LogStream;
  message: string;
}

export interface LogSnapshot {
  entries: LogEntry[];
  total: number;
}

// ---------------------------------------------------------------------------
// Списки домены/IP
// ---------------------------------------------------------------------------

export type ListId =
  | "main"
  | "google"
  | "exclude"
  | "ipset-all"
  | "ipset-exclude";

export type ListKind = "domains" | "ipset";

export interface ListInfo {
  id: ListId;
  title: string;
  description: string;
  kind: ListKind;
  fileName: string;
  path: string;
  exists: boolean;
  entries: number;
  userFileName: string | null;
  userPath: string | null;
  userExists: boolean;
  userEntries: number;
  editable: boolean;
}

export interface ListContent {
  info: ListInfo;
  text: string;
  userText: string;
}

export interface ListSaveResult {
  info: ListInfo;
  warnings: string[];
  restartRequired: boolean;
}

export interface ListBulkAddOptions {
  clear?: boolean;
}

export interface ListBulkAddResult {
  added: number;
  duplicates: number;
  invalid: number;
  cleared: number;
  invalidEntries: string[];
  info: ListInfo;
  userText: string;
  restartRequired: boolean;
}

// ---------------------------------------------------------------------------
// Проверка сети
// ---------------------------------------------------------------------------

export type HealthStatus = "ok" | "fail" | "timeout";

export interface TargetCheckResult {
  key: string;
  category: string;
  kind: TargetKind;
  target: string;
  status: HealthStatus;
  latencyMs: number | null;
  httpStatus: number | null;
  error: string | null;
}

export interface HealthReport {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  total: number;
  passed: number;
  failed: number;
  results: TargetCheckResult[];
}

export interface HealthCheckOptions {
  timeoutMs?: number;
  concurrency?: number;
  targetKeys?: string[];
  /** Остановить проверку после указанного числа неудачных целей (для автоподбора). */
  failFast?: number;
}

export type HealthHistorySource = "auto" | "manual";

export interface HealthHistoryCategory {
  name: string;
  passed: number;
  total: number;
}

/** Одна точка истории доступности. */
export interface HealthHistoryPoint {
  at: string;
  source: HealthHistorySource;
  engineRunning: boolean;
  profileName: string | null;
  total: number;
  passed: number;
  avgLatencyMs: number | null;
  categories: HealthHistoryCategory[];
}

/** Команда, пришедшая из меню трея в окно. */
export type TrayCommand =
  | "open-page:dashboard"
  | "open-page:profiles"
  | "open-page:lists"
  | "open-page:diagnostics"
  | "open-page:settings"
  | "open-page:help"
  | "open-page:about";

// ---------------------------------------------------------------------------
// Профили Zaiq (шаблоны маршрутизации + пользовательские настройки)
// ---------------------------------------------------------------------------

export interface ZaiqProfile {
  id: string;
  name: string;
  description: string;
  basePresetId: string;
  enabledProfiles: string[];
  builtin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfilePatch {
  name?: string;
  description?: string;
  basePresetId?: string;
  enabledProfiles?: string[];
}

export type StrategyTestState = "running" | "done" | "error";

export interface StrategyTestResult {
  profileId: string;
  profileName: string;
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  score: number;
  error: string | null;
}

export interface StrategyTestProgress extends StrategyTestResult {
  index: number;
  totalProfiles: number;
  state: StrategyTestState;
}

export interface StrategyTestOptions {
  timeoutMs?: number;
  settleMs?: number;
  targetKeys?: string[];
}

export interface StrategyTestReport {
  startedAt: string;
  finishedAt: string;
  cancelled: boolean;
  results: StrategyTestResult[];
}

// ---------------------------------------------------------------------------
// Снапшоты
// ---------------------------------------------------------------------------

export interface SnapshotFile {
  path: string;
  bytes: number;
}

export interface SnapshotMeta {
  id: string;
  label: string;
  createdAt: string;
  presetId: string | null;
  files: SnapshotFile[];
  totalBytes: number;
}

export interface SnapshotApplyResult {
  meta: SnapshotMeta;
  restored: string[];
  missing: string[];
  restartRequired: boolean;
}

// ---------------------------------------------------------------------------
// Авто-реакция
// ---------------------------------------------------------------------------

export type AutoReactionAction = "notify" | "restart" | "restart-and-notify";

export interface AutoReactionSettings {
  enabled: boolean;
  intervalMs: number;
  failureThreshold: number;
  action: AutoReactionAction;
  cooldownMs: number;
}

export interface AutoReactionState {
  settings: AutoReactionSettings;
  running: boolean;
  lastCheckAt: string | null;
  consecutiveFailures: number;
  lastActionAt: string | null;
  lastAction: string | null;
}

// ---------------------------------------------------------------------------
// Настройки приложения
// ---------------------------------------------------------------------------

export interface ZaiqSettings {
  presetId: string;
  minimizeToTray: boolean;
  closeToTray: boolean;
  autoStart: boolean;
  autoStartEngine: boolean;
  healthTimeoutMs: number;
  /** Подменять заражённые DNS-ответы через DoH на время работы движка. */
  dnsBypass: boolean;
  /** Категории сервисов, выключенные пользователем: скрыты на главной и не проверяются. */
  disabledCategories: string[];
  /** Auto-Heal: самовосстановление обхода при падении контрольных URL. */
  autoHeal: boolean;
  /** Упростить анимации и снизить нагрузку на отрисовку. */
  reduceMotion: boolean;
  autoReaction: AutoReactionSettings;
}

export interface SettingsPatch {
  presetId?: string;
  minimizeToTray?: boolean;
  closeToTray?: boolean;
  autoStart?: boolean;
  autoStartEngine?: boolean;
  healthTimeoutMs?: number;
  dnsBypass?: boolean;
  disabledCategories?: string[];
  autoHeal?: boolean;
  reduceMotion?: boolean;
  autoReaction?: Partial<AutoReactionSettings>;
}

// ---------------------------------------------------------------------------
// Auto-Heal
// ---------------------------------------------------------------------------

export interface AutoHealState {
  enabled: boolean;
  running: boolean;
  checking: boolean;
  lastCheckAt: string | null;
  nextCheckAt: string | null;
  lastActionAt: string | null;
  lastAction: string | null;
  lastError: string | null;
}

// ---------------------------------------------------------------------------
// Remote Config (удалённые списки доменов и пресеты стратегий)
// ---------------------------------------------------------------------------

export type RemoteConfigStatus = "local" | "updated" | "up-to-date" | "error";

export interface RemoteConfigState {
  status: RemoteConfigStatus;
  checkedAt: string | null;
  applied: string[];
  skipped: string[];
  error: string | null;
}

// ---------------------------------------------------------------------------
// Обновления приложения (GitHub Releases)
// ---------------------------------------------------------------------------

export type UpdatePhase =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "ready"
  | "installing"
  | "error";

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseName: string;
  body: string;
  releaseUrl: string;
  publishedAt: string | null;
  assetName: string | null;
  assetUrl: string | null;
  assetSize: number | null;
}

export interface UpdateState {
  phase: UpdatePhase;
  info: UpdateInfo | null;
  percent: number;
  transferredBytes: number;
  totalBytes: number;
  filePath: string | null;
  error: string | null;
  checkedAt: string | null;
}

// ---------------------------------------------------------------------------
// Network Doctor (чек-лист диагностики и автоисправление)
// ---------------------------------------------------------------------------

export type DoctorStatus = "ok" | "warn" | "fail" | "pending" | "running";

export interface DoctorCheck {
  id: string;
  title: string;
  status: DoctorStatus;
  detail: string;
  fixable: boolean;
}

export interface DoctorReport {
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  checks: DoctorCheck[];
  summary: string;
}

export interface DoctorFixResult {
  actions: string[];
  report: DoctorReport;
}

export interface TGzaiqfixStats {
  running: boolean;
  host: string;
  port: number;
  secret: string;
  activeConnections: number;
  totalConnections: number;
  bytesUp: number;
  bytesDown: number;
  lastError: string | null;
}

// ---------------------------------------------------------------------------
// TikTok-обход: встроенный автоподбор зарубежного сервера и PAC-прокси
// ---------------------------------------------------------------------------

export type TikTokPhase = "off" | "starting" | "connected" | "error";

export interface TikTokState {
  phase: TikTokPhase;
  enabled: boolean;
  /** Код страны выхода (например, DE, NL, US). */
  country: string | null;
  /** Название страны на русском. */
  countryName: string | null;
  /** Задержка проверенного сервера, мс. */
  latencyMs: number | null;
  /** Сколько рабочих серверов в резерве (включая активный). */
  poolSize: number;
  /** Сколько кандидатов проверено в текущем подборе. */
  checked: number;
  error: string | null;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Приложение и IPC
// ---------------------------------------------------------------------------

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  isAdmin: boolean;
  projectRoot: string;
  engineDir: string;
  isPackaged: boolean;
  engineReady: boolean;
  emergencyHotkey: string;
  /** Локальный IPv4-адрес активного интерфейса (для карточки «IP / маршрут»). */
  localIp: string | null;
}

export interface AppShortcut {
  path: string;
  exists: boolean;
}

export interface WindowControls {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<boolean>;
  hide(): Promise<void>;
}

export type Unsubscribe = () => void;

export type AppFolder = "project" | "engine" | "lists" | "core";

export interface ZaiqApi {
  readonly platform: string;

  app: {
    info(): Promise<AppInfo>;
    openFolder(folder: AppFolder): Promise<void>;
    openExternal(url: string): Promise<void>;
    createShortcut(): Promise<AppShortcut>;
    window: WindowControls;
    /** Команды из меню трея (например, открыть нужную вкладку). */
    onTrayCommand(callback: (command: TrayCommand) => void): Unsubscribe;
  };

  presets: {
    list(): Promise<PresetsConfig>;
  };

  targets: {
    list(): Promise<TargetsConfig>;
  };

  settings: {
    get(): Promise<ZaiqSettings>;
    save(patch: SettingsPatch): Promise<ZaiqSettings>;
    onChange(callback: (settings: ZaiqSettings) => void): Unsubscribe;
  };

  tgzaiqfix: {
    /** Состояние встроенного локального прокси TGzaiqfix для Telegram. */
    status(): Promise<TGzaiqfixStats>;
    /** Открыть в Telegram/Telegram окно подключения к прокси TGzaiqfix. */
    open(): Promise<void>;
  };

  tiktok: {
    /** Текущее состояние TikTok-обхода. */
    state(): Promise<TikTokState>;
    /** Включить обход: подобрать сервер, поднять прокси и прописать PAC. */
    enable(): Promise<TikTokState>;
    /** Выключить обход и вернуть системные настройки прокси. */
    disable(): Promise<TikTokState>;
    /** Включить (если нужно) и открыть TikTok в браузере по умолчанию. */
    open(): Promise<TikTokState>;
    onState(callback: (state: TikTokState) => void): Unsubscribe;
  };

  process: {
    start(profileId: string): Promise<ProcessStatus>;
    stop(): Promise<ProcessStatus>;
    status(): Promise<ProcessStatus>;
    cleanup(): Promise<CleanupResult>;
    onStatus(callback: (status: ProcessStatus) => void): Unsubscribe;
  };

  profiles: {
    list(): Promise<ZaiqProfile[]>;
    clone(id: string, name: string): Promise<ZaiqProfile>;
    update(id: string, patch: ProfilePatch): Promise<ZaiqProfile>;
    remove(id: string): Promise<void>;
    test(profileIds?: string[], options?: StrategyTestOptions): Promise<StrategyTestReport>;
    cancelTest(): Promise<void>;
    /** Последний сохранённый отчёт автоподбора (core/strategy-tests.json). */
    lastTest(): Promise<StrategyTestReport | null>;
    /** Идёт ли автоподбор прямо сейчас. */
    isTesting(): Promise<boolean>;
    onTestProgress(callback: (progress: StrategyTestProgress) => void): Unsubscribe;
    onTestFinished(callback: (report: StrategyTestReport) => void): Unsubscribe;
  };

  logs: {
    list(limit?: number): Promise<LogSnapshot>;
    clear(): Promise<void>;
    onEntry(callback: (entry: LogEntry) => void): Unsubscribe;
  };

  lists: {
    list(): Promise<ListInfo[]>;
    read(id: ListId): Promise<ListContent>;
    saveUser(id: ListId, content: string): Promise<ListSaveResult>;
    add(id: ListId, content: string, options?: ListBulkAddOptions): Promise<ListBulkAddResult>;
  };

  health: {
    check(options?: HealthCheckOptions): Promise<HealthReport>;
    checkSite(host: string, timeoutMs?: number): Promise<TargetCheckResult>;
  };

  history: {
    list(): Promise<HealthHistoryPoint[]>;
    clear(): Promise<void>;
    onPoint(callback: (point: HealthHistoryPoint) => void): Unsubscribe;
  };

  snapshots: {
    list(): Promise<SnapshotMeta[]>;
    create(label?: string): Promise<SnapshotMeta>;
    apply(id: string): Promise<SnapshotApplyResult>;
    remove(id: string): Promise<void>;
  };

  autoReaction: {
    state(): Promise<AutoReactionState>;
    configure(patch: Partial<AutoReactionSettings>): Promise<AutoReactionState>;
    checkNow(): Promise<HealthReport>;
    onAction(callback: (message: string) => void): Unsubscribe;
  };

  autoHeal: {
    state(): Promise<AutoHealState>;
    onState(callback: (state: AutoHealState) => void): Unsubscribe;
  };

  updates: {
    state(): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    download(): Promise<UpdateState>;
    install(): Promise<void>;
    onState(callback: (state: UpdateState) => void): Unsubscribe;
  };

  doctor: {
    run(): Promise<DoctorReport>;
    fix(): Promise<DoctorFixResult>;
  };

  remoteConfig: {
    state(): Promise<RemoteConfigState>;
    refresh(): Promise<RemoteConfigState>;
    onState(callback: (state: RemoteConfigState) => void): Unsubscribe;
  };
}
