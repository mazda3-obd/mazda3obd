/** Форматирование для журнала поездок. Разделитель дробной части — точка, как во всём приложении. */

const group = (intPart: string) => intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export function fmtNum(v: number | null | undefined, digits = 1, fallback = '—'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return fallback;
  const [i, f] = Math.abs(v).toFixed(digits).split('.');
  return (v < 0 ? '−' : '') + group(i) + (f ? '.' + f : '');
}

export const fmtUah = (v: number | null | undefined, digits = 2) => `${fmtNum(v, digits)} ₴`;

/** 3725 с → «1 ч 02 мин», 125 с → «2 мин 05 с». */
export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} ч ${String(m).padStart(2, '0')} мин`;
  return `${m} мин ${String(s % 60).padStart(2, '0')} с`;
}

/** Время работы двигателя: 754 с → «12:34», 3725 с → «1 ч 02 мин». */
export function fmtRuntime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} ч ${String(m).padStart(2, '0')} мин`;
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** «14 дек, 08:15–08:47». */
export function fmtTripDate(start: number, end: number): string {
  const a = new Date(start);
  return `${a.getDate()} ${MONTHS[a.getMonth()]}, ${hhmm(a)}–${hhmm(new Date(end))}`;
}

export const monthName = (d = new Date()) => MONTHS_NOM[d.getMonth()];

/** Локальная дата/время для CSV: 2026-12-14 08:15. */
export function isoLocal(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
