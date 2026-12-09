import { useEffect, useMemo, useState } from 'react';
import { db } from '../db/db';
import type { AiProposal } from '../db/types';
import { Button, Modal, cx, toast } from '../ui/kit';
import { acceptProposal, applyHunks, diffParagraphs, isHtmlTarget, readTarget, textToHtmlParagraphs, toParagraphs, type Hunk } from './proposals';
import { sanitizeHtml } from '../lib/sanitize';

function Para({ html, text }: { html: boolean; text: string }) {
  return html ? <div className="prose-doc !text-[14px]" dangerouslySetInnerHTML={{ __html: sanitizeHtml(text) }} /> : <p className="whitespace-pre-wrap text-[14px]">{text}</p>;
}

/** Side-by-side review of an AI proposal with per-change acceptance. */
export function ProposalReview({ proposal, onClose }: { proposal: AiProposal; onClose: () => void }) {
  const html = isHtmlTarget(proposal.target.table);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    readTarget(proposal.target).then(setCurrent, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [proposal]);
  const hunks: Hunk[] = useMemo(() => {
    if (current === null) return [];
    const a = toParagraphs(current, html);
    const b = html ? textToHtmlParagraphs(proposal.proposed) : toParagraphs(proposal.proposed, false);
    return diffParagraphs(a, b);
  }, [current, proposal, html]);
  const changeIdx = hunks.map((h, i) => (h.kind === 'change' ? i : -1)).filter((i) => i >= 0);
  const [accepted, setAccepted] = useState<Set<number>>(new Set());
  const changedSinceProposal = current !== null && current !== proposal.original;

  const apply = async () => {
    const merged = applyHunks(hunks, accepted).join(html ? '' : '\n\n');
    await acceptProposal(proposal, merged);
    toast('Зміни застосовано. Попередній стан збережено в історії документа.', 'success');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`Пропозиція: ${proposal.target.label}`}
      footer={
        <>
          <Button
            variant="danger"
            onClick={async () => {
              await db.aiProposals.update(proposal.id, { status: 'rejected' });
              onClose();
            }}
          >
            Відхилити все
          </Button>
          <Button onClick={() => setAccepted(new Set(changeIdx))}>Позначити всі</Button>
          <Button variant="primary" disabled={accepted.size === 0} onClick={() => void apply()}>
            Прийняти вибрані ({accepted.size})
          </Button>
        </>
      }
    >
      {error && <p className="text-danger">{error}</p>}
      {changedSinceProposal && <p className="mb-3 rounded-md border border-warning/40 bg-warning/10 p-2 text-[12.5px] text-warning">Документ змінено після створення пропозиції. Порівняння зроблено з поточною версією.</p>}
      <p className="mb-3 text-[12.5px] text-text-3">
        Зліва — ваш поточний текст, справа — пропозиція ШІ. Позначте зміни, які хочете прийняти; решта залишиться без змін. Відновити попередній стан можна в історії документа.
      </p>
      {current !== null && changeIdx.length === 0 && <p className="text-text-3">Пропозиція не відрізняється від поточного тексту.</p>}
      <div className="space-y-2">
        {hunks.map((h, i) =>
          h.kind === 'equal' ? (
            <div key={i} className="grid grid-cols-2 gap-3 opacity-50">
              <div>{h.parts.map((p, j) => <Para key={j} html={html} text={p} />)}</div>
              <div>{h.parts.map((p, j) => <Para key={j} html={html} text={p} />)}</div>
            </div>
          ) : (
            <label key={i} className={cx('grid cursor-pointer grid-cols-[auto_1fr_1fr] gap-3 rounded-md border p-2', accepted.has(i) ? 'border-success/60 bg-success/5' : 'border-border')}>
              <input
                type="checkbox"
                className="mt-1"
                checked={accepted.has(i)}
                aria-label="Прийняти цю зміну"
                onChange={() => {
                  const s = new Set(accepted);
                  if (s.has(i)) s.delete(i);
                  else s.add(i);
                  setAccepted(s);
                }}
              />
              <div className="rounded bg-danger/10 p-1.5">{h.removed.length ? h.removed.map((p, j) => <Para key={j} html={html} text={p} />) : <span className="text-[12px] text-text-3">(нічого)</span>}</div>
              <div className="rounded bg-success/10 p-1.5">{h.added.length ? h.added.map((p, j) => <Para key={j} html={html} text={p} />) : <span className="text-[12px] text-text-3">(вилучити)</span>}</div>
            </label>
          ),
        )}
      </div>
    </Modal>
  );
}
