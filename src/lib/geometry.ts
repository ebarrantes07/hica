import { createRaster, type Raster } from './raster'

export interface Pt { x: number; y: number }
/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt]

/** Solves A·x = b (n×n) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) throw new Error('Sistema singular')
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

/** 3×3 homography (row-major, 9 values) mapping src[i] → dst[i]. */
export function homography(src: Pt[], dst: Pt[]): number[] {
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]
    const { x: u, y: v } = dst[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v)
  }
  return [...solve(A, b), 1]
}

export function applyH(H: number[], p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8]
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w }
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** Output size of the rectified document, scaled down so the long side ≤ maxSide. */
export function rectifiedSize(q: Quad, maxSide: number): { width: number; height: number } {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]))
  let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]))
  const s = Math.min(1, maxSide / Math.max(w, h))
  w = Math.max(1, Math.round(w * s))
  h = Math.max(1, Math.round(h * s))
  return { width: w, height: h }
}

/** Puts 4 arbitrary points in TL, TR, BR, BL order. */
export function orderQuad(pts: Pt[]): Quad {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y))
  const byDiff = [...pts].sort((a, b) => a.x - a.y - (b.x - b.y))
  return [bySum[0], byDiff[3], bySum[3], byDiff[0]]
}

/** True if the quad is convex and non-degenerate (corners in clockwise order). */
export function isConvex(q: Quad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 1e-9) return false
    const s = Math.sign(cross)
    if (sign === 0) sign = s
    else if (s !== sign) return false
  }
  return true
}

/**
 * Perspective-corrects the region `q` of `src` into a flat rectangle
 * (inverse mapping + bilinear sampling).
 */
export function warpPerspective(src: Raster, q: Quad, maxSide: number): Raster {
  const { width, height } = rectifiedSize(q, maxSide)
  const out = createRaster(width, height)
  const rect: Pt[] = [
    { x: 0, y: 0 }, { x: width - 1, y: 0 },
    { x: width - 1, y: height - 1 }, { x: 0, y: height - 1 },
  ]
  const H = homography(rect, q) // destination → source
  const sw = src.width, sh = src.height, s = src.data, o = out.data
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const w = H[6] * x + H[7] * y + H[8]
      let sx = (H[0] * x + H[1] * y + H[2]) / w
      let sy = (H[3] * x + H[4] * y + H[5]) / w
      sx = Math.min(Math.max(sx, 0), sw - 1)
      sy = Math.min(Math.max(sy, 0), sh - 1)
      const x0 = sx | 0, y0 = sy | 0
      const x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1)
      const fx = sx - x0, fy = sy - y0
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4
      const i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4
      const di = (y * width + x) * 4
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] + (s[i10 + c] - s[i00 + c]) * fx
        const bot = s[i01 + c] + (s[i11 + c] - s[i01 + c]) * fx
        o[di + c] = top + (bot - top) * fy
      }
      o[di + 3] = 255
    }
  }
  return out
}
