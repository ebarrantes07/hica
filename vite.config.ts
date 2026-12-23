import react from '@vitejs/plugin-react'
import { createReadStream, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const require = createRequire(import.meta.url)
const pkgDir = (name: string) => dirname(require.resolve(`${name}/package.json`))

/**
 * Serves from our own site, instead of a public CDN, the big files some libraries load on demand:
 *  - /ocr/: tesseract.js worker, WebAssembly core and Spanish model, to read invoice photos.
 *  - /pdfjs/: pdf.js decoders for JPEG 2000 and JBIG2, the image formats of many scanned PDFs.
 * They are not part of the app download.
 */
function localAssets(): Plugin {
  const files: Record<string, string> = {
    'ocr/worker.min.js': join(pkgDir('tesseract.js'), 'dist/worker.min.js'),
    'ocr/spa.traineddata.gz': join(pkgDir('@tesseract.js-data/spa'), '4.0.0_best_int/spa.traineddata.gz'),
  }
  for (const v of ['', '-simd', '-relaxedsimd']) {
    const f = `tesseract-core${v}-lstm.wasm.js`
    files[`ocr/${f}`] = join(pkgDir('tesseract.js-core'), f)
  }
  for (const f of ['openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'jbig2.wasm', 'jbig2_nowasm_fallback.js', 'qcms_bg.wasm']) {
    files[`pdfjs/${f}`] = join(pkgDir('pdfjs-dist'), 'wasm', f)
  }
  return {
    name: 'hica-local-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = files[(req.url ?? '').replace(/^\//, '').split('?')[0]]
        if (!file) return next()
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      for (const [name, file] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName: name, source: readFileSync(file) })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    localAssets(),
    VitePWA({
      registerType: 'autoUpdate',
      // Big and only needed now and then: keep them out of the install.
      workbox: { globIgnores: ['ocr/**', 'pdfjs/**'] },
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'HICA – Reclamos de seguro médico',
        short_name: 'HICA',
        description: 'Arma los PDF de reclamo a la aseguradora con fotos, facturas y resultados.',
        lang: 'es',
        theme_color: '#0f766e',
        background_color: '#f4f6f6',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
