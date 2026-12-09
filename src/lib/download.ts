export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadText(text: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

export function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 80) || 'pomrezh';
}

/** Opens a print window with given (already escaped/sanitized) HTML body. */
export function printHtml(title: string, bodyHtml: string): void {
  const w = window.open('', '_blank', 'noopener=no');
  if (!w) return;
  w.document.write(`<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>
<style>body{font-family:Georgia,'Times New Roman',serif;max-width:760px;margin:2rem auto;color:#111;line-height:1.5;padding:0 1rem}
h1,h2,h3{font-weight:600}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}
.muted{color:#555}@media print{body{margin:0}}</style></head><body>${bodyHtml}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}
