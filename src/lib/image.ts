import { warpPerspective, type Quad } from './geometry'
import { applyAdjustments } from './filters'
import { rotateRaster, type Raster } from './raster'
import type { PageEdit } from '../data/types'

/** Long side limit for stored originals (keeps phones from running out of memory). */
export const ORIGINAL_MAX = 3000
/** Long side limit for the processed page that goes into the PDF (~250 dpi on A4). */
export const OUTPUT_MAX = 2400

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
]

export const DEFAULT_EDIT: PageEdit = {
  quad: FULL_QUAD,
  rotation: 0,
  filter: 'mejorado',
  brightness: 0,
  contrast: 0,
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** Decodes an image blob (honouring EXIF orientation) into a canvas no larger than maxSide. */
export async function blobToCanvas(blob: Blob, maxSide = ORIGINAL_MAX): Promise<HTMLCanvasElement> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('No se pudo leer la imagen. Formatos soportados: JPG, PNG, WebP (HEIC solo en Safari).')
  }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = makeCanvas(Math.round(bmp.width * s), Math.round(bmp.height * s))
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c
}

export function canvasToRaster(c: HTMLCanvasElement): Raster {
  const img = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height)
  return { data: img.data, width: img.width, height: img.height }
}

export function rasterToCanvas(r: Raster, target?: HTMLCanvasElement): HTMLCanvasElement {
  const c = target ?? makeCanvas(r.width, r.height)
  c.width = r.width
  c.height = r.height
  c.getContext('2d')!.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0)
  return c
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/jpeg', quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo codificar la imagen'))), type, quality),
  )
}

export function scaleCanvas(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height))
  if (s === 1) return src
  const c = makeCanvas(Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)))
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, c.width, c.height)
  return c
}

export async function makeThumb(src: HTMLCanvasElement): Promise<Blob> {
  return canvasToBlob(scaleCanvas(src, 360), 'image/jpeg', 0.75)
}

export function denormalize(q: Quad, w: number, h: number): Quad {
  return q.map((p) => ({ x: p.x * (w - 1), y: p.y * (h - 1) })) as Quad
}

/** Crop + perspective correction only (before filters). */
export function rectify(source: HTMLCanvasElement, quad: Quad, maxSide: number): Raster {
  const src = canvasToRaster(source)
  return warpPerspective(src, denormalize(quad, src.width, src.height), maxSide)
}

/** Filters + rotation on an already rectified raster (mutates a copy). */
export function finish(rectified: Raster, edit: PageEdit): Raster {
  const copy = { ...rectified, data: new Uint8ClampedArray(rectified.data) }
  return rotateRaster(applyAdjustments(copy, edit), edit.rotation)
}

/** Full pipeline used when saving a page. */
export async function renderPage(original: Blob, edit: PageEdit): Promise<HTMLCanvasElement> {
  const src = await blobToCanvas(original)
  return rasterToCanvas(finish(rectify(src, edit.quad, OUTPUT_MAX), edit))
}
