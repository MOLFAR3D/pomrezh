import { useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { ImagePlus, Plus, Trash2, FlaskConical } from 'lucide-react';
import { db } from '../../db/db';
import { useProduction } from '../../app/hooks';
import { useUi } from '../../app/store';
import { deleteProduction, uid, updateProduction } from '../../db/repo';
import type { ProductionStatus } from '../../db/types';
import { Button, Field, IconButton, Section, Select, TextInput, confirmAction, toast } from '../../ui/kit';
import { storeAsset, useAssetUrl } from '../../ui/Board';
import { createDemoProduction } from '../../db/demo';

export const PRODUCTION_STATUS: Record<ProductionStatus, string> = {
  idea: 'Задум',
  preparation: 'Підготовчий період',
  rehearsals: 'Репетиційний період',
  released: 'Випущена',
  archived: 'В архіві',
};

export function ProductionSettings() {
  const { production: p } = useProduction();
  const navigate = useNavigate();
  const setActive = useUi((s) => s.setActiveProduction);
  const cover = useAssetUrl(p?.coverAssetId);
  const hasDemo = useLiveQuery(() => db.productions.filter((x) => x.isDemo).count(), []) ?? 0;
  if (!p) return null;
  const u = (patch: Parameters<typeof updateProduction>[1]) => void updateProduction(p.id, patch);

  return (
    <div className="max-w-3xl">
      <div className="mb-5 flex items-start gap-4">
        <label className="group relative flex h-36 w-28 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-border bg-bg-2 hover:border-text-3">
          {cover ? <img src={cover} alt="Обкладинка" className="h-full w-full object-cover" /> : <ImagePlus size={22} className="text-text-3" aria-hidden />}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Обкладинка постановки"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const id = await storeAsset(p.id, f);
                if (p.coverAssetId) await db.assets.delete(p.coverAssetId);
                u({ coverAssetId: id });
              } catch (err) {
                toast(err instanceof Error ? err.message : String(err), 'error');
              }
            }}
          />
        </label>
        <div className="flex-1 space-y-3">
          <Field label="Назва постановки">
            <TextInput value={p.title} onCommit={(v) => u({ title: v || 'Без назви' })} className="font-display !text-[18px]" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Автор п’єси">
              <TextInput value={p.author} onCommit={(v) => u({ author: v })} />
            </Field>
            <Field label="Режисер">
              <TextInput value={p.director} onCommit={(v) => u({ director: v })} />
            </Field>
          </div>
        </div>
      </div>
      <Field label="Опис постановки">
        <TextInput multiline rows={4} value={p.description} onCommit={(v) => u({ description: v })} />
      </Field>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="Статус">
          <Select ariaLabel="Статус постановки" value={p.status} options={Object.entries(PRODUCTION_STATUS) as [ProductionStatus, string][]} onChange={(v) => u({ status: v })} />
        </Field>
        <Field label="Прем’єра">
          <input type="date" className="field" value={p.premiereDate ?? ''} onChange={(e) => u({ premiereDate: e.target.value || undefined })} />
        </Field>
        <Field label="Захист диплома">
          <input type="date" className="field" value={p.defenseDate ?? ''} onChange={(e) => u({ defenseDate: e.target.value || undefined })} />
        </Field>
      </div>
      <p className="mt-2 text-[12.5px] text-text-3">Поточний етап обирається на дорожній карті. Прогрес обчислюється автоматично з виконаних пунктів.</p>

      <Section title="Додаткові відомості" count={p.customMeta.length}>
        <ul className="space-y-2">
          {p.customMeta.map((m) => (
            <li key={m.id} className="flex gap-2">
              <TextInput value={m.key} onCommit={(v) => u({ customMeta: p.customMeta.map((x) => (x.id === m.id ? { ...x, key: v } : x)) })} placeholder="Поле" className="!w-48" ariaLabel="Назва поля" />
              <TextInput value={m.value} onCommit={(v) => u({ customMeta: p.customMeta.map((x) => (x.id === m.id ? { ...x, value: v } : x)) })} placeholder="Значення" ariaLabel="Значення поля" />
              <IconButton icon={Trash2} label="Видалити поле" onClick={() => u({ customMeta: p.customMeta.filter((x) => x.id !== m.id) })} />
            </li>
          ))}
        </ul>
        <Button size="sm" className="mt-2" icon={Plus} onClick={() => u({ customMeta: [...p.customMeta, { id: uid(), key: '', value: '' }] })}>
          Поле
        </Button>
        <p className="mt-1 text-[12px] text-text-3">Напр.: керівник курсу, майстерня, сцена, жанрове визначення автора — те, що потрібно саме вам.</p>
      </Section>

      <Section title="Демонстраційні дані" defaultOpen={false}>
        <p className="mb-2 text-[13px] text-text-2">Окрема постановка з коротким вигаданим етюдом, щоб спробувати всі модулі. Вона позначена як демо й не впливає на «Невчасно».</p>
        <Button
          icon={FlaskConical}
          disabled={hasDemo > 0}
          onClick={async () => {
            const id = await createDemoProduction();
            setActive(id);
            navigate('/dashboard');
            toast('Створено демо-постановку');
          }}
        >
          {hasDemo ? 'Демо-постановку вже створено' : 'Створити демо-постановку'}
        </Button>
      </Section>

      <Section title="Небезпечна зона" defaultOpen={false}>
        <Button
          variant="danger"
          icon={Trash2}
          onClick={async () => {
            const count = await db.productions.count();
            if (count < 2) return toast('Це єдина постановка. Спершу створіть іншу.', 'error');
            if (
              await confirmAction(
                'Видалити постановку назавжди?',
                `«${p.title}» і ВСІ її матеріали (текст, аналіз, мізансцени, репетиції, файли, диплом) буде видалено з цього браузера без можливості відновлення, якщо немає резервної копії.`,
                { confirmLabel: 'Видалити назавжди' },
              )
            ) {
              await deleteProduction(p.id);
              const next = await db.productions.toCollection().first();
              if (next) setActive(next.id);
              navigate('/dashboard');
              toast('Постановку видалено');
            }
          }}
        >
          Видалити постановку
        </Button>
      </Section>
    </div>
  );
}
