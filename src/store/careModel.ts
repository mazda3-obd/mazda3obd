/**
 * «Уход»: модель данных и расчёты без React — расходы, расходники с запчастями, страховые полисы.
 * Всё здесь — чистые функции, их проверяют юнит-тесты.
 */

// ───────────── Типы ─────────────

export type Category = 'fuel' | 'service' | 'wash' | 'repair' | 'parking' | 'insurance' | 'other';
export type OdometerSource = 'obd' | 'manual' | 'trips';

export interface Part {
  /** «Масло», «Фильтр»… — метка на карточке позиции. */
  kind?: string;
  name: string;
  brand?: string;
  /** Вязкость, допуск: «0W-20». */
  spec?: string;
  partNumber?: string;
  qty?: number;
  unit?: 'шт' | 'л';
  /** ₴ за позицию. */
  price?: number;
}

export type ExpensePart = Part & { fromItemId?: string };

export interface InsurancePolicy {
  id: string;
  /** 'ОСЦПВ' | 'КАСКО' | свой тип. */
  type: string;
  insurer?: string;
  number?: string;
  /** YYYY-MM-DD */
  startDate: string;
  endDate: string;
  price?: number;
  /** За сколько дней до окончания напомнить. */
  remindDays: number[];
  /** Запись «Страховка» с ценой этого срока: цена полиса всегда учтена в расходах. */
  expenseId?: string;
}

export interface Expense {
  id: string;
  category: Category;
  /** YYYY-MM-DD */
  date: string;
  odometerKm?: number;
  odometerSource: 'obd' | 'manual';
  amount: number;
  /** Название товара или услуги — для «Другого». */
  title?: string;
  note?: string;
  /** 'idb:<id>' — фото в IndexedDB браузера. */
  receiptPhotoUri?: string;
  // топливо
  liters?: number;
  pricePerLiter?: number;
  fuelType?: string;
  fullTank?: boolean;
  // ТО и ремонт
  parts?: ExpensePart[];
  labor?: number;
  place?: string;
  replacedItemIds?: string[];
  // страховка
  policy?: InsurancePolicy;
  /** Перенесено из старой истории замен (до обновления 4). */
  migrated?: boolean;
  createdAt?: number;
}

/** Запись старой истории замен (v1) — хранится как есть, чтобы перенос был без потерь. */
export interface LegacyServiceRecord {
  id: string;
  date: string | null;
  km: number;
  specification: string;
  note?: string;
}

export interface MaintenanceItem {
  id: string;
  name: string;
  /** Короткое имя для чипов и списков: «Масло + фильтр». */
  shortName?: string;
  description?: string;
  /** «Что использую» — подставляется в запчасти при «Заменил». */
  products: Part[];
  /** Подсказка, если products пуст. */
  productsHint?: string;
  intervalKm?: number;
  intervalMonths?: number;
  lastDoneKm?: number;
  lastDoneDate?: string;
  lastCost?: number;
  note?: string;
  legacyHistory?: LegacyServiceRecord[];
}

// ───────────── Категории и статусы (раздел 2) ─────────────

export const CATEGORIES: Category[] = ['fuel', 'service', 'wash', 'repair', 'parking', 'insurance', 'other'];

export const CATEGORY: Record<Category, { name: string; legend: string; chip: string; color: string }> = {
  fuel: { name: 'Топливо', legend: 'Топливо', chip: 'Топливо', color: '#8BE36F' },
  service: { name: 'ТО', legend: 'ТО и запчасти', chip: 'ТО', color: '#FF6B7A' },
  wash: { name: 'Мойка', legend: 'Мойка', chip: 'Мойка', color: '#5AB0FF' },
  repair: { name: 'Ремонт', legend: 'Ремонт', chip: 'Ремонт', color: '#F5A524' },
  parking: { name: 'Парковка', legend: 'Парковка', chip: 'Парковка', color: '#A78BFA' },
  insurance: { name: 'Страховка', legend: 'Страховка', chip: 'Страховка', color: '#C9C9CF' },
  other: { name: 'Другое', legend: 'Другое', chip: 'Прочее', color: '#8E8E96' },
};

export type Status = 'ok' | 'soon' | 'overdue' | 'unknown';

export const STATUS_COLOR: Record<Status, { bar: string; text: string }> = {
  ok: { bar: '#8BE36F', text: '#8E8E96' },
  soon: { bar: '#F5A524', text: '#F5C46B' },
  overdue: { bar: '#FF4D5E', text: '#FF4D5E' },
  unknown: { bar: '#5E5E66', text: '#5E5E66' },
};

// ───────────── Даты ─────────────

const DAY = 86_400_000;

export function parseIsoDate(d: string | null | undefined): Date | null {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const date = new Date(+m[1], +m[2] - 1, +m[3]);
  return date.getMonth() === +m[2] - 1 ? date : null;
}

export const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const todayIso = (now = Date.now()) => toIsoDate(new Date(now));

export function addMonths(iso: string, months: number): string | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  // 31 января + 1 мес. → 28/29 февраля, а не 3 марта.
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toIsoDate(d);
}

/** Целых календарных дней от a до b (по местным датам). */
export function daysBetween(a: string | Date, b: string | Date): number {
  const da = typeof a === 'string' ? parseIsoDate(a) : new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const db = typeof b === 'string' ? parseIsoDate(b) : new Date(b.getFullYear(), b.getMonth(), b.getDate());
  if (!da || !db) return NaN;
  return Math.round((db.getTime() - da.getTime()) / DAY);
}

/** 'YYYY-MM' */
export const monthKey = (iso: string) => iso.slice(0, 7);

// ───────────── Расходники по умолчанию (раздел 3) ─────────────

export const ENGINE_SERVICE_NAME = 'Масло, масляный и воздушный фильтры';

export const DEFAULT_ITEMS: MaintenanceItem[] = [
  {
    // Масло, масляный и воздушный фильтры меняются вместе — один расходник.
    id: 'engine-oil',
    name: ENGINE_SERVICE_NAME,
    shortName: 'Масло + фильтры',
    intervalKm: 7_500,
    intervalMonths: 12,
    products: [
      { kind: 'Масло', name: 'Mazda Original Oil Supra-X', spec: '0W-20', qty: 4.8, unit: 'л' },
      { kind: 'Фильтр', name: 'Масляный фильтр', brand: 'Mazda, оригинал', qty: 1, unit: 'шт' },
      { kind: 'Фильтр', name: 'Воздушный фильтр Skyactiv-G 2.5', qty: 1, unit: 'шт' },
    ],
  },
  {
    id: 'cabin-filter',
    name: 'Салонный фильтр',
    intervalKm: 15_000,
    intervalMonths: 12,
    products: [{ kind: 'Фильтр', name: 'Угольный фильтр салона', qty: 1, unit: 'шт' }],
  },
  {
    id: 'atf',
    name: 'Масло АКПП',
    intervalKm: 50_000,
    products: [{ kind: 'Масло', name: 'Mazda ATF FZ', spec: 'Skyactiv-Drive' }],
  },
  {
    id: 'awd-oil',
    name: 'Масло раздатки и заднего редуктора AWD',
    shortName: 'Масло AWD',
    intervalKm: 45_000,
    products: [],
    productsHint: 'Укажите, какое масло используете',
  },
  {
    id: 'spark-plugs',
    name: 'Свечи зажигания',
    shortName: 'Свечи',
    intervalKm: 60_000,
    products: [{ kind: 'Свечи', name: 'Иридиевые свечи', qty: 4, unit: 'шт' }],
  },
];

/** Пресеты, какими они были до обновления 5 (масло и воздушный фильтр отдельно) — для переноса данных v1. */
const V1_PRESETS: MaintenanceItem[] = [
  {
    id: 'engine-oil',
    name: 'Масло двигателя + фильтр',
    shortName: 'Масло + фильтр',
    intervalKm: 7_500,
    intervalMonths: 12,
    products: [
      { kind: 'Масло', name: 'Mazda Original Oil Supra-X', spec: '0W-20', qty: 4.8, unit: 'л' },
      { kind: 'Фильтр', name: 'Масляный фильтр', brand: 'Mazda, оригинал', qty: 1, unit: 'шт' },
    ],
  },
  { id: 'air-filter', name: 'Воздушный фильтр', intervalKm: 15_000, intervalMonths: 24, products: [{ kind: 'Фильтр', name: 'Воздушный фильтр Skyactiv-G 2.5', qty: 1, unit: 'шт' }] },
];

/** Описания расходников по умолчанию в старой вкладке — для них берётся разложенный по полям список. */
const V1_PRESET_SPEC: Record<string, string> = {
  'engine-oil': 'Mazda Original Oil Supra-X 0W-20, 4.8 л + масляный фильтр',
  'air-filter': 'Фильтр двигателя Skyactiv-G 2.5',
  'cabin-filter': 'Угольный фильтр салона',
  atf: 'Mazda ATF FZ (Skyactiv-Drive)',
  'awd-oil': 'Трансмиссионное масло — по сервисной книжке',
  'spark-plugs': 'Иридиевые, 4 шт.',
};

export const itemLabel = (it: Pick<MaintenanceItem, 'name' | 'shortName'>) => it.shortName || it.name;

// ───────────── Запчасти: подписи и суммы ─────────────

const trimNum = (v: number) => String(Math.round(v * 100) / 100);

/** «Mazda Original Oil Supra-X 0W-20 · 4.8 л» — вторая строка позиции. */
export function partDetails(p: Part): string {
  const qty = p.qty ? `${trimNum(p.qty)} ${p.unit ?? 'шт'}` : '';
  return [p.brand, [p.spec, p.partNumber].filter(Boolean).join(' '), qty].filter(Boolean).join(' · ');
}

/** «Mazda Original Oil Supra-X 0W-20, 4.8 л» — одной строкой для карточки расходника. */
export function partInline(p: Part): string {
  const head = [p.name, p.spec].filter(Boolean).join(' ');
  return p.unit === 'л' && p.qty ? `${head}, ${trimNum(p.qty)} л` : p.qty && p.qty > 1 ? `${head}, ${trimNum(p.qty)} шт` : head;
}

export const productsInline = (ps: Part[]) => ps.map(partInline).filter(Boolean).join(' + ');

export const partsSum = (ps: Part[] | undefined) => (ps ?? []).reduce((s, p) => s + (Number.isFinite(p.price) ? (p.price as number) : 0), 0);

/** Сумма ТО/ремонта: запчасти + работа. */
export const serviceAmount = (e: Pick<Expense, 'parts' | 'labor'>) => partsSum(e.parts) + (Number.isFinite(e.labor) ? (e.labor as number) : 0);

export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Сумма заправки: литры × цена. */
export const fuelAmount = (liters?: number, price?: number) =>
  liters !== undefined && price !== undefined && liters > 0 && price > 0 ? round2(liters * price) : 0;

// ───────────── Расходник: «через N км» (раздел 4) ─────────────

export interface ItemStatus {
  status: Status;
  /** Осталось км; отрицательное — перепробег. */
  remainingKm: number | null;
  /** Осталось дней по сроку. */
  remainingDays: number | null;
  /** Что наступит раньше. */
  by: 'km' | 'time' | null;
  /** Доля израсходованного интервала 0…1+ (для полосы). */
  used: number;
  /** Срок по времени, YYYY-MM-DD. */
  dueDate: string | null;
}

/** Статус: > 20 % интервала — норма, ≤ 20 % — скоро, < 0 — просрочено. */
export const SOON_SHARE = 0.2;

export function itemStatus(it: MaintenanceItem, currentKm: number | null, now = Date.now()): ItemStatus {
  let kmShare: number | null = null;
  let remainingKm: number | null = null;
  if (it.lastDoneKm !== undefined && it.intervalKm && currentKm !== null) {
    remainingKm = it.lastDoneKm + it.intervalKm - currentKm;
    kmShare = remainingKm / it.intervalKm;
  }
  let timeShare: number | null = null;
  let remainingDays: number | null = null;
  let dueDate: string | null = null;
  if (it.lastDoneDate && it.intervalMonths) {
    dueDate = addMonths(it.lastDoneDate, it.intervalMonths);
    const total = dueDate ? daysBetween(it.lastDoneDate, dueDate) : NaN;
    if (dueDate && total > 0) {
      remainingDays = daysBetween(new Date(now), dueDate);
      timeShare = remainingDays / total;
    }
  }
  if (kmShare === null && timeShare === null) {
    return { status: 'unknown', remainingKm, remainingDays, by: null, used: 0, dueDate };
  }
  const by: 'km' | 'time' = timeShare !== null && (kmShare === null || timeShare < kmShare) ? 'time' : 'km';
  const share = by === 'km' ? (kmShare as number) : (timeShare as number);
  const status: Status = share < 0 ? 'overdue' : share <= SOON_SHARE ? 'soon' : 'ok';
  return { status, remainingKm, remainingDays, by, used: Math.max(0, 1 - share), dueDate };
}

// ───────────── Страховка (раздел 4) ─────────────

export interface PolicyStatus {
  status: Status;
  daysLeft: number;
  /** Прошедшая доля срока 0…1. */
  elapsed: number;
}

export function policyStatus(p: InsurancePolicy, now = Date.now()): PolicyStatus {
  const daysLeft = daysBetween(new Date(now), p.endDate);
  const total = daysBetween(p.startDate, p.endDate);
  const gone = daysBetween(p.startDate, new Date(now));
  const elapsed = total > 0 ? Math.min(1, Math.max(0, gone / total)) : 1;
  const status: Status = !Number.isFinite(daysLeft) ? 'unknown' : daysLeft <= 7 ? 'overdue' : daysLeft <= 30 ? 'soon' : 'ok';
  return { status, daysLeft, elapsed };
}

export const POLICY_TYPES = ['ОСЦПВ', 'КАСКО', 'Зелёная карта'];
export const policyTitle = (type: string) => (type === 'ОСЦПВ' ? 'Автоцивилка (ОСЦПВ)' : type || 'Полис');
export const DEFAULT_REMIND_DAYS = [30, 7, 1];

/** «за 30, 7 и 1 день» */
export function remindText(days: number[]): string {
  const ds = [...days].sort((a, b) => b - a);
  if (!ds.length) return 'Напоминания выключены';
  const last = ds[ds.length - 1];
  const word = last % 10 === 1 && last % 100 !== 11 ? 'день' : [2, 3, 4].includes(last % 10) && ![12, 13, 14].includes(last % 100) ? 'дня' : 'дней';
  const list = ds.length === 1 ? `${last}` : `${ds.slice(0, -1).join(', ')} и ${last}`;
  return `Напомню за ${list} ${word}`;
}

/** Полисы, ближайший к окончанию — первым. */
export const sortPolicies = (ps: InsurancePolicy[]) => [...ps].sort((a, b) => a.endDate.localeCompare(b.endDate));

// ───────────── Итоги (раздел 4) ─────────────

export function sortExpenses(es: Expense[]): Expense[] {
  return [...es].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export interface CategorySum {
  category: Category;
  sum: number;
}

/** Сумма за период и разбивка по категориям (по убыванию). */
export function periodTotals(es: Expense[]): { total: number; byCategory: CategorySum[] } {
  const map = new Map<Category, number>();
  for (const e of es) map.set(e.category, (map.get(e.category) ?? 0) + (Number.isFinite(e.amount) ? e.amount : 0));
  const byCategory = [...map.entries()]
    .filter(([, sum]) => sum > 0)
    .map(([category, sum]) => ({ category, sum }))
    .sort((a, b) => b.sum - a.sum);
  return { total: byCategory.reduce((s, c) => s + c.sum, 0), byCategory };
}

export const expensesOfMonth = (es: Expense[], ym: string) => es.filter((e) => monthKey(e.date) === ym);

/** ₴/км за месяц: сумма ÷ (макс. − мин. пробег записей месяца). Нет пробега — null. */
export function costPerKm(monthExpenses: Expense[]): { perKm: number; km: number } | null {
  const kms = monthExpenses.map((e) => e.odometerKm).filter((k): k is number => k !== undefined && Number.isFinite(k));
  if (kms.length < 2) return null;
  const km = Math.max(...kms) - Math.min(...kms);
  if (km <= 0) return null;
  const total = monthExpenses.reduce((s, e) => s + e.amount, 0);
  return { perKm: total / km, km };
}

/**
 * Средний расход между заправками «полный бак»: литры всех заправок после предыдущего полного бака
 * (включая этот) ÷ пробег между полными. Ключ — id заправки.
 */
export function fuelEconomy(es: Expense[]): Map<string, number> {
  const fuel = es
    .filter((e) => e.category === 'fuel' && e.liters && e.odometerKm !== undefined)
    .sort((a, b) => (a.odometerKm as number) - (b.odometerKm as number) || a.date.localeCompare(b.date));
  const out = new Map<string, number>();
  let lastFull: Expense | null = null;
  let liters = 0;
  for (const e of fuel) {
    if (lastFull) liters += e.liters as number;
    if (e.fullTank) {
      if (lastFull) {
        const km = (e.odometerKm as number) - (lastFull.odometerKm as number);
        if (km > 0) out.set(e.id, (liters / km) * 100);
      }
      lastFull = e;
      liters = 0;
    }
  }
  return out;
}

/** Средний пробег в сутки по записям с пробегом (нужно ≥ 7 дней истории). */
export function kmPerDay(es: Expense[]): number | null {
  const pts = es.filter((e) => e.odometerKm !== undefined).map((e) => ({ d: parseIsoDate(e.date)?.getTime() ?? NaN, km: e.odometerKm as number }));
  const ok = pts.filter((p) => Number.isFinite(p.d));
  if (ok.length < 2) return null;
  ok.sort((a, b) => a.d - b.d);
  const days = (ok[ok.length - 1].d - ok[0].d) / DAY;
  const km = ok[ok.length - 1].km - ok[0].km;
  return days >= 7 && km > 0 ? km / days : null;
}

// ───────────── Подписи записей ─────────────

const fmt1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const fmt2 = (v: number) => v.toFixed(2);

export function expenseTitle(e: Expense, items: MaintenanceItem[]): string {
  switch (e.category) {
    case 'fuel':
      return 'Заправка';
    case 'service': {
      const names = (e.replacedItemIds ?? []).map((id) => items.find((i) => i.id === id)).filter(Boolean).map((i) => itemLabel(i as MaintenanceItem));
      return names.length ? names.join(', ') : 'ТО';
    }
    case 'insurance':
      return e.policy ? policyTitle(e.policy.type) : 'Страховка';
    default:
      return e.title || CATEGORY[e.category].name;
  }
}

export function expenseDetails(e: Expense, economy?: Map<string, number>): string {
  const bits: string[] = [];
  switch (e.category) {
    case 'fuel': {
      if (e.fuelType) bits.push(e.fuelType);
      if (e.liters && e.pricePerLiter) bits.push(`${fmt1(e.liters)} л × ${fmt2(e.pricePerLiter)} ₴`);
      else if (e.liters) bits.push(`${fmt1(e.liters)} л`);
      if (e.fullTank) bits.push('полный бак');
      const l100 = economy?.get(e.id);
      if (l100) bits.push(`${fmt1(l100)} л/100`);
      break;
    }
    case 'service':
    case 'repair': {
      const parts = (e.parts ?? []).map((p) => p.name).filter(Boolean);
      if (parts.length) bits.push(parts.join(', '));
      if (e.place) bits.push(e.place);
      else if (e.category === 'service' && parts.length) bits.push('ТО');
      break;
    }
    case 'insurance':
      if (e.policy) bits.push([e.policy.insurer, `до ${e.policy.endDate.split('-').reverse().join('.')}`].filter(Boolean).join(' · '));
      break;
  }
  if (e.note) bits.push(e.note);
  return bits.join(' · ');
}

// ───────────── CSV ─────────────

export function expensesToCsv(es: Expense[], items: MaintenanceItem[]): string {
  const n = (v: number | undefined, d: number) => (v === undefined || !Number.isFinite(v) ? '' : v.toFixed(d).replace('.', ','));
  const q = (s: string | undefined) => {
    const t = (s ?? '').replace(/\r?\n/g, ' ');
    return /[;"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const head = ['Дата', 'Категория', 'Запись', 'Сумма, грн', 'Пробег, км', 'Литры', 'Цена за литр, грн', 'Запчасти, грн', 'Работа, грн', 'Где', 'Заметка'];
  const rows = [...es]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .map((e) =>
      [
        e.date,
        CATEGORY[e.category].legend,
        q(expenseTitle(e, items)),
        n(e.amount, 2),
        n(e.odometerKm, 0),
        n(e.liters, 2),
        n(e.pricePerLiter, 2),
        e.parts?.length ? n(partsSum(e.parts), 2) : '',
        n(e.labor, 2),
        q(e.place),
        q(e.note),
      ].join(';'),
    );
  return [head.join(';'), ...rows].join('\r\n') + '\r\n';
}

// ───────────── Перенос старой вкладки «Уход» (раздел 7) ─────────────

export interface V1Item {
  id?: unknown;
  title?: unknown;
  specification?: unknown;
  lastServiceKm?: unknown;
  lastServiceDate?: unknown;
  lastNote?: unknown;
  intervalKm?: unknown;
  intervalMonths?: unknown;
  history?: unknown;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const dateOrNull = (v: unknown): string | null => (typeof v === 'string' && parseIsoDate(v) ? v : null);

/**
 * Старый расходник → новый: интервалы и последняя замена сохраняются, описание → products
 * (у стандартных — разложенный по полям список), заметка — в note. История замен остаётся
 * в legacyHistory как есть, а датированные замены становятся записями «ТО» в расходах.
 */
export function migrateV1Item(v: V1Item, i: number): { item: MaintenanceItem; expenses: Expense[] } | null {
  if (typeof v.title !== 'string' || !v.title.trim() || !isNum(v.intervalKm) || v.intervalKm <= 0) return null;
  const id = typeof v.id === 'string' && v.id ? v.id : `item${i}`;
  const spec = typeof v.specification === 'string' ? v.specification.trim() : '';
  const preset = V1_PRESETS.find((d) => d.id === id) ?? DEFAULT_ITEMS.find((d) => d.id === id);
  const products: Part[] = preset && spec === V1_PRESET_SPEC[id] ? preset.products.map((p) => ({ ...p })) : spec ? [{ name: spec }] : [];
  const history: LegacyServiceRecord[] = Array.isArray(v.history)
    ? v.history
        .filter((h): h is Record<string, unknown> => isObj(h) && isNum(h.km))
        .map((h, j) => ({
          id: typeof h.id === 'string' ? h.id : `h${i}-${j}`,
          date: dateOrNull(h.date),
          km: h.km as number,
          specification: typeof h.specification === 'string' ? h.specification : '',
          note: typeof h.note === 'string' && h.note ? h.note : undefined,
        }))
    : [];
  const item: MaintenanceItem = {
    id,
    name: v.title.trim(),
    shortName: preset && preset.name === v.title.trim() ? preset.shortName : undefined,
    description: spec || undefined,
    products,
    productsHint: products.length ? undefined : preset?.productsHint,
    intervalKm: v.intervalKm,
    intervalMonths: isNum(v.intervalMonths) && v.intervalMonths > 0 ? v.intervalMonths : undefined,
    lastDoneKm: isNum(v.lastServiceKm) ? v.lastServiceKm : undefined,
    lastDoneDate: dateOrNull(v.lastServiceDate) ?? undefined,
    note: typeof v.lastNote === 'string' && v.lastNote ? v.lastNote : undefined,
    legacyHistory: history.length ? history : undefined,
  };
  const records: { date: string | null; km: number; spec: string; note?: string; key: string }[] = [
    ...(item.lastDoneKm !== undefined ? [{ date: item.lastDoneDate ?? null, km: item.lastDoneKm, spec, note: item.note, key: 'last' }] : []),
    ...history.map((h) => ({ date: h.date, km: h.km, spec: h.specification, note: h.note, key: h.id })),
  ];
  const expenses: Expense[] = records
    .filter((r): r is typeof r & { date: string } => r.date !== null)
    .map((r) => ({
      id: `v1-${id}-${r.key}`,
      category: 'service' as const,
      date: r.date,
      odometerKm: r.km,
      odometerSource: 'manual' as const,
      amount: 0,
      note: r.note,
      parts: r.spec ? [{ name: r.spec, fromItemId: id }] : [],
      replacedItemIds: [id],
      migrated: true,
      createdAt: 0,
    }));
  return { item, expenses };
}

export function migrateV1Items(items: unknown): { items: MaintenanceItem[]; expenses: Expense[] } {
  const out = { items: [] as MaintenanceItem[], expenses: [] as Expense[] };
  if (!Array.isArray(items)) return out;
  items.forEach((v, i) => {
    const r = isObj(v) ? migrateV1Item(v as V1Item, i) : null;
    if (!r) return;
    out.items.push(r.item);
    out.expenses.push(...r.expenses);
  });
  return out;
}

// ───────────── Масло + фильтры одним расходником (обновление 5) ─────────────

/**
 * Масло двигателя с масляным фильтром и воздушный фильтр меняются вместе — один расходник «engine-oil».
 * Запчасти воздушного фильтра переходят к нему, записи расходов ссылаются на него же.
 * Интервал и последняя замена — масла (если у масла их нет — фильтра).
 */
export function mergeEngineService(items: MaintenanceItem[], expenses: Expense[]): { items: MaintenanceItem[]; expenses: Expense[] } {
  const oil = items.find((i) => i.id === 'engine-oil');
  const air = items.find((i) => i.id === 'air-filter');
  if (!oil || !air) return { items, expenses };
  const names = new Set(oil.products.map((p) => p.name.toLowerCase()));
  const merged: MaintenanceItem = {
    ...oil,
    name: oil.name === 'Масло двигателя + фильтр' ? ENGINE_SERVICE_NAME : oil.name,
    shortName: oil.name === 'Масло двигателя + фильтр' ? 'Масло + фильтры' : oil.shortName,
    products: [...oil.products, ...air.products.filter((p) => !names.has(p.name.toLowerCase())).map((p) => ({ ...p, kind: p.kind ?? 'Фильтр' }))],
    intervalKm: oil.intervalKm ?? air.intervalKm,
    intervalMonths: oil.intervalMonths ?? air.intervalMonths,
    lastDoneKm: oil.lastDoneKm ?? air.lastDoneKm,
    lastDoneDate: oil.lastDoneDate ?? air.lastDoneDate,
    lastCost: oil.lastCost ?? air.lastCost,
    note: [oil.note, air.note].filter(Boolean).join(' · ') || undefined,
    legacyHistory: oil.legacyHistory || air.legacyHistory ? [...(oil.legacyHistory ?? []), ...(air.legacyHistory ?? [])] : undefined,
  };
  return {
    items: items.filter((i) => i.id !== 'air-filter').map((i) => (i.id === 'engine-oil' ? merged : i)),
    expenses: expenses.map((e) =>
      e.replacedItemIds?.includes('air-filter') || e.parts?.some((p) => p.fromItemId === 'air-filter')
        ? {
            ...e,
            replacedItemIds: e.replacedItemIds ? [...new Set(e.replacedItemIds.map((id) => (id === 'air-filter' ? 'engine-oil' : id)))] : undefined,
            parts: e.parts?.map((p) => (p.fromItemId === 'air-filter' ? { ...p, fromItemId: 'engine-oil' } : p)),
          }
        : e,
    ),
  };
}

// ───────────── Цены расходника → записи расходов ─────────────

const hasPrice = (p: Part) => Number.isFinite(p.price) && (p.price as number) > 0;

/**
 * Что сделать с расходами после правки расходника:
 * - «Последняя замена» новее всех его записей → новая запись ТО с его запчастями и ценами;
 * - иначе в его последней записи пустые цены берутся из «что использую»
 *   (у записи без единой цены — весь список, иначе по совпадению названия).
 * Цены, уже указанные в записях, не меняются.
 */
export function itemExpenseChange(
  it: MaintenanceItem,
  expenses: Expense[],
): { add: Omit<Expense, 'id' | 'createdAt'> } | { update: Expense } | null {
  const mine = expenses
    .filter((e) => e.replacedItemIds?.includes(it.id))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.odometerKm ?? 0) - (a.odometerKm ?? 0));
  const latest = mine[0];
  const products = it.products.map((p) => ({ ...p, fromItemId: it.id }));
  if (it.lastDoneDate && (!latest || latest.date < it.lastDoneDate)) {
    return {
      add: {
        category: 'service',
        date: it.lastDoneDate,
        odometerKm: it.lastDoneKm,
        odometerSource: 'manual',
        amount: round2(partsSum(products)),
        parts: products,
        replacedItemIds: [it.id],
      },
    };
  }
  if (!latest || !it.products.some(hasPrice)) return null;
  const own = (latest.parts ?? []).filter((p) => p.fromItemId === it.id || (latest.replacedItemIds?.length ?? 0) <= 1);
  let parts: ExpensePart[];
  if (!own.some(hasPrice)) {
    parts = [...(latest.parts ?? []).filter((p) => !own.includes(p)), ...products];
  } else {
    const byName = new Map(it.products.filter(hasPrice).map((p) => [p.name.toLowerCase(), p.price as number]));
    parts = (latest.parts ?? []).map((p) => (own.includes(p) && !hasPrice(p) && byName.has(p.name.toLowerCase()) ? { ...p, price: byName.get(p.name.toLowerCase()) } : p));
  }
  if (partsSum(parts) === partsSum(latest.parts)) return null;
  const next = { ...latest, parts };
  return { update: { ...next, amount: round2(serviceAmount(next)) } };
}

/** Полисы со своей ценой без записи в расходах — привязать к такой же записи или создать её (дата — начало срока). */
export function linkPolicyExpenses(policies: InsurancePolicy[], expenses: Expense[], today = todayIso()): { policies: InsurancePolicy[]; expenses: Expense[] } {
  let es = expenses;
  const ps = policies.map((p) => {
    if (p.expenseId && es.some((e) => e.id === p.expenseId)) return p;
    if (!(p.price && p.price > 0)) return { ...p, expenseId: undefined };
    const same = es.find((e) => e.category === 'insurance' && (e.policy?.id === p.id || (Math.abs(e.amount - (p.price as number)) < 0.01 && e.date >= shiftIso(p.startDate, -60) && e.date <= p.endDate)));
    if (same) return { ...p, expenseId: same.id };
    const id = `policy-${p.id}-${p.startDate}`;
    es = [
      {
        id,
        category: 'insurance',
        date: p.startDate <= today ? p.startDate : today,
        odometerSource: 'manual',
        amount: round2(p.price),
        note: [policyTitle(p.type), p.insurer].filter(Boolean).join(' · '),
        createdAt: Date.now(),
      },
      ...es,
    ];
    return { ...p, expenseId: id };
  });
  return { policies: ps, expenses: es };
}

function shiftIso(iso: string, days: number): string {
  const d = parseIsoDate(iso) ?? new Date();
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}
