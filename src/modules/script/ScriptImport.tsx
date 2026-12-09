import { useState } from 'react';
import { FileUp, ClipboardPaste, AlertTriangle } from 'lucide-react';
import { importScriptFile, ImportError, type ImportResult } from '../../lib/importers';
import { parseScript } from '../../lib/parseScript';
import { uid } from '../../db/repo';
import { Button, Field, toast } from '../../ui/kit';
import { createScriptFromText } from './scriptOps';
import type { ScriptVersion } from '../../db/types';

const TYPE_LABEL: Record<string, string> = { act: 'дії', scene: 'сцени', character: 'імена', dialogue: 'репліки', direction: 'ремарки', text: 'інший текст' };

export function ScriptImport({ productionId, onDone, compact }: { productionId: string; onDone: (v: ScriptVersion) => void; compact?: boolean }) {
  const [result, setResult] = useState<(ImportResult & { fileName: string }) | null>(null);
  const [title, setTitle] = useState('');
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const handleFile = async (f: File) => {
    setError(null);
    setBusy(true);
    try {
      const r = await importScriptFile(f);
      setResult({ ...r, fileName: f.name });
      setTitle(f.name.replace(/\.[^.]+$/, ''));
    } catch (e) {
      setError(e instanceof ImportError ? e.message : `Не вдалося прочитати файл: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const preview = result ? parseScript(result.text, uid, result.format === 'md') : null;
  const counts = preview?.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.type]: (acc[b.type] ?? 0) + 1 }), {});

  const save = async (text: string, format: ImportResult['format'] | 'manual', fileName: string) => {
    setBusy(true);
    try {
      const { working } = await createScriptFromText(productionId, { title: title.trim() || 'Текст п’єси', text, format, fileName });
      toast('Текст імпортовано. Оригінал збережено без змін.', 'success');
      onDone(working);
    } finally {
      setBusy(false);
    }
  };

  if (result && preview) {
    return (
      <div className="mx-auto max-w-3xl">
        <h2 className="font-display text-xl">Перевірка імпорту</h2>
        <p className="mt-1 text-text-2">
          Файл «{result.fileName}». Розпізнано {preview.length} блоків:{' '}
          {Object.entries(counts ?? {})
            .map(([k, n]) => `${TYPE_LABEL[k]} — ${n}`)
            .join(', ')}
          . Тип кожного блоку можна виправити після імпорту; оригінальний текст зберігається окремо й не змінюється.
        </p>
        {result.warnings.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-md border border-warning/40 bg-warning/10 p-3 text-[13px] text-warning">
            {result.warnings.slice(0, 6).map((w, i) => (
              <li key={i} className="flex gap-2">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden /> {w}
              </li>
            ))}
          </ul>
        )}
        <Field label="Назва тексту" className="mt-4">
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="mt-4 max-h-80 overflow-y-auto rounded-md border border-border bg-bg-2 p-4 font-display text-[14px]">
          {preview.slice(0, 60).map((b) => (
            <p key={b.id} className="mb-2">
              <span className="mr-2 rounded bg-surface-2 px-1 text-[10.5px] uppercase text-text-3">{TYPE_LABEL[b.type]}</span>
              {b.text.slice(0, 300)}
            </p>
          ))}
          {preview.length > 60 && <p className="text-text-3">… ще {preview.length - 60} блоків</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setResult(null)}>Скасувати</Button>
          <Button variant="primary" disabled={busy || preview.length === 0} onClick={() => void save(result.text, result.format, result.fileName)}>
            Імпортувати
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? '' : 'mx-auto max-w-3xl'}>
      {!compact && (
        <>
          <h2 className="font-display text-2xl">Імпорт тексту п’єси</h2>
          <p className="mt-1 text-text-2">
            Підтримуються TXT, Markdown, DOCX і PDF з текстовим шаром. Скановані PDF (зображення сторінок) не розпізнаються — OCR не реалізовано.
            Файл обробляється лише у вашому браузері й нікуди не надсилається.
          </p>
        </>
      )}
      <label
        className={`mt-5 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-6 py-10 text-center ${drag ? 'border-accent-hover bg-accent-soft' : 'border-border hover:border-text-3'}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) void handleFile(f);
        }}
      >
        <FileUp size={26} strokeWidth={1.3} className="mb-2 text-text-3" aria-hidden />
        <span className="text-text">{busy ? 'Обробка файлу…' : 'Оберіть файл або перетягніть його сюди'}</span>
        <span className="mt-1 text-[12.5px] text-text-3">.txt · .md · .docx · .pdf · до 20 МБ</span>
        <input
          type="file"
          accept=".txt,.md,.markdown,.docx,.pdf"
          className="sr-only"
          aria-label="Файл тексту п’єси"
          data-testid="script-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = '';
          }}
        />
      </label>
      {error && <p className="mt-3 text-danger" role="alert">{error}</p>}
      <details className="mt-5 rounded-lg border border-border p-4">
        <summary className="flex cursor-pointer items-center gap-2 text-text-2">
          <ClipboardPaste size={15} aria-hidden /> Вставити текст вручну
        </summary>
        <Field label="Назва" className="mt-3">
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Назва тексту" />
        </Field>
        <textarea className="field mt-3 font-display" rows={10} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Вставте текст п’єси…" aria-label="Текст п’єси" />
        <div className="mt-3 flex justify-end">
          <Button variant="primary" disabled={!paste.trim() || busy} onClick={() => void save(paste, 'manual', 'вставлений текст')}>
            Зберегти текст
          </Button>
        </div>
      </details>
    </div>
  );
}
