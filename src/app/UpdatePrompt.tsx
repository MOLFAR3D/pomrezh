import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '../ui/kit';

/** Offline readiness and update notice for the PWA service worker. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="no-print fixed bottom-4 right-4 z-50 max-w-sm rounded-lg border border-border bg-surface p-4 shadow-[var(--shadow)]" role="status">
      <p className="text-[13.5px]">
        {needRefresh ? 'Доступна нова версія ПОМРЕЖ.' : 'ПОМРЕЖ готовий до роботи без інтернету.'}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        {needRefresh && (
          <Button size="sm" variant="primary" onClick={() => void updateServiceWorker(true)}>
            Оновити
          </Button>
        )}
        <Button
          size="sm"
          onClick={() => {
            setNeedRefresh(false);
            setOfflineReady(false);
          }}
        >
          Закрити
        </Button>
      </div>
    </div>
  );
}
