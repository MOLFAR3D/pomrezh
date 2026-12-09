import { useEffect, useState } from 'react';
import { Download, HardDrive, ShieldCheck, Upload, AlertTriangle } from 'lucide-react';
import { useProduction } from '../../app/hooks';
import { useUi } from '../../app/store';
import { createBackup, estimateStorage, restoreBackup, validateBackup, type ValidationResult } from '../../db/backup';
import { getSetting, setSetting } from '../../db/repo';
import { downloadText, safeFileName } from '../../lib/download';
import { fmtBytes, fmtDateTime } from '../../lib/format';
import { Button, Modal, Progress, Section, confirmAction, toast } from '../../ui/kit';

export function DataSettings() {
  const { production } = useProduction();
  const setActive = useUi((s) => s.setActiveProduction);
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof estimateStorage>>>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [check, setCheck] = useState<ValidationResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void estimateStorage().then(setStorage);
    void getSetting<string | null>('lastBackupAt', null).then(setLastBackup);
  }, []);

  const doBackup = async (scope: 'full' | 'production') => {
    setBusy(true);
    try {
      const b = await createBackup(scope === 'production' ? production?.id : undefined);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const name = scope === 'full' ? `pomrezh-backup-${stamp}.pomrezh.json` : `${safeFileName(production?.title ?? 'production')}-${stamp}.pomrezh.json`;
      downloadText(JSON.stringify(b), name, 'application/json');
      const now = new Date().toISOString();
      await setSetting('lastBackupAt', now);
      setLastBackup(now);
      toast('Резервну копію створено. Збережіть файл у надійному місці.', 'success');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl">
      <div className="mb-5 rounded-lg border border-warning/40 bg-warning/10 p-4 text-[13.5px]">
        <div className="mb-1 flex items-center gap-2 font-medium text-warning">
          <AlertTriangle size={15} /> Дані зберігаються лише в цьому браузері
        </div>
        <p className="text-text-2">
          ПОМРЕЖ не синхронізує дані з хмарою. Очищення даних сайту, приватний режим або видалення профілю браузера знищать усі матеріали. Регулярно створюйте резервні копії та зберігайте їх окремо (наприклад, на власному диску).
        </p>
      </div>

      <Section title="Резервні копії">
        <p className="mb-3 text-[13px] text-text-2">Останню копію створено: {lastBackup ? fmtDateTime(lastBackup) : 'ще жодного разу'}. Файли й зображення входять до копії. Код сполучення з локальним мостом ШІ до копії не включається.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={Download} disabled={busy} onClick={() => void doBackup('full')}>
            Повна копія застосунку
          </Button>
          <Button icon={Download} disabled={busy || !production} onClick={() => void doBackup('production')}>
            Експорт постановки «{production?.title}»
          </Button>
        </div>
      </Section>

      <Section title="Відновлення">
        <p className="mb-3 text-[13px] text-text-2">Файл спершу перевіряється (формат, версія, цілісність посилань). Нічого не змінюється, доки ви не підтвердите відновлення.</p>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3.5 py-2 text-[13.5px] hover:bg-surface-2">
          <Upload size={15} /> Обрати файл копії…
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            aria-label="Файл резервної копії"
            data-testid="restore-input"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setCheck(validateBackup(await f.text()));
            }}
          />
        </label>
      </Section>

      <Section title="Сховище браузера">
        {storage ? (
          <>
            <div className="mb-2 flex items-center gap-2 text-[13px]">
              <HardDrive size={15} className="text-text-3" />
              Використано {fmtBytes(storage.usage)} з доступних {fmtBytes(storage.quota)} (оцінка браузера)
            </div>
            <Progress value={storage.quota ? storage.usage / storage.quota : 0} label="Використання сховища" />
            <div className="mt-3 flex items-center gap-2 text-[13px]">
              <ShieldCheck size={15} className={storage.persisted ? 'text-success' : 'text-text-3'} />
              {storage.persisted ? 'Браузер позначив сховище як постійне: він не очищатиме його автоматично.' : 'Сховище не позначене як постійне: за браком місця браузер може його очистити.'}
              {!storage.persisted && (
                <Button
                  size="sm"
                  onClick={async () => {
                    const ok = await navigator.storage?.persist?.();
                    toast(ok ? 'Браузер дозволив постійне зберігання' : 'Браузер відхилив запит (це вирішує браузер, а не ПОМРЕЖ)', ok ? 'success' : 'info');
                    setStorage(await estimateStorage());
                  }}
                >
                  Попросити постійне зберігання
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="text-[13px] text-text-3">Браузер не надає оцінки сховища.</p>
        )}
      </Section>

      <Modal
        open={!!check}
        onClose={() => setCheck(null)}
        title="Перевірка резервної копії"
        footer={
          check?.ok && check.backup ? (
            <>
              <Button onClick={() => setCheck(null)}>Скасувати</Button>
              {check.backup.kind === 'production' || check.backup.kind === 'full' ? (
                <Button
                  disabled={busy}
                  onClick={async () => {
                    if (!(await confirmAction('Імпортувати постановки?', 'Постановки з файлу буде додано; постановки з тими самими ідентифікаторами буде замінено версією з файлу. Інші постановки не зміняться.', { confirmLabel: 'Імпортувати', danger: false }))) return;
                    setBusy(true);
                    await restoreBackup(check.backup!, 'merge');
                    setBusy(false);
                    setActive(check.backup!.productions[0]!.id);
                    setCheck(null);
                    toast('Постановки імпортовано', 'success');
                  }}
                >
                  Додати / оновити постановки
                </Button>
              ) : null}
              {check.backup.kind === 'full' && (
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    if (!(await confirmAction('Замінити ВСІ дані?', 'Усі поточні дані в цьому браузері буде видалено й замінено вмістом копії. Рекомендуємо спершу зробити копію поточного стану.', { confirmLabel: 'Замінити все' }))) return;
                    setBusy(true);
                    await restoreBackup(check.backup!, 'replace-all');
                    setBusy(false);
                    setActive(check.backup!.productions[0]!.id);
                    setCheck(null);
                    toast('Дані відновлено з копії', 'success');
                  }}
                >
                  Замінити всі дані
                </Button>
              )}
            </>
          ) : (
            <Button onClick={() => setCheck(null)}>Закрити</Button>
          )
        }
      >
        {check?.ok ? (
          <div className="space-y-1 text-[13.5px]">
            <p className="text-success">Файл коректний.</p>
            <p>Тип: {check.backup?.kind === 'full' ? 'повна копія застосунку' : 'експорт постановки'}</p>
            <p>Створено: {fmtDateTime(check.backup?.exportedAt)}</p>
            <p>Постановки: {check.summary?.productions.join(', ')}</p>
            <p>
              Записів: {check.summary?.records}, файлів: {check.summary?.assets}
            </p>
          </div>
        ) : (
          <div className="text-[13.5px]">
            <p className="mb-2 text-danger">Файл не пройшов перевірку. Відновлення неможливе.</p>
            <ul className="list-disc space-y-0.5 pl-5 text-text-2">
              {check?.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </div>
  );
}
