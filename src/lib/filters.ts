import { toGray, type Raster } from './raster'

export type FilterName = 'original' | 'mejorado' | 'gris' | 'bn'

export interface Adjustments {
  filter: FilterName
  /** -100..100 */
  brightness: number
  /** -100..100 */
  contrast: number
}

export const FILTER_LABELS: Record<FilterName, string> = {
  original: 'Original',
  mejorado: 'Mejorado',
  gris: 'Grises',
  bn: 'Blanco y negro',
}

function brightnessContrastLut(brightness: number, contrast: number): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256)
  const c = Math.tan(((contrast + 100) / 200) * (Math.PI / 2)) // 0→∞, 1 at 0
  const b = brightness * 1.28
  for (let v = 0; v < 256; v++) lut[v] = (v - 128) * c + 128 + b
  return lut
}

/** Stretches levels so the darkest 1% → 0 and the brightest 2% → 255. */
function autoLevelsLut(gray: Uint8ClampedArray): Uint8ClampedArray {
  const hist = new Uint32Array(256)
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++
  const lowCut = gray.length * 0.01, highCut = gray.length * 0.02
  let lo = 0, hi = 255, acc = 0
  while (lo < 254 && (acc += hist[lo]) < lowCut) lo++
  acc = 0
  while (hi > lo + 1 && (acc += hist[hi]) < highCut) hi--
  const lut = new Uint8ClampedArray(256)
  const span = Math.max(1, hi - lo)
  for (let v = 0; v < 256; v++) lut[v] = ((v - lo) * 255) / span
  return lut
}

/** Bradley adaptive threshold using an integral image; returns 0/255 per pixel. */
export function adaptiveThreshold(gray: Uint8ClampedArray, w: number, h: number, t = 0.15): Uint8ClampedArray {
  const integral = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let rowSum = 0
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x]
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum
    }
  }
  const half = Math.max(7, Math.round(Math.max(w, h) / 32))
  const out = new Uint8ClampedArray(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1)
      const count = (x1 - x0) * (y1 - y0)
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1]
        - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0]
      out[y * w + x] = gray[y * w + x] * count < sum * (1 - t) ? 0 : 255
    }
  }
  return out
}

/** Applies a filter + brightness/contrast to the raster in place. */
export function applyAdjustments(r: Raster, adj: Adjustments): Raster {
  const d = r.data
  const n = r.width * r.height
  const bc = brightnessContrastLut(adj.brightness, adj.contrast)

  if (adj.filter === 'original') {
    for (let j = 0; j < d.length; j += 4) {
      d[j] = bc[d[j]]; d[j + 1] = bc[d[j + 1]]; d[j + 2] = bc[d[j + 2]]
    }
    return r
  }

  const gray = toGray(r)

  if (adj.filter === 'mejorado') {
    const lv = autoLevelsLut(gray)
    for (let j = 0; j < d.length; j += 4) {
      d[j] = bc[lv[d[j]]]; d[j + 1] = bc[lv[d[j + 1]]]; d[j + 2] = bc[lv[d[j + 2]]]
    }
    return r
  }

  for (let i = 0; i < n; i++) gray[i] = bc[gray[i]]
  const out = adj.filter === 'bn' ? adaptiveThreshold(gray, r.width, r.height) : gray
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    d[j] = d[j + 1] = d[j + 2] = out[i]
  }
  return r
}
