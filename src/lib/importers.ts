// Script import from TXT, Markdown, DOCX and text-based PDF.
// All imported content is treated as untrusted data: it is stored as plain text only.

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export interface ImportResult {
  text: string;
  format: 'txt' | 'md' | 'docx' | 'pdf';
  warnings: string[];
}

export class ImportError extends Error {}

export function detectFormat(name: string): ImportResult['format'] | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'txt') return 'txt';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'docx') return 'docx';
  if (ext === 'pdf') return 'pdf';
  return null;
}

async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  // Try UTF-8 strictly first, then fall back to Windows-1251 (common for older Ukrainian texts).
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1251').decode(buf);
  }
}

async function readDocx(file: File): Promise<{ text: string; warnings: string[] }> {
  const mammoth = await import('mammoth');
  const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return { text: res.value, warnings: res.messages.map((m) => m.message) };
}

async function readPdf(file: File): Promise<{ text: string; warnings: string[] }> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer())}).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = item.transform[5] as number;
      if (lastY !== null && Math.abs(y - lastY) > 2) {
        lines.push(line);
        // A larger vertical gap means a new paragraph.
        if (Math.abs(y - lastY) > (item.height || 10) * 1.8) lines.push('');
        line = '';
      }
      line += item.str;
      if (item.hasEOL) {
        lines.push(line);
        line = '';
        lastY = null;
        continue;
      }
      lastY = y;
    }
    if (line) lines.push(line);
    pages.push(lines.join('\n'));
  }
  const text = pages.join('\n\n');
  const warnings: string[] = [];
  if (text.replace(/\s/g, '').length < 20 * Math.max(1, doc.numPages)) {
    warnings.push(
      'У PDF майже немає текстового шару. Схоже, це скан: розпізнавання тексту (OCR) у ПОМРЕЖ не реалізовано. Розпізнайте файл окремою програмою і імпортуйте TXT або DOCX.',
    );
  }
  warnings.push('Структуру PDF відновлено приблизно: перевірте поділ на репліки та ремарки.');
  return { text, warnings };
}

export async function importScriptFile(file: File): Promise<ImportResult> {
  const format = detectFormat(file.name);
  if (!format) throw new ImportError('Непідтримуваний формат. Підтримуються TXT, MD, DOCX і PDF з текстовим шаром.');
  if (file.size > MAX_IMPORT_BYTES) throw new ImportError('Файл більший за 20 МБ.');
  if (file.size === 0) throw new ImportError('Файл порожній.');
  switch (format) {
    case 'txt':
    case 'md':
      return { text: await readText(file), format, warnings: [] };
    case 'docx': {
      const r = await readDocx(file);
      return { text: r.text, format, warnings: r.warnings };
    }
    case 'pdf': {
      const r = await readPdf(file);
      return { text: r.text, format, warnings: r.warnings };
    }
  }
}
