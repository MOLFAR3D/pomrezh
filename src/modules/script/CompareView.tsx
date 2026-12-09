import { useState } from 'react';
import type { ScriptVersion } from '../../db/types';
import { diffVersions } from '../../lib/parseScript';
import { Select, cx } from '../../ui/kit';
import { versionLabel } from './scriptOps';

const KIND_STYLE = {
  same: '',
  changed: 'bg-warning/10',
  added: 'bg-success/10',
  removed: 'bg-danger/10',
} as const;

export function CompareView({ versions, initialRight }: { versions: ScriptVersion[]; initialRight: string }) {
  const original = versions.find((v) => v.isOriginal) ?? versions[0]!;
  const [leftId, setLeftId] = useState(original.id === initialRight ? (versions[1]?.id ?? original.id) : original.id);
  const [rightId, setRightId] = useState(initialRight);
  const [onlyChanges, setOnlyChanges] = useState(true);
  const left = versions.find((v) => v.id === leftId) ?? original;
  const right = versions.find((v) => v.id === rightId) ?? original;
  const rows = diffVersions(left.blocks, right.blocks).filter((r) => !onlyChanges || r.kind !== 'same' || (r.left?.cut ?? false) !== (r.right?.cut ?? false));
  const opts = versions.map((v) => [v.id, versionLabel(v)] as const);
  const stats = diffVersions(left.blocks, right.blocks).reduce<Record<string, number>>((a, r) => ({ ...a, [r.kind]: (a[r.kind] ?? 0) + 1 }), {});

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select ariaLabel="Ліва версія" className="!w-56" value={leftId} options={opts} onChange={setLeftId} />
        <span className="text-text-3">↔</span>
        <Select ariaLabel="Права версія" className="!w-56" value={rightId} options={opts} onChange={setRightId} />
        <label className="flex items-center gap-1.5 text-[13px] text-text-2">
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} /> Лише відмінності
        </label>
        <span className="ml-auto text-[12.5px] text-text-3">
          змінено {stats.changed ?? 0} · додано {stats.added ?? 0} · вилучено {stats.removed ?? 0}
        </span>
      </div>
      {rows.length === 0 && <p className="text-text-3">Версії однакові.</p>}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border">
        <div className="bg-bg-2 px-3 py-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">{left.name}</div>
        <div className="bg-bg-2 px-3 py-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">{right.name}</div>
        {rows.map((r, i) => (
          <div key={i} className="contents">
            <div className={cx('bg-bg px-3 py-2 font-display text-[14px] whitespace-pre-wrap', KIND_STYLE[r.kind], r.left?.cut && 'line-through opacity-60')}>
              {r.left?.text ?? <span className="text-text-3">—</span>}
            </div>
            <div className={cx('bg-bg px-3 py-2 font-display text-[14px] whitespace-pre-wrap', KIND_STYLE[r.kind], r.right?.cut && 'line-through opacity-60')}>
              {r.right?.text ?? <span className="text-text-3">—</span>}
              {r.right?.cut && !r.left?.cut && <span className="ml-2 rounded bg-danger/20 px-1 text-[11px] not-italic text-danger no-underline">скорочено</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
