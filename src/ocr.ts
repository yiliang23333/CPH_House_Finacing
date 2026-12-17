import type { Box } from './payslip'
import type { Txt } from './i18n'

export interface PageResult { boxes: Box[]; source: 'text' | 'ocr'; confidence: number | null }
export interface ReadResult { pages: PageResult[]; textPages: number; ocrPages: number; confidence: number | null; truncated: boolean }
export type Progress = (fraction: number, stage: Txt) => void

/** Error with bilingual text for the UI. */
export class ImportError extends Error {
  constructor(readonly text: Txt) { super(text.en) }
}

export const maxPdfPages = 10
const base = () => `${import.meta.env.BASE_URL}`

async function toCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('canvas')), 'image/png'))
}

async function upscale(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(3, Math.max(1, 2000 / Math.max(1, bitmap.width)))
    if (scale === 1) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await toCanvasBlob(canvas)
  } finally { bitmap.close() }
}

// All OCR assets are served from this site; no image or text leaves the browser.
async function createOcr(onProgress: (p: number) => void) {
  const { createWorker } = await import('tesseract.js')
  const root = `${base()}ocr/`
  const worker = await createWorker('dan', 1, {
    workerPath: `${root}worker.min.js`, corePath: `${root}core`, langPath: `${root}lang`,
    workerBlobURL: false, gzip: true, cacheMethod: 'none',
    logger: m => { if (m.status === 'recognizing text' && typeof m.progress === 'number') onProgress(m.progress) },
  })
  await worker.setParameters({ preserve_interword_spaces: '1' })
  return {
    async read(image: Blob): Promise<PageResult> {
      const { data } = await worker.recognize(image, {}, { blocks: true, text: true })
      const boxes: Box[] = []
      for (const block of data.blocks ?? []) for (const para of block.paragraphs) for (const line of para.lines) for (const w of line.words) {
        boxes.push({ text: w.text, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 })
      }
      return { boxes, source: 'ocr', confidence: data.confidence }
    },
    terminate: () => worker.terminate(),
  }
}

export function checkFile(file: File): 'image' | 'pdf' {
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!pdf && !/^image\/(png|jpe?g|webp)$/.test(file.type)) throw new ImportError({ zh: '仅支持 PDF、PNG、JPEG 或 WebP 文件。', en: 'Only PDF, PNG, JPEG or WebP files are supported.' })
  if (file.size > 20_000_000) throw new ImportError({ zh: '文件超过 20 MB。', en: 'The file exceeds 20 MB.' })
  return pdf ? 'pdf' : 'image'
}

export async function readImage(file: File, onProgress: Progress): Promise<ReadResult> {
  const stage = { zh: '本机识别图片', en: 'Reading the image locally' }
  onProgress(0, stage)
  const ocr = await createOcr(p => onProgress(p, stage))
  try {
    const page = await ocr.read(await upscale(file))
    return { pages: [page], textPages: 0, ocrPages: 1, confidence: page.confidence, truncated: false }
  } finally { await ocr.terminate() }
}

export function describePdfError(error: unknown): Txt {
  if (error instanceof ImportError) return error.text
  const name = error && typeof error === 'object' && 'name' in error ? String((error as { name: unknown }).name) : ''
  if (name === 'PasswordException') return { zh: 'PDF 已加密或需要密码，无法在本机读取。请导出未加密的副本、上传截图或手动填写。', en: 'The PDF is encrypted or password-protected and cannot be read locally. Export an unencrypted copy, upload a screenshot, or enter the values manually.' }
  if (name === 'InvalidPDFException' || name === 'FormatError' || name === 'UnknownErrorException') return { zh: 'PDF 文件已损坏或不是有效 PDF，无法读取。请重新下载工资单或手动填写。', en: 'The PDF is damaged or not a valid PDF. Download the payslip again or enter the values manually.' }
  return { zh: '无法在本机读取此 PDF。请改用截图或手动填写。', en: 'This PDF could not be read locally. Use a screenshot or enter the values manually.' }
}

/** Extract text from each PDF page; pages without usable text (scans) are rendered and read with local OCR. */
export async function readPdf(file: File, onProgress: Progress): Promise<ReadResult> {
  const pdfjs = await import('pdfjs-dist')
  const root = `${base()}pdfjs/`
  pdfjs.GlobalWorkerOptions.workerSrc = `${root}pdf.worker.min.mjs`
  let doc
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()), disableAutoFetch: true,
      cMapUrl: `${root}cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}standard_fonts/`, wasmUrl: `${root}wasm/`,
    }).promise
  } catch (error) { throw new ImportError(describePdfError(error)) }
  let ocr: Awaited<ReturnType<typeof createOcr>> | null = null
  try {
    const total = Math.min(doc.numPages, maxPdfPages)
    const pages: PageResult[] = []
    let offset = 0
    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n)
      const view = page.getViewport({ scale: 1 })
      onProgress((n - 1) / total, { zh: `读取 PDF 第 ${n}/${total} 页`, en: `Reading PDF page ${n}/${total}` })
      const content = await page.getTextContent()
      const boxes: Box[] = []
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [, , , d, x, y] = item.transform
        const h = Math.max(1, item.height || Math.abs(d) || 10)
        boxes.push({ text: item.str, x0: x, x1: x + item.width, y0: offset + view.height - y - h, y1: offset + view.height - y })
      }
      const chars = boxes.reduce((a, b) => a + b.text.replace(/\s/g, '').length, 0)
      if (chars >= 20) pages.push({ boxes, source: 'text', confidence: null })
      else {
        const ocrStage = { zh: `本机 OCR 扫描页 ${n}/${total}`, en: `Local OCR of scanned page ${n}/${total}` }
        onProgress((n - 1) / total, ocrStage)
        ocr ??= await createOcr(p => onProgress((n - 1 + p) / total, ocrStage))
        const scale = Math.min(4, 2000 / view.width)
        const vp = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height)
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new ImportError({ zh: '浏览器无法渲染 PDF 页面。', en: 'The browser could not render the PDF page.' })
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise
        const result = await ocr.read(await toCanvasBlob(canvas))
        pages.push({ ...result, boxes: result.boxes.map(b => ({ ...b, x0: b.x0 / scale, x1: b.x1 / scale, y0: b.y0 / scale + offset, y1: b.y1 / scale + offset })) })
        canvas.width = canvas.height = 0
      }
      offset += view.height + 50
      page.cleanup()
    }
    onProgress(1, { zh: '完成', en: 'Done' })
    const ocrPages = pages.filter(p => p.source === 'ocr')
    const confidence = ocrPages.length ? ocrPages.reduce((a, p) => a + (p.confidence ?? 0), 0) / ocrPages.length : null
    return { pages, textPages: pages.length - ocrPages.length, ocrPages: ocrPages.length, confidence, truncated: doc.numPages > maxPdfPages }
  } catch (error) {
    throw new ImportError(describePdfError(error))
  } finally {
    await ocr?.terminate()
    await doc.destroy()
  }
}
