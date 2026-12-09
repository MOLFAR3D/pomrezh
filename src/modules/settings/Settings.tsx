import { useSearchParams } from 'react-router';
import { PageHeader, Tabs } from '../../ui/kit';
import { ProductionSettings } from './ProductionSettings';
import { DataSettings } from './DataSettings';
import { AiSettings } from './AiSettings';
import { DevChecklist } from './DevChecklist';
import { GeneralSettings } from './GeneralSettings';

type Tab = 'production' | 'data' | 'ai' | 'general' | 'dev';

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'production';
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader eyebrow="Налаштування" title="Налаштування" />
      <Tabs
        tabs={[
          ['production', 'Постановка'],
          ['data', 'Дані та резервні копії'],
          ['ai', 'Підключення ШІ'],
          ['general', 'Інтерфейс'],
          ['dev', 'Чек-лист розробки'],
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {tab === 'production' && <ProductionSettings />}
      {tab === 'data' && <DataSettings />}
      {tab === 'ai' && <AiSettings />}
      {tab === 'general' && <GeneralSettings />}
      {tab === 'dev' && <DevChecklist />}
    </div>
  );
}
