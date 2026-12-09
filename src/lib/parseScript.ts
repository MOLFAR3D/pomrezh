import type { ScriptBlock } from '../db/types';

const ACT_RE = /^(дія|акт|частина|act)(\s+[\p{L}\p{N}IVXLC]+)?[.:]?\s*$/iu;
const SCENE_RE = /^(сцена|ява|картина|епізод|scene|явление|действие)(?!\p{L})/iu; // \b is ASCII-only in JS, useless for Cyrillic
const DIRECTION_RE = /^\(.*\)\.?$/su;
// "ІВАН. Текст", "ІВАН: Текст", "Іван Петрович (тихо). Текст"
const SPEAKER_INLINE_RE = /^([\p{Lu}][\p{Lu}\p{Lt}'’ʼ\-\s.]{0,38}?[\p{Lu}])(\s*\([^)]{0,80}\))?\s*[.:]\s+(.+)$/su;
// A line that is only an upper-case name (screenplay-like layout).
const SPEAKER_ONLY_RE = /^([\p{Lu}][\p{Lu}'’ʼ\-\s.]{1,38})(\s*\([^)]{0,80}\))?[.:]?$/u;

export type IdFactory = () => string;

function isUpper(s: string): boolean {
  const letters = s.replace(/[^\p{L}]/gu, '');
  return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/**
 * Splits plain text of a play into typed blocks using conservative heuristics.
 * The source text is never altered: each block's text is a trimmed source paragraph.
 * Whatever is not confidently recognised stays type 'text' and can be retyped by the user.
 */
export function parseScript(text: string, newId: IdFactory, markdown = false): ScriptBlock[] {
  const normalized = text.replace(/\r\n?/g, '\n');
  const paragraphs = normalized
    .split(/\n\s*\n|\n(?=\s*(?:\(|[\p{Lu}]{2,}))/u)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const blocks: ScriptBlock[] = [];
  let pendingSpeaker: string | undefined;

  for (const raw of paragraphs) {
    let para = raw;
    if (markdown) {
      const h = /^(#{1,6})\s+(.*)$/.exec(para);
      if (h) {
        const level = h[1]!.length;
        blocks.push({ id: newId(), type: level === 1 ? 'act' : 'scene', text: h[2]!.trim() });
        pendingSpeaker = undefined;
        continue;
      }
      const em = /^[_*](.+)[_*]$/s.exec(para);
      if (em) {
        blocks.push({ id: newId(), type: 'direction', text: em[1]!.trim() });
        continue;
      }
      para = para.replace(/\*\*([^*]+)\*\*/g, '$1');
    }
    const firstLine = para.split('\n')[0]!.trim();

    if (ACT_RE.test(firstLine) && para.split('\n').length <= 2) {
      blocks.push({ id: newId(), type: 'act', text: para });
      pendingSpeaker = undefined;
      continue;
    }
    if (SCENE_RE.test(firstLine) && firstLine.length < 120 && (isUpper(firstLine.split(/\s/)[0] ?? '') || para.length < 120)) {
      blocks.push({ id: newId(), type: 'scene', text: para });
      pendingSpeaker = undefined;
      continue;
    }
    if (DIRECTION_RE.test(para)) {
      blocks.push({ id: newId(), type: 'direction', text: para });
      continue;
    }
    const lines = para.split('\n');
    if (lines.length === 1) {
      const only = SPEAKER_ONLY_RE.exec(firstLine);
      if (only && isUpper(only[1]!) && only[1]!.trim().split(/\s+/).length <= 4) {
        pendingSpeaker = only[1]!.trim().replace(/\.$/, '');
        blocks.push({ id: newId(), type: 'character', text: para, speaker: pendingSpeaker });
        continue;
      }
    }
    const inline = SPEAKER_INLINE_RE.exec(para);
    if (inline && isUpper(inline[1]!)) {
      blocks.push({ id: newId(), type: 'dialogue', text: para, speaker: inline[1]!.trim() });
      pendingSpeaker = undefined;
      continue;
    }
    if (pendingSpeaker) {
      blocks.push({ id: newId(), type: 'dialogue', text: para, speaker: pendingSpeaker });
      pendingSpeaker = undefined;
      continue;
    }
    blocks.push({ id: newId(), type: 'text', text: para });
  }
  return blocks;
}

/** Unique speaker names found in the blocks, in order of appearance. */
export function extractSpeakers(blocks: ScriptBlock[]): string[] {
  const seen = new Set<string>();
  for (const b of blocks) if (b.speaker) seen.add(b.speaker);
  return [...seen];
}

/** Outline entries (acts and scenes) for navigation. */
export function outline(blocks: ScriptBlock[]): { id: string; type: 'act' | 'scene'; text: string }[] {
  return blocks
    .filter((b): b is ScriptBlock & { type: 'act' | 'scene' } => b.type === 'act' || b.type === 'scene')
    .map((b) => ({ id: b.id, type: b.type, text: b.text.split('\n')[0]!.slice(0, 80) }));
}

export interface DiffRow {
  kind: 'same' | 'changed' | 'added' | 'removed';
  left?: ScriptBlock;
  right?: ScriptBlock;
}

/** Block-level comparison of two versions. Blocks keep ids across versions, so matching is by id. */
export function diffVersions(a: ScriptBlock[], b: ScriptBlock[]): DiffRow[] {
  const bById = new Map(b.map((x) => [x.id, x]));
  const aIds = new Set(a.map((x) => x.id));
  const rows: DiffRow[] = [];
  let bi = 0;
  for (const left of a) {
    // Emit blocks that were added in b before the current matching block.
    const right = bById.get(left.id);
    if (right) {
      while (bi < b.length && b[bi]!.id !== left.id) {
        if (!aIds.has(b[bi]!.id)) rows.push({ kind: 'added', right: b[bi] });
        bi++;
      }
      bi++;
      const same = right.text === left.text && right.type === left.type && !!right.cut === !!left.cut;
      rows.push({ kind: same ? 'same' : 'changed', left, right });
    } else {
      rows.push({ kind: 'removed', left });
    }
  }
  for (; bi < b.length; bi++) if (!aIds.has(b[bi]!.id)) rows.push({ kind: 'added', right: b[bi] });
  return rows;
}
