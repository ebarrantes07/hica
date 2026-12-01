import { useEffect, useState } from 'react'

/** Current location hash without the leading '#', e.g. "/claim/abc". */
export function useHashRoute(): string {
  const get = () => window.location.hash.replace(/^#/, '') || '/'
  const [route, setRoute] = useState(get)
  useEffect(() => {
    const on = () => setRoute(get())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const navigate = (path: string) => { window.location.hash = path }

/** Object URL for a blob, revoked automatically. */
export function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the URL must be created and revoked together
    if (!blob) { setUrl(undefined); return }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}
