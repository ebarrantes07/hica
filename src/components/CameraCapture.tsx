import { useEffect, useRef, useState } from 'react'
import { canvasToBlob, makeCanvas } from '../lib/image'

interface Props {
  /** Should return quickly: heavy processing/upload happens in the background queue. */
  onCapture: (photo: Blob) => void | Promise<void>
  /** Photos still being processed/uploaded. */
  pending?: number
  onClose: () => void
  /** Called when the live camera can't start (no permission, no HTTPS…). */
  onUnavailable: () => void
}

/** Full-screen live camera for scanning several sheets in a row. */
export function CameraCapture({ onCapture, pending = 0, onClose, onUnavailable }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [count, setCount] = useState(0)
  const [error, setError] = useState<string>()
  const [flash, setFlash] = useState(false)
  const unavailable = useRef(onUnavailable)
  useEffect(() => { unavailable.current = onUnavailable })

  useEffect(() => {
    let stream: MediaStream | undefined
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      })
      .then(async (s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return }
        stream = s
        const v = video.current!
        v.srcObject = s
        await v.play().catch(() => {})
        setReady(true)
      })
      .catch(() => { if (!cancelled) unavailable.current() })
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const shoot = async () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = makeCanvas(v.videoWidth, v.videoHeight)
    c.getContext('2d')!.drawImage(v, 0, 0)
    setFlash(true)
    setTimeout(() => setFlash(false), 120)
    setProcessing(true)
    setError(undefined)
    try {
      await onCapture(await canvasToBlob(c, 'image/jpeg', 0.92))
      setCount((n) => n + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div className="overlay camera">
      <video ref={video} playsInline muted className="camera-video" />
      {flash && <div className="camera-flash" />}
      <div className="camera-guide" aria-hidden />
      <div className="camera-top">
        <span>{ready ? 'Encuadra el documento sobre un fondo oscuro' : 'Iniciando cámara…'}</span>
        {pending > 0 && <span className="camera-pending">Subiendo {pending} {pending === 1 ? 'foto' : 'fotos'}…</span>}
        {error && <span className="alert">{error}</span>}
      </div>
      <div className="camera-bar">
        <button className="btn ghost" onClick={onClose}>Cancelar</button>
        <button className="shutter" onClick={shoot} disabled={!ready || processing} aria-label="Tomar foto">
          {processing && <div className="spinner" />}
        </button>
        <button className="btn ghost" onClick={onClose}>
          Listo{count > 0 ? ` (${count})` : ''}
        </button>
      </div>
    </div>
  )
}
