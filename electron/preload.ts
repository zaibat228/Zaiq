import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IpcChannels } from "./ipcChannels";
import type {
  AppFolder,
  AppInfo,
  AppShortcut,
  AutoHealState,
  AutoReactionSettings,
  AutoReactionState,
  CleanupResult,
  DoctorFixResult,
  DoctorReport,
  HealthCheckOptions,
  HealthHistoryPoint,
  HealthReport,
  ListBulkAddOptions,
  ListBulkAddResult,
  ListContent,
  ListId,
  ListInfo,
  ListSaveResult,
  LogEntry,
  LogSnapshot,
  PresetsConfig,
  ProcessStatus,
  ProfilePatch,
  RemoteConfigState,
  SettingsPatch,
  SnapshotApplyResult,
  SnapshotMeta,
  StrategyTestOptions,
  StrategyTestProgress,
  StrategyTestReport,
  TargetCheckResult,
  TargetsConfig,
  TGzaiqfixStats,
  TikTokState,
  TrayCommand,
  Unsubscribe,
  UpdateState,
  ZaiqApi,
  ZaiqProfile,
  ZaiqSettings,
} from "../src/types/zaiq";

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = await ipcRenderer.invoke(channel, ...args);
  return result as T;
}

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: T): void => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: ZaiqApi = {
  platform: process.platform,

  app: {
    info: () => invoke<AppInfo>(IpcChannels.appInfo),
    openFolder: (folder: AppFolder) => invoke<void>(IpcChannels.appOpenFolder, folder),
    openExternal: (url: string) => invoke<void>(IpcChannels.appOpenExternal, url),
    createShortcut: () => invoke<AppShortcut>(IpcChannels.appCreateShortcut),
    window: {
      minimize: () => invoke<void>(IpcChannels.windowMinimize),
      toggleMaximize: () => invoke<boolean>(IpcChannels.windowToggleMaximize),
      hide: () => invoke<void>(IpcChannels.windowHide),
    },
    onTrayCommand: (callback: (command: TrayCommand) => void) =>
      subscribe<TrayCommand>(IpcChannels.trayCommandEvent, callback),
  },

  presets: {
    list: () => invoke<PresetsConfig>(IpcChannels.presetsList),
  },

  targets: {
    list: () => invoke<TargetsConfig>(IpcChannels.targetsList),
  },

  settings: {
    get: () => invoke<ZaiqSettings>(IpcChannels.settingsGet),
    save: (patch: SettingsPatch) => invoke<ZaiqSettings>(IpcChannels.settingsSave, patch),
    onChange: (callback: (settings: ZaiqSettings) => void) =>
      subscribe<ZaiqSettings>(IpcChannels.settingsChangedEvent, callback),
  },

  tgzaiqfix: {
    status: () => invoke<TGzaiqfixStats>(IpcChannels.tgzaiqfixStatus),
    open: () => invoke<void>(IpcChannels.tgzaiqfixOpen),
  },

  tiktok: {
    state: () => invoke<TikTokState>(IpcChannels.tiktokState),
    enable: () => invoke<TikTokState>(IpcChannels.tiktokEnable),
    disable: () => invoke<TikTokState>(IpcChannels.tiktokDisable),
    open: () => invoke<TikTokState>(IpcChannels.tiktokOpen),
    onState: (callback: (state: TikTokState) => void) =>
      subscribe<TikTokState>(IpcChannels.tiktokStateEvent, callback),
  },

  process: {
    start: (profileId: string) => invoke<ProcessStatus>(IpcChannels.processStart, profileId),
    stop: () => invoke<ProcessStatus>(IpcChannels.processStop),
    status: () => invoke<ProcessStatus>(IpcChannels.processStatus),
    cleanup: () => invoke<CleanupResult>(IpcChannels.processCleanup),
    onStatus: (callback: (status: ProcessStatus) => void) =>
      subscribe<ProcessStatus>(IpcChannels.processStatusEvent, callback),
  },

  profiles: {
    list: () => invoke<ZaiqProfile[]>(IpcChannels.profilesList),
    clone: (id: string, name: string) => invoke<ZaiqProfile>(IpcChannels.profilesClone, id, name),
    update: (id: string, patch: ProfilePatch) =>
      invoke<ZaiqProfile>(IpcChannels.profilesUpdate, id, patch),
    remove: (id: string) => invoke<void>(IpcChannels.profilesRemove, id),
    test: (profileIds?: string[], options?: StrategyTestOptions) =>
      invoke<StrategyTestReport>(IpcChannels.profilesTest, profileIds, options),
    cancelTest: () => invoke<void>(IpcChannels.profilesTestCancel),
    lastTest: () => invoke<StrategyTestReport | null>(IpcChannels.profilesTestLast),
    isTesting: () => invoke<boolean>(IpcChannels.profilesTestActive),
    onTestProgress: (callback: (progress: StrategyTestProgress) => void) =>
      subscribe<StrategyTestProgress>(IpcChannels.profilesTestProgress, callback),
    onTestFinished: (callback: (report: StrategyTestReport) => void) =>
      subscribe<StrategyTestReport>(IpcChannels.profilesTestFinished, callback),
  },

  logs: {
    list: (limit?: number) => invoke<LogSnapshot>(IpcChannels.logsList, limit),
    clear: () => invoke<void>(IpcChannels.logsClear),
    onEntry: (callback: (entry: LogEntry) => void) =>
      subscribe<LogEntry>(IpcChannels.logsEntryEvent, callback),
  },

  lists: {
    list: () => invoke<ListInfo[]>(IpcChannels.listsList),
    read: (id: ListId) => invoke<ListContent>(IpcChannels.listsRead, id),
    saveUser: (id: ListId, content: string) =>
      invoke<ListSaveResult>(IpcChannels.listsSaveUser, id, content),
    add: (id: ListId, content: string, options?: ListBulkAddOptions) =>
      invoke<ListBulkAddResult>(IpcChannels.listsAdd, id, content, options),
  },

  health: {
    check: (options?: HealthCheckOptions) =>
      invoke<HealthReport>(IpcChannels.healthCheck, options),
    checkSite: (host: string, timeoutMs?: number) =>
      invoke<TargetCheckResult>(IpcChannels.healthCheckSite, host, timeoutMs),
  },

  history: {
    list: () => invoke<HealthHistoryPoint[]>(IpcChannels.historyList),
    clear: () => invoke<void>(IpcChannels.historyClear),
    onPoint: (callback: (point: HealthHistoryPoint) => void) =>
      subscribe<HealthHistoryPoint>(IpcChannels.historyPointEvent, callback),
  },

  snapshots: {
    list: () => invoke<SnapshotMeta[]>(IpcChannels.snapshotsList),
    create: (label?: string) => invoke<SnapshotMeta>(IpcChannels.snapshotsCreate, label),
    apply: (id: string) => invoke<SnapshotApplyResult>(IpcChannels.snapshotsApply, id),
    remove: (id: string) => invoke<void>(IpcChannels.snapshotsRemove, id),
  },

  autoReaction: {
    state: () => invoke<AutoReactionState>(IpcChannels.autoReactionState),
    configure: (patch: Partial<AutoReactionSettings>) =>
      invoke<AutoReactionState>(IpcChannels.autoReactionConfigure, patch),
    checkNow: () => invoke<HealthReport>(IpcChannels.autoReactionCheckNow),
    onAction: (callback: (message: string) => void) =>
      subscribe<string>(IpcChannels.autoReactionEvent, callback),
  },

  autoHeal: {
    state: () => invoke<AutoHealState>(IpcChannels.autoHealState),
    onState: (callback: (state: AutoHealState) => void) =>
      subscribe<AutoHealState>(IpcChannels.autoHealStateEvent, callback),
  },

  updates: {
    state: () => invoke<UpdateState>(IpcChannels.updatesState),
    check: () => invoke<UpdateState>(IpcChannels.updatesCheck),
    download: () => invoke<UpdateState>(IpcChannels.updatesDownload),
    install: () => invoke<void>(IpcChannels.updatesInstall),
    onState: (callback: (state: UpdateState) => void) =>
      subscribe<UpdateState>(IpcChannels.updatesStateEvent, callback),
  },

  doctor: {
    run: () => invoke<DoctorReport>(IpcChannels.doctorRun),
    fix: () => invoke<DoctorFixResult>(IpcChannels.doctorFix),
  },

  remoteConfig: {
    state: () => invoke<RemoteConfigState>(IpcChannels.remoteConfigState),
    refresh: () => invoke<RemoteConfigState>(IpcChannels.remoteConfigRefresh),
    onState: (callback: (state: RemoteConfigState) => void) =>
      subscribe<RemoteConfigState>(IpcChannels.remoteConfigEvent, callback),
  },
};

contextBridge.exposeInMainWorld("zaiqAPI", api);
