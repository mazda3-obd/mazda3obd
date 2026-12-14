/**
 * Резервная копия данных в JSON-файл: уход (пробег, расходники, история замен) и журнал поездок с ценой топлива.
 * Импорт полностью заменяет эти данные содержимым файла.
 */
import { MaintenanceItem, OdometerSource, ServiceRecord, useMaintenanceStore } from '../store/maintenanceStore';
import { isValidAtfTemp } from '../config/mazdaPids';
import { TRIP_RULES, TripRecord, useTripStore } from '../store/tripStore';

export const BACKUP_APP = 'mazda3obd';
export const BACKUP_VERSION = 1;

export interface BackupData {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  maintenance: {
    currentOdometerKm: number | null;
    odometerSource: OdometerSource | null;
    odometerUpdatedAt: number | null;
    lastObdAt: number | null;
    items: MaintenanceItem[];
  };
  trips: {
    fuelPriceUah: number;
    history: TripRecord[];
  };
}

export function buildBackup(now = new Date()): BackupData {
  const m = useMaintenanceStore.getState();
  const t = useTripStore.getState();
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    maintenance: {
      currentOdometerKm: m.currentOdometerKm,
      odometerSource: m.odometerSource,
      odometerUpdatedAt: m.odometerUpdatedAt,
      lastObdAt: m.lastObdAt,
      items: m.items,
    },
    trips: { fuelPriceUah: t.fuelPriceUah, history: t.history },
  };
}

export const backupFilename = (d = new Date()) =>
  `mazda3obd-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;

// ───────────── Проверка файла ─────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const dateOrNull = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function readServiceRecord(v: unknown, i: number): ServiceRecord | null {
  if (!isObj(v) || !isNum(v.km)) return null;
  return { id: str(v.id, `h${i}`), date: dateOrNull(v.date), km: v.km, specification: str(v.specification), note: typeof v.note === 'string' ? v.note : undefined };
}

function readItem(v: unknown, i: number): MaintenanceItem | null {
  if (!isObj(v) || typeof v.title !== 'string' || !v.title.trim() || !isNum(v.intervalKm) || v.intervalKm <= 0) return null;
  const history = Array.isArray(v.history) ? v.history.map(readServiceRecord).filter((h): h is ServiceRecord => h !== null) : [];
  return {
    id: str(v.id, `item${i}`),
    title: v.title,
    specification: str(v.specification),
    lastServiceKm: numOrNull(v.lastServiceKm),
    lastServiceDate: dateOrNull(v.lastServiceDate),
    lastNote: typeof v.lastNote === 'string' ? v.lastNote : undefined,
    intervalKm: v.intervalKm,
    intervalMonths: isNum(v.intervalMonths) && v.intervalMonths > 0 ? v.intervalMonths : undefined,
    history,
  };
}

function readTrip(v: unknown): TripRecord | null {
  if (!isObj(v) || typeof v.id !== 'string' || !isNum(v.startTime) || !isNum(v.endTime) || !isNum(v.distanceKm)) return null;
  return {
    id: v.id,
    startTime: v.startTime,
    endTime: v.endTime,
    durationSec: isNum(v.durationSec) ? v.durationSec : Math.round((v.endTime - v.startTime) / 1000),
    distanceKm: v.distanceKm,
    fuelUsedLiters: isNum(v.fuelUsedLiters) ? v.fuelUsedLiters : 0,
    avgConsumptionL100km: numOrNull(v.avgConsumptionL100km),
    costUah: isNum(v.costUah) ? v.costUah : 0,
    maxSpeedKmh: isNum(v.maxSpeedKmh) ? v.maxSpeedKmh : 0,
    maxTransmissionTempC: isValidAtfTemp(numOrNull(v.maxTransmissionTempC)) ? (v.maxTransmissionTempC as number) : null,
    maxAwdRearPercent: numOrNull(v.maxAwdRearPercent),
  };
}

const SOURCES: OdometerSource[] = ['obd', 'manual', 'trips'];

/** Разбирает и проверяет файл; битые записи отбрасываются, чужой файл — ошибка. */
export function parseBackup(text: string): { ok: true; data: BackupData } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, error: 'Файл не читается: это не JSON.' };
  }
  if (!isObj(raw) || raw.app !== BACKUP_APP || !isObj(raw.maintenance) || !isObj(raw.trips)) {
    return { ok: false, error: 'Это не резервная копия Mazda3 OBD.' };
  }
  if (!isNum(raw.version) || raw.version > BACKUP_VERSION) {
    return { ok: false, error: 'Копия сделана более новой версией приложения — обновите страницу.' };
  }
  const m = raw.maintenance;
  const t = raw.trips;
  const items = Array.isArray(m.items) ? m.items.map(readItem).filter((x): x is MaintenanceItem => x !== null) : [];
  const history = Array.isArray(t.history) ? t.history.map(readTrip).filter((x): x is TripRecord => x !== null) : [];
  const odo = numOrNull(m.currentOdometerKm);
  return {
    ok: true,
    data: {
      app: BACKUP_APP,
      version: raw.version,
      exportedAt: str(raw.exportedAt),
      maintenance: {
        currentOdometerKm: odo !== null && odo >= 0 ? odo : null,
        odometerSource: SOURCES.includes(m.odometerSource as OdometerSource) ? (m.odometerSource as OdometerSource) : null,
        odometerUpdatedAt: numOrNull(m.odometerUpdatedAt),
        lastObdAt: numOrNull(m.lastObdAt),
        items,
      },
      trips: {
        fuelPriceUah: isNum(t.fuelPriceUah) && t.fuelPriceUah > 0 && t.fuelPriceUah < 1000 ? t.fuelPriceUah : useTripStore.getState().fuelPriceUah,
        history: history.sort((a, b) => b.startTime - a.startTime).slice(0, TRIP_RULES.maxHistory),
      },
    },
  };
}

/** Заменяет данные ухода и журнал поездок содержимым копии. Текущая незавершённая поездка не трогается. */
export function applyBackup(d: BackupData) {
  useMaintenanceStore.setState({ ...d.maintenance });
  useTripStore.setState({ fuelPriceUah: d.trips.fuelPriceUah, history: d.trips.history });
}

/** Краткое описание копии для подтверждения. */
export function describeBackup(d: BackupData): string {
  const when = d.exportedAt ? new Date(d.exportedAt) : null;
  const date = when && !isNaN(when.getTime()) ? when.toLocaleDateString('ru-RU') : 'неизвестно';
  const services = d.maintenance.items.reduce((n, i) => n + i.history.length + (i.lastServiceKm !== null ? 1 : 0), 0);
  const odo = d.maintenance.currentOdometerKm;
  return [
    `Копия от ${date}.`,
    `Пробег: ${odo !== null ? `${Math.round(odo).toLocaleString('ru-RU')} км` : 'не указан'}.`,
    `Расходников: ${d.maintenance.items.length}, записей о заменах: ${services}.`,
    `Поездок: ${d.trips.history.length}.`,
  ].join('\n');
}

/** Окно выбора файла. Вызывать прямо из обработчика нажатия. Отмена — колбэк не вызывается. */
export function pickTextFile(onText: (text: string) => void, onError: (msg: string) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json,text/plain';
  input.style.display = 'none';
  input.onchange = () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return onError('Файл слишком большой.');
    file.text().then(onText, () => onError('Не удалось прочитать файл.'));
  };
  document.body.appendChild(input);
  input.click();
}
