import { db } from '../../db/db';
import { nowIso, snapshotBefore, uid } from '../../db/repo';
import { parseScript } from '../../lib/parseScript';
import type { Script, ScriptBlock, ScriptVersion } from '../../db/types';

/**
 * Creates a Script with the immutable original text, a read-only "Оригінал" version
 * and an editable working copy. Block ids are shared, so annotations made on one
 * version can be related to the same block in another.
 */
export async function createScriptFromText(
  productionId: string,
  input: { title: string; text: string; format: Script['originalFormat']; fileName: string },
): Promise<{ script: Script; working: ScriptVersion }> {
  const blocks = parseScript(input.text, uid, input.format === 'md');
  const script: Script = {
    id: uid(),
    productionId,
    title: input.title,
    originalText: input.text,
    originalFormat: input.format,
    originalFileName: input.fileName,
    importedAt: nowIso(),
  };
  const original: ScriptVersion = {
    id: uid(),
    productionId,
    scriptId: script.id,
    name: 'Оригінал',
    isOriginal: true,
    blocks,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  const working: ScriptVersion = {
    id: uid(),
    productionId,
    scriptId: script.id,
    name: 'Робоча версія',
    parentVersionId: original.id,
    isOriginal: false,
    blocks: structuredClone(blocks),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.transaction('rw', db.scripts, db.scriptVersions, async () => {
    await db.scripts.add(script);
    await db.scriptVersions.bulkAdd([original, working]);
  });
  return { script, working };
}

export async function saveBlocks(version: ScriptVersion, blocks: ScriptBlock[]): Promise<void> {
  if (version.isOriginal) throw new Error('Оригінал захищено від змін');
  await snapshotBefore('scriptVersions', version.id, 'Редагування тексту');
  await db.scriptVersions.update(version.id, { blocks, updatedAt: nowIso() });
}

export async function forkVersion(from: ScriptVersion, name: string): Promise<ScriptVersion> {
  const v: ScriptVersion = {
    id: uid(),
    productionId: from.productionId,
    scriptId: from.scriptId,
    name,
    parentVersionId: from.id,
    isOriginal: false,
    blocks: structuredClone(from.blocks),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.scriptVersions.add(v);
  return v;
}

export async function deleteVersion(v: ScriptVersion): Promise<void> {
  if (v.isOriginal) throw new Error('Оригінал не можна видалити');
  await db.transaction('rw', db.scriptVersions, db.annotations, async () => {
    await db.annotations.where('versionId').equals(v.id).delete();
    await db.scriptVersions.delete(v.id);
  });
}

export async function deleteScript(scriptId: string): Promise<void> {
  const versions = await db.scriptVersions.where('scriptId').equals(scriptId).toArray();
  await db.transaction('rw', db.scripts, db.scriptVersions, db.annotations, async () => {
    for (const v of versions) await db.annotations.where('versionId').equals(v.id).delete();
    await db.scriptVersions.where('scriptId').equals(scriptId).delete();
    await db.scripts.delete(scriptId);
  });
}

/** Character offset of a DOM point inside a container, counting only text. */
export function offsetIn(container: Node, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(container);
  r.setEnd(node, offset);
  return r.toString().length;
}

export function versionLabel(v: ScriptVersion): string {
  return v.isOriginal ? `${v.name} (захищено)` : v.name;
}
