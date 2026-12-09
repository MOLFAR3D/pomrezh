import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, BookMarked, ClipboardCopy, FileDown, GraduationCap, Plus, Printer, Trash2, CornerDownRight, Sparkles, History, Presentation } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, todayIso, uid, updateWithHistory } from '../db/repo';
import type { DiplomaSection, Feedback, Source } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, PageHeader, Progress, Select, Tabs, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { RichText } from '../ui/RichText';
import { LinkList } from '../ui/LinkPicker';
import { htmlToText, wordCount, escapeHtml, sanitizeHtml } from '../lib/sanitize';
import { buildDocx, htmlToMarkdown } from '../lib/exportDoc';
import { downloadBlob, downloadText, printHtml, safeFileName } from '../lib/download';
import { askAssistant } from '../ai/bus';
import { RevisionHistory } from './Dramaturgy';
import { fmtDate } from '../lib/format';

const SLIDES = '__slides__';
const SECTION_STATUS: Record<DiplomaSection['status'], [string, 'neutral' | 'accent' | 'warning' | 'success']> = {
  planned: ['Заплановано', 'neutral'],
  drafting: ['Пишеться', 'accent'],
  review: ['На перевірці', 'warning'],
  done: ['Готово', 'success'],
};
const SOURCE_KIND: Record<Source['kind'], string> = { book: 'Книга', article: 'Стаття', chapter: 'Розділ книги', web: 'Електронний ресурс', thesis: 'Дисертація', other: 'Інше' };

function orderedTree(sections: DiplomaSection[]) {
  const chapters = sections.filter((s) => !s.parentId).sort((a, b) => a.order - b.order);
  return chapters.flatMap((c) => [{ s: c, level: 1 as const }, ...sections.filter((s) => s.parentId === c.id).sort((a, b) => a.order - b.order).map((s) => ({ s, level: 2 as const }))]);
}

export default function Diploma() {
  const { production } = useProduction();
  const all = useRows<DiplomaSection>('diploma', production?.id) ?? [];
  const sources = useRows<Source>('sources', production?.id) ?? [];
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as 'structure' | 'sources' | 'feedback' | 'defense') ?? 'structure';
  if (!production) return <div className="p-8 text-text-3">Завантаження…</div>;
  const sections = all.filter((s) => s.parentId !== SLIDES);
  const tree = orderedTree(sections);
  const words = sections.reduce((n, s) => n + wordCount(htmlToText(s.body)), 0);
  const target = sections.reduce((n, s) => n + (s.targetWords || 0), 0);

  const exportAll = async (fmt: 'docx' | 'md' | 'print') => {
    const bib = sources.map((s) => s.citation || `${s.authors}. ${s.title}`);
    const title = `${production.title}: диплом`;
    if (fmt === 'docx') {
      downloadBlob(await buildDocx(title, tree.map(({ s, level }) => ({ title: s.title, level, html: s.body })), bib), `${safeFileName(title)}.docx`);
    } else if (fmt === 'md') {
      const md = `# ${title}\n\n` + tree.map(({ s, level }) => `${level === 1 ? '##' : '###'} ${s.title}\n\n${htmlToMarkdown(s.body)}\n`).join('\n') + (bib.length ? `\n## Список використаних джерел\n\n${bib.map((b, i) => `${i + 1}. ${b}`).join('\n')}\n` : '');
      downloadText(md, `${safeFileName(title)}.md`, 'text/markdown;charset=utf-8');
    } else {
      printHtml(title, `<h1>${escapeHtml(title)}</h1>${tree.map(({ s, level }) => `<h${level + 1}>${escapeHtml(s.title)}</h${level + 1}>${sanitizeHtml(s.body)}`).join('')}${bib.length ? `<h2>Список використаних джерел</h2><ol>${bib.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ol>` : ''}`);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Академічна частина"
        title="Диплом"
        subtitle="Структуру налаштовуєте ви — відповідно до вимог свого закладу. ПОМРЕЖ не вигадує вимог і джерел."
        actions={
          <>
            <Button size="sm" icon={FileDown} onClick={() => void exportAll('docx')} disabled={!tree.length}>
              DOCX
            </Button>
            <Button size="sm" icon={FileDown} onClick={() => void exportAll('md')} disabled={!tree.length}>
              Markdown
            </Button>
            <Button size="sm" icon={Printer} onClick={() => void exportAll('print')} disabled={!tree.length}>
              Друк / PDF
            </Button>
          </>
        }
      />
      <div className="mb-5 flex items-center gap-4">
        <div className="flex-1">
          <Progress value={target ? words / target : 0} label="Обсяг написаного" />
        </div>
        <span className="text-[13px] text-text-2">
          {words} слів{target ? ` з ${target} запланованих` : ' (цільовий обсяг не задано)'}
          {production.defenseDate && ` · захист ${fmtDate(production.defenseDate)}`}
        </span>
      </div>
      <Tabs
        tabs={[
          ['structure', 'Структура і текст'],
          ['sources', `Джерела · ${sources.length}`],
          ['feedback', 'Зауваження керівника'],
          ['defense', 'Підготовка до захисту'],
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {tab === 'structure' && <Structure productionId={production.id} sections={sections} sources={sources} />}
      {tab === 'sources' && <Sources productionId={production.id} sources={sources} />}
      {tab === 'feedback' && <FeedbackView productionId={production.id} sections={sections} />}
      {tab === 'defense' && <Defense productionId={production.id} slides={all.filter((s) => s.parentId === SLIDES)} />}
    </div>
  );
}

async function addSection(productionId: string, title: string, parentId: string | undefined, order: number) {
  const s: DiplomaSection = { id: uid(), productionId, parentId, order, title, body: '', targetWords: 0, status: 'planned', links: [], updatedAt: nowIso() };
  await db.diploma.add(s);
  return s;
}

function Structure({ productionId, sections, sources }: { productionId: string; sections: DiplomaSection[]; sources: Source[] }) {
  const [params, setParams] = useSearchParams();
  const [historyOpen, setHistoryOpen] = useState(false);
  const tree = orderedTree(sections);
  const sel = sections.find((s) => s.id === params.get('section')) ?? tree[0]?.s;
  const siblings = (s: DiplomaSection) => sections.filter((x) => x.parentId === s.parentId).sort((a, b) => a.order - b.order);
  const move = async (s: DiplomaSection, d: -1 | 1) => {
    const sib = siblings(s);
    const o = sib[sib.findIndex((x) => x.id === s.id) + d];
    if (!o) return;
    await db.transaction('rw', db.diploma, async () => {
      await db.diploma.update(s.id, { order: o.order });
      await db.diploma.update(o.id, { order: s.order });
    });
  };
  const select = (id: string) => setParams({ tab: 'structure', section: id });

  if (!tree.length) {
    return (
      <EmptyState
        icon={GraduationCap}
        title="Структуру ще не створено"
        text="Додайте розділи відповідно до вимог вашого закладу. Можна почати з загальної заготовки й змінити її — вона не є вимогою жодного університету."
        action={
          <div className="flex gap-2">
            <Button variant="primary" icon={Plus} onClick={async () => select((await addSection(productionId, 'Розділ 1', undefined, 0)).id)}>
              Додати розділ
            </Button>
            <Button
              onClick={async () => {
                const titles = ['Вступ', 'Розділ 1', 'Розділ 2', 'Висновки'];
                let first = '';
                for (const [i, t] of titles.entries()) {
                  const s = await addSection(productionId, t, undefined, i);
                  if (!first) first = s.id;
                }
                select(first);
                toast('Створено загальну заготовку. Перейменуйте розділи за вимогами закладу.');
              }}
            >
              Загальна заготовка
            </Button>
          </div>
        }
      />
    );
  }

  const citations = sources.map((s, i) => ({ n: i + 1, s }));
  return (
    <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
      <div>
        <ol className="space-y-0.5" aria-label="Структура диплома">
          {tree.map(({ s, level }) => (
            <li key={s.id} className={cx('group flex items-center gap-1', level === 2 && 'pl-5')}>
              <button type="button" onClick={() => select(s.id)} className={cx('min-w-0 flex-1 rounded px-2 py-1.5 text-left', sel?.id === s.id ? 'bg-surface' : 'hover:bg-surface/60')}>
                <span className={cx('block truncate', level === 1 ? 'text-[14px]' : 'text-[13px] text-text-2')}>{s.title}</span>
                <span className="text-[11px] text-text-3">
                  {wordCount(htmlToText(s.body))}
                  {s.targetWords ? `/${s.targetWords}` : ''} сл. · {SECTION_STATUS[s.status][0]}
                </span>
              </button>
              <div className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <IconButton icon={ArrowUp} label="Вище" className="h-6 w-6" onClick={() => void move(s, -1)} />
                <IconButton icon={ArrowDown} label="Нижче" className="h-6 w-6" onClick={() => void move(s, 1)} />
                {level === 1 && <IconButton icon={CornerDownRight} label="Додати підрозділ" className="h-6 w-6" onClick={async () => select((await addSection(productionId, 'Підрозділ', s.id, sections.filter((x) => x.parentId === s.id).length)).id)} />}
              </div>
            </li>
          ))}
        </ol>
        <Button className="mt-2" size="sm" icon={Plus} onClick={async () => select((await addSection(productionId, `Розділ ${tree.filter((t) => t.level === 1).length + 1}`, undefined, tree.filter((t) => t.level === 1).length)).id)}>
          Розділ
        </Button>
        {citations.length > 0 && (
          <div className="mt-6">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">Посилання на джерела</div>
            <ul className="space-y-1 text-[12.5px]">
              {citations.map(({ n, s }) => (
                <li key={s.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded bg-surface px-1.5 text-text-2 hover:text-text"
                    title="Копіювати посилання для вставки в текст"
                    onClick={() => void navigator.clipboard.writeText(`[${n}]`).then(() => toast(`Скопійовано [${n}]`))}
                  >
                    <ClipboardCopy size={11} /> [{n}]
                  </button>
                  <span className="truncate text-text-3">{s.title}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {sel && (
        <article key={sel.id} className="fade-in min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <TextInput value={sel.title} onCommit={(v) => void db.diploma.update(sel.id, { title: v || 'Без назви', updatedAt: nowIso() })} ariaLabel="Назва розділу" className="font-display !text-[22px] !border-transparent !bg-transparent !px-0 hover:!border-border flex-1 !w-auto" />
            <Select ariaLabel="Статус розділу" className="!w-40" value={sel.status} options={Object.entries(SECTION_STATUS).map(([k, v]) => [k as DiplomaSection['status'], v[0]] as const)} onChange={(v) => void db.diploma.update(sel.id, { status: v })} />
            <label className="flex items-center gap-1 text-[12.5px] text-text-3">
              Ціль, слів
              <input type="number" min={0} step={100} className="field !w-24" value={sel.targetWords} onChange={(e) => void db.diploma.update(sel.id, { targetWords: Math.max(0, Number(e.target.value)) })} />
            </label>
            <IconButton icon={History} label="Історія змін" onClick={() => setHistoryOpen(true)} />
            <IconButton icon={Sparkles} label="Академічна допомога" onClick={() => askAssistant(`Переглянь розділ диплома «${sel.title}» як академічний редактор: логіка аргументації, де бракує посилань на джерела чи на реальні матеріали постановки. Не вигадуй джерел і не дописуй текст за мене.`)} />
            <IconButton
              icon={Trash2}
              label="Видалити розділ"
              onClick={async () => {
                const children = sections.filter((x) => x.parentId === sel.id);
                if (await confirmAction('Видалити розділ?', `«${sel.title}»${children.length ? ` і ${children.length} підрозділ(и)` : ''} буде видалено.`, { confirmLabel: 'Видалити' })) {
                  await db.diploma.bulkDelete([sel.id, ...children.map((c) => c.id)]);
                  setParams({ tab: 'structure' });
                }
              }}
            />
          </div>
          <RichText
            docKey={sel.id}
            value={sel.body}
            placeholder="Текст розділу…"
            minHeight={360}
            onSave={(body) => updateWithHistory<DiplomaSection>('diploma', sel.id, { body }, 'Редагування тексту')}
            ariaLabel={`Текст розділу ${sel.title}`}
          />
          <div className="mt-4">
            <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Зв’язок із матеріалами постановки</div>
            <LinkList productionId={productionId} links={sel.links} selfId={sel.id} onChange={(links) => void db.diploma.update(sel.id, { links })} />
            <p className="mt-1 text-[12px] text-text-3">Прив’язуйте твердження до реальних рішень, записів журналу, репетицій чи фрагментів тексту, на які спирається розділ.</p>
          </div>
          <RevisionHistory open={historyOpen} onClose={() => setHistoryOpen(false)} recordId={sel.id} />
        </article>
      )}
    </div>
  );
}

function suggestCitation(s: Source): string {
  const parts = [s.authors && `${s.authors}.`, s.title, s.publisher || s.year ? `– ${[s.publisher, s.year].filter(Boolean).join(', ')}.` : '', s.pages && `– ${s.pages}.`, s.url && `URL: ${s.url}`].filter(Boolean);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function Sources({ productionId, sources }: { productionId: string; sources: Source[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const s = sources.find((x) => x.id === sel);
  const p = (patch: Partial<Source>) => s && void db.sources.update(s.id, patch);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <div>
        <Button
          variant="primary"
          icon={Plus}
          className="mb-3"
          onClick={async () => {
            const n: Source = { id: uid(), productionId, kind: 'book', authors: '', title: 'Нове джерело', year: '', publisher: '', url: '', pages: '', citation: '', notes: '' };
            await db.sources.add(n);
            setSel(n.id);
          }}
        >
          Джерело
        </Button>
        <p className="mb-3 text-[12.5px] text-text-3">Додавайте лише джерела, які ви справді використовуєте. Помічник ШІ не створює записів у бібліографії.</p>
        {sources.length === 0 ? (
          <EmptyState icon={BookMarked} title="Джерел ще немає" />
        ) : (
          <ol className="space-y-1">
            {sources.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => setSel(x.id)} className={cx('flex w-full gap-2 rounded px-2 py-1.5 text-left', sel === x.id ? 'bg-surface' : 'hover:bg-surface/60')}>
                  <span className="text-text-3">{i + 1}.</span>
                  <span className="min-w-0 flex-1 text-[13.5px]">{x.citation || `${x.authors} ${x.title}`.trim()}</span>
                  <Badge>{SOURCE_KIND[x.kind]}</Badge>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
      {s && (
        <aside key={s.id} className="fade-in space-y-3 rounded-lg border border-border bg-bg-2 p-4">
          <Field label="Тип">
            <Select ariaLabel="Тип джерела" value={s.kind} options={Object.entries(SOURCE_KIND) as [Source['kind'], string][]} onChange={(v) => p({ kind: v })} />
          </Field>
          <Field label="Автор(и)">
            <TextInput value={s.authors} onCommit={(v) => p({ authors: v })} />
          </Field>
          <Field label="Назва">
            <TextInput value={s.title} onCommit={(v) => p({ title: v })} />
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Рік">
              <TextInput value={s.year} onCommit={(v) => p({ year: v })} />
            </Field>
            <Field label="Видавець / журнал" className="col-span-2">
              <TextInput value={s.publisher} onCommit={(v) => p({ publisher: v })} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Сторінки">
              <TextInput value={s.pages} onCommit={(v) => p({ pages: v })} />
            </Field>
            <Field label="URL">
              <TextInput value={s.url} onCommit={(v) => p({ url: v })} />
            </Field>
          </div>
          <Field label="Бібліографічний запис" hint="Оформіть за стандартом, якого вимагає ваш заклад. Кнопка нижче лише складає чернетку з полів.">
            <TextInput multiline value={s.citation} onCommit={(v) => p({ citation: v })} />
          </Field>
          <Button size="sm" onClick={() => p({ citation: suggestCitation(s) })}>
            Скласти чернетку запису з полів
          </Button>
          <Field label="Нотатки, цитати">
            <TextInput multiline rows={4} value={s.notes} onCommit={(v) => p({ notes: v })} />
          </Field>
          <div className="text-right">
            <Button
              size="sm"
              variant="danger"
              icon={Trash2}
              onClick={async () => {
                if (await confirmAction('Видалити джерело?', 'Нумерація посилань [N] у списку зміниться.', { confirmLabel: 'Видалити' })) {
                  await db.sources.delete(s.id);
                  setSel(null);
                }
              }}
            >
              Видалити
            </Button>
          </div>
        </aside>
      )}
    </div>
  );
}

function FeedbackView({ productionId, sections }: { productionId: string; sections: DiplomaSection[] }) {
  const items = (useRows<Feedback>('feedback', productionId) ?? []).sort((a, b) => b.date.localeCompare(a.date));
  const [text, setText] = useState('');
  const [author, setAuthor] = useState('');
  const [sectionId, setSectionId] = useState('');
  return (
    <div className="max-w-3xl">
      <form
        className="mb-5 space-y-2 rounded-lg border border-border p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          await db.feedback.add({ id: uid(), productionId, sectionId: sectionId || undefined, date: todayIso(), author: author.trim(), text: text.trim(), resolved: false });
          setText('');
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <input className="field" placeholder="Від кого (керівник, рецензент)" value={author} onChange={(e) => setAuthor(e.target.value)} aria-label="Автор зауваження" />
          <select className="field" value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label="Розділ">
            <option value="">До всієї роботи</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>
        <textarea className="field" rows={3} placeholder="Зауваження…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Текст зауваження" />
        <div className="text-right">
          <Button type="submit" icon={Plus}>
            Додати зауваження
          </Button>
        </div>
      </form>
      <ul className="space-y-2">
        {items.map((f) => (
          <li key={f.id} className={cx('rounded-lg border border-border p-3', f.resolved && 'opacity-60')}>
            <div className="mb-1 flex items-center gap-2 text-[12px] text-text-3">
              <span>{fmtDate(f.date)}</span>
              {f.author && <span>· {f.author}</span>}
              {f.sectionId && <span>· {sections.find((s) => s.id === f.sectionId)?.title}</span>}
              <span className="flex-1" />
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={f.resolved} onChange={() => void db.feedback.update(f.id, { resolved: !f.resolved })} /> враховано
              </label>
              <IconButton icon={Trash2} label="Видалити" className="h-6 w-6" onClick={() => void db.feedback.delete(f.id)} />
            </div>
            <p className="whitespace-pre-wrap">{f.text}</p>
          </li>
        ))}
        {items.length === 0 && <p className="text-text-3">Зауважень ще немає.</p>}
      </ul>
    </div>
  );
}

function Defense({ productionId, slides }: { productionId: string; slides: DiplomaSection[] }) {
  const sorted = useMemo(() => [...slides].sort((a, b) => a.order - b.order), [slides]);
  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-text-2">
        План презентації для захисту: послідовність слайдів і що ви говорите на кожному. Чек-лист підготовки — в етапі «Захист диплома і ретроспектива» дорожньої карти.
      </p>
      <ol className="space-y-3">
        {sorted.map((s, i) => (
          <li key={s.id} className="rounded-lg border border-border p-3">
            <div className="mb-2 flex items-center gap-2">
              <Presentation size={14} className="text-text-3" />
              <span className="text-text-3">{i + 1}.</span>
              <TextInput value={s.title} onCommit={(v) => void db.diploma.update(s.id, { title: v })} ariaLabel="Назва слайда" className="!border-transparent !bg-transparent !py-1" />
              <IconButton icon={ArrowUp} label="Вище" className="h-6 w-6" onClick={async () => { const o = sorted[i - 1]; if (o) { await db.diploma.update(s.id, { order: o.order }); await db.diploma.update(o.id, { order: s.order }); } }} />
              <IconButton icon={ArrowDown} label="Нижче" className="h-6 w-6" onClick={async () => { const o = sorted[i + 1]; if (o) { await db.diploma.update(s.id, { order: o.order }); await db.diploma.update(o.id, { order: s.order }); } }} />
              <IconButton icon={Trash2} label="Видалити слайд" className="h-6 w-6" onClick={() => void db.diploma.delete(s.id)} />
            </div>
            <TextInput multiline rows={3} value={htmlToText(s.body)} onCommit={(v) => void db.diploma.update(s.id, { body: `<p>${escapeHtml(v).replace(/\n/g, '<br>')}</p>` })} placeholder="Тези виступу, зображення чи матеріали для слайда…" />
            <div className="mt-2">
              <LinkList productionId={productionId} links={s.links} selfId={s.id} onChange={(links) => void db.diploma.update(s.id, { links })} />
            </div>
          </li>
        ))}
      </ol>
      <Button className="mt-3" icon={Plus} onClick={() => void addSection(productionId, `Слайд ${sorted.length + 1}`, SLIDES, sorted.length)}>
        Слайд
      </Button>
    </div>
  );
}
