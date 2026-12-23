import { create } from 'zustand';
import { createJSONStorage, persist, StateStorage } from 'zustand/middleware';
import { isValidAtfTemp, rescaleLegacyAtf } from '../config/mazdaPids';

/**
 * Журнал поездок: автозапись по оборотам, интегрирование пробега и расхода,
 * стоимость в гривнах. Источник данных — снимки сервиса опроса (реальный адаптер или Demo).
 */

// ───────────── Типы ─────────────

export interface TripRecord {
  id: string;
  startTime: number;
  endTime: number;
  durationSec: number;
  distanceKm: number;
  fuelUsedLiters: number;
  avgConsumptionL100km: number | null;
  costUah: number;
  maxSpeedKmh: number;
  maxTransmissionTempC: number | null;
  maxAwdRearPercent: number | null;
}

export interface ActiveTrip {
  startTime: number;
  /** Последний момент интегрирования (шаг ~1 с). */
  lastIntegrateAt: number;
  /** Последний полученный снимок данных — для обнаружения обрыва связи. */
  lastDataAt: number;
  distanceKm: number;
  fuelUsedLiters: number;
  maxSpeedKmh: number;
  maxTransmissionTempC: number | null;
  maxAwdRearPercent: number | null;
  /** Последний известный одометр в поездке. */
  lastOdometerKm?: number;
  /** Поездка из демо-симулятора: показывается вживую, но в журнал не сохраняется. */
  demo?: boolean;
}

/** Один снимок телеметрии для журнала. */
export interface TripSample {
  t: number;
  rpm?: number;
  speedKmh?: number;
  fuelLh?: number;
  atfTempC?: number;
  awdRearPct?: number;
  /** Пробег по одометру (01A6) — чтобы досчитать путь за паузу опроса. */
  odometerKm?: number;
  /** Снимок из демо-симулятора. */
  demo?: boolean;
}

// ───────────── Пороги ─────────────

export const TRIP_RULES = {
  /** Поездка стартует, когда обороты выше этого значения… */
  startRpm: 400,
  /** …непрерывно столько миллисекунд. */
  startHoldMs: 3_000,
  /** Завершается, когда rpm === 0 непрерывно столько миллисекунд. */
  stopHoldMs: 10_000,
  /** Нет данных дольше этого (обрыв связи, выключили адаптер) — поездка закрывается. */
  noDataMs: 30_000,
  /** Шаг интегрирования. */
  integrateStepMs: 1_000,
  /** Больший разрыв между снимками не интегрируем (пауза на сканирование DTC и т.п.). */
  maxIntegrateGapMs: 5_000,
  /** Поездки короче — прогрев на месте, в журнал не попадают. */
  minDistanceKm: 0.1,
  defaultFuelPriceUah: 58.5,
  maxHistory: 1000,
};

// ───────────── Хранилище: localStorage браузера ─────────────

const webStorage: StateStorage = {
  getItem: (k) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(k)),
  setItem: (k, v) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
  },
  removeItem: (k) => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(k);
  },
};

// ───────────── Чистые функции (покрываются тестами без React) ─────────────

export const avgL100 = (fuelL: number, km: number): number | null => (km >= TRIP_RULES.minDistanceKm ? (fuelL / km) * 100 : null);

/** Пик температуры АКПП: заглушки и значения вне −40…+180 °C не учитываются. */
const atfOrNull = (v: number | null | undefined): number | null => (isValidAtfTemp(v) ? v : null);

const maxOpt = (a: number | null, b: number | undefined) => (b === undefined || !Number.isFinite(b) ? a : a === null ? b : Math.max(a, b));

export function toRecord(a: ActiveTrip, endTime: number, priceUah: number): TripRecord {
  return {
    id: `${a.startTime.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    startTime: a.startTime,
    endTime,
    durationSec: Math.max(0, Math.round((endTime - a.startTime) / 1000)),
    distanceKm: a.distanceKm,
    fuelUsedLiters: a.fuelUsedLiters,
    avgConsumptionL100km: avgL100(a.fuelUsedLiters, a.distanceKm),
    costUah: a.fuelUsedLiters * priceUah,
    maxSpeedKmh: a.maxSpeedKmh,
    maxTransmissionTempC: a.maxTransmissionTempC,
    maxAwdRearPercent: a.maxAwdRearPercent,
  };
}

export interface TripSummary {
  count: number;
  distanceKm: number;
  fuelLiters: number;
  costUah: number;
  avgL100: number | null;
}

export function summarize(records: TripRecord[], fromTs = 0): TripSummary {
  const list = records.filter((r) => r.startTime >= fromTs);
  const distanceKm = list.reduce((s, r) => s + r.distanceKm, 0);
  const fuelLiters = list.reduce((s, r) => s + r.fuelUsedLiters, 0);
  return {
    count: list.length,
    distanceKm,
    fuelLiters,
    costUah: list.reduce((s, r) => s + r.costUah, 0),
    avgL100: avgL100(fuelLiters, distanceKm),
  };
}

export const startOfMonth = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), 1).getTime();

// ───────────── Стор ─────────────

interface TripState {
  fuelPriceUah: number;
  history: TripRecord[];
  active: ActiveTrip | null;

  setFuelPrice(price: number): void;
  /** Новый снимок телеметрии (вызывается на каждом цикле опроса). */
  ingest(sample: TripSample): void;
  /** Проверка обрыва данных (вызывается таймером). */
  checkStale(now: number): void;
  /** Завершить поездку вручную или по правилу. Возвращает сохранённую запись, если она прошла фильтр. */
  finishTrip(endTime?: number): TripRecord | null;
  /** Опрос ставится на паузу (журнал датчиков, диагностика): поездка не закрывается за отсутствием данных. */
  suspend(): void;
  /** Опрос снова идёт: поездка продолжается, путь за паузу берётся по одометру. */
  resumeAfterSuspend(): void;
  clearHistory(): void;
}

/** Счётчики порогов держим вне состояния: они меняются на каждом снимке и не нужны UI. */
let rpmAboveSince: number | null = null;
let rpmZeroSince: number | null = null;
/** Опрос на паузе с этого момента / снова идёт с этого момента (см. suspend). */
let suspendedAt: number | null = null;
let resumedAt: number | null = null;

/** Только для тестов. */
export function __resetDetectors() {
  rpmAboveSince = null;
  rpmZeroSince = null;
  suspendedAt = null;
  resumedAt = null;
}

export const useTripStore = create<TripState>()(
  persist(
    (set, get) => ({
      fuelPriceUah: TRIP_RULES.defaultFuelPriceUah,
      history: [],
      active: null,

      setFuelPrice(price) {
        if (Number.isFinite(price) && price > 0 && price < 1000) set({ fuelPriceUah: Math.round(price * 100) / 100 });
      },

      ingest(sample) {
        const { active } = get();
        const s = isValidAtfTemp(sample.atfTempC) ? sample : { ...sample, atfTempC: undefined };

        // Первый снимок после паузы опроса (журнал датчиков, диагностика): поездка продолжается.
        // Скорость за паузу неизвестна — путь берётся по разнице одометра, если блок его отдаёт.
        if (active && resumedAt !== null && !!active.demo === !!s.demo && s.t - resumedAt < TRIP_RULES.noDataMs) {
          const odoGap =
            s.odometerKm !== undefined && active.lastOdometerKm !== undefined ? s.odometerKm - active.lastOdometerKm : undefined;
          set({
            active: {
              ...active,
              lastIntegrateAt: s.t,
              lastDataAt: s.t,
              distanceKm: active.distanceKm + (odoGap !== undefined && odoGap > 0 && odoGap < 300 ? odoGap : 0),
              lastOdometerKm: s.odometerKm ?? active.lastOdometerKm,
            },
          });
          resumedAt = null;
          return;
        }
        resumedAt = null;

        // Восстановление после перезапуска / долгого обрыва: закрываем «зависшую» поездку.
        // Смена источника (демо ↔ машина) тоже закрывает текущую: демо-поездка при этом отбрасывается.
        if (active && (s.t - active.lastDataAt > TRIP_RULES.noDataMs || !!active.demo !== !!s.demo)) {
          get().finishTrip(active.lastDataAt);
          return get().ingest(s);
        }

        const rpm = s.rpm;
        const running = rpm !== undefined && rpm > TRIP_RULES.startRpm;
        const engineOff = rpm === undefined || rpm === 0;

        // ── Старт: rpm > 400 непрерывно 3 с ──
        if (!active) {
          rpmZeroSince = null;
          if (!running) {
            rpmAboveSince = null;
            return;
          }
          rpmAboveSince ??= s.t;
          if (s.t - rpmAboveSince < TRIP_RULES.startHoldMs) return;
          set({
            active: {
              startTime: rpmAboveSince,
              lastIntegrateAt: s.t,
              lastDataAt: s.t,
              distanceKm: 0,
              fuelUsedLiters: 0,
              maxSpeedKmh: s.speedKmh ?? 0,
              maxTransmissionTempC: s.atfTempC ?? null,
              maxAwdRearPercent: s.awdRearPct ?? null,
              ...(s.odometerKm !== undefined ? { lastOdometerKm: s.odometerKm } : {}),
              ...(s.demo ? { demo: true } : {}),
            },
          });
          rpmAboveSince = null;
          return;
        }

        // ── Стоп: rpm === 0 непрерывно 10 с ──
        if (engineOff) {
          rpmZeroSince ??= s.t;
          if (s.t - rpmZeroSince >= TRIP_RULES.stopHoldMs) {
            get().finishTrip(rpmZeroSince);
            return;
          }
        } else {
          rpmZeroSince = null;
        }

        // ── Интегрирование раз в секунду ──
        const dt = s.t - active.lastIntegrateAt;
        if (dt < TRIP_RULES.integrateStepMs) {
          // между шагами только отмечаем, что данные идут (без set — UI не перерисовывается)
          active.lastDataAt = s.t;
          if (s.odometerKm !== undefined) active.lastOdometerKm = s.odometerKm;
          return;
        }
        const dtH = Math.min(dt, TRIP_RULES.maxIntegrateGapMs) / 3_600_000;
        const speed = s.speedKmh ?? 0;
        const fuelLh = engineOff ? 0 : s.fuelLh ?? 0;
        set({
          active: {
            ...active,
            lastIntegrateAt: s.t,
            lastDataAt: s.t,
            distanceKm: active.distanceKm + speed * dtH,
            fuelUsedLiters: active.fuelUsedLiters + fuelLh * dtH,
            maxSpeedKmh: Math.max(active.maxSpeedKmh, speed),
            maxTransmissionTempC: maxOpt(active.maxTransmissionTempC, s.atfTempC),
            maxAwdRearPercent: maxOpt(active.maxAwdRearPercent, s.awdRearPct),
            lastOdometerKm: s.odometerKm ?? active.lastOdometerKm,
          },
        });
      },

      checkStale(now) {
        const { active } = get();
        if (suspendedAt !== null) return;
        if (active && now - active.lastDataAt > TRIP_RULES.noDataMs) get().finishTrip(active.lastDataAt);
      },

      suspend() {
        suspendedAt = Date.now();
        resumedAt = null;
      },

      resumeAfterSuspend() {
        if (suspendedAt === null) return;
        suspendedAt = null;
        resumedAt = Date.now();
      },

      finishTrip(endTime) {
        const { active, fuelPriceUah, history } = get();
        rpmAboveSince = null;
        rpmZeroSince = null;
        if (!active) return null;
        const record = toRecord(active, endTime ?? Date.now(), fuelPriceUah);
        const keep = !active.demo && record.distanceKm >= TRIP_RULES.minDistanceKm;
        set({ active: null, history: keep ? [record, ...history].slice(0, TRIP_RULES.maxHistory) : history });
        return keep ? record : null;
      },

      clearHistory() {
        set({ history: [] });
      },
    }),
    {
      name: 'mazda3obd.trips.v1',
      /** v2: очищены пики АКПП из-за беззнакового разбора (6514 °C на холодной машине). v3: пики АКПП пересчитаны с / 10 на / 16. */
      version: 3,
      migrate: (persisted, version) => {
        const st = persisted as Partial<Pick<TripState, 'fuelPriceUah' | 'history' | 'active'>>;
        if (version < 2) {
          st.history = (st.history ?? []).map((t) => ({ ...t, maxTransmissionTempC: atfOrNull(t.maxTransmissionTempC) }));
          if (st.active) st.active = { ...st.active, maxTransmissionTempC: atfOrNull(st.active.maxTransmissionTempC) };
        }
        if (version < 3) {
          st.history = (st.history ?? []).map((t) => ({ ...t, maxTransmissionTempC: rescaleLegacyAtf(t.maxTransmissionTempC) }));
          if (st.active) st.active = { ...st.active, maxTransmissionTempC: rescaleLegacyAtf(st.active.maxTransmissionTempC) };
        }
        return st as TripState;
      },
      storage: createJSONStorage(() => webStorage),
      partialize: (s) => ({ fuelPriceUah: s.fuelPriceUah, history: s.history, active: s.active }),
    },
  ),
);

/** Стоимость текущей поездки по актуальной цене. */
export const activeCostUah = (a: ActiveTrip | null, price: number) => (a ? a.fuelUsedLiters * price : 0);
