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
  /** Последнее показание одометра и путь поездки в тот момент — опора для пути за паузу. */
  odo?: { km: number; at: number; distanceKm: number };
  /** После паузы: сколько ещё показаний одометра сверить с путём поездки. */
  gapReads?: number;
  /** Поездка из демо-симулятора: показывается вживую, но в журнал не сохраняется. */
  demo?: boolean;
}

/** Поездка, закрытая из-за пропажи данных: если двигатель не глушили, она продолжится. */
export interface ResumableTrip {
  trip: ActiveTrip;
  /** Её запись в журнале (null — была короче порога). */
  recordId: string | null;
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
  /** Когда прочитан одометр, мс (нет — вместе со снимком). */
  odometerAt?: number;
  /** Время работы двигателя с запуска (011F), с, и когда оно прочитано — та же ли это поездка после паузы. */
  runtimeSec?: number;
  runtimeAt?: number;
  /** Средний расход запаса хода, л/100 — для топлива за паузу, если своя поездка ещё короткая. */
  avgL100?: number;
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
  /** Дольше этого после пропажи данных поездку не продолжаем (011F считает до 18 ч). */
  maxResumeGapMs: 12 * 3_600_000,
  /** Путь за паузу меньше этого — погрешность одометра (шаг 0.1 км), больше — сбой. */
  gapKm: { min: 0.1, max: 1000 },
  /** Поездка короче — расход за паузу берётся не по ней, а по общему среднему (прогрев завышает). */
  ownAvgMinKm: 2,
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

/** Сколько показаний одометра сверяется после паузы. */
const GAP_READS = 2;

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

/** Топливо на путь за паузу: по среднему расходу поездки, для короткой — по общему среднему. */
function gapFuel(a: ActiveTrip, km: number, fallbackL100?: number): number {
  const own = avgL100(a.fuelUsedLiters, a.distanceKm);
  const l100 = a.distanceKm >= TRIP_RULES.ownAvgMinKm ? own : fallbackL100 ?? own;
  return l100 !== null && Number.isFinite(l100) ? (km * l100) / 100 : 0;
}

/**
 * Новое показание одометра. Без паузы — запоминается как опора; после паузы разница с опорой
 * добавляет недостающий путь. Сверяются два показания: первое могло застрять в буфере со времён до паузы.
 */
function applyOdometer(a: ActiveTrip, s: TripSample): ActiveTrip {
  if (s.odometerKm === undefined) return a;
  const at = s.odometerAt ?? s.t;
  if (a.odo && at <= a.odo.at) return a;
  const here = { km: s.odometerKm, at, distanceKm: a.distanceKm };
  if (!a.odo || !a.gapReads) return { ...a, odo: here, gapReads: undefined };
  const missing = s.odometerKm - a.odo.km - (a.distanceKm - a.odo.distanceKm);
  const add = missing > TRIP_RULES.gapKm.min && missing < TRIP_RULES.gapKm.max ? missing : 0;
  const next = { ...a, distanceKm: a.distanceKm + add, fuelUsedLiters: a.fuelUsedLiters + gapFuel(a, add, s.avgL100) };
  const left = a.gapReads - 1;
  // Опора остаётся прежней, пока сверка не закончена, — меняется только отметка времени.
  return left > 0 ? { ...next, gapReads: left, odo: { ...a.odo, at } } : { ...next, gapReads: undefined, odo: { ...here, distanceKm: next.distanceKm } };
}

/** Продолжение закрытой поездки: r — до паузы, a — то, что успело начаться после возврата. */
function joinTrips(r: ActiveTrip, a: ActiveTrip | null, t: number): ActiveTrip {
  return {
    ...r,
    lastIntegrateAt: a?.lastIntegrateAt ?? t,
    lastDataAt: t,
    distanceKm: r.distanceKm + (a?.distanceKm ?? 0),
    fuelUsedLiters: r.fuelUsedLiters + (a?.fuelUsedLiters ?? 0),
    maxSpeedKmh: Math.max(r.maxSpeedKmh, a?.maxSpeedKmh ?? 0),
    maxTransmissionTempC: maxOpt(r.maxTransmissionTempC, a?.maxTransmissionTempC ?? undefined),
    maxAwdRearPercent: maxOpt(r.maxAwdRearPercent, a?.maxAwdRearPercent ?? undefined),
    gapReads: GAP_READS,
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
  /** Последняя поездка, закрытая из-за пропажи данных (телефон заблокирован, сайт свёрнут). */
  resumable: ResumableTrip | null;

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
/** 011F показал новый запуск двигателя: время первого такого чтения. */
let restartSeenAt: number | null = null;

/** Только для тестов. */
export function __resetDetectors() {
  rpmAboveSince = null;
  rpmZeroSince = null;
  suspendedAt = null;
  resumedAt = null;
  restartSeenAt = null;
}

export const useTripStore = create<TripState>()(
  persist(
    (set, get) => {
      /** Данные пропали: поездка закрывается, но её можно продолжить. */
      const closeStale = (a: ActiveTrip, endTime = a.lastDataAt) => {
        const record = get().finishTrip(endTime);
        restartSeenAt = null;
        if (!a.demo) set({ resumable: { trip: a, recordId: record?.id ?? null } });
      };

      /**
       * После возврата данных: двигатель работает без перерыва (011F) — закрытая поездка продолжается.
       * Время запуска по 011F может только запаздывать (ответ из буфера), поэтому «тот же запуск»
       * верно сразу, а «новый запуск» — после двух разных чтений.
       */
      const tryResume = (s: TripSample) => {
        const { resumable: r, active, history } = get();
        if (!r || s.demo) return;
        if (s.t - r.trip.lastDataAt > TRIP_RULES.maxResumeGapMs) return set({ resumable: null });
        const running = s.rpm !== undefined && s.rpm > TRIP_RULES.startRpm;
        if (!running || s.runtimeSec === undefined || s.runtimeAt === undefined || s.runtimeAt <= r.trip.lastDataAt) return;
        if (s.runtimeAt - s.runtimeSec * 1000 <= r.trip.lastDataAt) {
          restartSeenAt = null;
          rpmAboveSince = null;
          rpmZeroSince = null;
          set({ active: joinTrips(r.trip, active, s.t), resumable: null, history: r.recordId ? history.filter((h) => h.id !== r.recordId) : history });
        } else if (restartSeenAt === null) {
          restartSeenAt = s.runtimeAt;
        } else if (s.runtimeAt > restartSeenAt) {
          restartSeenAt = null;
          set({ resumable: null });
        }
      };

      return {
        fuelPriceUah: TRIP_RULES.defaultFuelPriceUah,
        history: [],
        active: null,
        resumable: null,

        setFuelPrice(price) {
          if (Number.isFinite(price) && price > 0 && price < 1000) set({ fuelPriceUah: Math.round(price * 100) / 100 });
        },

        ingest(sample) {
          const s = isValidAtfTemp(sample.atfTempC) ? sample : { ...sample, atfTempC: undefined };
          const cur = get().active;

          // Первый снимок после паузы опроса (журнал датчиков, диагностика): поездка продолжается.
          // Скорость за паузу неизвестна — путь досчитается по одометру.
          const afterSuspend = cur !== null && resumedAt !== null && !!cur.demo === !!s.demo && s.t - resumedAt < TRIP_RULES.noDataMs;
          resumedAt = null;
          if (cur && afterSuspend) {
            set({ active: applyOdometer({ ...cur, lastIntegrateAt: s.t, lastDataAt: s.t, gapReads: GAP_READS }, s) });
            return;
          }

          // Смена источника (демо ↔ машина) закрывает текущую: демо-поездка при этом отбрасывается.
          // Долгий обрыв / перезапуск страницы — тоже, но такую поездку можно продолжить.
          if (cur && !!cur.demo !== !!s.demo) get().finishTrip(cur.lastDataAt);
          else if (cur && s.t - cur.lastDataAt > TRIP_RULES.noDataMs) closeStale(cur);

          tryResume(s);
          const active = get().active;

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
                ...(s.odometerKm !== undefined ? { odo: { km: s.odometerKm, at: s.odometerAt ?? s.t, distanceKm: 0 } } : {}),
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
              // Обороты пропали, а не упали до нуля — блок молчит, двигатель мог и не глохнуть.
              if (rpm === undefined) closeStale(active, rpmZeroSince);
              else get().finishTrip(rpmZeroSince);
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
            return;
          }
          const dtH = Math.min(dt, TRIP_RULES.maxIntegrateGapMs) / 3_600_000;
          const speed = s.speedKmh ?? 0;
          const fuelLh = engineOff ? 0 : s.fuelLh ?? 0;
          const next: ActiveTrip = {
            ...active,
            lastIntegrateAt: s.t,
            lastDataAt: s.t,
            distanceKm: active.distanceKm + speed * dtH,
            fuelUsedLiters: active.fuelUsedLiters + fuelLh * dtH,
            maxSpeedKmh: Math.max(active.maxSpeedKmh, speed),
            maxTransmissionTempC: maxOpt(active.maxTransmissionTempC, s.atfTempC),
            maxAwdRearPercent: maxOpt(active.maxAwdRearPercent, s.awdRearPct),
            // Короткий обрыв (до noDataMs): недостающий путь тоже досчитается по одометру.
            gapReads: dt > TRIP_RULES.maxIntegrateGapMs ? GAP_READS : active.gapReads,
          };
          set({ active: applyOdometer(next, s) });
        },

        checkStale(now) {
          const { active } = get();
          if (suspendedAt !== null) return;
          if (active && now - active.lastDataAt > TRIP_RULES.noDataMs) closeStale(active);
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
          set({ active: null, resumable: null, history: keep ? [record, ...history].slice(0, TRIP_RULES.maxHistory) : history });
          return keep ? record : null;
        },

        clearHistory() {
          set({ history: [], resumable: null });
        },
      };
    },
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
      partialize: (s) => ({ fuelPriceUah: s.fuelPriceUah, history: s.history, active: s.active, resumable: s.resumable }),
    },
  ),
);

/** Стоимость текущей поездки по актуальной цене. */
export const activeCostUah = (a: ActiveTrip | null, price: number) => (a ? a.fuelUsedLiters * price : 0);
