/**
 * Редактируемая конфигурация: CAN-заголовки блоков, PID-ы и формулы.
 *
 * ВНИМАНИЕ: стандартные PID-ы Mode 01 (7DF) определены SAE J1979 и надёжны.
 * Mazda-специфичные UDS PID-ы (Mode 22) и их кодировки взяты из ТЗ и сообществ —
 * их нужно проверить на конкретном автомобиле (например, сверить с ForScan),
 * поэтому всё вынесено сюда: меняйте адрес, блок или формулу без правки логики.
 */

// ───────────────────────── Константы автомобиля ─────────────────────────

/** Объём топливного бака Mazda 3 AWD (BP, рынок США), л. */
export const FUEL_TANK_LITERS = 48;
/** Стехиометрическое соотношение воздух/топливо для бензина. */
export const AIR_FUEL_RATIO = 14.7;
/** Плотность бензина, г/л. */
export const FUEL_DENSITY_G_PER_L = 745;

/** Передаточные числа 6-ступенчатой АКПП Mazda FW6A-EL (Skyactiv-Drive). */
export const GEAR_RATIOS = [3.552, 2.022, 1.452, 1.0, 0.708, 0.599] as const;
/** Возможные главные пары (проверяются обе, выбирается лучшее совпадение). */
export const FINAL_DRIVES = [4.325, 4.09] as const;
/** Длина окружности колеса, м (215/45 R18: Ø ≈ 650.7 мм → 2.044 м). */
export const TIRE_CIRCUMFERENCE_M = 2.044;
/** Допустимое отклонение при подборе передачи по RPM/Speed. */
export const GEAR_MATCH_TOLERANCE = 0.12;

// ───────────────────────── Пороги предупреждений ─────────────────────────

export const LIMITS = {
  awdOilOverheatC: 110,
  engineOil: { coldBelow: 60, normalMax: 115, hotAbove: 120 },
  atf: { coldBelow: 40, normalMax: 100, hotAbove: 105 },
  coolant: { coldBelow: 70, hotAbove: 105 },
  tpms: { lowBar: 2.2, highBar: 2.7 },
};

// ───────────────────────── Блоки (CAN-заголовки) ─────────────────────────

export type EcuId = 'BROADCAST' | 'PCM' | 'TCM' | 'AWD' | 'IC';

export interface EcuConfig {
  label: string;
  /** Заголовок запроса (ATSH). */
  tx: string;
  /** ID ответа для фильтра ATCRA. undefined → ATAR (автоприём, для 7DF). */
  rx?: string;
}

/** Альтернативные адреса модуля AWD: подставьте рабочий в ECUS.AWD.tx. */
export const AWD_HEADER_ALTERNATIVES = ['760', '761', '703', '7E2'] as const;

/** Ответ UDS-блока на 11-битной шине обычно приходит на ID = запрос + 8. */
export const rxFor = (tx: string): string =>
  (parseInt(tx, 16) + 8).toString(16).toUpperCase().padStart(3, '0');

export const ECUS: Record<EcuId, EcuConfig> = {
  BROADCAST: { label: 'OBD-II broadcast', tx: '7DF' },
  PCM: { label: 'PCM (двигатель)', tx: '7E0', rx: rxFor('7E0') },
  TCM: { label: 'TCM (АКПП)', tx: '7E1', rx: rxFor('7E1') },
  AWD: { label: '4WD / i-Activ AWD', tx: AWD_HEADER_ALTERNATIVES[0], rx: rxFor(AWD_HEADER_ALTERNATIVES[0]) },
  IC: { label: 'IC (приборка / TPMS)', tx: '720', rx: rxFor('720') },
};

/** Порядок обхода групп внутри цикла опроса (header batching). */
export const ECU_ORDER: EcuId[] = ['BROADCAST', 'PCM', 'TCM', 'AWD', 'IC'];

// ───────────────────────── Инициализация ELM327 ─────────────────────────

export const ELM_INIT_SEQUENCE: { cmd: string; timeoutMs?: number }[] = [
  { cmd: 'ATZ', timeoutMs: 4000 },
  { cmd: 'ATE0' },
  { cmd: 'ATL0' },
  { cmd: 'ATS0' },
  { cmd: 'ATH0' },
  { cmd: 'ATSP6' },
  { cmd: 'ATAT1' }, // адаптивный таймаут ответа
];

// ───────────────────────── Кодировки статусов ─────────────────────────

/** Байт UDS 221E12 → передача. Проверьте на своём авто и поправьте. */
export const GEAR_BYTE_MAP: Record<number, string> = {
  0x00: 'P',
  0x01: '1',
  0x02: '2',
  0x03: '3',
  0x04: '4',
  0x05: '5',
  0x06: '6',
  0x0a: 'R',
  0x0b: 'N',
};

export type TccState = 'LOCKED' | 'SLIP' | 'OPEN';
/** Байт UDS 221E1F → состояние гидротрансформатора. */
export const TCC_BYTE_MAP: Record<number, TccState> = {
  0x00: 'OPEN',
  0x01: 'SLIP',
  0x02: 'LOCKED',
};

// ───────────────────────── PID-ы ─────────────────────────

export type PidKey =
  | 'speed'
  | 'rpm'
  | 'coolant'
  | 'iat'
  | 'fuelLevel'
  | 'maf'
  | 'oilTemp'
  | 'atfTemp'
  | 'gearRaw'
  | 'tccRaw'
  | 'awdDuty'
  | 'awdCurrent'
  | 'awdOilTemp'
  | 'tpPressFL'
  | 'tpPressFR'
  | 'tpPressRL'
  | 'tpPressRR'
  | 'tpTempFL'
  | 'tpTempFR'
  | 'tpTempRL'
  | 'tpTempRR'
  | 'odometer';

/** fast — каждый цикл, medium — каждый 5-й, slow — каждый 15-й. */
export type PollRate = 'fast' | 'medium' | 'slow';
export const RATE_DIVIDER: Record<PollRate, number> = { fast: 1, medium: 5, slow: 15 };

export interface PidDef {
  key: PidKey;
  label: string;
  ecu: EcuId;
  /** Блок, на который переключиться, если основной не отвечает. */
  fallbackEcu?: EcuId;
  /** Полная команда: режим + PID, напр. '010D' или '221310'. */
  command: string;
  /** Минимальное число байт данных после эха режима/PID. */
  bytes: number;
  unit: string;
  rate: PollRate;
  decode: (d: number[]) => number;
}

const A = (d: number[]) => d[0];
const AB = (d: number[]) => d[0] * 256 + d[1];

/** Давление шины: (A*256+B)/10 → кПа. */
const tpPress = (d: number[]) => AB(d) / 10;
const tpTemp = (d: number[]) => A(d) - 40;

export const PIDS: PidDef[] = [
  // ── Базовые (7DF, SAE J1979) ──
  { key: 'speed', label: 'Скорость', ecu: 'BROADCAST', command: '010D', bytes: 1, unit: 'km/h', rate: 'fast', decode: A },
  { key: 'rpm', label: 'Обороты', ecu: 'BROADCAST', command: '010C', bytes: 2, unit: 'rpm', rate: 'fast', decode: (d) => AB(d) / 4 },
  { key: 'maf', label: 'MAF', ecu: 'BROADCAST', command: '0110', bytes: 2, unit: 'g/s', rate: 'fast', decode: (d) => AB(d) / 100 },
  { key: 'coolant', label: 'ОЖ', ecu: 'BROADCAST', command: '0105', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },
  { key: 'iat', label: 'Впуск', ecu: 'BROADCAST', command: '010F', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },
  { key: 'fuelLevel', label: 'Топливо', ecu: 'BROADCAST', command: '012F', bytes: 1, unit: '%', rate: 'slow', decode: (d) => (A(d) * 100) / 255 },

  // ── PCM / TCM (UDS Mode 22) ──
  { key: 'oilTemp', label: 'Масло ДВС', ecu: 'PCM', command: '221310', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },
  { key: 'atfTemp', label: 'Масло АКПП', ecu: 'TCM', fallbackEcu: 'PCM', command: '221E1C', bytes: 2, unit: '°C', rate: 'medium', decode: (d) => AB(d) / 10 - 40 },
  { key: 'gearRaw', label: 'Передача', ecu: 'TCM', fallbackEcu: 'PCM', command: '221E12', bytes: 1, unit: '', rate: 'fast', decode: A },
  { key: 'tccRaw', label: 'TCC', ecu: 'TCM', fallbackEcu: 'PCM', command: '221E1F', bytes: 1, unit: '', rate: 'fast', decode: A },

  // ── i-Activ AWD ──
  { key: 'awdDuty', label: 'Муфта AWD', ecu: 'AWD', command: '221E30', bytes: 1, unit: '%', rate: 'fast', decode: (d) => (A(d) * 100) / 255 },
  { key: 'awdCurrent', label: 'Ток соленоида', ecu: 'AWD', command: '221E31', bytes: 2, unit: 'A', rate: 'fast', decode: (d) => AB(d) / 1000 },
  { key: 'awdOilTemp', label: 'Масло муфты', ecu: 'AWD', command: '221E32', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },

  // ── TPMS (IC 720) ──
  { key: 'tpPressFL', label: 'Давл. ПЛ', ecu: 'IC', command: '222A05', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpPressFR', label: 'Давл. ПП', ecu: 'IC', command: '222A06', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpPressRL', label: 'Давл. ЗЛ', ecu: 'IC', command: '222A07', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpPressRR', label: 'Давл. ЗП', ecu: 'IC', command: '222A08', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpTempFL', label: 'Темп. ПЛ', ecu: 'IC', command: '222A0A', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
  { key: 'tpTempFR', label: 'Темп. ПП', ecu: 'IC', command: '222A0B', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
  { key: 'tpTempRL', label: 'Темп. ЗЛ', ecu: 'IC', command: '222A0C', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
  { key: 'tpTempRR', label: 'Темп. ЗП', ecu: 'IC', command: '222A0D', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
];

/**
 * Общий пробег одометра — стандартный PID 01A6 (SAE J1979, 4 байта, 0.1 км).
 * Опрашивается отдельно от циклов: сразу после подключения и затем раз в ODOMETER_POLL_MS.
 * Не все блоки PCM его поддерживают — тогда пробег ведётся по журналу поездок или вручную.
 */
export const ODOMETER_PID: PidDef = {
  key: 'odometer',
  label: 'Пробег',
  ecu: 'BROADCAST',
  command: '01A6',
  bytes: 4,
  unit: 'km',
  rate: 'slow',
  decode: (d) => (d[0] * 16777216 + d[1] * 65536 + d[2] * 256 + d[3]) / 10,
};
export const ODOMETER_POLL_MS = 60_000;

/** Как часто запрашивать напряжение (ATRV), в циклах. */
export const VOLTAGE_EVERY_N_CYCLES = 10;
/** Сколько NO DATA подряд, прежде чем переключиться на fallbackEcu / приостановить PID. */
export const PID_FAIL_THRESHOLD = 3;
/** На сколько циклов «заглушить» не отвечающий PID. */
export const PID_BACKOFF_CYCLES = 50;
