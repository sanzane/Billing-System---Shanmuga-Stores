import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type ChannelName, type RendererApi } from '@shared/ipc'

const allowed = new Set<string>(IPC_CHANNELS)

const api: RendererApi = {
  invoke: (channel: ChannelName, ...args: unknown[]) => {
    if (!allowed.has(channel)) return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
    return ipcRenderer.invoke(channel, ...args) as never
  }
}

contextBridge.exposeInMainWorld('api', api)
