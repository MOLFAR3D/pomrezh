import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Drama, Plus, Trash2, Copy } from 'lucide-react';
import { db } from '../../db/db';
import { useProduction, useRows } from '../../app/hooks';
import { nowIso, uid } from '../../db/repo';
import type { Blocking } from '../../db/types';
import { Button, EmptyState, IconButton, PageHeader, confirmAction, cx } from '../../ui/kit';
import { BlockingEditor } from './BlockingEditor';

export function newBlocking(productionId: string, name: string): Blocking {
  return {
    id: uid(),
    productionId,
    name,
    notes: '',
    stage: { width: 10, depth: 8, wings: 2, backstage: 1.5, audience: 'bottom', grid: 0.5 },
    states: [{ id: uid(), name: 'Початок сцени', notes: '', items: [] }],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
}

export default function BlockingModule() {
  const { production } = useProduction();
  const blockings = useRows<Blocking>('blockings', production?.id, 'createdAt');
  const [params, setParams] = useSearchParams();
  const [listOpen, setListOpen] = useState(true);
  if (!production || !blockings) return <div className="p-8 text-text-3">Завантаження…</div>;
  const cur = blockings.find((b) => b.id === params.get('id')) ?? blockings[0];
  const create = async () => {
    const b = newBlocking(production.id, `Мізансцена ${blockings.length + 1}`);
    await db.blockings.add(b);
    setParams({ id: b.id });
  };
  if (!cur) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 md:px-8">
        <PageHeader eyebrow="Простір і рух" title="Мізансцени" subtitle="Редактор мізансцен: сцена в масштабі, актори, об’єкти, траєкторії й послідовні стани." />
        <EmptyState icon={Drama} title="Мізансцен ще немає" text="Створіть першу мізансцену й налаштуйте розміри сцени." action={<Button variant="primary" onClick={create}>Створити мізансцену</Button>} />
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0">
      {listOpen && (
        <nav className="hidden w-56 shrink-0 overflow-y-auto border-r border-border p-2 lg:block" aria-label="Мізансцени">
          <div className="mb-2 flex items-center px-1">
            <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">Мізансцени</span>
            <IconButton icon={Plus} label="Нова мізансцена" className="h-6 w-6" onClick={create} />
          </div>
          <ul className="space-y-0.5">
            {blockings.map((b) => (
              <li key={b.id} className="group flex items-center">
                <button type="button" onClick={() => setParams({ id: b.id })} className={cx('min-w-0 flex-1 rounded px-2 py-1.5 text-left', b.id === cur.id ? 'bg-surface' : 'hover:bg-surface/60')}>
                  <span className="block truncate text-[13.5px]">{b.name}</span>
                  <span className="block truncate text-[11.5px] text-text-3">{b.blockRef?.label ?? `${b.states.length} стан(и)`}</span>
                </button>
                <IconButton
                  icon={Copy}
                  label="Дублювати"
                  className="h-6 w-6 opacity-0 group-hover:opacity-100"
                  onClick={async () => {
                    const copy: Blocking = { ...structuredClone(b), id: uid(), name: `${b.name} (копія)`, createdAt: nowIso(), updatedAt: nowIso() };
                    await db.blockings.add(copy);
                    setParams({ id: copy.id });
                  }}
                />
                <IconButton
                  icon={Trash2}
                  label="Видалити"
                  className="h-6 w-6 opacity-0 group-hover:opacity-100"
                  onClick={async () => {
                    if (await confirmAction('Видалити мізансцену?', `«${b.name}» з усіма станами буде видалено.`, { confirmLabel: 'Видалити' })) {
                      await db.blockings.delete(b.id);
                      setParams({});
                    }
                  }}
                />
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2 lg:hidden">
          <select className="field !h-8 !py-0" aria-label="Мізансцена" value={cur.id} onChange={(e) => setParams({ id: e.target.value })}>
            {blockings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <IconButton icon={Plus} label="Нова мізансцена" onClick={create} />
        </div>
        <div className="min-h-0 flex-1">
          <BlockingEditor key={cur.id} blocking={cur} productionId={production.id} onToggleList={() => setListOpen(!listOpen)} />
        </div>
      </div>
    </div>
  );
}
