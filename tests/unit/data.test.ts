import { beforeEach, describe, expect, it } from 'vitest';
import { db, resetDbForTests } from '../../src/db/db';
import { createProduction, deleteProduction, ensureInitialData, INITIAL_PRODUCTION_TITLE, setSetting, snapshotBefore, restoreRevision } from '../../src/db/repo';
import { createBackup, restoreBackup, validateBackup } from '../../src/db/backup';
import { createDemoProduction } from '../../src/db/demo';

let n = 0;
beforeEach(() => {
  resetDbForTests(`test-${++n}-${Math.random()}`);
});

describe('перший запуск', () => {
  it('створює порожню постановку «Невчасно» без вигаданого змісту, один раз', async () => {
    await ensureInitialData();
    await ensureInitialData();
    const ps = await db.productions.toArray();
    expect(ps).toHaveLength(1);
    const p = ps[0]!;
    expect(p.title).toBe(INITIAL_PRODUCTION_TITLE);
    expect(p.isDemo).toBeFalsy();
    for (const k of ['author', 'genre', 'concept', 'description', 'premiereDate'] as const) {
      const v = (p as unknown as Record<string, unknown>)[k];
      expect(v === undefined || v === '').toBe(true);
    }
    expect(await db.roadmap.where('productionId').equals(p.id).count()).toBe(20);
    expect(await db.characters.count()).toBe(0);
    expect(await db.scripts.count()).toBe(0);
  });
});

describe('постановки', () => {
  it('видалення каскадно прибирає лише свої записи', async () => {
    const a = await createProduction({ title: 'А' });
    const b = await createProduction({ title: 'Б' });
    await db.journal.add({ id: 'j1', productionId: a.id } as never);
    await db.journal.add({ id: 'j2', productionId: b.id } as never);
    await deleteProduction(a.id);
    expect(await db.productions.get(a.id)).toBeUndefined();
    expect(await db.roadmap.where('productionId').equals(a.id).count()).toBe(0);
    expect(await db.journal.get('j1')).toBeUndefined();
    expect(await db.journal.get('j2')).toBeDefined();
  });

  it('демо-постановка позначена як демо', async () => {
    const id = await createDemoProduction();
    const p = await db.productions.get(id);
    expect(p?.isDemo).toBe(true);
    expect(p?.title).toMatch(/^Демо/);
  });
});

describe('історія змін', () => {
  it('знімок перед зміною дозволяє відновити попередній стан', async () => {
    const p = await createProduction({ title: 'Перша назва' });
    await snapshotBefore('roadmap', (await db.roadmap.where('productionId').equals(p.id).first())!.id, 'тест', true);
    const stage = (await db.roadmap.where('productionId').equals(p.id).first())!;
    await db.roadmap.update(stage.id, { notes: 'нове' });
    const rev = (await db.revisions.where('recordId').equals(stage.id).first())!;
    expect(rev).toBeDefined();
    await restoreRevision(rev);
    expect((await db.roadmap.get(stage.id))!.notes).toBe(stage.notes);
  });
});

describe('резервні копії', () => {
  it('повна копія → перевірка → відновлення в чисту базу', async () => {
    await ensureInitialData();
    const demoId = await createDemoProduction();
    await setSetting('ai.bridgeToken', 'SECRET-TOKEN');
    const backup = await createBackup();
    const text = JSON.stringify(backup);
    expect(text).not.toContain('SECRET-TOKEN');

    const v = validateBackup(text);
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.summary?.productions).toHaveLength(2);

    const countBefore = await db.characters.where('productionId').equals(demoId).count();
    resetDbForTests(`restore-${Math.random()}`);
    await restoreBackup(v.backup!, 'replace-all');
    expect(await db.productions.count()).toBe(2);
    expect(await db.characters.where('productionId').equals(demoId).count()).toBe(countBefore);
  });

  it('відхиляє пошкоджені та неузгоджені копії', () => {
    expect(validateBackup('{не json').ok).toBe(false);
    expect(validateBackup(JSON.stringify({ format: 'інше' })).ok).toBe(false);
  });

  it('виявляє записи з посиланням на відсутню постановку', async () => {
    const p = await createProduction({ title: 'X' });
    const b = await createBackup(p.id);
    (b.tables.roadmap as { productionId: string }[])[0]!.productionId = 'нема';
    const v = validateBackup(JSON.stringify(b));
    expect(v.ok).toBe(false);
    expect(v.errors.join()).toMatch(/відсутню постановку/);
  });

  it('копія однієї постановки не зачіпає інші при злитті', async () => {
    const a = await createProduction({ title: 'А' });
    const b = await createProduction({ title: 'Б' });
    const backup = await createBackup(a.id);
    await db.productions.update(a.id, { title: 'А змінена' });
    await restoreBackup(validateBackup(JSON.stringify(backup)).backup!, 'merge');
    expect((await db.productions.get(a.id))!.title).toBe('А');
    expect(await db.productions.get(b.id)).toBeDefined();
  });
});
