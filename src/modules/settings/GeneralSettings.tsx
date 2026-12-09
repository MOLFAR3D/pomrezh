import { useUi } from '../../app/store';
import { Section, Select } from '../../ui/kit';

const SHORTCUTS: [string, string][] = [
  ['Ctrl + K', 'Пошук і палітра команд'],
  ['Alt + 1…9', 'Перейти до модуля'],
  ['Ctrl + \\', 'Показати / сховати бічну панель'],
  ['Ctrl + J', 'Помічник «Помреж»'],
  ['Ctrl + Shift + F', 'Режим зосередження (Esc — вийти)'],
  ['Ctrl + Z / Ctrl + Y', 'Скасувати / повторити (текст, мізансцени, редактори)'],
  ['Пробіл', 'Режим вистави: сигнал виконано'],
  ['Стрілки, R, Delete', 'Мізансцени: зсув, поворот, видалення об’єкта'],
];

export function GeneralSettings() {
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  return (
    <div className="max-w-3xl">
      <Section title="Оформлення">
        <div className="w-64">
          <Select
            ariaLabel="Тема"
            value={theme}
            options={[
              ['dark', 'Темна (Theatre Noir)'],
              ['light', 'Світла'],
            ]}
            onChange={setTheme}
          />
        </div>
      </Section>
      <Section title="Клавіатурні скорочення">
        <table className="w-full text-[13.5px]">
          <tbody>
            {SHORTCUTS.map(([k, v]) => (
              <tr key={k} className="border-b border-border">
                <td className="w-48 py-1.5">
                  <kbd className="rounded border border-border bg-bg-2 px-1.5 py-0.5 text-[12px]">{k}</kbd>
                </td>
                <td className="py-1.5 text-text-2">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Приватність">
        <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-text-2">
          <li>Жодної аналітики чи телеметрії. Застосунок не надсилає даних на сервери.</li>
          <li>Усі матеріали зберігаються в IndexedDB цього браузера. Реєстрація не потрібна.</li>
          <li>Зовнішньому ШІ передається лише контекст, який ви явно дозволили, і лише коли ви надсилаєте запит.</li>
          <li>Шрифти вбудовано в застосунок — без запитів до сторонніх CDN.</li>
        </ul>
      </Section>
      <Section title="Про застосунок">
        <p className="text-[13.5px] text-text-2">ПОМРЕЖ {__APP_VERSION__} — особистий робочий простір театрального режисера. Локальне зберігання, робота без інтернету після першого завантаження.</p>
      </Section>
    </div>
  );
}
