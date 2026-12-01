import { describe, expect, it } from 'vitest'
import { applyH, homography, isConvex, orderQuad, rectifiedSize, warpPerspective, type Quad } from './geometry'
import { createRaster, rotateRaster } from './raster'
import { detectDocument } from './detect'
import { adaptiveThreshold } from './filters'

describe('homography', () => {
  it('maps the four source corners onto the destination corners', () => {
    const src = [{ x: 10, y: 20 }, { x: 300, y: 5 }, { x: 320, y: 400 }, { x: 0, y: 380 }]
    const dst = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 150 }, { x: 0, y: 150 }]
    const H = homography(src, dst)
    src.forEach((p, i) => {
      const q = applyH(H, p)
      expect(q.x).toBeCloseTo(dst[i].x, 6)
      expect(q.y).toBeCloseTo(dst[i].y, 6)
    })
  })
})

describe('quads', () => {
  it('orders shuffled corners as TL, TR, BR, BL', () => {
    const q = orderQuad([{ x: 90, y: 95 }, { x: 5, y: 3 }, { x: 4, y: 99 }, { x: 98, y: 8 }])
    expect(q).toEqual([{ x: 5, y: 3 }, { x: 98, y: 8 }, { x: 90, y: 95 }, { x: 4, y: 99 }])
  })
  it('detects crossed corners', () => {
    const ok: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
    const crossed: Quad = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }]
    expect(isConvex(ok)).toBe(true)
    expect(isConvex(crossed)).toBe(false)
  })
  it('limits output size', () => {
    expect(rectifiedSize([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }], 2000))
      .toEqual({ width: 2000, height: 1500 })
  })
})

/** Dark 200×200 background with a white skewed quad drawn into it. */
function sceneWithSheet(q: Quad) {
  const r = createRaster(200, 200)
  const inside = (x: number, y: number) => {
    let s = 0
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4]
      const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
      if (c !== 0) { if (s && Math.sign(c) !== s) return false; s = Math.sign(c) }
    }
    return true
  }
  for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
    const v = inside(x, y) ? 240 : 40
    const i = (y * 200 + x) * 4
    r.data[i] = r.data[i + 1] = r.data[i + 2] = v
    r.data[i + 3] = 255
  }
  return r
}

describe('detectDocument + warpPerspective', () => {
  const sheet: Quad = [{ x: 40, y: 30 }, { x: 165, y: 45 }, { x: 175, y: 180 }, { x: 25, y: 170 }]

  it('finds the corners of a bright sheet', () => {
    const q = detectDocument(sceneWithSheet(sheet))!
    expect(q).not.toBeNull()
    q.forEach((p, i) => {
      expect(Math.abs(p.x - sheet[i].x)).toBeLessThan(5)
      expect(Math.abs(p.y - sheet[i].y)).toBeLessThan(5)
    })
  })

  it('returns null when there is no sheet', () => {
    const r = createRaster(100, 100)
    r.data.fill(128)
    expect(detectDocument(r)).toBeNull()
  })

  it('rectified output is (almost) entirely the sheet', () => {
    const out = warpPerspective(sceneWithSheet(sheet), sheet, 500)
    let bright = 0
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i] > 128) bright++
    expect(bright / (out.width * out.height)).toBeGreaterThan(0.97)
  })
})

describe('raster helpers', () => {
  it('rotates 90° clockwise', () => {
    const r = createRaster(2, 1)
    r.data.set([1, 0, 0, 255, 2, 0, 0, 255])
    const o = rotateRaster(r, 90)
    expect([o.width, o.height]).toEqual([1, 2])
    expect([o.data[0], o.data[4]]).toEqual([1, 2])
  })
  it('adaptive threshold keeps dark text on a shaded page', () => {
    const w = 64, h = 64
    const g = new Uint8ClampedArray(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = 120 + x // gradient "shadow"
    g[32 * w + 10] = 40 // text pixel in the darker part
    const out = adaptiveThreshold(g, w, h)
    expect(out[32 * w + 10]).toBe(0)
    expect(out[32 * w + 50]).toBe(255)
  })
})
