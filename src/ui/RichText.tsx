import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Highlight from '@tiptap/extension-highlight';
import { TableKit } from '@tiptap/extension-table';
import {
  Bold,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Table as TableIcon,
  Undo2,
  Minus,
} from 'lucide-react';
import { cx } from './kit';
import { sanitizeHtml } from '../lib/sanitize';

function Tool({ on, active, label, icon: Icon, disabled }: { on: () => void; active?: boolean; label: string; icon: typeof Bold; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={on}
      className={cx('inline-flex h-7 w-7 items-center justify-center rounded text-text-2 hover:bg-surface hover:text-text disabled:opacity-35', active && 'bg-surface text-text')}
    >
      <Icon size={14} strokeWidth={1.8} aria-hidden />
    </button>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      ul: e.isActive('bulletList'),
      ol: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      mark: e.isActive('highlight'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const c = () => editor.chain().focus();
  return (
    <div className="no-print sticky top-0 z-10 -mx-1 mb-2 flex flex-wrap items-center gap-0.5 border-b border-border bg-bg/90 px-1 py-1 backdrop-blur" role="toolbar" aria-label="Форматування">
      <Tool icon={Bold} label="Жирний (Ctrl+B)" active={s.bold} on={() => c().toggleBold().run()} />
      <Tool icon={Italic} label="Курсив (Ctrl+I)" active={s.italic} on={() => c().toggleItalic().run()} />
      <Tool icon={Highlighter} label="Виділити" active={s.mark} on={() => c().toggleHighlight().run()} />
      <span className="mx-1 h-4 w-px bg-border" />
      <Tool icon={Heading2} label="Заголовок" active={s.h2} on={() => c().toggleHeading({ level: 2 }).run()} />
      <Tool icon={Heading3} label="Підзаголовок" active={s.h3} on={() => c().toggleHeading({ level: 3 }).run()} />
      <Tool icon={List} label="Маркований список" active={s.ul} on={() => c().toggleBulletList().run()} />
      <Tool icon={ListOrdered} label="Нумерований список" active={s.ol} on={() => c().toggleOrderedList().run()} />
      <Tool icon={Quote} label="Цитата" active={s.quote} on={() => c().toggleBlockquote().run()} />
      <Tool icon={TableIcon} label="Вставити таблицю" on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
      <Tool icon={Minus} label="Роздільник" on={() => c().setHorizontalRule().run()} />
      <span className="mx-1 h-4 w-px bg-border" />
      <Tool icon={Undo2} label="Скасувати (Ctrl+Z)" disabled={!s.canUndo} on={() => c().undo().run()} />
      <Tool icon={Redo2} label="Повторити (Ctrl+Shift+Z)" disabled={!s.canRedo} on={() => c().redo().run()} />
    </div>
  );
}

/**
 * Rich-text editor with debounced autosave. `value` is HTML; output is sanitized HTML.
 * The editor is keyed by docKey: switching documents re-creates the editor (no cross-document undo).
 */
export function RichText({
  value,
  onSave,
  placeholder = 'Почніть писати…',
  docKey,
  minHeight = 140,
  toolbar = true,
  ariaLabel,
}: {
  value: string;
  onSave: (html: string) => void | Promise<void>;
  placeholder?: string;
  docKey: string;
  minHeight?: number;
  toolbar?: boolean;
  ariaLabel?: string;
}) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'saved'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<string | null>(null);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (latest.current !== null) {
      const html = latest.current;
      latest.current = null;
      await saveRef.current(html);
      setStatus('saved');
    }
  };

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'] } }),
        Placeholder.configure({ placeholder }),
        Highlight,
        TableKit.configure({ table: { resizable: false } }),
      ],
      content: sanitizeHtml(value || ''),
      editorProps: {
        attributes: {
          class: 'prose-doc',
          style: `min-height:${minHeight}px`,
          'aria-label': ariaLabel ?? placeholder,
          role: 'textbox',
          'aria-multiline': 'true',
        },
      },
      onUpdate: ({ editor: e }) => {
        latest.current = sanitizeHtml(e.isEmpty ? '' : e.getHTML());
        setStatus('pending');
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush(), 700);
      },
      onBlur: () => void flush(),
    },
    [docKey],
  );

  // Save pending changes when the component unmounts or the document changes.
  useEffect(() => {
    return () => {
      void flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);

  if (!editor) return null;
  return (
    <div className="relative">
      {toolbar && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
      <div className="no-print pointer-events-none absolute right-1 top-1 text-[11px] text-text-3" aria-live="polite">
        {status === 'pending' ? 'Зберігається…' : status === 'saved' ? 'Збережено' : ''}
      </div>
    </div>
  );
}

/** Read-only render of stored rich text. */
export function RichView({ html, className }: { html: string; className?: string }) {
  return <div className={cx('prose-doc', className)} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}
