// Copies the Tesseract.js worker and the LSTM cores into public/tesseract/<version>/, so the label
// reader is served from the app itself (and cached by the service worker) instead of a CDN.
// Run by `predev` and `prebuild`. public/tesseract/ is gitignored.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nm = (...p) => join(root, 'node_modules', ...p)
const version = JSON.parse(readFileSync(nm('tesseract.js', 'package.json'), 'utf8')).version
const out = join(root, 'public', 'tesseract', version)

const files = [
  [nm('tesseract.js', 'dist', 'worker.min.js'), 'worker.min.js'],
  // The worker picks one by feature detection: relaxed SIMD, SIMD (iOS 16.4+), or plain.
  [nm('tesseract.js-core', 'tesseract-core-relaxedsimd-lstm.wasm.js'), 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  [nm('tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [nm('tesseract.js-core', 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
]

// Only the current version, so old copies don't pile up in dist/.
rmSync(join(root, 'public', 'tesseract'), { recursive: true, force: true })
mkdirSync(out, { recursive: true })
for (const [from, name] of files) {
  if (!existsSync(from)) throw new Error(`Missing ${from}. Run npm install.`)
  copyFileSync(from, join(out, name))
}
console.log(`tesseract ${version}: copied ${files.length} files to public/tesseract/${version}/`)
