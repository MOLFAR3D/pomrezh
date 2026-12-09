import Dexie, { type EntityTable } from 'dexie';
import type {
  Actor,
  AiConversation,
  AiProposal,
  Annotation,
  Asset,
  Blocking,
  BoardItem,
  Character,
  Concept,
  Cue,
  CueRun,
  Decision,
  DiplomaSection,
  DramaticEvent,
  Feedback,
  Interpretation,
  JournalEntry,
  Production,
  Rehearsal,
  Relationship,
  Revision,
  RoadmapStage,
  Script,
  ScriptVersion,
  Setting,
  Source,
} from './types';

export const DB_NAME = 'pomrezh';

/** Production-scoped tables (exported/imported/deleted together with a production). */
export const PRODUCTION_TABLES = [
  'roadmap',
  'scripts',
  'scriptVersions',
  'annotations',
  'actors',
  'characters',
  'relationships',
  'interpretations',
  'events',
  'concepts',
  'board',
  'assets',
  'blockings',
  'rehearsals',
  'cues',
  'cueRuns',
  'journal',
  'decisions',
  'diploma',
  'sources',
  'feedback',
  'revisions',
  'aiConversations',
  'aiProposals',
] as const;

export type ProductionTable = (typeof PRODUCTION_TABLES)[number];

export class PomrezhDB extends Dexie {
  productions!: EntityTable<Production, 'id'>;
  roadmap!: EntityTable<RoadmapStage, 'id'>;
  scripts!: EntityTable<Script, 'id'>;
  scriptVersions!: EntityTable<ScriptVersion, 'id'>;
  annotations!: EntityTable<Annotation, 'id'>;
  actors!: EntityTable<Actor, 'id'>;
  characters!: EntityTable<Character, 'id'>;
  relationships!: EntityTable<Relationship, 'id'>;
  interpretations!: EntityTable<Interpretation, 'id'>;
  events!: EntityTable<DramaticEvent, 'id'>;
  concepts!: EntityTable<Concept, 'id'>;
  board!: EntityTable<BoardItem, 'id'>;
  assets!: EntityTable<Asset, 'id'>;
  blockings!: EntityTable<Blocking, 'id'>;
  rehearsals!: EntityTable<Rehearsal, 'id'>;
  cues!: EntityTable<Cue, 'id'>;
  cueRuns!: EntityTable<CueRun, 'id'>;
  journal!: EntityTable<JournalEntry, 'id'>;
  decisions!: EntityTable<Decision, 'id'>;
  diploma!: EntityTable<DiplomaSection, 'id'>;
  sources!: EntityTable<Source, 'id'>;
  feedback!: EntityTable<Feedback, 'id'>;
  revisions!: EntityTable<Revision, 'id'>;
  aiConversations!: EntityTable<AiConversation, 'id'>;
  aiProposals!: EntityTable<AiProposal, 'id'>;
  settings!: EntityTable<Setting, 'key'>;

  constructor(name = DB_NAME) {
    super(name);
    // Schema version 1. Add new versions below; never edit a released version in place.
    this.version(1).stores({
      productions: 'id, updatedAt, isDemo',
      roadmap: 'id, productionId, order',
      scripts: 'id, productionId',
      scriptVersions: 'id, productionId, scriptId',
      annotations: 'id, productionId, versionId, blockId',
      actors: 'id, productionId',
      characters: 'id, productionId',
      relationships: 'id, productionId',
      interpretations: 'id, productionId',
      events: 'id, productionId, order',
      concepts: 'id, productionId',
      board: 'id, productionId, board',
      assets: 'id, productionId',
      blockings: 'id, productionId',
      rehearsals: 'id, productionId, date',
      cues: 'id, productionId, order',
      cueRuns: 'id, productionId',
      journal: 'id, productionId, date',
      decisions: 'id, productionId, date, status',
      diploma: 'id, productionId, parentId, order',
      sources: 'id, productionId',
      feedback: 'id, productionId',
      revisions: 'id, productionId, recordId, at',
      aiConversations: 'id, productionId, module',
      aiProposals: 'id, productionId, status',
      settings: 'key',
    });
  }
}

export const SCHEMA_VERSION = 1;

export let db = new PomrezhDB();

/** Test helper: use a fresh database instance. */
export function resetDbForTests(name: string): PomrezhDB {
  db = new PomrezhDB(name);
  return db;
}

export function table(name: ProductionTable) {
  return db.table(name);
}
