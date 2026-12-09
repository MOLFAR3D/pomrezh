import { z } from 'zod';
import { db, PRODUCTION_TABLES, SCHEMA_VERSION } from './db';
import type { Asset, Production } from './types';

export const BACKUP_FORMAT = 'pomrezh-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const MAX_BACKUP_BYTES = 500 * 1024 * 1024;

const recordSchema = z.looseObject({ id: z.string().min(1), productionId: z.string().min(1) });

const productionSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string(),
  status: z.string(),
  customMeta: z.array(z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const assetSchema = recordSchema.extend({
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  dataBase64: z.string(),
});

export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.number().int().max(BACKUP_FORMAT_VERSION),
  schemaVersion: z.number().int(),
  kind: z.enum(['full', 'production']),
  exportedAt: z.string(),
  productions: z.array(productionSchema),
  tables: z.record(z.string(), z.array(recordSchema)),
  settings: z.array(z.object({ key: z.string(), value: z.unknown() })).optional(),
});

export type BackupFile = z.infer<typeof backupSchema>;

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    bin += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Settings that must never leave the device inside a backup (bridge pairing tokens etc.). */
const PRIVATE_SETTING_KEYS = new Set(['ai.bridgeToken']);

export async function createBackup(productionId?: string, includeAssets = true): Promise<BackupFile> {
  const productions: Production[] = productionId
    ? ((await db.productions.where('id').equals(productionId).toArray()) as Production[])
    : await db.productions.toArray();
  const ids = productions.map((p) => p.id);
  const tables: Record<string, unknown[]> = {};
  for (const t of PRODUCTION_TABLES) {
    const rows = (await db.table(t).where('productionId').anyOf(ids).toArray()) as Record<string, unknown>[];
    if (t === 'assets') {
      if (!includeAssets) continue;
      tables[t] = await Promise.all(
        (rows as unknown as Asset[]).map(async (a) => {
          const { blob, ...rest } = a;
          return { ...rest, dataBase64: await blobToBase64(blob) };
        }),
      );
    } else {
      tables[t] = rows;
    }
  }
  const settings = productionId
    ? undefined
    : (await db.settings.toArray()).filter((s) => !PRIVATE_SETTING_KEYS.has(s.key));
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    kind: productionId ? 'production' : 'full',
    exportedAt: new Date().toISOString(),
    productions: productions as unknown as BackupFile['productions'],
    tables: tables as BackupFile['tables'],
    settings,
  };
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  backup?: BackupFile;
  summary?: { productions: string[]; records: number; assets: number };
}

/** Parses and validates a backup without touching the database. */
export function validateBackup(text: string): ValidationResult {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, errors: ['Файл завеликий для відновлення.'] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Файл не є коректним JSON.'] };
  }
  const parsed = backupSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'файл'}: ${i.message}`),
    };
  }
  const b = parsed.data;
  const errors: string[] = [];
  if (b.schemaVersion > SCHEMA_VERSION) {
    errors.push('Копію створено новішою версією ПОМРЕЖ. Оновіть застосунок перед відновленням.');
  }
  const prodIds = new Set(b.productions.map((p) => p.id));
  let records = 0;
  const allIds = new Set<string>();
  for (const [t, rows] of Object.entries(b.tables)) {
    if (!(PRODUCTION_TABLES as readonly string[]).includes(t)) {
      errors.push(`Невідома таблиця: ${t}`);
      continue;
    }
    for (const r of rows) {
      records++;
      if (!prodIds.has(r.productionId)) errors.push(`${t}/${r.id}: посилання на відсутню постановку`);
      if (allIds.has(`${t}:${r.id}`)) errors.push(`${t}/${r.id}: повторюваний ідентифікатор`);
      allIds.add(`${t}:${r.id}`);
    }
  }
  for (const a of b.tables.assets ?? []) {
    if (!assetSchema.safeParse(a).success) errors.push(`assets/${a.id}: пошкоджений файл`);
  }
  // Referential integrity for the most important links.
  const versionIds = new Set((b.tables.scriptVersions ?? []).map((r) => r.id));
  for (const a of b.tables.annotations ?? []) {
    if (!versionIds.has(String((a as Record<string, unknown>).versionId))) {
      errors.push(`annotations/${a.id}: посилання на відсутню версію тексту`);
    }
  }
  return {
    ok: errors.length === 0,
    errors: errors.slice(0, 20),
    backup: b,
    summary: {
      productions: b.productions.map((p) => p.title),
      records,
      assets: (b.tables.assets ?? []).length,
    },
  };
}

/**
 * Restores a validated backup.
 * mode 'replace-all': wipes all local data first (full backups).
 * mode 'merge': replaces only the productions contained in the backup.
 */
export async function restoreBackup(b: BackupFile, mode: 'replace-all' | 'merge'): Promise<void> {
  const tables = [db.productions, db.settings, ...PRODUCTION_TABLES.map((t) => db.table(t))];
  await db.transaction('rw', tables, async () => {
    if (mode === 'replace-all') {
      for (const t of tables) await t.clear();
    } else {
      const ids = b.productions.map((p) => p.id);
      for (const t of PRODUCTION_TABLES) await db.table(t).where('productionId').anyOf(ids).delete();
      await db.productions.bulkDelete(ids);
    }
    await db.productions.bulkPut(b.productions as unknown as Production[]);
    for (const [t, rows] of Object.entries(b.tables)) {
      if (t === 'assets') {
        const assets = rows.map((r) => {
          const { dataBase64, ...rest } = r as unknown as { dataBase64: string; mime: string } & Record<string, unknown>;
          return { ...rest, blob: base64ToBlob(dataBase64, rest.mime) };
        });
        await db.assets.bulkPut(assets as unknown as Asset[]);
      } else {
        await db.table(t).bulkPut(rows);
      }
    }
    if (mode === 'replace-all' && b.settings) {
      await db.settings.bulkPut(b.settings.filter((s) => !PRIVATE_SETTING_KEYS.has(s.key)));
    }
  });
}

export async function estimateStorage(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
  return { usage: e.usage ?? 0, quota: e.quota ?? 0, persisted };
}
