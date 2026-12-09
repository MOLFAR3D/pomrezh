import { db } from '../db/db';
import { nowIso, snapshotBefore, uid } from '../db/repo';
import { escapeHtml, sanitizeHtml } from '../lib/sanitize';
import type { AiProposal } from '../db/types';

export type Hunk = { kind: 'equal'; parts: string[] } | { kind: 'change'; removed: string[]; added: string[] };

/** Paragraph-level LCS diff. */
export function diffParagraphs(a: string[], b: string[]): Hunk[] {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  const pushEq = (s: string) => {
    const last = hunks.at(-1);
    if (last?.kind === 'equal') last.parts.push(s);
    else hunks.push({ kind: 'equal', parts: [s] });
  };
  const pushCh = (r?: string, ad?: string) => {
    let last = hunks.at(-1);
    if (last?.kind !== 'change') {
      last = { kind: 'change', removed: [], added: [] };
      hunks.push(last);
    }
    if (r !== undefined) last.removed.push(r);
    if (ad !== undefined) last.added.push(ad);
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      pushEq(a[i]!);
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i]![j + 1]! >= dp[i + 1]![j]!)) {
      pushCh(undefined, b[j]!);
      j++;
    } else {
      pushCh(a[i]!, undefined);
      i++;
    }
  }
  return hunks;
}

/** Applies accepted change hunks; rejected ones keep the original paragraphs. */
export function applyHunks(hunks: Hunk[], accepted: Set<number>): string[] {
  return hunks.flatMap((h, i) => (h.kind === 'equal' ? h.parts : accepted.has(i) ? h.added : h.removed));
}

export function isHtmlTarget(t: AiProposal['target']['table']): boolean {
  return t !== 'characters';
}

/** Split stored content into comparable paragraphs. */
export function toParagraphs(content: string, html: boolean): string[] {
  if (!html) return content.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  const doc = new DOMParser().parseFromString(sanitizeHtml(content), 'text/html');
  return [...doc.body.children].map((el) => el.outerHTML);
}

/** AI answers are plain text / light markdown — convert into safe HTML paragraphs. */
export function textToHtmlParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const h = /^(#{1,3})\s+(.*)$/.exec(p);
      if (h) return `<h${Math.min(3, h[1]!.length + 1)}>${escapeHtml(h[2]!)}</h${Math.min(3, h[1]!.length + 1)}>`;
      if (/^[-*] /m.test(p) && p.split('\n').every((l) => /^[-*] /.test(l)))
        return `<ul>${p
          .split('\n')
          .map((l) => `<li><p>${escapeHtml(l.replace(/^[-*] /, ''))}</p></li>`)
          .join('')}</ul>`;
      return `<p>${escapeHtml(p).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</p>`;
    });
}

export async function readTarget(t: AiProposal['target']): Promise<string> {
  const rec = (await db.table(t.table === 'diploma' ? 'diploma' : t.table).get(t.id)) as Record<string, unknown> | undefined;
  if (!rec) throw new Error('Ціль пропозиції не знайдено (можливо, її видалено).');
  if (t.table === 'interpretations' || t.table === 'concepts') return ((rec.sections as Record<string, string>)[t.field] ?? '') as string;
  if (t.table === 'characters') return ((rec.fields as Record<string, string>)[t.field] ?? '') as string;
  return String(rec[t.field] ?? '');
}

export async function createProposal(p: Omit<AiProposal, 'id' | 'status' | 'createdAt' | 'original'>): Promise<AiProposal> {
  const original = await readTarget(p.target);
  const proposal: AiProposal = { ...p, id: uid(), original, status: 'pending', createdAt: nowIso() };
  await db.aiProposals.add(proposal);
  return proposal;
}

/**
 * Writes the merged content to the target. A revision snapshot of the previous state is
 * always stored first, so the user can restore it from the record's history.
 */
export async function acceptProposal(p: AiProposal, merged: string): Promise<void> {
  const table = p.target.table;
  await snapshotBefore(table, p.target.id, 'Перед прийняттям пропозиції ШІ', true);
  const rec = (await db.table(table).get(p.target.id)) as Record<string, unknown>;
  if (table === 'interpretations' || table === 'concepts') {
    await db.table(table).update(p.target.id, { sections: { ...(rec.sections as object), [p.target.field]: sanitizeHtml(merged) }, updatedAt: nowIso() });
  } else if (table === 'characters') {
    await db.table(table).update(p.target.id, { fields: { ...(rec.fields as object), [p.target.field]: merged }, updatedAt: nowIso() });
  } else {
    await db.table(table).update(p.target.id, { [p.target.field]: sanitizeHtml(merged), updatedAt: nowIso() });
  }
  await db.aiProposals.update(p.id, { status: 'accepted' });
}
