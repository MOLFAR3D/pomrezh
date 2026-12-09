import { db } from '../db/db';
import { htmlToText } from './sanitize';
import { CHARACTER_FIELDS } from '../db/types';

export interface SearchHit {
  module: string;
  title: string;
  snippet: string;
  /** Hash path with optional query, e.g. "/script?block=..." */
  path: string;
}

function snippet(text: string, q: string): string | null {
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return null;
  const start = Math.max(0, i - 40);
  return (start > 0 ? '…' : '') + text.slice(start, i + q.length + 60).replace(/\s+/g, ' ') + '…';
}

/** Full-text search across the production's materials (local, in-memory scan). */
export async function searchProduction(productionId: string, query: string, limit = 40): Promise<SearchHit[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: SearchHit[] = [];
  const push = (h: SearchHit) => hits.length < limit && hits.push(h);
  const byProd = <T,>(t: string) => db.table(t).where('productionId').equals(productionId).toArray() as Promise<T[]>;

  const [versions, characters, interps, events, concepts, board, rehearsals, cues, journal, decisions, diploma, sources] = await Promise.all([
    byProd<import('../db/types').ScriptVersion>('scriptVersions'),
    byProd<import('../db/types').Character>('characters'),
    byProd<import('../db/types').Interpretation>('interpretations'),
    byProd<import('../db/types').DramaticEvent>('events'),
    byProd<import('../db/types').Concept>('concepts'),
    byProd<import('../db/types').BoardItem>('board'),
    byProd<import('../db/types').Rehearsal>('rehearsals'),
    byProd<import('../db/types').Cue>('cues'),
    byProd<import('../db/types').JournalEntry>('journal'),
    byProd<import('../db/types').Decision>('decisions'),
    byProd<import('../db/types').DiplomaSection>('diploma'),
    byProd<import('../db/types').Source>('sources'),
  ]);

  for (const v of versions) {
    for (const b of v.blocks) {
      const s = snippet(b.text, q);
      if (s) push({ module: 'Текст', title: `${v.name}${b.speaker ? ' · ' + b.speaker : ''}`, snippet: s, path: `/script?version=${v.id}&block=${b.id}` });
    }
  }
  for (const c of characters) {
    const text = [c.name, ...CHARACTER_FIELDS.map(([k]) => htmlToText(c.fields[k] ?? ''))].join('\n');
    const s = snippet(text, q);
    if (s) push({ module: 'Персонажі', title: c.name, snippet: s, path: `/characters?id=${c.id}` });
  }
  for (const i of interps) {
    const s = snippet(Object.values(i.sections).map(htmlToText).join('\n'), q);
    if (s) push({ module: 'Драматургія', title: i.name, snippet: s, path: `/dramaturgy?interp=${i.id}` });
  }
  for (const e of events) {
    const s = snippet(`${e.title}\n${e.description}`, q);
    if (s) push({ module: 'Подія', title: e.title, snippet: s, path: `/dramaturgy?tab=events` });
  }
  for (const c of concepts) {
    const s = snippet([c.name, ...Object.values(c.sections).map(htmlToText)].join('\n'), q);
    if (s) push({ module: 'Концепція', title: c.name, snippet: s, path: `/concept?id=${c.id}` });
  }
  for (const b of board) {
    const s = snippet(`${b.title}\n${b.text}\n${b.tags.join(' ')}`, q);
    if (s) push({ module: b.board === 'materials' ? 'Матеріали' : b.board === 'concept' ? 'Мудборд' : 'Сценографія', title: b.title || 'Без назви', snippet: s, path: `/${b.board === 'concept' ? 'concept' : b.board}?item=${b.id}` });
  }
  for (const r of rehearsals) {
    const s = snippet([r.objectives, r.scenes, r.notes, r.observations, r.problems, r.nextAssignments].join('\n'), q);
    if (s) push({ module: 'Репетиції', title: r.date, snippet: s, path: `/rehearsals?id=${r.id}` });
  }
  for (const c of cues) {
    const s = snippet(`${c.code} ${c.description} ${c.trigger} ${c.prepNotes}`, q);
    if (s) push({ module: 'Партитура', title: c.code, snippet: s, path: `/cues?id=${c.id}` });
  }
  for (const j of journal) {
    const s = snippet(`${j.title}\n${htmlToText(j.body)}\n${j.tags.join(' ')}`, q);
    if (s) push({ module: 'Журнал', title: j.title || j.date, snippet: s, path: `/journal?entry=${j.id}` });
  }
  for (const d of decisions) {
    const s = snippet(`${d.title}\n${d.decision}\n${d.rationale}\n${d.alternatives}`, q);
    if (s) push({ module: 'Рішення', title: d.title, snippet: s, path: `/journal?tab=decisions&id=${d.id}` });
  }
  for (const d of diploma) {
    const s = snippet(`${d.title}\n${htmlToText(d.body)}`, q);
    if (s) push({ module: 'Диплом', title: d.title, snippet: s, path: `/diploma?section=${d.id}` });
  }
  for (const s0 of sources) {
    const s = snippet(`${s0.authors} ${s0.title} ${s0.citation} ${s0.notes}`, q);
    if (s) push({ module: 'Джерела', title: s0.title, snippet: s, path: `/diploma?tab=sources` });
  }
  return hits;
}
