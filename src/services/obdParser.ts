import { storage } from '../utils/storage';
import {
  AIR_FUEL_RATIO,
  FINAL_DRIVES,
  FUEL_DENSITY_G_PER_L,
  FUEL_RESERVE_L,
  FUEL_TANK_LITERS,
  RANGE_CONSUMPTION,
  GEAR_BYTE_MAP,
  GEAR_MATCH_TOLERANCE,
  GEAR_RATIOS,
  PidDef,
  TCC_BYTE_MAP,
  TccState,
  TIRE_CIRCUMFERENCE_M,
} from '../config/mazdaPids';

// ───────────────────────── Разбор ответов ELM327 ─────────────────────────

export type ParseResult =
  | { ok: true; bytes: number[] }
  | { ok: false; error: 'NO_DATA' | 'NEGATIVE' | 'ELM_ERROR' | 'BAD_FORMAT'; detail?: string };

const ELM_ERRORS = ['NO DATA', 'UNABLE TO CONNECT', 'CAN ERROR', 'BUS ERROR', 'BUS INIT', 'STOPPED', 'ERROR', '?', 'FB ERROR', 'DATA ERROR', 'BUFFER FULL'];

/** Убирает приглашение, эхо и служебные строки; возвращает строки ответа в верхнем регистре. */
export function cleanLines(raw: string): string[] {
  return raw
    .replace(/>/g, '')
    .split(/[\r\n]+/)
    .map((l) => l.trim().toUpperCase())
    .filter((l) => l.length > 0 && !l.startsWith('SEARCHING'));
}

/**
 * Достаёт байты данных из ответа на команду вида '010D' / '221310'.
 * Поддерживает single-frame и multi-frame (ISO-TP с ATCAF1: строки "0:…", "1:…").
 */
export function extractPayload(raw: string, command: string): ParseResult {
  const lines = cleanLines(raw);
  if (lines.length === 0) return { ok: false, error: 'NO_DATA' };

  const joined = lines.join(' ');
  if (lines.some((l) => l === '?')) return { ok: false, error: 'ELM_ERROR', detail: '?' };
  // Текстовые ошибки содержат не-HEX символы, поэтому с данными не путаются.
  for (const e of ELM_ERRORS) {
    if (e !== '?' && joined.includes(e)) {
      return { ok: false, error: e === 'NO DATA' ? 'NO_DATA' : 'ELM_ERROR', detail: e };
    }
  }

  const mode = command.slice(0, 2).toUpperCase();
  const pid = command.slice(2).toUpperCase();
  const respPrefix = (parseInt(mode, 16) + 0x40).toString(16).toUpperCase().padStart(2, '0') + pid;

  // Склейка ответа: убираем пробелы, номера кадров "N:" и строку длины multi-frame ("00B").
  const hex = lines
    .map((l) => l.replace(/\s+/g, ''))
    .filter((l) => !/^[0-9A-F]{3}$/.test(l))
    .map((l) => l.replace(/^[0-9A-F]:/, ''))
    .join('');

  if (!/^[0-9A-F]*$/.test(hex)) return { ok: false, error: 'BAD_FORMAT', detail: hex };

  // Negative response UDS: 7F <mode> <NRC>
  const negIdx = hex.indexOf('7F' + mode);
  const posIdx = hex.indexOf(respPrefix);
  if (posIdx < 0 && negIdx >= 0) {
    return { ok: false, error: 'NEGATIVE', detail: 'NRC 0x' + hex.slice(negIdx + 4, negIdx + 6) };
  }
  // При broadcast несколько ECU могут ответить — берём первое вхождение.
  if (posIdx < 0 || (posIdx % 2) !== 0) return { ok: false, error: 'BAD_FORMAT', detail: hex };

  const dataHex = hex.slice(posIdx + respPrefix.length);
  const bytes: number[] = [];
  for (let i = 0; i + 1 < dataHex.length; i += 2) bytes.push(parseInt(dataHex.slice(i, i + 2), 16));
  return { ok: true, bytes };
}

/**
 * Ошибки 'NAN' и 'RANGE' означают, что блок ответил, но значение — заглушка или неправдоподобное:
 * PID рабочий, просто показывать нечего.
 */
export function decodePid(def: PidDef, raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const r = extractPayload(raw, def.command);
  if (!r.ok) return { ok: false, error: r.error };
  if (r.bytes.length < def.bytes) return { ok: false, error: 'SHORT' };
  const value = def.decode(r.bytes);
  if (!Number.isFinite(value)) return { ok: false, error: 'NAN' };
  if (def.valid && !def.valid(value)) return { ok: false, error: 'RANGE' };
  return { ok: true, value };
}

/** Блок ответил на запрос, но без пригодного значения. */
export const isAnsweredWithoutValue = (error: string) => error === 'NAN' || error === 'RANGE';

/** Разбор ответа ATRV: "12.6V" → 12.6 */
export function parseVoltage(raw: string): number | undefined {
  const m = cleanLines(raw).join(' ').match(/(\d+(?:\.\d+)?)\s*V/);
  return m ? parseFloat(m[1]) : undefined;
}

// ───────────────────────── Трансмиссия ─────────────────────────

export function decodeGearByte(b: number | undefined): string | undefined {
  return b === undefined ? undefined : GEAR_BYTE_MAP[b];
}

export function decodeTcc(b: number | undefined): TccState | undefined {
  return b === undefined ? undefined : TCC_BYTE_MAP[b];
}

/** Расчёт передачи по отношению оборотов двигателя к оборотам колеса. */
export function gearFromRatio(rpm: number | undefined, speedKmh: number | undefined): string | undefined {
  if (!rpm || !speedKmh || speedKmh < 5 || rpm < 500) return undefined;
  const wheelRpm = (speedKmh * 1000) / 60 / TIRE_CIRCUMFERENCE_M;
  const overall = rpm / wheelRpm;
  let best: { gear: number; err: number } | undefined;
  for (const fd of FINAL_DRIVES) {
    GEAR_RATIOS.forEach((gr, i) => {
      const err = Math.abs(overall / (gr * fd) - 1);
      if (!best || err < best.err) best = { gear: i + 1, err };
    });
  }
  return best && best.err <= GEAR_MATCH_TOLERANCE ? String(best.gear) : undefined;
}

/** Форматирование для дашборда: '3' → 'D3', остальные как есть. */
export function formatGear(g: string | undefined): string {
  if (!g) return '—';
  return /^[1-6]$/.test(g) ? 'D' + g : g;
}

// ───────────────────────── Топливо ─────────────────────────

/** Мгновенный расход в л/ч по MAF (г/с). */
export function litersPerHourFromMaf(mafGs: number): number {
  return (mafGs * 3600) / (AIR_FUEL_RATIO * FUEL_DENSITY_G_PER_L);
}

/** Мгновенный расход в л/ч по массовому расходу топлива (PID 019D, г/с). */
export function litersPerHourFromFuelRate(fuelGs: number): number {
  return (fuelGs * 3600) / FUEL_DENSITY_G_PER_L;
}

/** Расход в л/ч: точный 019D, если блок его отдаёт, иначе оценка по MAF. */
export function litersPerHour(fuelRateGs: number | undefined, mafGs: number | undefined): number | undefined {
  if (fuelRateGs !== undefined) return litersPerHourFromFuelRate(fuelRateGs);
  if (mafGs !== undefined) return litersPerHourFromMaf(mafGs);
  return undefined;
}

export interface InstantFuel {
  value: number;
  unit: 'L/100km' | 'L/h';
  litersPerHour: number;
}

export function instantConsumption(lph: number | undefined, speedKmh: number | undefined): InstantFuel | undefined {
  if (lph === undefined) return undefined;
  if (speedKmh !== undefined && speedKmh > 3) {
    return { value: (lph / speedKmh) * 100, unit: 'L/100km', litersPerHour: lph };
  }
  return { value: lph, unit: 'L/h', litersPerHour: lph };
}

export function fuelLiters(levelPct: number | undefined): number | undefined {
  return levelPct === undefined ? undefined : (levelPct / 100) * FUEL_TANK_LITERS;
}

/** Запас хода, км: литры сверх резерва (ноль как у штатной приборки) ÷ средний расход с холостым ходом. */
export function rangeKmFrom(levelL: number | undefined, avgL100: number | undefined): number | undefined {
  if (levelL === undefined) return undefined;
  const avg = avgL100 !== undefined && Number.isFinite(avgL100) && avgL100 > 0 ? avgL100 : RANGE_CONSUMPTION.defaultL100;
  return Math.max(0, Math.round(((levelL - FUEL_RESERVE_L) / avg) * 100));
}

export const kpaToBar = (kpa: number) => kpa / 100;
export const kpaToPsi = (kpa: number) => kpa * 0.1450377;

// ───────────────────────── Бортовой компьютер ─────────────────────────

export interface TripTotals {
  fuelL: number;
  distanceKm: number;
}

export interface TripSnapshot {
  trip: TripTotals & { avgL100: number | undefined; durationS: number };
  total: TripTotals & { avgL100: number | undefined };
}

const STORAGE_KEY = 'mazda3obd.trip.v1';
/** Ниже этой дистанции средний расход не показываем (шум). */
const MIN_DIST_FOR_AVG_KM = 0.1;
/** Разрыв между опросами больше этого считаем паузой (не интегрируем). */
const MAX_DT_S = 5;

const avg = (t: TripTotals) => (t.distanceKm >= MIN_DIST_FOR_AVG_KM ? (t.fuelL / t.distanceKm) * 100 : undefined);

/**
 * Интегрирует расход (л/ч) и скорость (км/ч) по реальной дельте времени
 * (метод трапеций). Текущая поездка и накопительные итоги сохраняются в localStorage.
 */
export class TripComputer {
  private trip: TripTotals = { fuelL: 0, distanceKm: 0 };
  private total: TripTotals = { fuelL: 0, distanceKm: 0 };
  private durationS = 0;
  private last?: { t: number; lph: number; speed: number };
  private lastSave = 0;

  /** persist = false — счётчики только в памяти (демо-симулятор не трогает реальный расход). */
  constructor(private readonly persist = true) {}

  async load(): Promise<void> {
    if (!this.persist) return;
    try {
      const raw = await storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw) as { trip?: TripTotals; total?: TripTotals; durationS?: number };
      if (s.trip) this.trip = s.trip;
      if (s.total) this.total = s.total;
      this.durationS = s.durationS ?? 0;
    } catch {
      // повреждённые данные — начинаем с нуля
    }
  }

  private async save(force = false): Promise<void> {
    if (!this.persist) return;
    const now = Date.now();
    if (!force && now - this.lastSave < 10_000) return;
    this.lastSave = now;
    try {
      await storage.setItem(STORAGE_KEY, JSON.stringify({ trip: this.trip, total: this.total, durationS: this.durationS }));
    } catch {
      // запись в хранилище не критична
    }
  }

  /** Расход по MAF (г/с). */
  update(mafGs: number, speedKmh: number, timestampMs: number): void {
    this.updateLph(litersPerHourFromMaf(mafGs), speedKmh, timestampMs);
  }

  /** Расход в л/ч (019D или MAF) и скорость. */
  updateLph(lph: number, speedKmh: number, timestampMs: number): void {
    if (this.last) {
      const dt = (timestampMs - this.last.t) / 1000;
      if (dt > 0 && dt <= MAX_DT_S) {
        const fuel = (((this.last.lph + lph) / 2) * dt) / 3600;
        const dist = (((this.last.speed + speedKmh) / 2) * dt) / 3600;
        this.trip.fuelL += fuel;
        this.trip.distanceKm += dist;
        this.total.fuelL += fuel;
        this.total.distanceKm += dist;
        this.durationS += dt;
      }
    }
    this.last = { t: timestampMs, lph, speed: speedKmh };
    void this.save();
  }

  /** Сбрасывает отсчёт времени (например, после переподключения). */
  pause(): void {
    this.last = undefined;
    void this.save(true);
  }

  async resetTrip(): Promise<void> {
    this.trip = { fuelL: 0, distanceKm: 0 };
    this.durationS = 0;
    await this.save(true);
  }

  async resetAll(): Promise<void> {
    this.trip = { fuelL: 0, distanceKm: 0 };
    this.total = { fuelL: 0, distanceKm: 0 };
    this.durationS = 0;
    await this.save(true);
  }

  snapshot(): TripSnapshot {
    return {
      trip: { ...this.trip, avgL100: avg(this.trip), durationS: this.durationS },
      total: { ...this.total, avgL100: avg(this.total) },
    };
  }
}

// ───────────────────────── Расход для запаса хода ─────────────────────────

/** v2: с холостым ходом. Среднее v1 считалось только в движении — не переносим. */
const RANGE_KEY = 'mazda3obd.rangeAvg.v2';
const clampL100 = (v: number) => Math.min(RANGE_CONSUMPTION.maxL100, Math.max(RANGE_CONSUMPTION.minL100, v));

/**
 * Скользящий средний расход как у бортового компьютера Mazda: топливо считается всё время работы
 * двигателя (прогрев, пробки, холостой ход), а после каждых segmentKm пройденного среднее сдвигается
 * к расходу этого отрезка. Незаконченный отрезок тоже хранится — короткие поездки складываются.
 */
export class RangeConsumption {
  private avg = RANGE_CONSUMPTION.defaultL100;
  private segFuelL = 0;
  private segKm = 0;
  private last?: { t: number; lph: number; speed: number };
  private lastSave = 0;

  /** persist = false — для симулятора: реальное среднее не трогается. */
  constructor(private readonly persist = true) {}

  async load(): Promise<void> {
    if (!this.persist) return;
    try {
      const raw = await storage.getItem(RANGE_KEY);
      const v = raw ? (JSON.parse(raw) as { avgL100?: number; segFuelL?: number; segKm?: number }) : undefined;
      if (typeof v?.avgL100 === 'number' && Number.isFinite(v.avgL100)) this.avg = clampL100(v.avgL100);
      if (typeof v?.segFuelL === 'number' && typeof v.segKm === 'number' && v.segFuelL >= 0 && v.segKm >= 0) {
        this.segFuelL = v.segFuelL;
        this.segKm = v.segKm;
      }
    } catch {
      // битая запись — остаётся значение по умолчанию
    }
  }

  get avgL100(): number {
    return this.avg;
  }

  private save(force = false): void {
    if (!this.persist) return;
    const now = Date.now();
    if (!force && now - this.lastSave < 10_000) return;
    this.lastSave = now;
    void storage
      .setItem(RANGE_KEY, JSON.stringify({ avgL100: this.avg, segFuelL: this.segFuelL, segKm: this.segKm }))
      .catch(() => undefined);
  }

  update(lph: number, speedKmh: number, timestampMs: number): void {
    const { segmentKm, alpha, maxSegmentL100 } = RANGE_CONSUMPTION;
    const prev = this.last;
    this.last = { t: timestampMs, lph, speed: speedKmh };
    if (!prev) return;
    const dt = (timestampMs - prev.t) / 1000;
    if (dt <= 0 || dt > MAX_DT_S) return;
    this.segFuelL += (((prev.lph + lph) / 2) * dt) / 3600;
    this.segKm += (((prev.speed + speedKmh) / 2) * dt) / 3600;
    if (this.segKm >= segmentKm) {
      const seg = Math.min(maxSegmentL100, (this.segFuelL / this.segKm) * 100);
      this.avg = clampL100(this.avg + alpha * (seg - this.avg));
      this.segFuelL = 0;
      this.segKm = 0;
      this.save(true);
    } else this.save();
  }

  /** Разрыв связи: следующий интервал не интегрируется, накопленное сохраняется. */
  pause(): void {
    this.last = undefined;
    this.save(true);
  }
}
