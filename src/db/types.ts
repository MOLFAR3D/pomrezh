// Domain model for ПОМРЕЖ. All records have stable string ids (UUID v4).
// Every production-scoped record carries productionId for referential integrity and export.

export type ID = string;
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;

export type LinkKind =
  | 'block'
  | 'character'
  | 'event'
  | 'blocking'
  | 'cue'
  | 'rehearsal'
  | 'decision'
  | 'board'
  | 'journal'
  | 'diploma'
  | 'concept'
  | 'source';

/** A typed cross-reference to another record. label is a cached display string. */
export interface EntityLink {
  kind: LinkKind;
  id: ID;
  label: string;
}

export type ProductionStatus = 'idea' | 'preparation' | 'rehearsals' | 'released' | 'archived';

export interface Production {
  id: ID;
  title: string;
  author: string;
  director: string;
  description: string;
  coverAssetId?: ID;
  currentStageId?: ID;
  premiereDate?: ISODate;
  defenseDate?: ISODate;
  status: ProductionStatus;
  customMeta: { id: ID; key: string; value: string }[];
  isDemo: boolean;
  dashboard: { hidden: string[] };
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface ChecklistItem {
  id: ID;
  text: string;
  done: boolean;
}

export interface CreativeQuestion {
  id: ID;
  text: string;
  resolved: boolean;
  createdAt: ISODateTime;
}

export type StageStatus = 'not_started' | 'in_progress' | 'done' | 'skipped';

export interface RoadmapStage {
  id: ID;
  productionId: ID;
  order: number;
  title: string;
  description: string;
  objectives: string;
  checklist: ChecklistItem[];
  completionCriteria: string;
  questions: CreativeQuestion[];
  notes: string;
  dependencies: ID[];
  deadline?: ISODate;
  status: StageStatus;
  /** Module route most relevant to this stage (e.g. 'dramaturgy'). */
  module?: string;
  links: EntityLink[];
  updatedAt: ISODateTime;
}

export type BlockType = 'act' | 'scene' | 'character' | 'dialogue' | 'direction' | 'text';

export interface ScriptBlock {
  id: ID;
  type: BlockType;
  text: string;
  /** For dialogue: the speaking character name as written in the text. */
  speaker?: string;
  /** Cut from the stage version (original text is preserved). */
  cut?: boolean;
}

export interface Script {
  id: ID;
  productionId: ID;
  title: string;
  /** Imported text exactly as extracted. Never modified after import. */
  originalText: string;
  originalFormat: 'txt' | 'md' | 'docx' | 'pdf' | 'manual';
  originalFileName: string;
  importedAt: ISODateTime;
}

export interface ScriptVersion {
  id: ID;
  productionId: ID;
  scriptId: ID;
  name: string;
  parentVersionId?: ID;
  isOriginal: boolean;
  blocks: ScriptBlock[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type AnnotationKind = 'note' | 'actor_task' | 'subtext' | 'highlight' | 'decision' | 'question';

export interface Annotation {
  id: ID;
  productionId: ID;
  scriptId: ID;
  versionId: ID;
  blockId: ID;
  /** Optional text range inside the block (character offsets). Absent = whole block. */
  start?: number;
  end?: number;
  quote: string;
  kind: AnnotationKind;
  color: string;
  text: string;
  links: EntityLink[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Actor {
  id: ID;
  productionId: ID;
  name: string;
  contact: string;
  notes: string;
  /** Dates when the actor is unavailable. */
  unavailable: { id: ID; date: ISODate; note: string }[];
}

export const CHARACTER_FIELDS = [
  ['biography', 'Біографія'],
  ['givenCircumstances', 'Запропоновані обставини'],
  ['objectives', 'Завдання'],
  ['motivation', 'Мотивація'],
  ['obstacles', 'Перешкоди'],
  ['conflicts', 'Конфлікти'],
  ['development', 'Розвиток образу'],
  ['throughAction', 'Наскрізна дія ролі'],
  ['subtext', 'Підтекст'],
  ['physical', 'Фізична поведінка, пластика'],
  ['vocal', 'Голос і мова'],
  ['costume', 'Костюм'],
  ['actorTasks', 'Завдання для актора'],
  ['observations', 'Спостереження з репетицій'],
] as const;

export type CharacterFieldKey = (typeof CHARACTER_FIELDS)[number][0];

export interface Character {
  id: ID;
  productionId: ID;
  name: string;
  actorId?: ID;
  altActorIds: ID[];
  fields: Partial<Record<CharacterFieldKey, string>>;
  links: EntityLink[];
  graphX: number;
  graphY: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Relationship {
  id: ID;
  productionId: ID;
  fromId: ID;
  toId: ID;
  label: string;
  description: string;
  /** Scope: applies from this dramatic event on (undefined = whole play). */
  eventId?: ID;
  interpretation: string;
  history: { at: ISODateTime; label: string; description: string }[];
}

export const ANALYSIS_SECTIONS = [
  ['theme', 'Тема'],
  ['idea', 'Ідея'],
  ['genre', 'Жанр'],
  ['givenCircumstances', 'Запропоновані обставини'],
  ['centralConflict', 'Головний конфлікт'],
  ['initialEvent', 'Вихідна подія'],
  ['eventSequence', 'Подієвий ряд'],
  ['mainEvent', 'Головна подія'],
  ['finalEvent', 'Фінальна подія'],
  ['superObjective', 'Надзавдання'],
  ['throughAction', 'Наскрізна дія'],
  ['counterAction', 'Контрнаскрізна дія'],
  ['structure', 'Драматургічна будова'],
  ['tempoRhythm', 'Темпоритм'],
  ['emotional', 'Емоційний розвиток'],
  ['symbols', 'Символи та мотиви'],
  ['openQuestions', 'Невирішені питання трактування'],
] as const;

export interface Interpretation {
  id: ID;
  productionId: ID;
  name: string;
  isPrimary: boolean;
  sections: Record<string, string>; // html
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type EventKind = 'initial' | 'main' | 'final' | 'event';

export interface DramaticEvent {
  id: ID;
  productionId: ID;
  order: number;
  title: string;
  description: string;
  kind: EventKind;
  /** Perceived dramatic tension 0..10, used in the structure curve. */
  tension: number;
  blockId?: ID;
  links: EntityLink[];
}

export const CONCEPT_SECTIONS = [
  ['interpretation', 'Режисерське трактування'],
  ['centralImage', 'Центральний художній образ'],
  ['concept', 'Концепція вистави'],
  ['atmosphere', 'Атмосфера'],
  ['genreStyle', 'Жанр і стиль'],
  ['visualLanguage', 'Візуальна мова'],
  ['symbolism', 'Символіка'],
  ['spatial', 'Просторове рішення'],
  ['sound', 'Звукова партитура'],
  ['lighting', 'Світлова партитура'],
  ['audience', 'Стосунок із глядачем'],
  ['relevance', 'Сучасність і актуальність'],
  ['references', 'Художні референси'],
] as const;

export interface Concept {
  id: ID;
  productionId: ID;
  name: string;
  status: 'draft' | 'chosen' | 'rejected';
  sections: Record<string, string>;
  palette: string[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type BoardType = 'concept' | 'scenography' | 'materials';
export type BoardCategory =
  | 'sketch'
  | 'reference'
  | 'set'
  | 'costume'
  | 'prop'
  | 'makeup'
  | 'light'
  | 'sound'
  | 'document'
  | 'other';

export interface BoardItem {
  id: ID;
  productionId: ID;
  board: BoardType;
  /** For concept moodboards: which concept this belongs to. */
  conceptId?: ID;
  type: 'image' | 'note' | 'link' | 'color' | 'file';
  category: BoardCategory;
  title: string;
  text: string;
  url?: string;
  assetId?: ID;
  color?: string;
  tags: string[];
  status: 'idea' | 'in_progress' | 'ready' | 'not_needed';
  responsible: string;
  links: EntityLink[];
  x: number;
  y: number;
  w: number;
  h: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Asset {
  id: ID;
  productionId: ID;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: ISODateTime;
}

export type StageItemKind = 'actor' | 'set' | 'prop';

export interface StageItem {
  id: ID;
  kind: StageItemKind;
  label: string;
  characterId?: ID;
  x: number; // metres from stage left edge
  y: number; // metres from stage front (downstage) edge
  rotation: number; // degrees, 0 = facing audience
  w: number;
  h: number;
  color: string;
  /** Trajectory points (metres) that lead into this state's position. */
  path: { x: number; y: number }[];
  entrance?: string;
  exit?: string;
}

export interface BlockingState {
  id: ID;
  name: string;
  notes: string;
  items: StageItem[];
}

export interface StageConfig {
  width: number;
  depth: number;
  wings: number;
  backstage: number;
  audience: 'bottom' | 'top' | 'thrust' | 'arena';
  grid: number;
}

export interface Blocking {
  id: ID;
  productionId: ID;
  name: string;
  blockRef?: { versionId: ID; blockId: ID; label: string };
  notes: string;
  stage: StageConfig;
  states: BlockingState[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type AttendanceMark = 'present' | 'late' | 'absent' | 'excused';

export interface Rehearsal {
  id: ID;
  productionId: ID;
  date: ISODate;
  start: string; // HH:MM
  end: string;
  place: string;
  kind: 'table' | 'stage' | 'run' | 'technical' | 'dress' | 'other';
  objectives: string;
  scenes: string;
  blockRefs: { versionId: ID; blockId: ID; label: string }[];
  requiredActorIds: ID[];
  attendance: Record<ID, AttendanceMark>;
  status: 'planned' | 'done' | 'cancelled';
  notes: string;
  observations: string;
  problems: string;
  nextAssignments: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type CueCategory = 'light' | 'sound' | 'music' | 'video' | 'stage' | 'entrance' | 'prop' | 'effect';

export interface Cue {
  id: ID;
  productionId: ID;
  order: number;
  code: string;
  category: CueCategory;
  description: string;
  trigger: string;
  blockRef?: { versionId: ID; blockId: ID; label: string };
  scene: string;
  responsible: string;
  prepNotes: string;
  duration: string;
  status: 'draft' | 'prepared' | 'rehearsed' | 'final';
}

export interface CueRun {
  id: ID;
  productionId: ID;
  label: string;
  startedAt: ISODateTime;
  endedAt?: ISODateTime;
  log: { cueId: ID; code: string; action: 'go' | 'skip' | 'back' | 'note'; at: ISODateTime; note?: string }[];
}

export type JournalKind =
  | 'discovery'
  | 'question'
  | 'problem'
  | 'failed'
  | 'observation'
  | 'reflection'
  | 'idea'
  | 'decision';

export interface JournalEntry {
  id: ID;
  productionId: ID;
  date: ISODate;
  kind: JournalKind;
  title: string;
  body: string; // html
  tags: string[];
  links: EntityLink[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type DecisionStatus = 'proposed' | 'approved' | 'rejected' | 'superseded';

export interface Decision {
  id: ID;
  productionId: ID;
  title: string;
  decision: string;
  rationale: string;
  alternatives: string;
  date: ISODate;
  status: DecisionStatus;
  supersededBy?: ID;
  links: EntityLink[];
  revisions: { at: ISODateTime; status: DecisionStatus; title: string; decision: string; rationale: string; alternatives: string }[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface DiplomaSection {
  id: ID;
  productionId: ID;
  parentId?: ID;
  order: number;
  title: string;
  body: string; // html
  targetWords: number;
  status: 'planned' | 'drafting' | 'review' | 'done';
  links: EntityLink[];
  updatedAt: ISODateTime;
}

export interface Source {
  id: ID;
  productionId: ID;
  kind: 'book' | 'article' | 'chapter' | 'web' | 'thesis' | 'other';
  authors: string;
  title: string;
  year: string;
  publisher: string;
  url: string;
  pages: string;
  /** Formatted reference as the user wants it to appear in the bibliography. */
  citation: string;
  notes: string;
}

export interface Feedback {
  id: ID;
  productionId: ID;
  sectionId?: ID;
  date: ISODate;
  author: string;
  text: string;
  resolved: boolean;
}

export interface Revision {
  id: ID;
  productionId: ID;
  table: string;
  recordId: ID;
  at: ISODateTime;
  reason: string;
  snapshot: unknown;
}

export interface AiMessage {
  id: ID;
  role: 'user' | 'assistant' | 'system-note';
  content: string;
  at: ISODateTime;
  provider?: string;
  /** Labels of context items that were shared with the provider for this message. */
  contextLabels?: string[];
}

export interface AiConversation {
  id: ID;
  productionId: ID;
  module: string;
  title: string;
  messages: AiMessage[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface AiProposal {
  id: ID;
  productionId: ID;
  conversationId?: ID;
  target: { table: 'interpretations' | 'concepts' | 'journal' | 'diploma' | 'characters'; id: ID; field: string; label: string };
  original: string;
  proposed: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: ISODateTime;
}

export interface Setting {
  key: string;
  value: unknown;
}
