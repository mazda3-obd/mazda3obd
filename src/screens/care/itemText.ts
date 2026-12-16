/** Подписи статуса расходника: «через 1 250 км», «просрочено на 300 км», «≈ 3 недели». */
import { Expense, ItemStatus, kmPerDay, MaintenanceItem } from '../../store/careModel';
import { TripRecord } from '../../store/tripStore';
import { fmtInt, plural } from './CareUi';

export function remainText(st: ItemStatus): string {
  if (st.status === 'unknown' || st.by === null) return 'нет данных';
  if (st.by === 'km') {
    const r = st.remainingKm as number;
    return r < 0 ? `просрочено на ${fmtInt(-r)} км` : `через ${fmtInt(r)} км`;
  }
  const d = st.remainingDays as number;
  if (d < 0) return `просрочено на ${fmtInt(-d)} ${plural(-d, ['день', 'дня', 'дней'])}`;
  if (d >= 60) {
    const m = Math.round(d / 30.4);
    return `через ${m} мес`;
  }
  return `через ${d} ${plural(d, ['день', 'дня', 'дней'])}`;
}

/** «≈ 3 недели» — когда наступит замена при нынешнем темпе пробега. */
export function etaText(days: number): string {
  if (!Number.isFinite(days) || days < 0) return '';
  if (days < 1) return '≈ сегодня';
  if (days < 14) {
    const d = Math.round(days);
    return `≈ ${d} ${plural(d, ['день', 'дня', 'дней'])}`;
  }
  if (days < 60) {
    const w = Math.round(days / 7);
    return `≈ ${w} ${plural(w, ['неделя', 'недели', 'недель'])}`;
  }
  const m = Math.round(days / 30.4);
  return m >= 24 ? `≈ ${Math.round(m / 12)} ${plural(Math.round(m / 12), ['год', 'года', 'лет'])}` : `≈ ${m} мес`;
}

/** Средний пробег в сутки: по записям расходов, иначе по журналу поездок за 30 дней. */
export function dailyKm(expenses: Expense[], trips: TripRecord[], now = Date.now()): number | null {
  const byExpenses = kmPerDay(expenses);
  if (byExpenses) return byExpenses;
  const from = now - 30 * 86_400_000;
  const recent = trips.filter((t) => t.startTime >= from);
  if (!recent.length) return null;
  const span = (now - Math.min(...recent.map((t) => t.startTime))) / 86_400_000;
  const km = recent.reduce((s, t) => s + t.distanceKm, 0);
  return span >= 7 && km > 0 ? km / Math.max(span, 7) : null;
}

const GENITIVE: Record<string, string> = {
  'engine-oil': 'масла и фильтров',
  'air-filter': 'воздушного фильтра',
  'cabin-filter': 'салонного фильтра',
  atf: 'масла АКПП',
  'awd-oil': 'масла AWD',
  'spark-plugs': 'свечей',
};

/** «До замены масла» / «Просрочена замена масла». */
export function untilText(it: MaintenanceItem, overdue: boolean): string {
  const what = GENITIVE[it.id] ?? `«${it.shortName || it.name}»`;
  return overdue ? `Просрочена замена ${what}` : `До замены ${what}`;
}
