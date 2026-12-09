import {
  BookOpenText,
  CalendarDays,
  Clapperboard,
  Drama,
  FolderOpen,
  GraduationCap,
  LayoutDashboard,
  Lightbulb,
  Map,
  NotebookPen,
  Palette,
  ScrollText,
  Settings,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface ModuleDef {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Short hint for the command palette and AI context. */
  hint: string;
}

export const MODULES: ModuleDef[] = [
  { id: 'dashboard', label: 'Огляд', icon: LayoutDashboard, hint: 'Стан постановки, найближчі події' },
  { id: 'roadmap', label: 'Дорожня карта', icon: Map, hint: 'Етапи роботи над виставою' },
  { id: 'script', label: 'Текст п’єси', icon: ScrollText, hint: 'Імпорт, версії, позначки' },
  { id: 'dramaturgy', label: 'Драматургія', icon: BookOpenText, hint: 'Драматургічний і подієвий аналіз' },
  { id: 'characters', label: 'Персонажі', icon: Users, hint: 'Профілі, актори, взаємини' },
  { id: 'concept', label: 'Концепція', icon: Lightbulb, hint: 'Режисерська концепція, мудборди' },
  { id: 'blocking', label: 'Мізансцени', icon: Drama, hint: 'Редактор мізансцен' },
  { id: 'scenography', label: 'Сценографія', icon: Palette, hint: 'Ескізи, декорації, костюми, реквізит' },
  { id: 'rehearsals', label: 'Репетиції', icon: CalendarDays, hint: 'Календар, відвідування, звіти' },
  { id: 'cues', label: 'Технічна партитура', icon: SlidersHorizontal, hint: 'Світло, звук, зміни; режим вистави' },
  { id: 'journal', label: 'Журнал і рішення', icon: NotebookPen, hint: 'Режисерський журнал, реєстр рішень' },
  { id: 'diploma', label: 'Диплом', icon: GraduationCap, hint: 'Структура, джерела, захист' },
  { id: 'materials', label: 'Матеріали', icon: FolderOpen, hint: 'Документи, посилання, файли' },
  { id: 'settings', label: 'Налаштування', icon: Settings, hint: 'Постановка, дані, ШІ, розробка' },
];

export const BRAND_ICON = Clapperboard;

export function moduleById(id: string): ModuleDef | undefined {
  return MODULES.find((m) => m.id === id);
}
