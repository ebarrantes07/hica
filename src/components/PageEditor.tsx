import { useBackClose } from '../lib/backClose'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getBlob } from '../data/api'
import type { ClaimPage, PageEdit } from '../data/types'
import { useObjectUrl } from '../hooks'
import { FILTER_LABELS, type FilterName } from '../lib/filters'
import { isConvex, type Pt, type Quad } from '../lib/geometry'
import { DEFAULT_EDIT, FULL_QUAD, blobToCanvas, finish, rasterToCanvas, rectify } from '../lib/image'
import { autoQuad, saveEdit } from '../lib/pages'
import type { Raster } from '../lib/raster'

const PREVIEW_MAX = 1200
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const LOUPE = 120
const ZOOM = 3

function CropStep({ imageUrl, quad, onChange }: { imageUrl: string; quad: Quad; onChange: (q: Quad) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [rect, setRect] = useState<DOMRect>()

  const toNorm = (e: React.PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect()
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) }
  }

  const onMove = (e: React.PointerEvent) => {
    if (drag === null) return
    const q = [...quad] as Quad
    q[drag] = toNorm(e)
    onChange(q)
  }

  const p = drag !== null ? quad[drag] : null
  // Put the loupe in the corner opposite to the finger.
  const loupeLeft = p && p.x < 0.5

  return (
    <div className="crop-box" ref={box} onPointerMove={onMove} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}>
      <img src={imageUrl} alt="Página original" draggable={false} />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="crop-svg">
        <path
          className="crop-shade"
          fillRule="evenodd"
          d={`M0 0H1V1H0Z M${quad.map((c) => `${c.x} ${c.y}`).join(' L')}Z`}
        />
        <polygon className="crop-line" points={quad.map((c) => `${c.x},${c.y}`).join(' ')} />
      </svg>
      {quad.map((c, i) => (
        <div
          key={i}
          className={`handle${drag === i ? ' active' : ''}`}
          style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
          onPointerDown={(e) => {
            e.preventDefault()
            box.current!.setPointerCapture(e.pointerId)
            setRect(box.current!.getBoundingClientRect())
            setDrag(i)
          }}
        />
      ))}
      {p && rect && (
        <div
          className="loupe"
          style={{
            [loupeLeft ? 'right' : 'left']: 8,
            backgroundImage: `url(${imageUrl})`,
            backgroundSize: `${rect.width * ZOOM}px ${rect.height * ZOOM}px`,
            backgroundPosition: `${LOUPE / 2 - p.x * rect.width * ZOOM}px ${LOUPE / 2 - p.y * rect.height * ZOOM}px`,
          }}
        />
      )}
    </div>
  )
}

export function PageEditor({ page, onClose, onSaved }: { page: ClaimPage; onClose: () => void; onSaved: () => void }) {
  const [original, setOriginal] = useState<Blob>()
  const imageUrl = useObjectUrl(original)
  const [edit, setEdit] = useState<PageEdit>(() => page.edit ?? DEFAULT_EDIT)
  useBackClose(onClose)
  const [step, setStep] = useState<'crop' | 'adjust'>('crop')
  const [source, setSource] = useState<HTMLCanvasElement>()
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<string>()
  const [error, setError] = useState<string>()
  const preview = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let cancelled = false
    getBlob(page.original_path)
      .then(async (b) => { if (cancelled) return; setOriginal(b); const c = await blobToCanvas(b); if (!cancelled) setSource(c) })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) })
    return () => { cancelled = true }
  }, [page.original_path])

  const rectified: Raster | undefined = useMemo(
    () => (step === 'adjust' && source ? rectify(source, edit.quad, PREVIEW_MAX) : undefined),
    [step, source, edit.quad],
  )

  useEffect(() => {
    if (!rectified || !preview.current) return
    const id = requestAnimationFrame(() => rasterToCanvas(finish(rectified, edit), preview.current!))
    return () => cancelAnimationFrame(id)
  }, [rectified, edit])

  const valid = isConvex(edit.quad)
  const set = (patch: Partial<PageEdit>) => setEdit((e) => ({ ...e, ...patch }))

  const detect = () => {
    if (!source) return
    const q = autoQuad(source)
    if (q) { set({ quad: q }); setNote(undefined) } else setNote('No se detectaron bordes. Ajusta las esquinas manualmente.')
  }

  const save = async () => {
    setSaving(true); setError(undefined)
    try { await saveEdit(page, edit); onSaved(); onClose() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setSaving(false) }
  }

  return (
    <div className="overlay editor">
      <header className="topbar dark">
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
        <h1>{step === 'crop' ? 'Recortar' : 'Ajustar'}</h1>
        <span className="steps">{step === 'crop' ? '1/2' : '2/2'}</span>
      </header>

      <div className="stage">
        {!imageUrl && !error && <div className="spinner" />}
        {step === 'crop' && imageUrl && <CropStep imageUrl={imageUrl} quad={edit.quad} onChange={(quad) => set({ quad })} />}
        {step === 'adjust' && <canvas ref={preview} className="preview" />}
      </div>

      {step === 'crop' ? (
        <div className="tools">
          {error && <p className="note">{error}</p>}
          {note && <p className="note">{note}</p>}
          {!valid && <p className="note">Las esquinas se cruzan. Corrígelas para continuar.</p>}
          <div className="row">
            <button className="btn ghost" onClick={detect} disabled={!source}>Detectar bordes</button>
            <button className="btn ghost" onClick={() => set({ quad: FULL_QUAD })}>Página completa</button>
            <button className="btn primary" onClick={() => setStep('adjust')} disabled={!valid || !source}>Siguiente →</button>
          </div>
        </div>
      ) : (
        <div className="tools">
          {error && <p className="note">{error}</p>}
          <div className="chips" role="radiogroup" aria-label="Filtro">
            {(Object.keys(FILTER_LABELS) as FilterName[]).map((f) => (
              <button key={f} role="radio" aria-checked={edit.filter === f}
                className={`chip${edit.filter === f ? ' on' : ''}`} onClick={() => set({ filter: f })}>
                {FILTER_LABELS[f]}
              </button>
            ))}
          </div>
          <label className="slider">
            Brillo
            <input type="range" min={-100} max={100} value={edit.brightness}
              onChange={(e) => set({ brightness: +e.target.value })} />
          </label>
          <label className="slider">
            Contraste
            <input type="range" min={-100} max={100} value={edit.contrast}
              onChange={(e) => set({ contrast: +e.target.value })} />
          </label>
          <div className="row">
            <button className="btn ghost" onClick={() => setStep('crop')}>← Recorte</button>
            <button className="btn ghost" aria-label="Girar a la izquierda"
              onClick={() => set({ rotation: ((edit.rotation + 270) % 360) as PageEdit['rotation'] })}>⟲</button>
            <button className="btn ghost" aria-label="Girar a la derecha"
              onClick={() => set({ rotation: ((edit.rotation + 90) % 360) as PageEdit['rotation'] })}>⟳</button>
            <button className="btn primary" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
