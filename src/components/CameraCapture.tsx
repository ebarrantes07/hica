import { useEffect, useRef, useState } from 'react'
import { useStorageUrl } from '../data/queries'
import type { ClaimPage, PageCategory } from '../data/types'
import { FULL_QUAD, canvasToBlob, makeCanvas } from '../lib/image'
import { useBackClose } from '../lib/backClose'
import { ImageViewer } from './ImageViewer'
import type { Shot } from './useCameraSession'

const CATEGORIES: [PageCategory, string][] = [
  ['formulario', 'Formulario'], ['receta', 'Receta'], ['factura', 'Factura'], ['resultado', 'Resultado'], ['otro', 'Otro'],
]

interface Props {
  /** Should return quickly: heavy processing/upload happens in the background queue. */
  onCapture: (photo: Blob, category: PageCategory) => void
  /** Photos still being processed/uploaded. */
  pending?: number
  /** Photos taken since the camera was opened. */
  shots: Shot[]
  onRemove: (page: ClaimPage) => void
  /** Closes and keeps the photos. */
  onDone: () => void
  /** Closes and deletes the photos of this session. */
  onDiscard: () => void
  /** Called when the live camera can't start (no permission, no HTTPS…). */
  onUnavailable: () => void
}

/** The last photo as it ended up after cropping; tap to check it closely. */
function LastShot({ shot, onOpen }: { shot: Shot; onOpen: (page: ClaimPage) => void }) {
  const { page } = shot
  const thumb = useStorageUrl(page?.thumb_path)
  if (!page || !thumb) return <div className="last-shot"><span className="last-shot-img"><span className="spinner" /></span><span>Procesando la foto…</span></div>
  const uncropped = JSON.stringify(page.edit?.quad) === JSON.stringify(FULL_QUAD)
  return (
    <button className="last-shot" onClick={() => onOpen(page)} aria-label="Revisar la última foto">
      <span className="last-shot-img"><img src={thumb} alt="" /></span>
      <span>{uncropped ? 'No se detectaron los bordes. Toca para revisar' : 'Última foto. Toca para revisar'}</span>
    </button>
  )
}

/** Full-screen live camera for scanning several sheets in a row. */
export function CameraCapture({ onCapture, pending = 0, shots, onRemove, onDone, onDiscard, onUnavailable }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [category, setCategory] = useState<PageCategory>('otro')
  const [reviewing, setReviewing] = useState<ClaimPage>()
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
      onCapture(await canvasToBlob(c, 'image/jpeg', 0.92), category)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setProcessing(false)
    }
  }

  const count = shots.length
  const last = shots[count - 1]
  const cancel = () => {
    if (count === 0) onDone()
    else if (confirm(count === 1 ? '¿Descartar la foto que acabas de tomar?' : `¿Descartar las ${count} fotos que acabas de tomar?`)) onDiscard()
  }
  useBackClose(cancel)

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
      <div className="camera-bottom">
        {last && <LastShot key={last.key} shot={last} onOpen={setReviewing} />}
        <div className="chips" role="group" aria-label="Tipo de documento">
          {CATEGORIES.map(([k, label]) => (
            <button key={k} className={`chip${category === k ? ' on' : ''}`} aria-pressed={category === k} onClick={() => setCategory(k)}>{label}</button>
          ))}
        </div>
        <div className="camera-bar">
          <button className="btn ghost" onClick={cancel} disabled={processing}>Cancelar</button>
          <button className="shutter" onClick={shoot} disabled={!ready || processing} aria-label="Tomar foto">
            {processing && <div className="spinner" />}
          </button>
          <button className="btn ghost" onClick={onDone} disabled={processing}>
            Listo{count > 0 ? ` (${count})` : ''}
          </button>
        </div>
      </div>
      {reviewing && (
        <ImageViewer page={reviewing} title="Foto" onClose={() => setReviewing(undefined)}
          action={<button className="btn ghost" onClick={() => { onRemove(reviewing); setReviewing(undefined) }}>Quitar</button>} />
      )}
    </div>
  )
}
