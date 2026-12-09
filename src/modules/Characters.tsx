import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { ReactFlow, Background, Controls, MarkerType, type Edge, type Node, type Connection, useNodesState } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Plus, Trash2, Users, UserPlus, Sparkles, Wand2 } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, uid, snapshotBefore } from '../db/repo';
import { CHARACTER_FIELDS, type Actor, type Character, type DramaticEvent, type Relationship, type ScriptVersion, type Annotation } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, PageHeader, Section, Select, Tabs, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { LinkList } from '../ui/LinkPicker';
import { extractSpeakers } from '../lib/parseScript';
import { askAssistant } from '../ai/bus';

export default function Characters() {
  const { production } = useProduction();
  const characters = useRows<Character>('characters', production?.id, 'name');
  const actors = useRows<Actor>('actors', production?.id, 'name');
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as 'profiles' | 'graph' | 'cast') ?? 'profiles';
  if (!production || !characters || !actors) return <div className="p-8 text-text-3">Завантаження…</div>;
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader eyebrow="Персонажі та виконавці" title="Персонажі" subtitle="Профілі ролей, розподіл акторів і взаємини, що змінюються протягом вистави." />
      <Tabs
        tabs={[
          ['profiles', `Профілі · ${characters.length}`],
          ['graph', 'Граф взаємин'],
          ['cast', `Актори · ${actors.length}`],
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {tab === 'profiles' && <Profiles productionId={production.id} characters={characters} actors={actors} />}
      {tab === 'graph' && <RelationshipGraph productionId={production.id} characters={characters} />}
      {tab === 'cast' && <Cast productionId={production.id} actors={actors} characters={characters} />}
    </div>
  );
}

async function addCharacter(productionId: string, name: string, i = 0): Promise<Character> {
  const c: Character = {
    id: uid(),
    productionId,
    name,
    altActorIds: [],
    fields: {},
    links: [],
    graphX: 80 + (i % 5) * 180,
    graphY: 80 + Math.floor(i / 5) * 140,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.characters.add(c);
  return c;
}

function Profiles({ productionId, characters, actors }: { productionId: string; characters: Character[]; actors: Actor[] }) {
  const [params, setParams] = useSearchParams();
  const sel = characters.find((c) => c.id === params.get('id')) ?? characters[0];
  const versions = useRows<ScriptVersion>('scriptVersions', productionId);
  const speakers = useMemo(() => {
    const latest = (versions ?? []).filter((v) => !v.isOriginal).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const names = new Set(characters.map((c) => c.name.toUpperCase()));
    return latest ? extractSpeakers(latest.blocks).filter((s) => !names.has(s.toUpperCase())) : [];
  }, [versions, characters]);

  const importSpeakers = async () => {
    let i = characters.length;
    for (const s of speakers) {
      const name = s.charAt(0) + s.slice(1).toLowerCase();
      await addCharacter(productionId, name, i++);
    }
    toast(`Додано персонажів: ${speakers.length}`, 'success');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <div>
        <div className="mb-2 flex gap-2">
          <Button size="sm" icon={Plus} onClick={async () => setParams({ tab: 'profiles', id: (await addCharacter(productionId, 'Новий персонаж', characters.length)).id })}>
            Персонаж
          </Button>
          {speakers.length > 0 && (
            <Button size="sm" variant="ghost" icon={Wand2} onClick={importSpeakers} title={speakers.join(', ')}>
              З тексту ({speakers.length})
            </Button>
          )}
        </div>
        <ul className="space-y-0.5">
          {characters.map((c) => {
            const actor = actors.find((a) => a.id === c.actorId);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setParams({ tab: 'profiles', id: c.id })}
                  className={cx('w-full rounded-md px-2.5 py-1.5 text-left', sel?.id === c.id ? 'bg-surface' : 'hover:bg-surface/60')}
                  aria-current={sel?.id === c.id}
                >
                  <span className="block truncate font-display text-[15px]">{c.name}</span>
                  <span className="block truncate text-[12px] text-text-3">{actor ? actor.name : 'актора не призначено'}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {speakers.length > 0 && <p className="mt-3 text-[12px] text-text-3">У тексті знайдено імена, яких ще немає серед персонажів. Кнопка «З тексту» створить для них порожні профілі.</p>}
      </div>
      {sel ? <Profile key={sel.id} c={sel} actors={actors} productionId={productionId} /> : <EmptyState icon={Users} title="Персонажів ще немає" text="Додайте персонажа вручну або створіть профілі з імен у тексті п’єси." />}
    </div>
  );
}

function Profile({ c, actors, productionId }: { c: Character; actors: Actor[]; productionId: string }) {
  const p = async (patch: Partial<Character>) => {
    await snapshotBefore('characters', c.id, 'Редагування профілю');
    await db.characters.update(c.id, { ...patch, updatedAt: nowIso() });
  };
  const mentions = useLiveQuery(
    async () => (await db.annotations.where('productionId').equals(productionId).toArray()).filter((a: Annotation) => a.links.some((l) => l.id === c.id)),
    [c.id, productionId],
  );
  return (
    <article className="min-w-0 fade-in">
      <div className="mb-4 flex items-start gap-2">
        <TextInput value={c.name} onCommit={(v) => void p({ name: v || 'Без імені' })} ariaLabel="Ім’я персонажа" className="font-display !text-[24px] !border-transparent !bg-transparent !px-0 hover:!border-border" />
        <Button
          size="sm"
          variant="ghost"
          icon={Sparkles}
          onClick={() => askAssistant(`Допоможи мені глибше дослідити роль «${c.name}». Постав запитання про її запропоновані обставини, завдання й перешкоди, спираючись на мій профіль і текст. Вкажи, де мої формулювання суперечать одне одному.`)}
        >
          Обговорити
        </Button>
        <IconButton
          icon={Trash2}
          label="Видалити персонажа"
          onClick={async () => {
            if (await confirmAction('Видалити персонажа?', `Профіль «${c.name}» і його взаємини буде видалено.`, { confirmLabel: 'Видалити' })) {
              await db.relationships.where('productionId').equals(productionId).filter((r) => r.fromId === c.id || r.toId === c.id).delete();
              await db.characters.delete(c.id);
            }
          }}
        />
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <Field label="Актор (основний склад)">
          <Select ariaLabel="Актор" value={c.actorId ?? ''} options={[['', '— не призначено —'] as const, ...actors.map((a) => [a.id, a.name] as const)]} onChange={(v) => void p({ actorId: v || undefined })} />
        </Field>
        <Field label="Другий склад">
          <div className="flex flex-wrap gap-1.5 pt-1">
            {actors.filter((a) => a.id !== c.actorId).length === 0 && <span className="text-[12.5px] text-text-3">Додайте акторів на вкладці «Актори».</span>}
            {actors
              .filter((a) => a.id !== c.actorId)
              .map((a) => {
                const on = c.altActorIds.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => void p({ altActorIds: on ? c.altActorIds.filter((x) => x !== a.id) : [...c.altActorIds, a.id] })}
                    className={cx('rounded border px-2 py-0.5 text-[12.5px]', on ? 'border-accent-hover bg-accent-soft' : 'border-border text-text-3')}
                  >
                    {a.name}
                  </button>
                );
              })}
          </div>
        </Field>
      </div>
      {CHARACTER_FIELDS.map(([k, label]) => (
        <Section key={k} title={label} defaultOpen={!!c.fields[k] || k === 'biography'}>
          <TextInput multiline rows={4} value={c.fields[k] ?? ''} onCommit={(v) => void p({ fields: { ...c.fields, [k]: v } })} placeholder={`${label}…`} />
        </Section>
      ))}
      <Section title="Фрагменти тексту та пов’язані матеріали" count={c.links.length}>
        <LinkList productionId={productionId} links={c.links} selfId={c.id} onChange={(links) => void p({ links })} />
        {mentions && mentions.length > 0 && (
          <div className="mt-3">
            <div className="mb-1 text-[12px] text-text-3">Позначки в тексті, що посилаються на персонажа:</div>
            <ul className="space-y-1">
              {mentions.map((m) => (
                <li key={m.id}>
                  <a href={`#/script?version=${m.versionId}&block=${m.blockId}`} className="font-display text-[13.5px] italic text-text-2 hover:text-text hover:underline">
                    «{m.quote.slice(0, 100)}»
                  </a>
                  {m.text && <span className="ml-2 text-[12.5px] text-text-3">— {m.text.slice(0, 80)}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>
    </article>
  );
}

function Cast({ productionId, actors, characters }: { productionId: string; actors: Actor[]; characters: Character[] }) {
  const [name, setName] = useState('');
  return (
    <div className="max-w-3xl">
      <form
        className="mb-5 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          await db.actors.add({ id: uid(), productionId, name: name.trim(), contact: '', notes: '', unavailable: [] });
          setName('');
        }}
      >
        <input className="field" placeholder="Ім’я актора" value={name} onChange={(e) => setName(e.target.value)} aria-label="Ім’я актора" />
        <Button type="submit" icon={UserPlus}>
          Додати
        </Button>
      </form>
      <p className="mb-4 text-[12.5px] text-text-3">Контакти й нотатки акторів зберігаються лише локально. Не додавайте їх до матеріалів, якими ділитеся з ШІ, без згоди людей.</p>
      {actors.length === 0 && <EmptyState icon={Users} title="Акторів ще немає" />}
      <ul className="space-y-3">
        {actors.map((a) => (
          <ActorCard key={a.id} a={a} roles={characters.filter((c) => c.actorId === a.id).map((c) => c.name)} alt={characters.filter((c) => c.altActorIds.includes(a.id)).map((c) => c.name)} />
        ))}
      </ul>
    </div>
  );
}

function ActorCard({ a, roles, alt }: { a: Actor; roles: string[]; alt: string[] }) {
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const p = (patch: Partial<Actor>) => void db.actors.update(a.id, patch);
  return (
    <li className="rounded-lg border border-border bg-bg-2 p-4">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <TextInput value={a.name} onCommit={(v) => p({ name: v })} ariaLabel="Ім’я актора" className="font-display !text-[17px] !border-transparent !bg-transparent !px-0" />
          <div className="mt-1 flex flex-wrap gap-1">
            {roles.map((r) => (
              <Badge key={r} tone="accent">
                {r}
              </Badge>
            ))}
            {alt.map((r) => (
              <Badge key={r}>{r} (2-й склад)</Badge>
            ))}
            {roles.length + alt.length === 0 && <span className="text-[12px] text-text-3">без ролі</span>}
          </div>
        </div>
        <IconButton
          icon={Trash2}
          label="Видалити актора"
          onClick={async () => {
            if (await confirmAction('Видалити актора?', `${a.name} буде знято з усіх ролей.`, { confirmLabel: 'Видалити' })) {
              const chars = await db.characters.where('productionId').equals(a.productionId).toArray();
              for (const c of chars) {
                if (c.actorId === a.id || c.altActorIds.includes(a.id))
                  await db.characters.update(c.id, { actorId: c.actorId === a.id ? undefined : c.actorId, altActorIds: c.altActorIds.filter((x) => x !== a.id) });
              }
              await db.actors.delete(a.id);
            }
          }}
        />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Контакт">
          <TextInput value={a.contact} onCommit={(v) => p({ contact: v })} />
        </Field>
        <Field label="Нотатки">
          <TextInput value={a.notes} onCommit={(v) => p({ notes: v })} />
        </Field>
      </div>
      <div className="mt-3">
        <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Недоступний</div>
        <div className="flex flex-wrap gap-1.5">
          {[...a.unavailable]
            .sort((x, y) => x.date.localeCompare(y.date))
            .map((u) => (
              <span key={u.id} className="inline-flex items-center gap-1 rounded bg-danger/10 px-1.5 py-0.5 text-[12px] text-danger">
                {u.date}
                {u.note && ` · ${u.note}`}
                <button type="button" aria-label="Прибрати дату" onClick={() => p({ unavailable: a.unavailable.filter((x) => x.id !== u.id) })}>
                  ×
                </button>
              </span>
            ))}
        </div>
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!date) return;
            p({ unavailable: [...a.unavailable, { id: uid(), date, note }] });
            setDate('');
            setNote('');
          }}
        >
          <input type="date" className="field !w-40" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Дата недоступності" />
          <input className="field !w-48 flex-1" placeholder="Причина (необов’язково)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Причина" />
          <Button type="submit" size="sm">
            Додати дату
          </Button>
        </form>
      </div>
    </li>
  );
}

/** Relationships effective at a given event: the latest scoped relationship per pair overrides earlier ones. */
export function effectiveRelationships(rels: Relationship[], events: DramaticEvent[], atEventId: string | 'all', interpretation: string | 'all'): Relationship[] {
  const order = new Map(events.map((e) => [e.id, e.order]));
  const filtered = rels.filter((r) => interpretation === 'all' || (r.interpretation || 'Основне') === interpretation);
  if (atEventId === 'all') return filtered;
  const at = order.get(atEventId) ?? Infinity;
  const byPair = new Map<string, Relationship>();
  for (const r of filtered) {
    const o = r.eventId ? (order.get(r.eventId) ?? Infinity) : -1;
    if (o > at) continue;
    const key = `${r.fromId}->${r.toId}`;
    const prev = byPair.get(key);
    const po = prev?.eventId ? (order.get(prev.eventId) ?? -1) : -1;
    if (!prev || o >= po) byPair.set(key, r);
  }
  return [...byPair.values()];
}

function RelationshipGraph({ productionId, characters }: { productionId: string; characters: Character[] }) {
  const rels = useRows<Relationship>('relationships', productionId) ?? [];
  const events = (useRows<DramaticEvent>('events', productionId) ?? []).sort((a, b) => a.order - b.order);
  const [at, setAt] = useState<string>('all');
  const [interp, setInterp] = useState<string>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const interps = [...new Set(rels.map((r) => r.interpretation || 'Основне'))];
  const visible = effectiveRelationships(rels, events, at, interp);

  const initialNodes = useMemo<Node[]>(
    () => characters.map((c) => ({ id: c.id, position: { x: c.graphX, y: c.graphY }, data: { label: c.name }, style: nodeStyle })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [characters.map((c) => c.id + c.name).join()],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  useEffect(() => setNodes(initialNodes), [initialNodes, setNodes]);
  const edges: Edge[] = visible.map((r) => ({
    id: r.id,
    source: r.fromId,
    target: r.toId,
    label: r.label,
    markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--accent-hover)' },
    style: { stroke: selected === r.id ? 'var(--text)' : 'var(--accent-hover)', strokeWidth: 1.6 },
    labelStyle: { fill: 'var(--text)', fontSize: 12 },
    labelBgStyle: { fill: 'var(--bg-2)' },
  }));

  const onConnect = useCallback(
    async (c: Connection) => {
      if (!c.source || !c.target || c.source === c.target) return;
      const r: Relationship = {
        id: uid(),
        productionId,
        fromId: c.source,
        toId: c.target,
        label: 'стосунок',
        description: '',
        eventId: at === 'all' ? undefined : at,
        interpretation: interp === 'all' ? '' : interp,
        history: [],
      };
      await db.relationships.add(r);
      setSelected(r.id);
    },
    [productionId, at, interp],
  );

  const sel = rels.find((r) => r.id === selected);
  if (characters.length < 2) return <EmptyState icon={Users} title="Потрібно щонайменше два персонажі" text="Створіть профілі персонажів, щоб будувати їхні взаємини." />;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Field label="Стан на момент" className="w-64">
          <Select ariaLabel="Подія" value={at} options={[['all', 'Усі зв’язки (вся п’єса)'] as const, ...events.map((e, i) => [e.id, `${i + 1}. ${e.title}`] as const)]} onChange={setAt} />
        </Field>
        <Field label="Трактування" className="w-52">
          <Select ariaLabel="Трактування взаємин" value={interp} options={[['all', 'Усі'] as const, ...interps.map((i) => [i, i] as const)]} onChange={setInterp} />
        </Field>
        <p className="ml-auto max-w-sm text-[12px] text-text-3">Протягніть від одного персонажа до іншого, щоб створити зв’язок. Зв’язок, прив’язаний до події, діє з неї і перекриває попередні.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="h-[520px] overflow-hidden rounded-lg border border-border bg-bg-2" aria-label="Граф взаємин персонажів">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onConnect={(c) => void onConnect(c)}
            onEdgeClick={(_, e) => setSelected(e.id)}
            onNodeDragStop={(_, n) => void db.characters.update(n.id, { graphX: n.position.x, graphY: n.position.y })}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background color="var(--border)" gap={24} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <div>
          {sel ? (
            <RelationshipEditor key={sel.id} r={sel} characters={characters} events={events} onDeleted={() => setSelected(null)} />
          ) : (
            <div className="rounded-lg border border-dashed border-border p-4 text-[13px] text-text-3">Оберіть зв’язок на графі, щоб редагувати його.</div>
          )}
          <div className="mt-4 text-[12px] text-text-3">Видимих зв’язків: {visible.length} з {rels.length}</div>
        </div>
      </div>
    </div>
  );
}

const nodeStyle = {
  background: 'var(--surface)',
  color: 'var(--text)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  fontFamily: 'var(--font-serif)',
  fontSize: 14,
  padding: 8,
  width: 140,
};

function RelationshipEditor({ r, characters, events, onDeleted }: { r: Relationship; characters: Character[]; events: DramaticEvent[]; onDeleted: () => void }) {
  const name = (id: string) => characters.find((c) => c.id === id)?.name ?? '?';
  const p = (patch: Partial<Relationship>) =>
    void db.relationships.update(r.id, {
      ...patch,
      history: patch.label !== undefined || patch.description !== undefined ? [...r.history, { at: nowIso(), label: r.label, description: r.description }] : r.history,
    });
  return (
    <div className="fade-in rounded-lg border border-border bg-bg-2 p-4">
      <div className="mb-3 font-display text-[15px]">
        {name(r.fromId)} → {name(r.toId)}
      </div>
      <Field label="Характер стосунку">
        <TextInput value={r.label} onCommit={(v) => p({ label: v })} />
      </Field>
      <Field label="Опис" className="mt-3">
        <TextInput multiline value={r.description} onCommit={(v) => p({ description: v })} />
      </Field>
      <Field label="Діє з події" className="mt-3">
        <Select ariaLabel="Діє з події" value={r.eventId ?? ''} options={[['', 'Від початку'] as const, ...events.map((e, i) => [e.id, `${i + 1}. ${e.title}`] as const)]} onChange={(v) => void db.relationships.update(r.id, { eventId: v || undefined })} />
      </Field>
      <Field label="Трактування" className="mt-3" hint="Назва варіанта прочитання, напр. «Основне», «Варіант Б»">
        <TextInput value={r.interpretation} onCommit={(v) => void db.relationships.update(r.id, { interpretation: v })} />
      </Field>
      {r.history.length > 0 && (
        <details className="mt-3 text-[12.5px]">
          <summary className="cursor-pointer text-text-3">Попередні формулювання ({r.history.length})</summary>
          <ul className="mt-1 space-y-1 text-text-2">
            {[...r.history].reverse().map((h, i) => (
              <li key={i}>
                <span className="text-text-3">{new Date(h.at).toLocaleString('uk-UA')}:</span> {h.label} {h.description && `— ${h.description}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-3 text-right">
        <Button
          size="sm"
          variant="danger"
          icon={Trash2}
          onClick={async () => {
            if (await confirmAction('Видалити зв’язок?', 'Зв’язок і його історію буде видалено.', { confirmLabel: 'Видалити' })) {
              await db.relationships.delete(r.id);
              onDeleted();
            }
          }}
        >
          Видалити
        </Button>
      </div>
    </div>
  );
}
