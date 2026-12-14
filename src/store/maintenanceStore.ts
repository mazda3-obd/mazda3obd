import { create } from 'zustand';
import { createJSONStorage, persist, StateStorage } from 'zustand/middleware';

/**
 * Регламент ТО: текущий пробег автомобиля и карточки расходников с интервалами замены.
 *
 * Пробег берётся из OBD (PID 01A6). Если блок его не отдаёт — к последнему известному значению
 * прибавляется пробег каждой завершённой поездки из журнала; в любой момент его можно поправить вручную.
 */

// ───────────── Типы ─────────────

export type OdometerSource = 'obd' | 'manual' | 'trips';

/** Прошлая замена — запись истории ТО. */
export interface ServiceRecord {
  id: string;
  /** Дата замены, YYYY-MM-DD. */
  date: string | null;
  km: number;
  specification: string;
  note?: string;
}

export interface MaintenanceItem {
  id: string;
  title: string;
  specification: string;
  /** Пробег последней замены; null — ещё не указан. */
  lastServiceKm: number | null;
  /** Дата последней замены, YYYY-MM-DD. */
  lastServiceDate: string | null;
  lastNote?: string;
  intervalKm: number;
  intervalMonths?: number;
  /** Прошлые замены, новые сверху. */
  history: ServiceRecord[];
}

export type ItemDraft = Pick<MaintenanceItem, 'title' | 'specification' | 'intervalKm' | 'intervalMonths' | 'lastServiceKm' | 'lastServiceDate'>;

export interface ServiceInput {
  km: number;
  date: string | null;
  specification: string;
  note?: string;
}

// ───────────── Пресет Mazda 3 2.5 AWD ─────────────

const preset = (id: string, title: string, specification: string, intervalKm: number, intervalMonths?: number): MaintenanceItem => ({
  id,
  title,
  specification,
  lastServiceKm: null,
  lastServiceDate: null,
  intervalKm,
  intervalMonths,
  history: [],
});

export const MAZDA3_PRESET: MaintenanceItem[] = [
  preset('engine-oil', 'Масло двигателя + фильтр', 'Mazda Original Oil Supra-X 0W-20, 4.8 л + масляный фильтр', 7_500, 12),
  preset('air-filter', 'Воздушный фильтр', 'Фильтр двигателя Skyactiv-G 2.5', 15_000, 24),
  preset('cabin-filter', 'Салонный фильтр', 'Угольный фильтр салона', 15_000, 12),
  preset('atf', 'Масло АКПП', 'Mazda ATF FZ (Skyactiv-Drive)', 50_000),
  preset('awd-oil', 'Масло раздатки и заднего редуктора AWD', 'Трансмиссионное масло — по сервисной книжке', 45_000),
  preset('spark-plugs', 'Свечи зажигания', 'Иридиевые, 4 шт.', 60_000),
];

/** Пороги цвета полосы: до 75 % — зелёный, 75–90 % — янтарный, выше — красный. */
export const SERVICE_THRESHOLDS = { soon: 0.75, due: 0.9 };

const MAX_ODOMETER_KM = 2_000_000;

// ───────────── Расчёты ─────────────

export type ServiceLevel = 'ok' | 'soon' | 'due' | 'unknown';

export interface ServiceStatus {
  level: ServiceLevel;
  /** Доля израсходованного интервала (0…1+), большее из км и месяцев. */
  progress: number;
  nextKm: number | null;
  /** Осталось км; отрицательное — перепробег. */
  remainingKm: number | null;
  /** Срок по времени, YYYY-MM-DD. */
  dueDate: string | null;
  /** Срок по времени уже прошёл. */
  overdueByTime: boolean;
}

export function parseIsoDate(d: string | null | undefined): Date | null {
  const m = d?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

export const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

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

export function serviceStatus(item: MaintenanceItem, odometerKm: number | null, now = Date.now()): ServiceStatus {
  const nextKm = item.lastServiceKm !== null ? item.lastServiceKm + item.intervalKm : null;
  const remainingKm = nextKm !== null && odometerKm !== null ? nextKm - odometerKm : null;
  const kmPct =
    item.lastServiceKm !== null && odometerKm !== null && item.intervalKm > 0
      ? Math.max(0, (odometerKm - item.lastServiceKm) / item.intervalKm)
      : null;

  let dueDate: string | null = null;
  let timePct: number | null = null;
  if (item.intervalMonths && item.lastServiceDate) {
    dueDate = addMonths(item.lastServiceDate, item.intervalMonths);
    const from = parseIsoDate(item.lastServiceDate)!.getTime();
    const to = parseIsoDate(dueDate)!.getTime();
    if (to > from) timePct = Math.max(0, (now - from) / (to - from));
  }

  if (kmPct === null && timePct === null) {
    return { level: 'unknown', progress: 0, nextKm, remainingKm, dueDate, overdueByTime: false };
  }
  const progress = Math.max(kmPct ?? 0, timePct ?? 0);
  const level: ServiceLevel = progress > SERVICE_THRESHOLDS.due ? 'due' : progress >= SERVICE_THRESHOLDS.soon ? 'soon' : 'ok';
  return { level, progress, nextKm, remainingKm, dueDate, overdueByTime: (timePct ?? 0) >= 1 };
}

// ───────────── Стор ─────────────

const webStorage: StateStorage = {
  getItem: (k) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(k)),
  setItem: (k, v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
  },
  removeItem: (k) => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
  },
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const roundKm = (km: number) => Math.round(km * 10) / 10;
const validKm = (km: number) => Number.isFinite(km) && km >= 0 && km < MAX_ODOMETER_KM;

interface MaintenanceState {
  currentOdometerKm: number | null;
  odometerSource: OdometerSource | null;
  /** Когда пробег менялся последний раз (мс). */
  odometerUpdatedAt: number | null;
  /** Последнее чтение из OBD (мс) — поездки, во время которых OBD отвечал, второй раз не прибавляются. */
  lastObdAt: number | null;
  items: MaintenanceItem[];

  setObdOdometer(km: number, at: number): void;
  setManualOdometer(km: number): void;
  /** Резервный учёт: пробег завершённой поездки прибавляется к последнему известному значению. */
  addTripDistance(km: number, tripStart: number, tripEnd: number): void;

  addItem(draft: ItemDraft): void;
  updateItem(id: string, draft: ItemDraft): void;
  removeItem(id: string): void;
  /** «Заменил»: прошлая замена уходит в историю, отсчёт начинается заново. */
  markServiced(id: string, s: ServiceInput): void;
  restorePreset(): void;
}

export const useMaintenanceStore = create<MaintenanceState>()(
  persist(
    (set, get) => ({
      currentOdometerKm: null,
      odometerSource: null,
      odometerUpdatedAt: null,
      lastObdAt: null,
      items: MAZDA3_PRESET,

      setObdOdometer(km, at) {
        if (!validKm(km) || km === 0) return;
        set({ currentOdometerKm: roundKm(km), odometerSource: 'obd', odometerUpdatedAt: at, lastObdAt: at });
      },

      setManualOdometer(km) {
        if (!validKm(km)) return;
        set({ currentOdometerKm: roundKm(km), odometerSource: 'manual', odometerUpdatedAt: Date.now() });
      },

      addTripDistance(km, tripStart, tripEnd) {
        const { currentOdometerKm, lastObdAt, odometerUpdatedAt } = get();
        if (currentOdometerKm === null || !(km > 0)) return;
        // OBD отвечал во время поездки — его значение уже включает этот пробег.
        if (lastObdAt !== null && lastObdAt >= tripStart) return;
        // Пробег введён вручную уже после окончания поездки — она в нём учтена.
        if (odometerUpdatedAt !== null && odometerUpdatedAt >= tripEnd) return;
        set({ currentOdometerKm: roundKm(currentOdometerKm + km), odometerSource: 'trips', odometerUpdatedAt: tripEnd });
      },

      addItem(draft) {
        set({ items: [...get().items, { ...draft, id: newId(), history: [] }] });
      },

      updateItem(id, draft) {
        set({ items: get().items.map((it) => (it.id === id ? { ...it, ...draft } : it)) });
      },

      removeItem(id) {
        set({ items: get().items.filter((it) => it.id !== id) });
      },

      markServiced(id, s) {
        if (!validKm(s.km)) return;
        set({
          items: get().items.map((it) => {
            if (it.id !== id) return it;
            const prev: ServiceRecord[] =
              it.lastServiceKm !== null
                ? [{ id: newId(), date: it.lastServiceDate, km: it.lastServiceKm, specification: it.specification, note: it.lastNote }]
                : [];
            return {
              ...it,
              lastServiceKm: roundKm(s.km),
              lastServiceDate: s.date,
              specification: s.specification.trim() || it.specification,
              lastNote: s.note?.trim() || undefined,
              history: [...prev, ...it.history].slice(0, 50),
            };
          }),
        });
      },

      restorePreset() {
        const have = new Set(get().items.map((i) => i.id));
        set({ items: [...get().items, ...MAZDA3_PRESET.filter((p) => !have.has(p.id))] });
      },
    }),
    {
      name: 'mazda3obd.maintenance.v1',
      version: 1,
      storage: createJSONStorage(() => webStorage),
      partialize: (s) => ({
        currentOdometerKm: s.currentOdometerKm,
        odometerSource: s.odometerSource,
        odometerUpdatedAt: s.odometerUpdatedAt,
        lastObdAt: s.lastObdAt,
        items: s.items,
      }),
    },
  ),
);
