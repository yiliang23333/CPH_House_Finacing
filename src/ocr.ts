export interface OcrOutcome { text: string; confidence: number }

async function upscale(file: File): Promise<Blob> {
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
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('canvas')), 'image/png'))
  } finally { bitmap.close() }
}

// All OCR assets are served from this site; no image or text leaves the browser.
export async function recognizeLocally(file: File, onProgress: (p: number, status: string) => void): Promise<OcrOutcome> {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) throw new Error('仅支持 PNG、JPEG 或 WebP 图片')
  if (file.size > 15_000_000) throw new Error('图片超过 15 MB')
  const { createWorker } = await import('tesseract.js')
  const base = `${import.meta.env.BASE_URL}ocr/`
  const worker = await createWorker('dan', 1, {
    workerPath: `${base}worker.min.js`, corePath: `${base}core`, langPath: `${base}lang`,
    workerBlobURL: false, gzip: true, cacheMethod: 'none',
    logger: m => { if (typeof m.progress === 'number') onProgress(m.progress, m.status) },
  })
  try {
    const { data } = await worker.recognize(await upscale(file))
    return { text: data.text, confidence: data.confidence }
  } finally { await worker.terminate() }
}
