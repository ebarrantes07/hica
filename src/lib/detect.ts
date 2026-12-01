import { orderQuad, isConvex, type Quad } from './geometry'
import { toGray, type Raster } from './raster'

function otsu(gray: Uint8ClampedArray): number {
  const hist = new Float64Array(256)
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++
  const total = gray.length
  let sumAll = 0
  for (let v = 0; v < 256; v++) sumAll += v * hist[v]
  let wB = 0, sumB = 0, best = 0, thr = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += t * hist[t]
    const mB = sumB / wB, mF = (sumAll - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) { best = between; thr = t }
  }
  return thr
}

function boxBlur(g: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(g.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0
      for (let dy = -2; dy <= 2; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          s += g[yy * w + xx]; c++
        }
      }
      out[y * w + x] = s / c
    }
  }
  return out
}

/**
 * Finds a document (bright sheet on a darker background) in a small raster
 * (~400px). Returns its corners in raster coordinates, or null if no
 * plausible sheet is found.
 */
export function detectDocument(r: Raster): Quad | null {
  const { width: w, height: h } = r
  const gray = boxBlur(toGray(r), w, h)
  const t = otsu(gray)
  const n = w * h
  const label = new Int32Array(n).fill(-1)
  const stack = new Int32Array(n)
  let bestSize = 0, bestLabel = -1, next = 0
  for (let start = 0; start < n; start++) {
    if (gray[start] <= t || label[start] !== -1) continue
    let sp = 0, size = 0
    stack[sp++] = start
    label[start] = next
    while (sp > 0) {
      const p = stack[--sp]
      size++
      const x = p % w, y = (p - x) / w
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]
      for (const q of nb) {
        if (q >= 0 && label[q] === -1 && gray[q] > t) { label[q] = next; stack[sp++] = q }
      }
    }
    if (size > bestSize) { bestSize = size; bestLabel = next }
    next++
  }
  const ratio = bestSize / n
  if (bestLabel < 0 || ratio < 0.12 || ratio > 0.985) return null

  // Extreme points of the blob along the diagonals give the 4 corners.
  let tl = 0, tr = 0, br = 0, bl = 0
  let minS = Infinity, maxS = -Infinity, minD = Infinity, maxD = -Infinity
  for (let p = 0; p < n; p++) {
    if (label[p] !== bestLabel) continue
    const x = p % w, y = (p - x) / w
    const s = x + y, d = x - y
    if (s < minS) { minS = s; tl = p }
    if (s > maxS) { maxS = s; br = p }
    if (d > maxD) { maxD = d; tr = p }
    if (d < minD) { minD = d; bl = p }
  }
  const pt = (p: number) => ({ x: p % w, y: Math.floor(p / w) })
  const q = orderQuad([pt(tl), pt(tr), pt(br), pt(bl)])
  if (!isConvex(q)) return null
  // Reject slivers.
  const area = Math.abs(
    q.reduce((acc, a, i) => { const b = q[(i + 1) % 4]; return acc + a.x * b.y - b.x * a.y }, 0) / 2,
  )
  if (area / n < 0.1) return null
  return q
}
