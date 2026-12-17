import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'ocr')
const pkg = name => dirname(require.resolve(`${name}/package.json`))

rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'core'), { recursive: true })
mkdirSync(join(out, 'lang'), { recursive: true })
const tjs = pkg('tesseract.js')
const core = pkg('tesseract.js-core')
cpSync(join(tjs, 'dist', 'worker.min.js'), join(out, 'worker.min.js'))
cpSync(join(tjs, 'LICENSE.md'), join(out, 'LICENSE-tesseract.js.md'))
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  cpSync(join(core, f), join(out, 'core', f))
}
cpSync(join(core, 'LICENSE'), join(out, 'LICENSE-tesseract.js-core.txt'))
cpSync(join(pkg('@tesseract.js-data/dan'), '4.0.0_best_int', 'dan.traineddata.gz'), join(out, 'lang', 'dan.traineddata.gz'))
const pdfOut = join(root, 'public', 'pdfjs')
rmSync(pdfOut, { recursive: true, force: true })
mkdirSync(pdfOut, { recursive: true })
const pdf = pkg('pdfjs-dist')
cpSync(join(pdf, 'build', 'pdf.worker.min.mjs'), join(pdfOut, 'pdf.worker.min.mjs'))
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) cpSync(join(pdf, dir), join(pdfOut, dir), { recursive: true })
cpSync(join(pdf, 'LICENSE'), join(pdfOut, 'LICENSE-pdfjs.txt'))
console.log('Local OCR and PDF assets copied to public/ocr and public/pdfjs')
