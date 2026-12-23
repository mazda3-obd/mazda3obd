/**
 * Резервная копия данных в JSON-файл: уход (пробег, расходы, расходники с запчастями, полисы)
 * и журнал поездок с ценой топлива. Импорт полностью заменяет эти данные содержимым файла.
 * Версия 2; копии версии 1 (до новой вкладки «Уход») принимаются и переносятся.
 * Фото чеков в файл не входят — они остаются в браузере.
 */
import {
  CATEGORIES,
  Category,
  Expense,
  ExpensePart,
  InsurancePolicy,
  MaintenanceItem,
  linkPolicyExpenses,
  mergeEngineService,
  migrateV1Items,
  OdometerSource,
  parseIsoDate,
  Part,
  useMaintenanceStore,
} from '../store/maintenanceStore';
import { isValidAtfTemp, rescaleLegacyAtf } from '../config/mazdaPids';
import { TRIP_RULES, TripRecord, useTripStore } from '../store/tripStore';

export const BACKUP_APP = 'mazda3obd';
export const BACKUP_VERSION = 4;

export interface BackupData {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  maintenance: {
    currentOdometerKm: number | null;
    odometerSource: OdometerSource | null;
    odometerUpdatedAt: number | null;
    lastObdAt: number | null;
    lastObdKm: number | null;
    items: MaintenanceItem[];
  };
  expenses: Expense[];
  policies: InsurancePolicy[];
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
      lastObdKm: m.lastObdKm,
      items: m.items,
    },
    expenses: m.expenses,
    policies: m.policies,
    trips: { fuelPriceUah: t.fuelPriceUah, history: t.history },
  };
}

export const backupFilename = (d = new Date()) =>
  `mazda3obd-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;

// ───────────── Проверка файла ─────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
const optNum = (v: unknown): number | undefined => (isNum(v) ? v : undefined);
const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const isDate = (v: unknown): v is string => typeof v === 'string' && parseIsoDate(v) !== null;

function readPart(v: unknown): ExpensePart | null {
  if (!isObj(v) || typeof v.name !== 'string') return null;
  return {
    kind: optStr(v.kind),
    name: v.name,
    brand: optStr(v.brand),
    spec: optStr(v.spec),
    partNumber: optStr(v.partNumber),
    qty: optNum(v.qty),
    unit: v.unit === 'л' || v.unit === 'шт' ? v.unit : undefined,
    price: optNum(v.price),
    fromItemId: optStr(v.fromItemId),
  };
}

const readParts = (v: unknown): ExpensePart[] => (Array.isArray(v) ? v.map(readPart).filter((p): p is ExpensePart => p !== null) : []);

function readItem(v: unknown, i: number): MaintenanceItem | null {
  if (!isObj(v) || typeof v.name !== 'string' || !v.name.trim()) return null;
  const products: Part[] = readParts(v.products).map(({ fromItemId: _f, ...p }) => p);
  return {
    id: str(v.id, `item${i}`),
    name: v.name,
    shortName: optStr(v.shortName),
    description: optStr(v.description),
    products,
    productsHint: optStr(v.productsHint),
    intervalKm: isNum(v.intervalKm) && v.intervalKm > 0 ? v.intervalKm : undefined,
    intervalMonths: isNum(v.intervalMonths) && v.intervalMonths > 0 ? v.intervalMonths : undefined,
    lastDoneKm: optNum(v.lastDoneKm),
    lastDoneDate: isDate(v.lastDoneDate) ? v.lastDoneDate : undefined,
    lastCost: optNum(v.lastCost),
    note: optStr(v.note),
    legacyHistory: Array.isArray(v.legacyHistory) ? (v.legacyHistory as MaintenanceItem['legacyHistory']) : undefined,
  };
}

function readPolicy(v: unknown, i: number): InsurancePolicy | null {
  if (!isObj(v) || !isDate(v.startDate) || !isDate(v.endDate)) return null;
  return {
    id: str(v.id, `policy${i}`),
    type: str(v.type, 'ОСЦПВ'),
    insurer: optStr(v.insurer),
    number: optStr(v.number),
    startDate: v.startDate,
    endDate: v.endDate,
    price: optNum(v.price),
    remindDays: Array.isArray(v.remindDays) ? v.remindDays.filter((d): d is number => isNum(d) && d >= 0) : [30, 7, 1],
    expenseId: optStr(v.expenseId),
  };
}

function readExpense(v: unknown, i: number): Expense | null {
  if (!isObj(v) || !CATEGORIES.includes(v.category as Category) || !isDate(v.date) || !isNum(v.amount)) return null;
  return {
    id: str(v.id, `e${i}`),
    category: v.category as Category,
    date: v.date,
    odometerKm: optNum(v.odometerKm),
    odometerSource: v.odometerSource === 'obd' ? 'obd' : 'manual',
    amount: v.amount,
    title: optStr(v.title),
    note: optStr(v.note),
    receiptPhotoUri: optStr(v.receiptPhotoUri),
    liters: optNum(v.liters),
    pricePerLiter: optNum(v.pricePerLiter),
    fuelType: optStr(v.fuelType),
    fullTank: v.fullTank === true ? true : undefined,
    parts: Array.isArray(v.parts) ? readParts(v.parts) : undefined,
    labor: optNum(v.labor),
    place: optStr(v.place),
    replacedItemIds: Array.isArray(v.replacedItemIds) ? v.replacedItemIds.filter((x): x is string => typeof x === 'string') : undefined,
    policy: v.policy !== undefined ? readPolicy(v.policy, i) ?? undefined : undefined,
    migrated: v.migrated === true ? true : undefined,
    createdAt: optNum(v.createdAt),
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
  let items: MaintenanceItem[];
  let expenses: Expense[];
  let policies: InsurancePolicy[];
  if (raw.version < 2) {
    const r = migrateV1Items(m.items);
    items = r.items;
    expenses = r.expenses;
    policies = [];
  } else {
    items = Array.isArray(m.items) ? m.items.map(readItem).filter((x): x is MaintenanceItem => x !== null) : [];
    expenses = Array.isArray(raw.expenses) ? raw.expenses.map(readExpense).filter((x): x is Expense => x !== null) : [];
    policies = Array.isArray(raw.policies) ? raw.policies.map(readPolicy).filter((x): x is InsurancePolicy => x !== null) : [];
  }
  if (raw.version < 3) {
    // Как при обновлении хранилища: масло и фильтры одним расходником, цена полиса — запись в расходах.
    const merged = mergeEngineService(items, expenses);
    const linked = linkPolicyExpenses(policies, merged.expenses);
    items = merged.items;
    expenses = linked.expenses;
    policies = linked.policies;
  }
  let history = Array.isArray(t.history) ? t.history.map(readTrip).filter((x): x is TripRecord => x !== null) : [];
  // До v4 пик масла АКПП считался делением на 10, а не на 16.
  if (raw.version < 4) history = history.map((x) => ({ ...x, maxTransmissionTempC: rescaleLegacyAtf(x.maxTransmissionTempC) }));
  const odo = numOrNull(m.currentOdometerKm);
  const source = SOURCES.includes(m.odometerSource as OdometerSource) ? (m.odometerSource as OdometerSource) : null;
  return {
    ok: true,
    data: {
      app: BACKUP_APP,
      version: raw.version,
      exportedAt: str(raw.exportedAt),
      maintenance: {
        currentOdometerKm: odo !== null && odo >= 0 ? odo : null,
        odometerSource: source,
        odometerUpdatedAt: numOrNull(m.odometerUpdatedAt),
        lastObdAt: numOrNull(m.lastObdAt),
        lastObdKm: numOrNull(m.lastObdKm) ?? (source === 'obd' && odo !== null ? odo : null),
        items,
      },
      expenses,
      policies,
      trips: {
        fuelPriceUah: isNum(t.fuelPriceUah) && t.fuelPriceUah > 0 && t.fuelPriceUah < 1000 ? t.fuelPriceUah : useTripStore.getState().fuelPriceUah,
        history: history.sort((a, b) => b.startTime - a.startTime).slice(0, TRIP_RULES.maxHistory),
      },
    },
  };
}

/** Заменяет данные ухода и журнал поездок содержимым копии. Текущая незавершённая поездка не трогается. */
export function applyBackup(d: BackupData) {
  useMaintenanceStore.setState({ ...d.maintenance, expenses: d.expenses, policies: d.policies });
  useTripStore.setState({ fuelPriceUah: d.trips.fuelPriceUah, history: d.trips.history });
}

/** Краткое описание копии для подтверждения. */
export function describeBackup(d: BackupData): string {
  const when = d.exportedAt ? new Date(d.exportedAt) : null;
  const date = when && !isNaN(when.getTime()) ? when.toLocaleDateString('ru-RU') : 'неизвестно';
  const odo = d.maintenance.currentOdometerKm;
  return [
    `Копия от ${date}${d.version < 2 ? ' (старого формата)' : ''}.`,
    `Пробег: ${odo !== null ? `${Math.round(odo).toLocaleString('ru-RU')} км` : 'не указан'}.`,
    `Расходников: ${d.maintenance.items.length}, расходов: ${d.expenses.length}, полисов: ${d.policies.length}.`,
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
