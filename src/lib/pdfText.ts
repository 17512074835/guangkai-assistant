/** 浏览器内用 pdf.js 提取 PDF 文本（pdf.js 构建文件放在 public/pdfjs，由 vite 原样提供） */
let pdfjsPromise: Promise<any> | null = null

async function loadPdfJs(): Promise<any> {
  if (!pdfjsPromise) {
    const base = import.meta.env.BASE_URL
    const url = base + 'pdfjs/pdf.min.mjs'
    pdfjsPromise = import(/* @vite-ignore */ url).then((mod: any) => {
      const lib = mod.default ?? mod
      lib.GlobalWorkerOptions.workerSrc = base + 'pdfjs/pdf.worker.min.mjs'
      return lib
    })
  }
  return pdfjsPromise
}

export interface PdfExtractResult {
  pageCount: number
  text: string
}

export async function extractPdfText(data: ArrayBuffer): Promise<PdfExtractResult> {
  const pdfjs = await loadPdfJs()
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise
  const pages: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    let pageText = ''
    let lastY: number | null = null
    for (const item of content.items) {
      if (!('str' in item)) continue
      const tx = item.transform?.[5] as number | undefined
      if (lastY !== null && tx !== undefined && Math.abs(tx - lastY) > 2) pageText += '\n'
      pageText += item.str
      if (item.hasEOL) pageText += '\n'
      lastY = tx ?? lastY
    }
    pages.push(pageText)
    page.cleanup?.()
  }
  return { pageCount: doc.numPages, text: pages.join('\n') }
}
