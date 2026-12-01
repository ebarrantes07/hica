/** Plain pixel buffer (RGBA), compatible with ImageData but usable outside the DOM. */
export interface Raster {
  data: Uint8ClampedArray
  width: number
  height: number
}

export function createRaster(width: number, height: number): Raster {
  return { data: new Uint8ClampedArray(width * height * 4), width, height }
}

export function cloneRaster(r: Raster): Raster {
  return { data: new Uint8ClampedArray(r.data), width: r.width, height: r.height }
}

/** Luminance (0-255) per pixel. */
export function toGray(r: Raster): Uint8ClampedArray {
  const n = r.width * r.height
  const g = new Uint8ClampedArray(n)
  const d = r.data
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8
  }
  return g
}

/** Rotates a raster clockwise by 0/90/180/270 degrees. */
export function rotateRaster(r: Raster, deg: number): Raster {
  const k = (((deg / 90) % 4) + 4) % 4
  if (k === 0) return r
  const { width: w, height: h, data: s } = r
  const out = k === 2 ? createRaster(w, h) : createRaster(h, w)
  const o = out.data
  const ow = out.width
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx: number, ny: number
      if (k === 1) { nx = h - 1 - y; ny = x }
      else if (k === 2) { nx = w - 1 - x; ny = h - 1 - y }
      else { nx = y; ny = w - 1 - x }
      const si = (y * w + x) * 4
      const di = (ny * ow + nx) * 4
      o[di] = s[si]; o[di + 1] = s[si + 1]; o[di + 2] = s[si + 2]; o[di + 3] = s[si + 3]
    }
  }
  return out
}
