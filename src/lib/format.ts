const dateFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short' });
const dtFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const weekdayFmt = new Intl.DateTimeFormat('uk-UA', { weekday: 'short' });

function parse(d: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`) : new Date(d);
}

export const fmtDate = (d?: string) => (d ? dateFmt.format(parse(d)) : '—');
export const fmtShort = (d?: string) => (d ? shortFmt.format(parse(d)) : '—');
export const fmtDateTime = (d?: string) => (d ? dtFmt.format(parse(d)) : '—');
export const fmtWeekday = (d: string) => weekdayFmt.format(parse(d));

export function daysUntil(d: string): number {
  const t = parse(d).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((t - today.getTime()) / 86400000);
}

export function relDays(d: string): string {
  const n = daysUntil(d);
  if (n === 0) return 'сьогодні';
  if (n === 1) return 'завтра';
  if (n === -1) return 'вчора';
  if (n > 0) return `через ${n} ${plural(n, 'день', 'дні', 'днів')}`;
  return `${-n} ${plural(-n, 'день', 'дні', 'днів')} тому`;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} МБ`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} ГБ`;
}
