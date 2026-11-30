// Copies the OCR engine (tesseract.js worker + WebAssembly core) and the English language data into public/ocr,
// so "Import from PDF" works offline and no client document or OCR asset is fetched from the internet.
// Runs automatically before `npm run dev` and `npm run build`.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'public', 'ocr');
mkdirSync(join(out, 'core'), { recursive: true });
mkdirSync(join(out, 'lang'), { recursive: true });

cpSync(join(nm, 'tesseract.js', 'dist', 'worker.min.js'), join(out, 'worker.min.js'));
// LSTM-only cores (the engine picks the fastest one the browser supports).
for (const f of readdirSync(join(nm, 'tesseract.js-core')).filter((f) => /^tesseract-core.*lstm.*\.(js|wasm)$/.test(f))) {
  cpSync(join(nm, 'tesseract.js-core', f), join(out, 'core', f));
}
const lang = join(nm, '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz');
if (!existsSync(lang)) throw new Error('English OCR data missing: run npm install');
cpSync(lang, join(out, 'lang', 'eng.traineddata.gz'));
console.log('OCR assets ready in public/ocr');
