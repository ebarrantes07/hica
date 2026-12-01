import react from '@vitejs/plugin-react'
import { createReadStream, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const require = createRequire(import.meta.url)
const pkgDir = (name: string) => dirname(require.resolve(`${name}/package.json`))

/**
 * Serves the OCR engine (tesseract.js worker, WebAssembly core and Spanish model) from our own
 * site under /ocr/ instead of a public CDN, so reading invoice photos only talks to HICA.
 * They load on demand the first time someone reads a photo; they are not part of the app download.
 */
function ocrAssets(): Plugin {
  const files: Record<string, string> = {
    'worker.min.js': join(pkgDir('tesseract.js'), 'dist/worker.min.js'),
    'spa.traineddata.gz': join(pkgDir('@tesseract.js-data/spa'), '4.0.0_best_int/spa.traineddata.gz'),
  }
  for (const v of ['', '-simd', '-relaxedsimd']) {
    const f = `tesseract-core${v}-lstm.wasm.js`
    files[f] = join(pkgDir('tesseract.js-core'), f)
  }
  return {
    name: 'hica-ocr-assets',
    configureServer(server) {
      server.middlewares.use('/ocr/', (req, res, next) => {
        const file = files[(req.url ?? '').replace(/^\//, '').split('?')[0]]
        if (!file) return next()
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      for (const [name, file] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: readFileSync(file) })
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    ocrAssets(),
    VitePWA({
      registerType: 'autoUpdate',
      // The OCR engine is big and only needed when reading photos: keep it out of the install.
      workbox: { globIgnores: ['ocr/**'] },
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
