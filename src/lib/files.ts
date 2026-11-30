// Upload rules for client documents, payment receipts and signed delivery documents (Security Design §7.5).
// These run in the browser for fast feedback; the server re-checks them (type + magic bytes) and stores the file privately.

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'docx'] as const;
export const ACCEPT_ATTR = ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(',');

const MIME_BY_EXT: Record<string, string[]> = {
  pdf: ['application/pdf'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  png: ['image/png'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
};

/** Extensions that must never appear anywhere in a file name (blocks `receipt.exe.pdf` style tricks). */
const DANGEROUS = ['exe', 'js', 'bat', 'cmd', 'sh', 'ps1', 'vbs', 'msi', 'com', 'scr', 'php', 'html', 'htm', 'svg', 'jar', 'dll'];

export interface UploadCheck {
  ok: boolean;
  error?: string;
}

export function validateUpload(file: { name: string; size: number; type: string }): UploadCheck {
  const parts = file.name.toLowerCase().split('.');
  if (parts.length < 2 || !parts[0]) return { ok: false, error: 'The file needs a name and an extension (PDF, JPG, PNG or DOCX).' };
  const ext = parts[parts.length - 1];
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) return { ok: false, error: `".${ext}" files aren't allowed. Use PDF, JPG, PNG or DOCX.` };
  if (parts.slice(1, -1).some((p) => DANGEROUS.includes(p))) return { ok: false, error: 'This file name looks unsafe. Rename it and try again.' };
  // Browsers sometimes report an empty type; only reject a *declared* type that contradicts the extension.
  if (file.type && !MIME_BY_EXT[ext].includes(file.type)) return { ok: false, error: 'The file content type does not match its extension.' };
  if (file.size <= 0) return { ok: false, error: 'The file is empty.' };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: `The file is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).` };
  return { ok: true };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Reads a file as a data URL ("data:application/pdf;base64,…"), the form the API stores files in. */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
}

export interface FileUpload {
  name: string;
  sizeBytes: number;
  mimeType: string;
  /** The file itself as a data URL; sent when saving to the real backend, which stores it privately. */
  content?: string;
}

/** A chosen file as the API expects it. The type falls back to the extension's when the browser reports none. */
export async function toUpload(file: File, withContent: boolean): Promise<FileUpload> {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  const mimeType = file.type || MIME_BY_EXT[ext]?.[0] || 'application/pdf';
  return { name: file.name, sizeBytes: file.size, mimeType, ...(withContent ? { content: await readAsDataUrl(file) } : {}) };
}
