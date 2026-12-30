import { useCallback, useEffect, useState } from 'react'
import type { ChannelName, IpcChannels } from '@shared/ipc'

export function call<K extends ChannelName>(channel: K, ...args: IpcChannels[K]['args']) {
  return window.api.invoke(channel, ...args)
}

export function errorMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function useCall<K extends ChannelName>(channel: K, ...args: IpcChannels[K]['args']) {
  const [data, setData] = useState<IpcChannels[K]['result'] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const key = JSON.stringify(args)
  const reload = useCallback(() => {
    setLoading(true)
    call(channel, ...(JSON.parse(key) as IpcChannels[K]['args']))
      .then((d) => { setData(d); setError(null) })
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false))
  }, [channel, key])
  useEffect(reload, [reload])
  return { data, error, loading, reload }
}
