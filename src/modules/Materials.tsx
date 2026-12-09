import { useSearchParams } from 'react-router';
import { useProduction } from '../app/hooks';
import { PageHeader } from '../ui/kit';
import { Board } from '../ui/Board';

export default function Materials() {
  const { production } = useProduction();
  const [params] = useSearchParams();
  if (!production) return <div className="p-8 text-text-3">Завантаження…</div>;
  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Архів постановки"
        title="Матеріали"
        subtitle="Документи, файли, посилання й нотатки, що стосуються постановки. Файли зберігаються лише в цьому браузері й потрапляють до резервної копії."
      />
      <Board
        productionId={production.id}
        board="materials"
        defaultView="list"
        focusItem={params.get('item')}
        categories={['document', 'reference', 'sketch', 'sound', 'light', 'other']}
      />
    </div>
  );
}
