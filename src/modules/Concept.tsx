import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Copy, Lightbulb, Plus, Trash2, Check, X, History, Sparkles } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, uid, updateWithHistory } from '../db/repo';
import { CONCEPT_SECTIONS, type Concept } from '../db/types';
import { Badge, Button, EmptyState, IconButton, PageHeader, Section, Tabs, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { RichText, RichView } from '../ui/RichText';
import { Board } from '../ui/Board';
import { RevisionHistory } from './Dramaturgy';
import { askAssistant } from '../ai/bus';
import { htmlToText } from '../lib/sanitize';

const STATUS: Record<Concept['status'], [string, 'neutral' | 'success' | 'warning']> = {
  draft: ['Чернетка', 'neutral'],
  chosen: ['Обрана', 'success'],
  rejected: ['Відхилена', 'warning'],
};

async function createConcept(productionId: string, name: string, from?: Concept) {
  const c: Concept = {
    id: uid(),
    productionId,
    name,
    status: 'draft',
    sections: from ? { ...from.sections } : {},
    palette: from ? [...from.palette] : [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.concepts.add(c);
  return c;
}

export default function ConceptModule() {
  const { production } = useProduction();
  const concepts = useRows<Concept>('concepts', production?.id, 'createdAt');
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'doc' | 'board' | 'compare'>('doc');
  const [historyOpen, setHistoryOpen] = useState(false);
  if (!production || !concepts) return <div className="p-8 text-text-3">Завантаження…</div>;
  const cur = concepts.find((c) => c.id === params.get('id')) ?? concepts.find((c) => c.status === 'chosen') ?? concepts[0];

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Режисерська концепція"
        title="Концепція"
        subtitle="Розвивайте кілька альтернативних концепцій, порівнюйте їх і позначте обрану. Остаточний вибір — ваш; рекомендуємо зафіксувати його в реєстрі рішень."
        actions={
          <Button icon={Plus} onClick={async () => setParams({ id: (await createConcept(production.id, `Концепція ${concepts.length + 1}`)).id })}>
            Нова концепція
          </Button>
        }
      />
      {!cur ? (
        <EmptyState icon={Lightbulb} title="Концепцій ще немає" text="Створіть першу концепцію. Усі розділи будуть порожніми — це ваш простір." />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            {concepts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setParams({ id: c.id })}
                className={cx('flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13.5px]', c.id === cur.id ? 'border-accent-hover bg-surface' : 'border-border text-text-2 hover:text-text')}
              >
                {c.name}
                {c.status !== 'draft' && <Badge tone={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>}
              </button>
            ))}
          </div>
          <Tabs
            tabs={[
              ['doc', 'Документ'],
              ['board', 'Мудборд і палітра'],
              ['compare', 'Порівняння'],
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === 'doc' && (
            <div className="mx-auto max-w-3xl">
              <div className="mb-5 flex flex-wrap items-center gap-2">
                <TextInput value={cur.name} onCommit={(v) => void db.concepts.update(cur.id, { name: v || 'Без назви', updatedAt: nowIso() })} ariaLabel="Назва концепції" className="font-display !text-[22px] !border-transparent !bg-transparent !px-0 hover:!border-border !w-auto flex-1" />
                {cur.status !== 'chosen' && (
                  <Button
                    size="sm"
                    icon={Check}
                    onClick={async () => {
                      await db.transaction('rw', db.concepts, async () => {
                        for (const c of concepts) if (c.status === 'chosen') await db.concepts.update(c.id, { status: 'draft' });
                        await db.concepts.update(cur.id, { status: 'chosen', updatedAt: nowIso() });
                      });
                      toast('Концепцію позначено як обрану. Зафіксуйте рішення в реєстрі, якщо воно остаточне.');
                    }}
                  >
                    Обрати
                  </Button>
                )}
                {cur.status !== 'rejected' && (
                  <Button size="sm" icon={X} onClick={() => void db.concepts.update(cur.id, { status: 'rejected', updatedAt: nowIso() })}>
                    Відхилити
                  </Button>
                )}
                {cur.status !== 'draft' && (
                  <Button size="sm" variant="ghost" onClick={() => void db.concepts.update(cur.id, { status: 'draft' })}>
                    У чернетки
                  </Button>
                )}
                <IconButton icon={Copy} label="Дублювати як альтернативу" onClick={async () => setParams({ id: (await createConcept(production.id, `${cur.name} — альтернатива`, cur)).id })} />
                <IconButton icon={History} label="Історія змін" onClick={() => setHistoryOpen(true)} />
                <IconButton icon={Sparkles} label="Обговорити з «Помрежем»" onClick={() => askAssistant(`Подивись на концепцію «${cur.name}» критично: де вона не узгоджується з драматургічним аналізом, які образи слабкі або випадкові? Запропонуй запитання й альтернативні напрями, але не виписуй готову концепцію.`)} />
                <IconButton
                  icon={Trash2}
                  label="Видалити концепцію"
                  onClick={async () => {
                    if (await confirmAction('Видалити концепцію?', `«${cur.name}» з мудбордом буде видалено.`, { confirmLabel: 'Видалити' })) {
                      const items = await db.board.where('productionId').equals(production.id).filter((b) => b.conceptId === cur.id).toArray();
                      for (const i of items) {
                        if (i.assetId) await db.assets.delete(i.assetId);
                        await db.board.delete(i.id);
                      }
                      await db.concepts.delete(cur.id);
                      setParams({});
                    }
                  }}
                />
              </div>
              {CONCEPT_SECTIONS.map(([k, label]) => (
                <Section key={k} title={label} defaultOpen={k === 'interpretation' || !!cur.sections[k]}>
                  <RichText
                    docKey={`${cur.id}-${k}`}
                    value={cur.sections[k] ?? ''}
                    placeholder={`${label}…`}
                    minHeight={80}
                    onSave={async (html) => {
                      const fresh = await db.concepts.get(cur.id);
                      if (fresh) await updateWithHistory<Concept>('concepts', cur.id, { sections: { ...fresh.sections, [k]: html } }, `Розділ «${label}»`);
                    }}
                  />
                </Section>
              ))}
              <RevisionHistory open={historyOpen} onClose={() => setHistoryOpen(false)} recordId={cur.id} />
            </div>
          )}
          {tab === 'board' && (
            <>
              <Palette c={cur} />
              <Board productionId={production.id} board="concept" conceptId={cur.id} categories={['reference', 'sketch', 'light', 'sound', 'costume', 'set', 'other']} />
            </>
          )}
          {tab === 'compare' && <Compare concepts={concepts} />}
        </>
      )}
    </div>
  );
}

function Palette({ c }: { c: Concept }) {
  const [color, setColor] = useState('#722F43');
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-border p-3">
      <span className="mr-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">Палітра</span>
      {c.palette.map((p, i) => (
        <button
          key={i}
          type="button"
          className="group relative h-8 w-12 rounded border border-border"
          style={{ background: p }}
          title={`${p} — натисніть, щоб прибрати`}
          aria-label={`Прибрати колір ${p}`}
          onClick={() => void db.concepts.update(c.id, { palette: c.palette.filter((_, j) => j !== i) })}
        />
      ))}
      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent" aria-label="Новий колір" />
      <Button size="sm" icon={Plus} onClick={() => void db.concepts.update(c.id, { palette: [...c.palette, color] })}>
        Додати колір
      </Button>
    </div>
  );
}

function Compare({ concepts }: { concepts: Concept[] }) {
  if (concepts.length < 2) return <p className="text-text-3">Створіть принаймні дві концепції для порівняння.</p>;
  const cols = concepts.slice(0, 4);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[700px] border-collapse text-left">
        <thead>
          <tr>
            <th className="w-44 border-b border-border p-2" />
            {cols.map((c) => (
              <th key={c.id} className="border-b border-border p-2 font-display text-[16px] font-normal">
                {c.name} <Badge tone={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>
                <div className="mt-1 flex gap-1">
                  {c.palette.map((p, i) => (
                    <span key={i} className="h-3 w-5 rounded-sm" style={{ background: p }} />
                  ))}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {CONCEPT_SECTIONS.filter(([k]) => cols.some((c) => htmlToText(c.sections[k] ?? ''))).map(([k, label]) => (
            <tr key={k} className="align-top">
              <td className="border-b border-border p-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">{label}</td>
              {cols.map((c) => (
                <td key={c.id} className="border-b border-border p-2">
                  {c.sections[k] ? <RichView html={c.sections[k]!} className="!text-[14px]" /> : <span className="text-text-3">—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
