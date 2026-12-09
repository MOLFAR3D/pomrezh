import { useSearchParams } from 'react-router';
import { useProduction } from '../app/hooks';
import { PageHeader } from '../ui/kit';
import { Board } from '../ui/Board';

export default function Scenography() {
  const { production } = useProduction();
  const [params] = useSearchParams();
  if (!production) return <div className="p-8 text-text-3">Завантаження…</div>;
  return (
    <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Візуальне рішення"
        title="Сценографія"
        subtitle="Ескізи, референси простору, декорації, костюми, реквізит, грим, світло й звук. Відстежуйте статус підготовки та відповідальних."
      />
      <Board
        productionId={production.id}
        board="scenography"
        focusItem={params.get('item')}
        categories={['sketch', 'reference', 'set', 'costume', 'prop', 'makeup', 'light', 'sound', 'other']}
      />
    </div>
  );
}
