import type { PDFPageProxy } from 'pdfjs-dist';
// Reads the text of a PDF in the browser. Nothing is uploaded: the file never leaves this computer.
// 1. If the PDF has a real text layer, that text is used directly (fast, exact).
// 2. Otherwise (the Pru Life UK Policy Information Report draws its values as shapes), each page is rendered and
//    read with OCR (tesseract.js), using the engine copied into /ocr by scripts/copy-ocr-assets.mjs (offline).
// The heavy libraries are loaded only when an import starts, so the rest of the app stays fast.

export type ReadStage = 'opening' | 'reading' | 'done';
export interface ReadProgress {
  stage: ReadStage;
  page: number;
  pages: number;
  /** 0–1 within the current page (OCR only). */
  ratio: number;
}

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_PAGES = 6;
/** Labels of the report's text layer; if they are present, OCR is not needed. */
const KNOWN_LABELS = /POLICY\s+OWNER|PLAN\s+DESCRIPTION|PAYMENT\s+METHOD/i;

export class PdfReadError extends Error {}

/** Basic checks before reading: a PDF (by name, type and signature) of reasonable size. */
export async function checkPdf(file: File): Promise<void> {
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf')) throw new PdfReadError('Choose a PDF file (the Policy Information Report).');
  if (file.size === 0) throw new PdfReadError('The file is empty.');
  if (file.size > MAX_BYTES) throw new PdfReadError('The file is too large (max 15 MB).');
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== '%PDF-') throw new PdfReadError('This file is not a valid PDF.');
}

/** Groups pdf.js text items into lines (same baseline) and keeps wide gaps as 3+ spaces, like the OCR output. */
function itemsToText(items: { str: string; transform: number[]; width: number }[]): string {
  const rows = new Map<number, { x: number; end: number; s: string }[]>();
  for (const it of items) {
    if (!it.str.trim()) continue;
    const y = Math.round(it.transform[5] / 3) * 3;
    const row = rows.get(y) ?? [];
    row.push({ x: it.transform[4], end: it.transform[4] + it.width, s: it.str });
    rows.set(y, row);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, row]) => {
      row.sort((a, b) => a.x - b.x);
      let line = '';
      let lastEnd = -Infinity;
      for (const r of row) {
        const gap = r.x - lastEnd;
        line += line ? (gap > 12 ? '    ' : gap > 1.5 ? ' ' : '') + r.s : r.s;
        lastEnd = r.end;
      }
      return line;
    })
    .join('\n');
}

/** Black text on white: drops the light watermark and turns the white-on-red section titles into plain background. */
function cleanForOcr(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const redBar = d[i] > 120 && d[i + 1] < 60 && d[i + 2] < 80;
    const v = redBar ? 255 : lum > 200 ? 255 : lum < 140 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
}

/** Free-text fields re-read on their own, keyed by the report's label. */
export type LineFields = Partial<Record<(typeof LINE_LABELS)[number], string>>;

export interface PdfReadResult {
  /** Text of every page. */
  text: string;
  /** More accurate readings of the free-text fields (OCR only; empty when the PDF has a text layer). */
  fields: LineFields;
}

export const LINE_LABELS = ['POLICY OWNER', 'INSURED NAME', 'PLAN DESCRIPTION', 'BRANCH NAME', 'MAILING ADDRESS', 'RESIDENCE ADDRESS'] as const;

/** Labels of the right-hand column: a left-column value ends where one of these starts on the same line. */
const RIGHT_LABELS: [string, string][] = [['CONTRACT', 'STATUS'], ['PLAN', 'DESCRIPTION'], ['BRANCH', 'NAME'], ['PLAN', 'CURRENCY'], ['PREMIUM', 'STATUS'], ['SUM', 'ASSURED'], ['NET', 'CASH']];

interface OcrWord { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }
interface OcrPage { blocks: { paragraphs: { lines: { words: OcrWord[] }[] }[] }[] | null }

const letters = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '');

/** Drops the ":" separator that OCR reads as + * : ' § ! # i f… (a lone symbol, or a lone i/I/l/f before the value). */
export const stripSeparator = (s: string) => s.trim().replace(/^(?:[^A-Za-z0-9\s]+|[iIlf|](?=\s))\s*/, '').trim();

/**
 * For each label found on the page OCR, renders just its value area again at 6× and reads it as a single line.
 * Single-line OCR at a higher resolution fixes misreads like "B4 L12" → "B4112".
 */
async function rereadFields(
  worker: { setParameters: (p: Record<string, string>) => Promise<unknown>; recognize: (img: HTMLCanvasElement) => Promise<{ data: { text: string } }> },
  page: PDFPageProxy,
  data: OcrPage,
  scale: number,
): Promise<LineFields> {
  const BIG = 6;
  const fields: LineFields = {};
  const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  const pageWidth = page.getViewport({ scale }).width;
  await worker.setParameters({ tessedit_pageseg_mode: '7' });
  try {
    for (const line of lines) {
      const words = line.words;
      for (const label of LINE_LABELS) {
        if (fields[label]) continue;
        const parts = label.split(' ');
        const at = words.findIndex((_, i) => parts.every((p, k) => words[i + k] && letters(words[i + k].text) === p));
        if (at < 0) continue;
        const labelEnd = words[at + parts.length - 1].bbox.x1;
        const next = words.findIndex((w, i) => i > at + parts.length && RIGHT_LABELS.some(([a, b]) => letters(w.text) === a && words[i + 1] && letters(words[i + 1].text) === b));
        const x0 = labelEnd + 6;
        const x1 = next > 0 ? words[next].bbox.x0 - 10 : Math.min(pageWidth, Math.max(...words.map((w) => w.bbox.x1)) + 12);
        const y0 = Math.min(...words.map((w) => w.bbox.y0)) - 8;
        const y1 = Math.max(...words.map((w) => w.bbox.y1)) + 8;
        if (x1 - x0 < 20) continue;
        // Render only this strip of the page at 6×.
        const k = BIG / scale;
        const strip = document.createElement('canvas');
        strip.width = Math.ceil((x1 - x0) * k);
        strip.height = Math.ceil((y1 - y0) * k);
        const ctx = strip.getContext('2d', { willReadFrequently: true })!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, strip.width, strip.height);
        const viewport = page.getViewport({ scale: BIG, offsetX: -x0 * k, offsetY: -y0 * k });
        await page.render({ canvasContext: ctx, canvas: strip, viewport }).promise;
        cleanForOcr(strip);
        const { data: lineData } = await worker.recognize(strip);
        const value = stripSeparator(lineData.text.replace(/\s+/g, ' '));
        if (value) fields[label] = value;
        strip.width = strip.height = 0;
      }
    }
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
  }
  return fields;
}

export async function readPdfText(file: File, onProgress?: (p: ReadProgress) => void): Promise<PdfReadResult> {
  await checkPdf(file);
  onProgress?.({ stage: 'opening', page: 0, pages: 0, ratio: 0 });
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    throw new PdfReadError('The PDF could not be opened. It may be damaged or password-protected.');
  }
  const pages = Math.min(doc.numPages, MAX_PAGES);

  // 1) Text layer
  const texts: string[] = [];
  for (let n = 1; n <= pages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    texts.push(itemsToText(content.items as { str: string; transform: number[]; width: number }[]));
  }
  const layer = texts.join('\n');
  if (KNOWN_LABELS.test(layer)) {
    onProgress?.({ stage: 'done', page: pages, pages, ratio: 1 });
    await task.destroy();
    return { text: layer, fields: {} };
  }

  // 2) OCR, page by page (local engine in /ocr)
  const { createWorker } = await import('tesseract.js');
  let current = 0;
  const worker = await createWorker('eng', 1, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr/core',
    langPath: '/ocr/lang',
    gzip: true,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.({ stage: 'reading', page: current, pages, ratio: m.progress });
    },
  });
  try {
    await worker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' as never });
    const out: string[] = [];
    let fields: LineFields = {};
    for (let n = 1; n <= pages; n++) {
      current = n;
      onProgress?.({ stage: 'reading', page: n, pages, ratio: 0 });
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 3 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      cleanForOcr(canvas);
      const { data } = await worker.recognize(canvas, {}, { blocks: true });
      out.push(data.text);
      // The free-text fields (names, plan, branch, addresses) are re-read line by line, larger: far fewer misreads.
      if (n === 1) fields = await rereadFields(worker, page, data as unknown as OcrPage, 3);
      canvas.width = canvas.height = 0; // free memory
    }
    onProgress?.({ stage: 'done', page: pages, pages, ratio: 1 });
    return { text: out.join('\n'), fields };
  } finally {
    await worker.terminate();
    await task.destroy();
  }
}
