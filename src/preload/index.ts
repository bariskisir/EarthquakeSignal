import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IpcChannel, type EarthquakeSignalApi } from '@shared/IpcChannel'
import type {
  EarthquakeNotificationOpenEvent,
  EarthquakeReceivedEvent,
  EarthquakeServiceStatus,
  SidebarState,
  UpdateStateEvent,
} from '@shared/types'

const subscribe = <T>(channel: IpcChannel, listener: (payload: T) => void): (() => void) => {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: EarthquakeSignalApi = {
  bootstrap: () => ipcRenderer.invoke(IpcChannel.AppBootstrap),
  saveSettings: (patch) => ipcRenderer.invoke(IpcChannel.SettingsSave, patch),
  getSession: (id) => ipcRenderer.invoke(IpcChannel.SessionGet, id),
  renameSession: (id, title) => ipcRenderer.invoke(IpcChannel.SessionRename, { id, title }),
  deleteSession: (id) => ipcRenderer.invoke(IpcChannel.SessionDelete, id),
  deleteAllSessions: (filter) => ipcRenderer.invoke(IpcChannel.SessionDeleteAll, filter),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke(IpcChannel.WindowAlwaysOnTop, enabled),
  minimizeWindow: () => ipcRenderer.invoke(IpcChannel.WindowMinimize),
  toggleMaximizeWindow: () => ipcRenderer.invoke(IpcChannel.WindowToggleMaximize),
  closeWindow: () => ipcRenderer.invoke(IpcChannel.WindowClose),
  isWindowMaximized: () => ipcRenderer.invoke(IpcChannel.WindowIsMaximized),
  setSidebarState: (state: SidebarState) =>
    ipcRenderer.invoke(IpcChannel.WindowSidebarStateSet, state),
  setTheme: (theme) => ipcRenderer.invoke(IpcChannel.ThemeSet, theme),
  openExternal: (url) => ipcRenderer.invoke(IpcChannel.ShellOpenExternal, url),
  openLogsDirectory: () => ipcRenderer.invoke(IpcChannel.LogsOpenDirectory),
  writeLog: (entry) => ipcRenderer.send(IpcChannel.LogWrite, entry),
  checkForUpdates: () => ipcRenderer.invoke(IpcChannel.UpdatesCheck),
  installUpdate: () => ipcRenderer.invoke(IpcChannel.UpdatesInstall),
  refreshEarthquakeConnection: () => ipcRenderer.invoke(IpcChannel.EarthquakeRefresh),
  resetEarthquakeRegistration: () => ipcRenderer.invoke(IpcChannel.EarthquakeResetRegistration),
  testEarthquake: (kind) => ipcRenderer.invoke(IpcChannel.EarthquakeTest, kind),
  dismissFullscreenEarthquake: () => ipcRenderer.invoke(IpcChannel.EarthquakeDismissFullscreen),
  onUpdateState: (listener) => subscribe<UpdateStateEvent>(IpcChannel.UpdateState, listener),
  onWindowMaximizedChange: (listener) =>
    subscribe<boolean>(IpcChannel.WindowMaximizedChanged, listener),
  onSettingsOpenRequested: (listener) =>
    subscribe<void>(IpcChannel.SettingsOpenRequested, listener),
  onEarthquakeStatus: (listener) =>
    subscribe<EarthquakeServiceStatus>(IpcChannel.EarthquakeStatus, listener),
  onEarthquakeReceived: (listener) =>
    subscribe<EarthquakeReceivedEvent>(IpcChannel.EarthquakeReceived, listener),
  onEarthquakeNotificationOpened: (listener) =>
    subscribe<EarthquakeNotificationOpenEvent>(IpcChannel.EarthquakeNotificationOpened, listener),
}

contextBridge.exposeInMainWorld('app', api)
