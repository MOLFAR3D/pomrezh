import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link2, Plus, X } from 'lucide-react';
import { db } from '../db/db';
import type { EntityLink, LinkKind } from '../db/types';
import { Modal, Button } from './kit';

export const LINK_KIND_LABEL: Record<LinkKind, string> = {
  block: 'Фрагмент тексту',
  character: 'Персонаж',
  event: 'Подія',
  blocking: 'Мізансцена',
  cue: 'Сигнал',
  rehearsal: 'Репетиція',
  decision: 'Рішення',
  board: 'Матеріал',
  journal: 'Запис журналу',
  diploma: 'Розділ диплома',
  concept: 'Концепція',
  source: 'Джерело',
};

export function linkPath(l: EntityLink): string {
  switch (l.kind) {
    case 'block':
      return `/script?block=${l.id}`;
    case 'character':
      return `/characters?id=${l.id}`;
    case 'event':
      return `/dramaturgy?tab=events`;
    case 'blocking':
      return `/blocking?id=${l.id}`;
    case 'cue':
      return `/cues?id=${l.id}`;
    case 'rehearsal':
      return `/rehearsals?id=${l.id}`;
    case 'decision':
      return `/journal?tab=decisions&id=${l.id}`;
    case 'board':
      return `/scenography?item=${l.id}`;
    case 'journal':
      return `/journal?entry=${l.id}`;
    case 'diploma':
      return `/diploma?section=${l.id}`;
    case 'concept':
      return `/concept?id=${l.id}`;
    case 'source':
      return `/diploma?tab=sources`;
  }
}

/** Every record in the production that can be referenced. */
export async function loadLinkTargets(productionId: string): Promise<EntityLink[]> {
  const by = <T,>(t: string) => db.table(t).where('productionId').equals(productionId).toArray() as Promise<T[]>;
  const out: EntityLink[] = [];
  const versions = await by<import('../db/types').ScriptVersion>('scriptVersions');
  const latest = versions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (latest) {
    for (const b of latest.blocks) {
      if (b.type === 'act' || b.type === 'scene' || b.type === 'dialogue' || b.type === 'direction') {
        out.push({ kind: 'block', id: b.id, label: `${b.speaker ? b.speaker + ': ' : ''}${b.text.slice(0, 70)}` });
      }
    }
  }
  for (const c of await by<import('../db/types').Character>('characters')) out.push({ kind: 'character', id: c.id, label: c.name });
  for (const e of await by<import('../db/types').DramaticEvent>('events')) out.push({ kind: 'event', id: e.id, label: e.title });
  for (const b of await by<import('../db/types').Blocking>('blockings')) out.push({ kind: 'blocking', id: b.id, label: b.name });
  for (const c of await by<import('../db/types').Cue>('cues')) out.push({ kind: 'cue', id: c.id, label: `${c.code} ${c.description}`.trim() });
  for (const r of await by<import('../db/types').Rehearsal>('rehearsals')) out.push({ kind: 'rehearsal', id: r.id, label: `${r.date} ${r.objectives.slice(0, 50)}` });
  for (const d of await by<import('../db/types').Decision>('decisions')) out.push({ kind: 'decision', id: d.id, label: d.title });
  for (const b of await by<import('../db/types').BoardItem>('board')) out.push({ kind: 'board', id: b.id, label: b.title || b.text.slice(0, 50) || 'Матеріал' });
  for (const j of await by<import('../db/types').JournalEntry>('journal')) out.push({ kind: 'journal', id: j.id, label: `${j.date} ${j.title}` });
  for (const d of await by<import('../db/types').DiplomaSection>('diploma')) out.push({ kind: 'diploma', id: d.id, label: d.title });
  for (const c of await by<import('../db/types').Concept>('concepts')) out.push({ kind: 'concept', id: c.id, label: c.name });
  for (const s of await by<import('../db/types').Source>('sources')) out.push({ kind: 'source', id: s.id, label: s.title });
  return out;
}

export function LinkPicker({
  productionId,
  open,
  onClose,
  onPick,
  exclude = [],
  kinds,
}: {
  productionId: string;
  open: boolean;
  onClose: () => void;
  onPick: (l: EntityLink) => void;
  exclude?: string[];
  kinds?: LinkKind[];
}) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<LinkKind | 'all'>('all');
  const targets = useLiveQuery(() => (open ? loadLinkTargets(productionId) : Promise.resolve([])), [open, productionId]);
  const list = useMemo(
    () =>
      (targets ?? [])
        .filter((t) => !exclude.includes(t.id))
        .filter((t) => (kinds ? kinds.includes(t.kind) : true))
        .filter((t) => kind === 'all' || t.kind === kind)
        .filter((t) => !q || t.label.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 200),
    [targets, exclude, kinds, kind, q],
  );
  const availableKinds = (kinds ?? (Object.keys(LINK_KIND_LABEL) as LinkKind[])).filter((k) => (targets ?? []).some((t) => t.kind === k));
  return (
    <Modal open={open} onClose={onClose} title="Пов’язати матеріал">
      <div className="mb-3 flex gap-2">
        <input className="field" placeholder="Пошук…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Пошук матеріалу" autoFocus />
        <select className="field w-48" value={kind} onChange={(e) => setKind(e.target.value as LinkKind | 'all')} aria-label="Тип матеріалу">
          <option value="all">Усі типи</option>
          {availableKinds.map((k) => (
            <option key={k} value={k}>
              {LINK_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
      <ul className="max-h-[50vh] space-y-0.5 overflow-y-auto">
        {targets === undefined && <li className="text-text-3">Завантаження…</li>}
        {targets && list.length === 0 && <li className="py-4 text-center text-text-3">Немає матеріалів для зв’язку. Спочатку створіть їх у відповідних модулях.</li>}
        {list.map((t) => (
          <li key={`${t.kind}-${t.id}`}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-surface"
              onClick={() => {
                onPick(t);
                onClose();
              }}
            >
              <span className="w-32 shrink-0 text-[11.5px] uppercase tracking-wide text-text-3">{LINK_KIND_LABEL[t.kind]}</span>
              <span className="truncate text-[13.5px]">{t.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Shows links as chips with navigation, plus an add button. */
export function LinkList({
  productionId,
  links,
  onChange,
  selfId,
  kinds,
}: {
  productionId: string;
  links: EntityLink[];
  onChange: (l: EntityLink[]) => void;
  selfId?: string;
  kinds?: LinkKind[];
}) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {links.map((l) => (
        <span key={`${l.kind}-${l.id}`} className="inline-flex max-w-full items-center gap-1 rounded border border-border bg-bg-2 py-0.5 pl-1.5 pr-1 text-[12px]">
          <Link2 size={11} className="shrink-0 text-text-3" aria-hidden />
          <span className="text-text-3">{LINK_KIND_LABEL[l.kind]}:</span>
          <button type="button" className="max-w-56 truncate text-text-2 hover:text-text hover:underline" onClick={() => navigate(linkPath(l))}>
            {l.label}
          </button>
          <button type="button" aria-label={`Прибрати зв’язок ${l.label}`} className="text-text-3 hover:text-danger" onClick={() => onChange(links.filter((x) => !(x.id === l.id && x.kind === l.kind)))}>
            <X size={11} />
          </button>
        </span>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} onClick={() => setOpen(true)}>
        Зв’язок
      </Button>
      <LinkPicker
        productionId={productionId}
        open={open}
        onClose={() => setOpen(false)}
        exclude={[...(selfId ? [selfId] : []), ...links.map((l) => l.id)]}
        kinds={kinds}
        onPick={(l) => onChange([...links, l])}
      />
    </div>
  );
}
