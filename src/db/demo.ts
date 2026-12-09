import { db } from './db';
import { createProduction, nowIso, todayIso, uid } from './repo';
import { createScriptFromText } from '../modules/script/scriptOps';

// A tiny ORIGINAL training sketch written for this demo (not an existing play).
const DEMO_TEXT = `ДІЯ ПЕРША

Сцена 1

(Вокзальна зала очікування. Пізній вечір. Годинник на стіні стоїть.)

ОЛЕНА. Він знову спізнюється. Третій раз за тиждень.

МАРКО. Може, годинник неправильний.

ОЛЕНА. Годинник не йде вже рік. Я просто знаю, коли він мав прийти.

(Марко дістає з кишені листа, але не віддає його.)

МАРКО. А якщо він не прийде взагалі?

ОЛЕНА. Тоді я чекатиму на наступний потяг.

Сцена 2

(Та сама зала. Світає. Олена спить на лаві, Марко стоїть біля вікна.)

МАРКО. Я мав віддати їй листа ще вчора.`;

/** Creates a clearly labelled demo production with small training data. */
export async function createDemoProduction(): Promise<string> {
  const p = await createProduction({
    title: 'Демо: «Зала очікування»',
    author: 'Навчальний етюд (демо-дані ПОМРЕЖ)',
    director: 'Демо',
    description: 'Демонстраційна постановка з вигаданим навчальним текстом. Її можна вільно змінювати або видалити — вона не пов’язана з вашою постановкою «Невчасно».',
    isDemo: true,
    status: 'rehearsals',
  });
  const pid = p.id;
  const { working } = await createScriptFromText(pid, { title: 'Зала очікування (етюд)', text: DEMO_TEXT, format: 'manual', fileName: 'демо' });
  const actors = [
    { id: uid(), productionId: pid, name: 'Актриса А (демо)', contact: '', notes: '', unavailable: [] as { id: string; date: string; note: string }[] },
    { id: uid(), productionId: pid, name: 'Актор Б (демо)', contact: '', notes: '', unavailable: [] as { id: string; date: string; note: string }[] },
  ];
  await db.actors.bulkAdd(actors);
  const olena = { id: uid(), productionId: pid, name: 'Олена', actorId: actors[0]!.id, altActorIds: [], fields: { objectives: 'Дочекатися (демо-формулювання).', obstacles: 'Невідомо, чи він узагалі прийде.' }, links: [], graphX: 80, graphY: 120, createdAt: nowIso(), updatedAt: nowIso() };
  const marko = { id: uid(), productionId: pid, name: 'Марко', actorId: actors[1]!.id, altActorIds: [], fields: { objectives: 'Наважитися віддати листа (демо-формулювання).' }, links: [], graphX: 360, graphY: 120, createdAt: nowIso(), updatedAt: nowIso() };
  await db.characters.bulkAdd([olena, marko]);
  await db.relationships.add({ id: uid(), productionId: pid, fromId: marko.id, toId: olena.id, label: 'приховує', description: 'Має листа, який не віддає.', interpretation: 'Основне', history: [] });
  await db.interpretations.add({
    id: uid(),
    productionId: pid,
    name: 'Демо-трактування',
    isPrimary: true,
    sections: { theme: '<p>Очікування, яке стало способом життя (демо).</p>', centralConflict: '<p>Надія проти правди, яку хтось приховує (демо).</p>' },
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  await db.events.bulkAdd([
    { id: uid(), productionId: pid, order: 0, title: 'Він знову спізнюється', description: '', kind: 'initial', tension: 3, links: [] },
    { id: uid(), productionId: pid, order: 1, title: 'Лист у кишені', description: '', kind: 'main', tension: 7, links: [] },
    { id: uid(), productionId: pid, order: 2, title: 'Світанок', description: '', kind: 'final', tension: 5, links: [] },
  ]);
  const scene = working.blocks.find((b) => b.type === 'scene');
  await db.blockings.add({
    id: uid(),
    productionId: pid,
    name: 'Сцена 1 — зала',
    blockRef: scene ? { versionId: working.id, blockId: scene.id, label: scene.text } : undefined,
    notes: 'Демо-мізансцена',
    stage: { width: 10, depth: 7, wings: 2, backstage: 1.5, audience: 'bottom', grid: 0.5 },
    states: [
      {
        id: uid(),
        name: 'Початок',
        notes: '',
        items: [
          { id: 'demo-olena', kind: 'actor', label: 'Олена', characterId: olena.id, x: 3, y: 2.5, rotation: 0, w: 0.4, h: 0.4, color: '#91435A', path: [] },
          { id: 'demo-marko', kind: 'actor', label: 'Марко', characterId: marko.id, x: 7, y: 4, rotation: 300, w: 0.4, h: 0.4, color: '#4F86B0', path: [] },
          { id: 'demo-bench', kind: 'set', label: 'Лава', x: 3, y: 3.3, rotation: 0, w: 2.2, h: 0.5, color: '#6B6470', path: [] },
        ],
      },
      {
        id: uid(),
        name: 'Марко підходить',
        notes: '',
        items: [
          { id: 'demo-olena', kind: 'actor', label: 'Олена', characterId: olena.id, x: 3, y: 2.5, rotation: 30, w: 0.4, h: 0.4, color: '#91435A', path: [] },
          { id: 'demo-marko', kind: 'actor', label: 'Марко', characterId: marko.id, x: 4.2, y: 2.2, rotation: 270, w: 0.4, h: 0.4, color: '#4F86B0', path: [{ x: 6, y: 2.5 }] },
          { id: 'demo-bench', kind: 'set', label: 'Лава', x: 3, y: 3.3, rotation: 0, w: 2.2, h: 0.5, color: '#6B6470', path: [] },
        ],
      },
    ],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  const d = new Date();
  d.setDate(d.getDate() + 2);
  const future = d.toISOString().slice(0, 10);
  await db.rehearsals.add({
    id: uid(),
    productionId: pid,
    date: future,
    start: '18:00',
    end: '21:00',
    place: 'Навчальна аудиторія (демо)',
    kind: 'table',
    objectives: 'Застольний розбір сцени 1 (демо)',
    scenes: 'Сцена 1',
    blockRefs: [],
    requiredActorIds: actors.map((a) => a.id),
    attendance: {},
    status: 'planned',
    notes: '',
    observations: '',
    problems: '',
    nextAssignments: '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  await db.cues.bulkAdd([
    { id: uid(), productionId: pid, order: 0, code: 'СВ-1', category: 'light', description: 'Холодне нічне світло залу', trigger: 'Початок вистави', scene: 'Сцена 1', responsible: '', prepNotes: '', duration: '5 с', status: 'prepared' },
    { id: uid(), productionId: pid, order: 1, code: 'ЗВ-1', category: 'sound', description: 'Далекий гудок потяга', trigger: 'Після «Тоді я чекатиму на наступний потяг»', scene: 'Сцена 1', responsible: '', prepNotes: '', duration: '4 с', status: 'draft' },
    { id: uid(), productionId: pid, order: 2, code: 'СВ-2', category: 'light', description: 'Світанок', trigger: 'Зміна сцени', scene: 'Сцена 2', responsible: '', prepNotes: '', duration: '20 с', status: 'draft' },
  ]);
  await db.journal.add({ id: uid(), productionId: pid, date: todayIso(), kind: 'idea', title: 'Годинник, що стоїть (демо)', body: '<p>Демонстраційний запис журналу.</p>', tags: ['демо'], links: [], createdAt: nowIso(), updatedAt: nowIso() });
  await db.decisions.add({ id: uid(), productionId: pid, title: 'Годинник на стіні не йде (демо)', decision: 'Годинник протягом усієї вистави показує один і той самий час.', rationale: 'Демо-приклад обґрунтування.', alternatives: 'Годинник іде нормально.', date: todayIso(), status: 'approved', links: [], revisions: [], createdAt: nowIso(), updatedAt: nowIso() });
  return pid;
}
